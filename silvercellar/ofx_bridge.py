"""Private, local OpenFX worker. The host owns the mapping and both events."""

import ctypes as C
from ctypes import wintypes as W
from multiprocessing.shared_memory import SharedMemory
import re
import struct
import sys

import numpy as np
from .model import Settings
from .motion_color import decode, develop, encode

HEADER = struct.Struct("<IIIIiIIII8f")
MAGIC = 0x53434D32


def process(buf):
    (
        magic,
        w,
        h,
        op,
        frame,
        stock,
        curve,
        seed,
        paper,
        ev,
        wb,
        push,
        halo,
        grain,
        contrast,
        balance,
        blend,
    ) = HEADER.unpack_from(buf)
    if magic != MAGIC or w * h == 0 or 256 + w * h * 12 > len(buf):
        raise ValueError("Invalid Silvercellar OFX mapping")
    if op != 1:
        return False
    image = np.ndarray((h, w, 3), np.float32, buffer=buf, offset=256)
    if blend > 0:
        edits = Settings(
            stock=stock,
            seed=seed,
            paper=bool(paper),
            exposure=ev,
            wb=wb,
            push=push,
            halation=halo,
            grain=grain,
            contrast=contrast,
            balance=balance,
        )
        developed = encode(develop(decode(image, curve), edits, frame), curve)
        if blend == 1:
            image[:] = developed
        else:
            image += (developed - image) * blend
    return True


def serve(name, parent_pid):
    if not re.fullmatch(r"Silvercellar\.\{[0-9A-Fa-f-]{36}\}", name) or parent_pid <= 0:
        return 2
    kernel = C.WinDLL("kernel32", use_last_error=True)
    event = kernel.OpenEventW
    event.argtypes = [W.DWORD, W.BOOL, W.LPCWSTR]
    event.restype = W.HANDLE
    kernel.OpenProcess.argtypes = [W.DWORD, W.BOOL, W.DWORD]
    kernel.OpenProcess.restype = W.HANDLE
    kernel.WaitForMultipleObjects.argtypes = [
        W.DWORD,
        C.POINTER(W.HANDLE),
        W.BOOL,
        W.DWORD,
    ]
    kernel.WaitForMultipleObjects.restype = W.DWORD
    kernel.SetEvent.argtypes = [W.HANDLE]
    kernel.CloseHandle.argtypes = [W.HANDLE]
    parent = kernel.OpenProcess(0x100000, False, parent_pid)
    request = event(0x100000, False, name + ".request")
    done = event(2, False, name + ".done")
    mapping = None
    try:
        if not all((parent, request, done)):
            return 3
        mapping = SharedMemory(name=name, create=False)
        handles = (W.HANDLE * 2)(parent, request)
        while True:
            signal = kernel.WaitForMultipleObjects(2, handles, False, 0xFFFFFFFF)
            if signal != 1:
                return 0 if signal == 0 else 4
            try:
                if not process(mapping.buf):
                    return 0
                message = b""
            except Exception as exc:
                message = (type(exc).__name__ + ": " + str(exc)).encode("utf-8")[:126]
            mapping.buf[128:256] = message.ljust(128, b"\0")
            if not kernel.SetEvent(done):
                return 5
    finally:
        if mapping is not None:
            mapping.close()
        for h in (parent, request, done):
            if h:
                kernel.CloseHandle(h)


if __name__ == "__main__":
    sys.exit(serve(sys.argv[1], int(sys.argv[2])))
