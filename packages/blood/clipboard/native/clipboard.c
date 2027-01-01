#include "clipboard.h"

#ifdef _WIN32
#define LOCK(s) EnterCriticalSection(&(s)->lock)
#define UNLOCK(s) LeaveCriticalSection(&(s)->lock)
uint64_t otb_now(void) { return GetTickCount64() * 1000000ull; }
#else
#include <time.h>
#define LOCK(s) pthread_mutex_lock(&(s)->lock)
#define UNLOCK(s) pthread_mutex_unlock(&(s)->lock)
uint64_t otb_now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (uint64_t)t.tv_sec * 1000000000ull + (uint64_t)t.tv_nsec;
}
#endif

int otb_reserve(Buf *b, size_t more) {
    if (more > SIZE_MAX / 2 - b->len) return 0;
    size_t need = b->len + more, cap = b->cap ? b->cap : 256;
    if (need <= b->cap) return 1;
    while (cap < need) cap *= 2;
    uint8_t *p = realloc(b->p, cap);
    if (!p) return 0;
    b->p = p;
    b->cap = cap;
    return 1;
}

int otb_append(Buf *b, const void *p, size_t n) {
    if (!n) return 1;
    if (!otb_reserve(b, n)) return 0;
    memcpy(b->p + b->len, p, n);
    b->len += n;
    return 1;
}

void otb_drop(Buf *b, size_t n) {
    b->len -= n;
    if (n && b->len) memmove(b->p, b->p + n, b->len);
}

/* UTF-8 as Latin-1 for old X11 programs, when every character has a place in it. */
static void make_latin1(Text *t) {
    uint8_t *out = malloc(t->len);
    size_t n = 0;
    for (size_t i = 0; out && i < t->len; n++) {
        uint8_t c = t->data[i];
        if (c < 0x80) { out[n] = c; i += 1; }
        else if ((c == 0xc2 || c == 0xc3) && i + 1 < t->len) { out[n] = (uint8_t)((c & 3) << 6 | (t->data[i + 1] & 0x3f)); i += 2; }
        else { free(out); out = NULL; }
    }
    t->latin1 = out;
    t->latin1_len = out ? n : 0;
}

Text *otb_keep(Text *t) { t->refs++; return t; }
void otb_release(Text *t) {
    if (!t || --t->refs > 0) return;
    free(t->latin1);
    free(t);
}

const char *otb_env(const Service *s, const char *name) {
    size_t n = strlen(name);
    for (const char *p = s->env, *end = s->env + s->env_len; p < end; p += strlen(p) + 1)
        if (!strncmp(p, name, n) && p[n] == '=') return p[n + 1] ? p + n + 1 : NULL;
    return NULL;
}

int otb_stop(const Op *op) {
    if (atomic_load(&op->cancel)) return CANCELLED;
    return otb_now() >= op->deadline ? TIMED_OUT : 0;
}

static int lower(int c) { return c >= 'A' && c <= 'Z' ? c + 32 : c; }
static int same(const char *a, size_t n, const char *b) {
    for (size_t i = 0; i < n; i++) if (!b[i] || lower((uint8_t)a[i]) != lower((uint8_t)b[i])) return 0;
    return b[n] == 0;
}
static int blank(char c) { return c == ' ' || c == '\t' || c == '\r' || c == '\n'; }

size_t otb_essence(const char *mime) {
    size_t n = strcspn(mime, ";"), end = n;
    while (end && blank(mime[end - 1])) end--;
    if (!same(mime, end, "text/plain")) return end;
    for (const char *p = mime + n; *p == ';';) {
        p++;
        while (blank(*p)) p++;
        size_t len = strcspn(p, ";"), eq = strcspn(p, "=;");
        if (eq < len && same(p, eq, "charset")) {
            const char *v = p + eq + 1;
            size_t m = len - eq - 1;
            while (m && (blank(*v) || *v == '"')) { v++; m--; }
            while (m && (blank(v[m - 1]) || v[m - 1] == '"')) m--;
            if (!same(v, m, "utf-8") && !same(v, m, "utf8")) return 0;
        }
        p += len;
    }
    return end;
}

