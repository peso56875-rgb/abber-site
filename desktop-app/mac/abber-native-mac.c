/* عبّر — ماك: هوك الكيبورد العام + لصق.
   أوامر: keys | getfg | paste
   بيحتاج صلاحية Accessibility (System Settings → Privacy & Security → Accessibility). */
#include <ApplicationServices/ApplicationServices.h>
#include <Carbon/Carbon.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static CFMachPortRef g_tap = NULL;

static CGEventRef tap_cb(CGEventTapProxy proxy, CGEventType type, CGEventRef event, void *refcon) {
    (void)proxy; (void)refcon;
    if (type == kCGEventKeyDown || type == kCGEventKeyUp) {
        CGKeyCode code = (CGKeyCode)CGEventGetIntegerValueField(event, kCGKeyboardEventKeycode);
        /* تجاهل الأحداث اللي إحنا باعتينها (اللصق) */
        if (CGEventGetIntegerValueField(event, kCGEventSourceStateID) != kCGEventSourceStateHIDSystemState) {
            return event;
        }
        printf("%c %u\n", type == kCGEventKeyDown ? 'D' : 'U', (unsigned)code);
        fflush(stdout);
    }
    if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput) {
        if (g_tap) CGEventTapEnable(g_tap, true);
    }
    return event;
}

static int cmd_keys(void) {
    CGEventMask mask = CGEventMaskBit(kCGEventKeyDown) | CGEventMaskBit(kCGEventKeyUp);
    g_tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap, kCGEventTapOptionListenOnly,
                             mask, tap_cb, NULL);
    if (!g_tap) {
        printf("ERR accessibility\n");
        fflush(stdout);
        return 3;
    }
    CFRunLoopSourceRef source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, g_tap, 0);
    CFRunLoopAddSource(CFRunLoopGetCurrent(), source, kCFRunLoopCommonModes);
    CGEventTapEnable(g_tap, true);
    printf("READY\n");
    fflush(stdout);
    CFRunLoopRun();
    return 0;
}

static int cmd_getfg(void) {
    pid_t pid = 0;
    CGWindowListOption option = kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements;
    CFArrayRef windows = CGWindowListCopyWindowInfo(option, kCGNullWindowID);
    if (windows) {
        CFIndex count = CFArrayGetCount(windows);
        for (CFIndex i = 0; i < count; i++) {
            CFDictionaryRef info = (CFDictionaryRef)CFArrayGetValueAtIndex(windows, i);
            CFNumberRef layer = (CFNumberRef)CFDictionaryGetValue(info, kCGWindowLayer);
            int value = 0;
            if (layer) CFNumberGetValue(layer, kCFNumberIntType, &value);
            if (value != 0) continue;
            CFNumberRef owner = (CFNumberRef)CFDictionaryGetValue(info, kCGWindowOwnerPID);
            if (owner) CFNumberGetValue(owner, kCFNumberIntType, &pid);
            break;
        }
        CFRelease(windows);
    }
    printf("%d\n", (int)pid);
    fflush(stdout);
    return 0;
}

static int cmd_paste(void) {
    CGEventSourceRef source = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
    if (!source) { printf("FAIL\n"); return 2; }
    CGEventRef down_v = CGEventCreateKeyboardEvent(source, (CGKeyCode)9, true);
    CGEventRef up_v = CGEventCreateKeyboardEvent(source, (CGKeyCode)9, false);
    CGEventSetFlags(down_v, kCGEventFlagMaskCommand);
    CGEventSetFlags(up_v, kCGEventFlagMaskCommand);
    usleep(120000);
    CGEventPost(kCGHIDEventTap, down_v);
    usleep(30000);
    CGEventPost(kCGHIDEventTap, up_v);
    CFRelease(down_v); CFRelease(up_v); CFRelease(source);
    printf("OK\n");
    fflush(stdout);
    return 0;
}

int main(int argc, char **argv) {
    if (argc < 2) { printf("usage: abber-native keys|getfg|paste\n"); return 1; }
    if (strcmp(argv[1], "keys") == 0) return cmd_keys();
    if (strcmp(argv[1], "getfg") == 0) return cmd_getfg();
    if (strcmp(argv[1], "paste") == 0) return cmd_paste();
    printf("unknown\n");
    return 1;
}
