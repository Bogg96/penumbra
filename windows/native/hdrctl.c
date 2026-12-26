/* hdrctl: reports and switches the Windows HDR state of the monitor a window is on.
   hdrctl status <hwnd> | hdrctl on <hwnd> | hdrctl off <hwnd>            */
#define _WIN32_WINNT 0x0A00
#define COBJMACROS
#define INITGUID
#include <windows.h>
#include <dxgi1_6.h>
#include <shobjidl.h>
#include <stdio.h>
#include <stdlib.h>
typedef struct { DISPLAYCONFIG_DEVICE_INFO_HEADER h; UINT32 value; UINT32 enc; UINT32 bits; } ACI;             /* type 9  */
typedef struct { DISPLAYCONFIG_DEVICE_INFO_HEADER h; UINT32 value; } SETV;                                     /* 10, 16  */
typedef struct { DISPLAYCONFIG_DEVICE_INFO_HEADER h; UINT32 value; UINT32 enc; UINT32 bits; UINT32 mode; } ACI2;/* 15      */
static void hdr(DISPLAYCONFIG_DEVICE_INFO_HEADER *h, int type, int size, LUID a, UINT32 id) { h->type = type; h->size = size; h->adapterId = a; h->id = id; }
/* The setup program unpacks everything into one temporary file, and copies the files from there. The size of that file, in KB,
   says how far it is. While it is written, the size is only right when the file itself is asked. */