int otb_same_type(const char *a, const char *b) {
    size_t n = otb_essence(a), m = otb_essence(b);
    if (!n || n != m) return 0;
    for (size_t i = 0; i < n; i++) if (lower((uint8_t)a[i]) != lower((uint8_t)b[i])) return 0;
    return 1;
}

static void free_op(Op *op) {
    for (uint32_t i = 0; i < op->mime_count; i++) free(op->mimes[i]);
    otb_release(op->text);
    free(op->data.p);
    free(op);
}

/* Takes an operation off the worker's list and publishes how it went. The app may free it at once. */
void otb_finish(Op *op, int status, const char *message) {
    Service *s = op->service;
    if (message) snprintf(op->message, sizeof op->message, "%s", message);
    else if (status != UNSUPPORTED) op->message[0] = 0;
    /* Counts on text are the worker's alone. */
    otb_release(op->text);
    op->text = NULL;
    for (Op **at = &s->active; *at; at = &(*at)->next) if (*at == op) { *at = op->next; break; }
    op->next = NULL;
    LOCK(s);
    s->count--;
    int forgotten = op->forgotten;
    if (!forgotten) atomic_store(&op->status, status);
    UNLOCK(s);
    if (forgotten) free_op(op);
}

#ifdef _WIN32
static DWORD WINAPI run(void *s) { otb_platform_run(s); return 0; }
#else
static void *run(void *s) { otb_platform_run(s); return NULL; }
#endif

/* `env` holds NAME=value entries, each ended by a NUL. 0 when there is no memory or no thread. */
uint64_t otb_clipboard_open(const uint8_t *env, size_t env_len, const uint8_t *seat, size_t seat_len, uint32_t max_ops, uint32_t max_transfers) {
    if (!max_ops || !max_transfers || seat_len > 255 || (env_len && env[env_len - 1])) return 0;
    Service *s = calloc(1, sizeof *s);
    if (!s) return 0;
    s->env = malloc(env_len + 1);
    if (!s->env) { free(s); return 0; }
    if (env_len) memcpy(s->env, env, env_len);
    s->env_len = env_len;
    if (seat_len) memcpy(s->seat, seat, seat_len);
    s->max_ops = max_ops;
    s->max_transfers = max_transfers;
    if (!otb_platform_open(s)) { free(s->env); free(s); return 0; }
#ifdef _WIN32
    InitializeCriticalSection(&s->lock);
    s->thread = CreateThread(NULL, 0, run, s, 0, NULL);
    int ok = s->thread != NULL;
#else
    pthread_mutex_init(&s->lock, NULL);
    int ok = !pthread_create(&s->thread, NULL, run, s);
#endif
    if (!ok) { otb_platform_close(s); free(s->env); free(s); return 0; }
    return (uint64_t)(uintptr_t)s;
}

/* Gives up what runs, lets go of the clipboard and waits for the worker. Operations stay to be freed. */
void otb_clipboard_close(uint64_t h) {
    Service *s = (Service *)(uintptr_t)h;
    LOCK(s);
    s->quit = 1;
    UNLOCK(s);
    otb_platform_wake(s);
#ifdef _WIN32
    WaitForSingleObject(s->thread, INFINITE);
    CloseHandle(s->thread);
    DeleteCriticalSection(&s->lock);
#else
    pthread_join(s->thread, NULL);
    pthread_mutex_destroy(&s->lock);
#endif
    otb_platform_close(s);
    free(s->env);
    free(s);
}

/* Whether this process holds a selection that others may paste. */
int32_t otb_clipboard_owns(uint64_t h) { return atomic_load(&((Service *)(uintptr_t)h)->owns); }

