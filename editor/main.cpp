// Native external-editor entry point. No shell, PATH lookup or network dependency.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <filesystem>
#include <string>
#include <vector>

namespace fs = std::filesystem;

static int failure(const std::wstring &message) {
    MessageBoxW(nullptr, message.c_str(), L"Silvercellar Editor", MB_OK | MB_ICONWARNING);
    return 2;
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
    int argc = 0;
    LPWSTR *args = CommandLineToArgvW(GetCommandLineW(), &argc);
    if (!args || argc < 2)
        return failure(L"From Lightroom Classic or Capture One, edit a new flattened 16-bit RGB TIFF copy.");
    try {
        wchar_t module[32768];
        DWORD length = GetModuleFileNameW(nullptr, module, 32768);
        if (!length || length >= 32768) return failure(L"Cannot locate the installed editor.");
        const fs::path root = fs::path(module).parent_path().parent_path();
        const auto app = root / L"Silvercellar.exe";
        if (!fs::is_regular_file(app))
            return failure(L"Cannot find Silvercellar.exe. Keep the editor in the installed integrations folder.");
        for (int i = 1; i < argc; ++i) {
            const auto path = fs::absolute(args[i]);
            const auto ext = path.extension().wstring();
            if ((!fs::is_regular_file(path)) || (_wcsicmp(ext.c_str(), L".tif") &&
                _wcsicmp(ext.c_str(), L".tiff")) || path.wstring().find(L'"') != std::wstring::npos)
                return failure(L"Choose Edit With and create a new 16-bit TIFF copy. Other formats are not replaced.");
            std::wstring cmd = L"\"" + app.wstring() + L"\" --roundtrip \"" + path.wstring() + L"\" --editor-copy";
            STARTUPINFOW si{};
            si.cb = sizeof(si);
            PROCESS_INFORMATION pi{};
            if (!CreateProcessW(app.c_str(), cmd.data(), nullptr, nullptr, FALSE, 0,
                                nullptr, root.c_str(), &si, &pi))
                return failure(L"Windows could not launch Silvercellar.");
            CloseHandle(pi.hThread);
            DWORD code = 2;
            if (WaitForSingleObject(pi.hProcess, INFINITE) == WAIT_OBJECT_0)
                GetExitCodeProcess(pi.hProcess, &code);
            CloseHandle(pi.hProcess);
            if (code) return int(code);
        }
    } catch (...) {
        return failure(L"Cannot access the selected TIFF or application.");
    }
    LocalFree(args);
    return 0;
}

