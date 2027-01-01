/* The worker on Windows, as packages/native/src/clipboard/windows.zig: one operation at a time, with a
   hidden window that owns what is written. Windows keeps the text itself, so nothing is served. */
#ifdef _WIN32
#include "clipboard.h"

int otb_platform_open(Service *s) { s->wake = CreateEventW(NULL, FALSE, FALSE, NULL); return s->wake != NULL; }
void otb_platform_close(Service *s) { CloseHandle(s->wake); }
void otb_platform_wake(Service *s) { SetEvent(s->wake); }

static void pump(void) {
    MSG m;
    for (int i = 0; i < 64 && PeekMessageW(&m, NULL, 0, 0, PM_REMOVE); i++) { TranslateMessage(&m); DispatchMessageW(&m); }
}

/* Another program may have the clipboard open for a moment. */
static int open_clipboard(const Op *op, HWND window) {
    int stop;
    while (!(stop = otb_stop(op))) {
        if (OpenClipboard(window)) return 0;
        pump();
        Sleep(5);
    }
    return stop;
}

/* The text as UTF-16 with CR LF line ends and a NUL. */
static HGLOBAL to_windows(const Text *t) {
    size_t lines = 0;
    for (size_t i = 0; i < t->len; i++) lines += t->data[i] == '\n' || t->data[i] == '\r';
    if (t->len > INT32_MAX - lines) return NULL;
    char *u = malloc(t->len + lines + 1);
    if (!u) return NULL;
    size_t n = 0;
    for (size_t i = 0; i < t->len; i++) {
        if (t->data[i] != '\n' && t->data[i] != '\r') { u[n++] = (char)t->data[i]; continue; }
        if (t->data[i] == '\r' && i + 1 < t->len && t->data[i + 1] == '\n') i++;
        u[n++] = '\r';
        u[n++] = '\n';
    }
    int wide = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, u, (int)n, NULL, 0);
    HGLOBAL memory = wide > 0 ? GlobalAlloc(GMEM_MOVEABLE, ((size_t)wide + 1) * sizeof(WCHAR)) : NULL;
    WCHAR *w = memory ? GlobalLock(memory) : NULL;
    if (w) {
        MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, u, (int)n, w, wide);
        w[wide] = 0;
        GlobalUnlock(memory);
    } else if (memory) { GlobalFree(memory); memory = NULL; }
    free(u);
    return memory;
}

static int read_text(Op *op) {
    HGLOBAL memory = GetClipboardData(CF_UNICODETEXT);
    const WCHAR *w = memory ? GlobalLock(memory) : NULL;
    if (!w) return FAILED;
    size_t n = 0, room = GlobalSize(memory) / sizeof(WCHAR);
    while (n < room && w[n]) n++;
    int status = READ;
    if (n == room) status = FAILED;
    else if (n > op->max_bytes || n > INT32_MAX) status = TOO_LARGE;
    else if (n) {
        int len = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, w, (int)n, NULL, 0, NULL, NULL);
        if (len <= 0) status = FAILED;
        else if ((size_t)len > op->max_bytes) status = TOO_LARGE;
        else if (!otb_reserve(&op->data, (size_t)len)) status = FAILED;
        else op->data.len = (size_t)WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, w, (int)n, (char *)op->data.p, len, NULL, NULL);
    }
    GlobalUnlock(memory);
    return status;
}

/* The clipboard may be closed when this is back. */
static int read_bytes(Op *op, UINT format, int dib, int *open) {
    HGLOBAL memory = GetClipboardData(format);
    size_t n = memory ? GlobalSize(memory) : 0;
    if (!memory) return FAILED;
    if (!n) return EMPTY;
    if (n > (dib ? op->max_conversion : op->max_bytes)) return TOO_LARGE;
    const void *p = GlobalLock(memory);
    Buf raw = { 0 };
    int ok = p && otb_append(&raw, p, n);
    if (p) GlobalUnlock(memory);
    if (!ok) { free(raw.p); return FAILED; }
    if (!dib) { free(op->data.p); op->data = raw; return READ; }
    CloseClipboard();
    *open = 0;
    op->data.len = 0;
    int status = otb_to_png(op, raw.p, raw.len, 0, &op->data);
    free(raw.p);
    return status;
}

static void run_read(Op *op, HWND window, UINT png) {
    int open = 1, supported = 0, failed = 0;
    for (uint32_t i = 0; i < op->mime_count; i++) {
        int text = otb_same_type(op->mimes[i], "text/plain");
        if (!text && !otb_same_type(op->mimes[i], "image/png")) continue;
        supported = 1;
        UINT formats[3] = { text ? CF_UNICODETEXT : png, text ? 0 : CF_DIBV5, text ? 0 : CF_DIB };
        for (int f = 0; f < 3 && formats[f]; f++) {
            int stop = open ? otb_stop(op) : open_clipboard(op, window);
            if (stop) { if (open) CloseClipboard(); otb_finish(op, stop, NULL); return; }
            open = 1;
            if (!IsClipboardFormatAvailable(formats[f])) continue;
            int status = text ? read_text(op) : read_bytes(op, formats[f], f > 0, &open);
            if (status == FAILED) { failed = 1; op->data.len = 0; continue; }
            if (status == EMPTY) continue;
            if (open) CloseClipboard();
            op->mime = i;
            otb_finish(op, status, NULL);
            return;
        }
    }
    if (open) CloseClipboard();
    op->data.len = 0;
    otb_finish(op, failed ? FAILED : supported ? EMPTY : UNSUPPORTED, failed ? "cannot read the Windows clipboard" : NULL);
}

static void run(Op *op, HWND window, UINT png) {
    HGLOBAL memory = NULL;
    /* Windows has one selection. */
    if (op->primary || !window) { otb_finish(op, UNSUPPORTED, window ? NULL : "cannot make a window for the clipboard"); return; }
    if (op->kind == K_WRITE && !(memory = to_windows(op->text))) { otb_finish(op, FAILED, "cannot turn the text into UTF-16"); return; }
    int stop = open_clipboard(op, window);
    if (stop) { if (memory) GlobalFree(memory); otb_finish(op, stop, NULL); return; }
    if (op->kind == K_READ) { run_read(op, window, png); return; }
    int ok = EmptyClipboard();
    if (ok && memory) {
        ok = SetClipboardData(CF_UNICODETEXT, memory) != NULL;
        if (ok) memory = NULL;
    }
    CloseClipboard();
    if (memory) GlobalFree(memory);
    otb_finish(op, !ok ? FAILED : op->kind == K_WRITE ? WRITTEN : CLEARED, ok ? NULL : "Windows refused the clipboard");
}

void otb_platform_run(Service *s) {
    HWND window = CreateWindowExW(0, L"STATIC", L"OpenTUI Clipboard", 0, 0, 0, 0, 0, NULL, NULL, NULL, NULL);
    UINT png = RegisterClipboardFormatW(L"PNG");
    while (1) {
        EnterCriticalSection(&s->lock);
        Op *more = s->incoming;
        int quit = s->quit;
        s->incoming = NULL;
        LeaveCriticalSection(&s->lock);
        Op **end = &s->active;
        while (*end) end = &(*end)->next;
        *end = more;
        if (quit) break;
        if (s->active) { run(s->active, window, png); continue; }
        MsgWaitForMultipleObjects(1, &s->wake, FALSE, INFINITE, QS_ALLINPUT);
        pump();
    }
    while (s->active) otb_finish(s->active, CANCELLED, NULL);
    if (window) DestroyWindow(window);
}
#endif