static double unpacked(const FILETIME *since) {
    WCHAR t[MAX_PATH], p[MAX_PATH * 2]; if (!GetTempPathW(MAX_PATH, t)) return 0; swprintf(p, MAX_PATH * 2, L"%lsns*.tmp", t); WIN32_FIND_DATAW d; HANDLE h = FindFirstFileW(p, &d); double best = 0; if (h == INVALID_HANDLE_VALUE) return 0;
    do {
        if ((d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) || CompareFileTime(&d.ftCreationTime, since) < 0) continue;
        swprintf(p, MAX_PATH * 2, L"%ls%ls", t, d.cFileName);
        HANDLE f = CreateFileW(p, 0, 7, NULL, OPEN_EXISTING, 0, NULL); LARGE_INTEGER s; if (f == INVALID_HANDLE_VALUE) continue; if (GetFileSizeEx(f, &s) && s.QuadPart / 1024.0 > best) best = s.QuadPart / 1024.0; CloseHandle(f);
    } while (FindNextFileW(h, &d));
    FindClose(h); return best;
}
int main(int argc, char **argv) {
    const char *op = argc > 1 ? argv[1] : "status";
    if (!strcmp(op, "progress") && argc > 3) { /* moves the bar of the setup window: progress <bar> <KB to unpack> */
        HWND bar = (HWND)(ULONG_PTR)strtoull(argv[2], NULL, 10); double all = atof(argv[3]); int best = 0; FILETIME now; ULARGE_INTEGER u;
        GetSystemTimeAsFileTime(&now); u.LowPart = now.dwLowDateTime; u.HighPart = now.dwHighDateTime; u.QuadPart -= 1200000000ULL; now.dwLowDateTime = u.LowPart; now.dwHighDateTime = u.HighPart; /* files of the last two minutes */
        for (int i = 0; i < 9000 && IsWindow(bar) && all > 0; i++) { int n = (int)(unpacked(&now) / all * 940); if (n > 940) n = 940; if (n > best) { best = n; PostMessageW(bar, WM_USER + 2 /* PBM_SETPOS */, best, 0); } if (best >= 935) break; Sleep(80); }
        return 0;
    }
    if (!strcmp(op, "sparse")) { /* a file whose empty parts take no space and need no filling */
        int n = 0; LPWSTR *a = CommandLineToArgvW(GetCommandLineW(), &n); DWORD got = 0; if (!a || n < 3) return 1;
        HANDLE f = CreateFileW(a[2], GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, NULL, OPEN_EXISTING, 0, NULL); if (f == INVALID_HANDLE_VALUE) return 2;
        BOOL ok = DeviceIoControl(f, 0x900C4 /* FSCTL_SET_SPARSE */, NULL, 0, NULL, 0, &got, NULL); CloseHandle(f); return ok ? 0 : 3;
    }
    if (!strcmp(op, "still") && argc > 2) { /* keeps the resting pointer hidden: windows that change under it bring the arrow back, and the engine hides it only when the mouse reports something */
        HWND w = (HWND)(ULONG_PTR)strtoull(argv[2], NULL, 10), v = FindWindowExW(w, NULL, L"mpv", NULL); POINT a, b; int tries = 0;
        if (v) EnableWindow(v, TRUE); /* the engine switches its window off for the mouse, and then the window behind it, Chromium's, shows the arrow */
        SetProcessDPIAware(); GetCursorPos(&a); puts("ready"); fflush(stdout);
        for (int i = 0; IsWindow(w); i++, Sleep(i < 120 ? 5 : 100)) {
            CURSORINFO c = {sizeof c}; if (!GetCursorPos(&b) || abs(a.x - b.x) + abs(a.y - b.y) > 2) break; /* somebody moves it */
            if (!GetCursorInfo(&c) || !(c.flags & CURSOR_SHOWING) || !c.hCursor) { tries = 0; continue; }
            HWND at = WindowFromPoint(b); if (!at || GetAncestor(at, GA_ROOT) != w) continue; /* it still rests on the buttons, or on another program */
            if (++tries > 60) break; mouse_event(MOUSEEVENTF_MOVE, 0, 0, 0, 0);
        }
        return 0;
    }
    if (!strcmp(op, "full") && argc > 3) { /* tells the taskbar to stay behind these windows while one is active: full 1|0 <hwnd> <hwnd> */
        ITaskbarList2 *t = NULL; HRESULT r = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
        if (SUCCEEDED(r)) r = CoCreateInstance(&CLSID_TaskbarList, NULL, CLSCTX_INPROC_SERVER, &IID_ITaskbarList2, (void **)&t);
        if (SUCCEEDED(r)) { ITaskbarList2_HrInit(t); for (int i = 3; i < argc; i++) r = ITaskbarList2_MarkFullscreenWindow(t, (HWND)(ULONG_PTR)strtoull(argv[i], NULL, 10), atoi(argv[2])); ITaskbarList2_Release(t); }
        printf("{\"ok\":%s}\n", SUCCEEDED(r) ? "true" : "false"); return 0;
    }
    HWND w = argc > 2 ? (HWND)(ULONG_PTR)strtoull(argv[2], NULL, 10) : NULL;
    if (!strcmp(op, "tree")) { /* diagnosis: every window inside ours, topmost first */
        for (HWND c = w ? GetWindow(w, GW_CHILD) : NULL; c; c = GetWindow(c, GW_HWNDNEXT)) {
            char n[128] = ""; RECT r; GetClassNameA(c, n, sizeof n); GetWindowRect(c, &r);
            printf("%s %ldx%ld visible=%d ex=%08lx\n", n, r.right - r.left, r.bottom - r.top, IsWindowVisible(c), GetWindowLongA(c, GWL_EXSTYLE));
        }
        return 0;
    }
    if (!strcmp(op, "fit")) { /* the video window fills ours and lies above the drawing surface Chromium adds */
        HWND v = w ? FindWindowExW(w, NULL, L"mpv", NULL) : NULL; RECT a, b; int moved = 0, raised = 0;
        if (v && GetClientRect(w, &a) && GetClientRect(v, &b) && a.right > 0) {
            raised = GetWindow(w, GW_CHILD) != v; moved = a.right != b.right || a.bottom != b.bottom;
            if (raised || moved) SetWindowPos(v, HWND_TOP, 0, 0, a.right, a.bottom, SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
        }
        printf("{\"ok\":%s,\"moved\":%s,\"raised\":%s}\n", v ? "true" : "false", moved ? "true" : "false", raised ? "true" : "false");
        return 0;
    }
    MONITORINFOEXW mi; mi.cbSize = sizeof mi;
    POINT zero = {0, 0};
    HMONITOR mon = w && IsWindow(w) ? MonitorFromWindow(w, MONITOR_DEFAULTTONEAREST) : MonitorFromPoint(zero, MONITOR_DEFAULTTOPRIMARY);
    if (!GetMonitorInfoW(mon, (MONITORINFO *)&mi)) { puts("{\"ok\":false}"); return 1; }
    UINT32 np = 0, nm = 0; int found = 0, supported = 0, on = 0, bits = 0; LONG setrc = 0;
    if (GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &np, &nm) == ERROR_SUCCESS && np) {
        DISPLAYCONFIG_PATH_INFO *p = calloc(np, sizeof *p); DISPLAYCONFIG_MODE_INFO *m = calloc(nm, sizeof *m);
        if (QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &np, p, &nm, m, NULL) == ERROR_SUCCESS)
            for (UINT32 i = 0; i < np && !found; i++) {
                DISPLAYCONFIG_SOURCE_DEVICE_NAME sn; memset(&sn, 0, sizeof sn);
                hdr(&sn.header, 1, sizeof sn, p[i].sourceInfo.adapterId, p[i].sourceInfo.id);
                if (DisplayConfigGetDeviceInfo(&sn.header) || wcscmp(sn.viewGdiDeviceName, mi.szDevice)) continue;
                found = 1; LUID a = p[i].targetInfo.adapterId; UINT32 id = p[i].targetInfo.id;
                for (int pass = 0; pass < 2; pass++) {
                    ACI2 b; memset(&b, 0, sizeof b); hdr(&b.h, 15, sizeof b, a, id);
                    int modern = DisplayConfigGetDeviceInfo(&b.h) == ERROR_SUCCESS;
                    if (modern) { supported = (b.value >> 4) & 1; on = b.mode == 2; bits = b.bits; }
                    else { ACI c; memset(&c, 0, sizeof c); hdr(&c.h, 9, sizeof c, a, id);
                        if (DisplayConfigGetDeviceInfo(&c.h) == ERROR_SUCCESS) { supported = c.value & 1; on = (c.value >> 1) & 1; bits = c.bits; } }
                    int want = !strcmp(op, "on") ? 1 : !strcmp(op, "off") ? 0 : on;
                    if (pass || want == on || !supported) break;
                    SETV s; memset(&s, 0, sizeof s); hdr(&s.h, modern ? 16 : 10, sizeof s, a, id); s.value = want;
                    setrc = DisplayConfigSetDeviceInfo(&s.h); Sleep(700);
                }
            }
        free(p); free(m);
    }
    float maxl = 0, maxff = 0, minl = 0; IDXGIFactory1 *f = NULL; IDXGIAdapter1 *ad = NULL; char gpu[256] = "";
    if (SUCCEEDED(CreateDXGIFactory1(&IID_IDXGIFactory1, (void **)&f))) {
        for (UINT i = 0; IDXGIFactory1_EnumAdapters1(f, i, &ad) == S_OK; i++) {
            DXGI_ADAPTER_DESC1 d; IDXGIAdapter1_GetDesc1(ad, &d); IDXGIOutput *o = NULL;
            for (UINT j = 0; IDXGIAdapter1_EnumOutputs(ad, j, &o) == S_OK; j++) {
                IDXGIOutput6 *o6 = NULL; DXGI_OUTPUT_DESC1 od;
                if (SUCCEEDED(IDXGIOutput_QueryInterface(o, &IID_IDXGIOutput6, (void **)&o6))) {
                    if (SUCCEEDED(IDXGIOutput6_GetDesc1(o6, &od)) && !wcscmp(od.DeviceName, mi.szDevice)) {
                        if (od.ColorSpace == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020) { on = 1; supported = 1; } /* what the video engine itself looks at */
                        if (!bits) bits = od.BitsPerColor;
                        maxl = od.MaxLuminance; maxff = od.MaxFullFrameLuminance; minl = od.MinLuminance;
                        WideCharToMultiByte(CP_UTF8, 0, d.Description, -1, gpu, sizeof gpu, NULL, NULL);
                    }
                    IDXGIOutput6_Release(o6);
                }
                IDXGIOutput_Release(o);
            }
            if (!gpu[0] && i == 0) WideCharToMultiByte(CP_UTF8, 0, d.Description, -1, gpu, sizeof gpu, NULL, NULL);
            IDXGIAdapter1_Release(ad);
        }
        IDXGIFactory1_Release(f);
    }
    for (char *c = gpu; *c; c++) if (*c == '"' || *c == '\\') *c = ' ';
    DEVMODEW dm; memset(&dm, 0, sizeof dm); dm.dmSize = sizeof dm; EnumDisplaySettingsW(mi.szDevice, ENUM_CURRENT_SETTINGS, &dm);
    printf("{\"ok\":%s,\"supported\":%s,\"on\":%s,\"bits\":%d,\"max\":%.0f,\"maxFullFrame\":%.0f,\"min\":%.4f,\"hz\":%lu,\"w\":%lu,\"h\":%lu,\"gpu\":\"%s\",\"set\":%ld}\n",
           found ? "true" : "false", supported ? "true" : "false", on ? "true" : "false", bits, maxl, maxff, minl, dm.dmDisplayFrequency, dm.dmPelsWidth, dm.dmPelsHeight, gpu, setrc);
    return 0;
}
