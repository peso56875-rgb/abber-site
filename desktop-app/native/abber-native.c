#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static HHOOK g_hook = NULL;

static LRESULT CALLBACK kb_proc(int nCode, WPARAM wParam, LPARAM lParam) {
    if (nCode == HC_ACTION) {
        KBDLLHOOKSTRUCT *k = (KBDLLHOOKSTRUCT *)lParam;
        if (k && !(k->flags & LLKHF_INJECTED)) {
            int down = (wParam == WM_KEYDOWN || wParam == WM_SYSKEYDOWN);
            printf("%c %lu\n", down ? 'D' : 'U', (unsigned long)k->vkCode);
            fflush(stdout);
        }
    }
    return CallNextHookEx(g_hook, nCode, wParam, lParam);
}

static DWORD WINAPI stdin_thread(LPVOID p) {
    char buf[512];
    (void)p;
    while (fgets(buf, sizeof buf, stdin) != NULL) { }
    PostQuitMessage(0);
    return 0;
}

static int cmd_keys(void) {
    g_hook = SetWindowsHookExW(WH_KEYBOARD_LL, kb_proc, GetModuleHandleW(NULL), 0);
    if (!g_hook) { printf("ERR hook %lu\n", (unsigned long)GetLastError()); fflush(stdout); return 1; }
    printf("READY\n");
    fflush(stdout);
    CreateThread(NULL, 0, stdin_thread, NULL, 0, NULL);
    MSG msg;
    while (GetMessageW(&msg, NULL, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
    if (g_hook) UnhookWindowsHookEx(g_hook);
    return 0;
}

static int cmd_getfg(void) {
    HWND h = GetForegroundWindow();
    printf("%llu\n", (unsigned long long)(ULONG_PTR)h);
    fflush(stdout);
    return 0;
}

static int cmd_paste(unsigned long long hwnd, int restore) {
    if (restore && hwnd) {
        HWND h = (HWND)(ULONG_PTR)hwnd;
        if (IsIconic(h)) ShowWindow(h, SW_RESTORE);
        DWORD fgThread = GetWindowThreadProcessId(GetForegroundWindow(), NULL);
        DWORD myThread = GetCurrentThreadId();
        DWORD targetThread = GetWindowThreadProcessId(h, NULL);
        if (fgThread && fgThread != myThread) AttachThreadInput(myThread, fgThread, TRUE);
        if (targetThread && targetThread != myThread) AttachThreadInput(myThread, targetThread, TRUE);
        SetForegroundWindow(h);
        SetActiveWindow(h);
        if (targetThread && targetThread != myThread) AttachThreadInput(myThread, targetThread, FALSE);
        if (fgThread && fgThread != myThread) AttachThreadInput(myThread, fgThread, FALSE);
        Sleep(140);
    }
    INPUT in[4];
    ZeroMemory(in, sizeof(in));
    in[0].type = INPUT_KEYBOARD; in[0].ki.wVk = VK_CONTROL;
    in[1].type = INPUT_KEYBOARD; in[1].ki.wVk = 'V';
    in[2].type = INPUT_KEYBOARD; in[2].ki.wVk = 'V'; in[2].ki.dwFlags = KEYEVENTF_KEYUP;
    in[3].type = INPUT_KEYBOARD; in[3].ki.wVk = VK_CONTROL; in[3].ki.dwFlags = KEYEVENTF_KEYUP;
    UINT sent = SendInput(4, in, sizeof(INPUT));
    printf("%s\n", sent == 4 ? "OK" : "FAIL");
    fflush(stdout);
    return sent == 4 ? 0 : 2;
}

int main(int argc, char **argv) {
    if (argc < 2) { printf("usage: abber-native keys|getfg|paste <hwnd>\n"); return 1; }
    if (strcmp(argv[1], "keys") == 0) return cmd_keys();
    if (strcmp(argv[1], "getfg") == 0) return cmd_getfg();
    if (strcmp(argv[1], "paste") == 0) {
        unsigned long long h = argc > 2 ? strtoull(argv[2], NULL, 10) : 0;
        return cmd_paste(h, h != 0);
    }
    printf("unknown command\n");
    return 1;
}