/* `data` is the text to write, or the types to read, each ended by a NUL. 0 when too many run or memory ran out. */
uint64_t otb_clipboard_start(uint64_t h, uint32_t kind, int32_t primary, const uint8_t *data, size_t len, uint64_t max_bytes,
                             uint64_t max_pixels, uint64_t max_conversion, uint64_t timeout_ms) {
    Service *s = (Service *)(uintptr_t)h;
    if (kind > K_CLEAR || (kind != K_CLEAR && !len)) return 0;
    Op *op = calloc(1, sizeof *op);
    if (!op) return 0;
    op->service = s;
    op->kind = (int)kind;
    op->primary = primary != 0;
    op->max_bytes = (size_t)max_bytes;
    op->max_pixels = (size_t)max_pixels;
    op->max_conversion = (size_t)max_conversion;
    op->fd = op->in_fd = -1;
    op->deadline = otb_now() + (timeout_ms > 1ull << 40 ? 1ull << 40 : timeout_ms) * 1000000ull;
    int ok = 1;
    if (kind == K_WRITE) {
        op->text = malloc(sizeof(Text) + len);
        ok = op->text != NULL;
        if (ok) {
            op->text->refs = 1;
            op->text->len = len;
            memcpy(op->text->data, data, len);
            make_latin1(op->text);
        }
    }
    for (size_t i = 0; ok && kind == K_READ && i < len;) {
        const uint8_t *end = memchr(data + i, 0, len - i);
        size_t n = end ? (size_t)(end - data) - i : 0;
        if (!n || n > MAX_MIME || op->mime_count == MAX_MIMES || !(op->mimes[op->mime_count] = malloc(n + 1))) { ok = 0; break; }
        memcpy(op->mimes[op->mime_count++], data + i, n + 1);
        i += n + 1;
    }
    LOCK(s);
    if (ok && s->count < s->max_ops) {
        s->count++;
        Op **at = &s->incoming;
        while (*at) at = &(*at)->next;
        *at = op;
    } else ok = 0;
    UNLOCK(s);
    if (!ok) { free_op(op); return 0; }
    otb_platform_wake(s);
    return (uint64_t)(uintptr_t)op;
}

int32_t otb_clipboard_status(uint64_t o) { return atomic_load(&((Op *)(uintptr_t)o)->status); }

/* Asks an operation to stop. It may still finish. */
void otb_clipboard_cancel(uint64_t o) {
    Op *op = (Op *)(uintptr_t)o;
    if (atomic_load(&op->status) != PENDING) return;
    atomic_store(&op->cancel, 1);
    otb_platform_wake(op->service);
}

/* The rest is for operations whose status is not PENDING. */
uint64_t otb_clipboard_length(uint64_t o) { return ((Op *)(uintptr_t)o)->data.len; }
uint32_t otb_clipboard_type(uint64_t o) { return ((Op *)(uintptr_t)o)->mime; }
void otb_clipboard_copy(uint64_t o, uint8_t *out, size_t cap) {
    Op *op = (Op *)(uintptr_t)o;
    size_t n = op->data.len < cap ? op->data.len : cap;
    if (n) memcpy(out, op->data.p, n);
}
uint32_t otb_clipboard_message(uint64_t o, uint8_t *out, size_t cap) {
    Op *op = (Op *)(uintptr_t)o;
    size_t n = strlen(op->message);
    if (n > cap) n = cap;
    memcpy(out, op->message, n);
    return (uint32_t)n;
}

/* Frees an operation. One that still runs is asked to stop, and the worker frees it. */
void otb_clipboard_free(uint64_t o) {
    Op *op = (Op *)(uintptr_t)o;
    if (atomic_load(&op->status) == PENDING) {
        Service *s = op->service;
        LOCK(s);
        int runs = atomic_load(&op->status) == PENDING;
        if (runs) { op->forgotten = 1; atomic_store(&op->cancel, 1); }
        UNLOCK(s);
        if (runs) { otb_platform_wake(s); return; }
    }
    free_op(op);
}

/* For tests and for programs with a BMP of their own: converts, and answers the length or minus the status. */
int64_t otb_clipboard_bmp_to_png(const uint8_t *bmp, size_t len, int32_t has_file_header, uint64_t max_pixels, uint8_t *out, size_t cap) {
    Op op = { .max_bytes = cap, .max_pixels = (size_t)max_pixels, .max_conversion = SIZE_MAX, .deadline = UINT64_MAX };
    Buf png = { 0 };
    int status = otb_to_png(&op, bmp, len, has_file_header, &png);
    if (status == READ) memcpy(out, png.p, png.len);
    free(png.p);
    return status == READ ? (int64_t)png.len : -status;
}
