"""Reproduce the external, end-to-end Gold 200 check without shipping photographs."""
from pathlib import Path
import argparse
import hashlib
import shutil
import urllib.request
import zipfile

import cv2
import numpy as np
import rawpy

from silvercellar import imaging
from silvercellar.advisor_profile import Pair, calibrate
from silvercellar.model import Settings, STOCKS

ROOT = Path('.cache/gold200')
URL = 'https://github.com/DhaliwalX/gold200-dataset/releases/download/v1.0/gold200-dataset-2026-10-14.zip'
DIGEST = '07b2ab7e81cb2e4397cde501cff4ec18652a67210829a24fa149d40e5b773684'
FRAMES = (13, 17, 18)


def fetch():
    ROOT.mkdir(exist_ok=True, parents=True)
    filename = ROOT/'gold.zip'
    if not filename.exists():
        urllib.request.urlretrieve(URL, filename)
    with filename.open('rb') as fp:
        if hashlib.file_digest(fp, 'sha256').hexdigest() != DIGEST:
            raise ValueError('Dataset digest mismatch')
    with zipfile.ZipFile(filename) as z:
        for entry in z.namelist():
            if not entry.endswith('.ARW'):
                continue
            path = ROOT / Path(*Path(entry).parts[1:])
            if not path.resolve().is_relative_to(ROOT.resolve()):
                raise ValueError('Unsafe archive member')
            path.parent.mkdir(parents=True, exist_ok=True)
            with z.open(entry) as fp, path.open('wb') as output:
                shutil.copyfileobj(fp, output)


def plane(path, channel):
    with rawpy.imread(str(path)) as raw:
        sites = raw.color_desc.decode('ascii')
        pixels = []
        for (row, col), index in np.ndenumerate(raw.raw_pattern):
            if sites[index] == channel[0].upper():
                values = raw.raw_image_visible[row::2, col::2].astype(np.float32)
                pixels.append(values - raw.black_level_per_channel[index])
        return np.mean(pixels, axis=0)


def density(number, channel):
    base = plane(next((ROOT/'clear-base').glob(f'*-{channel}-*.ARW')), channel)
    # Correct vignetting with the shape of the backlight only.
    blur = cv2.GaussianBlur(base, (0, 0), 9)
    flat = blur / np.median(blur)
    frame = ROOT/'film-scans'/f'frame{number}'
    raw = plane(next(frame.glob(f'*-{channel}-*.ARW')), channel)
    t = raw / np.maximum(.1, flat)
    h, w = t.shape
    border = np.concatenate((
        t[h//10:-h//10, w//200:w//66].ravel(),
        t[h//10:-h//10, -w//66:-w//200].ravel(),
        t[h//200:h//66, w//10:-w//10].ravel()))
    base_level = np.median(border)
    t = t[h//25:-h//25, w//25:-w//25]/base_level
    d = -np.log10(np.maximum(.0001, t))
    print(number, channel, int(base_level), np.quantile(d,[0,.01,.05,.5,.95,.99,.999,1]))
    flipped = np.fliplr(d)
    return flipped if number == 13 else np.rot90(flipped, -1)


def prepare():
    white = None
    for number in FRAMES:
        d = np.stack([density(number, channel) for channel in ('red', 'green', 'blue')], axis=2)
        # Neutralize an assumed two-decade tonal scale on the first film frame.
        if white is None:
            black, white = np.quantile(d[::4, ::4], [.02, .998], axis=(0, 1)).astype(np.float32)
        linear = np.power(10., np.clip((d-white)*2./(white-black), -3., 1.))
        y = linear[::4, ::4] @ np.float32([.2126, .7152, .0722])
        linear *= .92/max(.01, np.quantile(y, .995))
        positive = linear/(1.+.23*linear)
        imaging.write(ROOT/f'positive-{number}.tif', positive, 'tiff16')
        imaging.write(ROOT/f'preview-{number}.jpg', positive[::5, ::5].copy(), 'jpeg')


def measure(automatic=False):
    pairs = [Pair(next((ROOT/'digital').glob(f'frame{number}-*.ARW')),
                  ROOT/f'positive-{number}.tif', holdout=number == 18) for number in FRAMES]
    index = next(i for i, name in enumerate(STOCKS) if 'gold 200' in name.lower())
    result = calibrate(pairs, Settings() if automatic else Settings(stock=index), auto_base=automatic)
    print(STOCKS[result.settings.stock], result.summary, result.report, sep='\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fetch', action='store_true', help='Get CC BY-SA 4.0 images by DhaliwalX, 555 MB')
    parser.add_argument('--prepare', action='store_true', help='Invert scans into local positive TIFFs')
    parser.add_argument('--automatic', action='store_true', help='Select the base without a stock hint')
    args = parser.parse_args()
    if args.fetch:
        fetch()
    if args.prepare:
        prepare()
    measure(args.automatic)
