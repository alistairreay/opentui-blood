/* This machine's clipboard, on a thread of its own. The app's thread queues operations and looks at
   their status; the worker owns an operation from when it takes it until it publishes a status, and
   the app's thread owns it afterwards. */
#ifndef OTB_CLIPBOARD_H
#define OTB_CLIPBOARD_H

#include <stdatomic.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <windows.h>
typedef CRITICAL_SECTION Lock;
typedef HANDLE Thread;
#else
#include <pthread.h>
typedef pthread_mutex_t Lock;
typedef pthread_t Thread;
#endif

enum { PENDING, READ, EMPTY, WRITTEN, CLEARED, UNSUPPORTED, CANCELLED, TIMED_OUT, TOO_LARGE, FAILED };
enum { K_READ, K_WRITE, K_CLEAR };
enum { MAX_MIMES = 64, MAX_MIME = 255 };
/* A paste that stops taking bytes is given up after this long. */
#define IDLE_NS 30000000000ull

typedef struct { uint8_t *p; size_t len, cap; } Buf;

/* Text being offered. Pastes under way keep it after the selection has moved on. */
typedef struct { int refs; uint8_t *latin1; size_t latin1_len, len; uint8_t data[]; } Text;

typedef struct Service Service;
typedef struct Op Op;

struct Op {
    Op *next;
    Service *service;
    int kind, primary;
    /* Types to read, best first, each ended by a NUL. */
    char *mimes[MAX_MIMES];
    uint32_t mime_count;
    size_t max_bytes, max_pixels, max_conversion;
    uint64_t deadline;
    Text *text;
    _Atomic int cancel, status;
    /* Set under the service's lock by an app that no longer wants the answer. */
    int forgotten;

    /* The answer. */
    Buf data;
    uint32_t mime;
    char message[160];

    /* The worker's. `how` is the mechanism in use, `want` the type being tried. */
    int how, started, any_failed, bmp;
    uint32_t want, try_target, phase;
    uint32_t window, target, type;
    int incremental, again;
    uint64_t barrier;
    int retries, focus;
    int fd, in_fd;
    size_t in_off;
    long pid;
};

struct Service {
    Lock lock;
    Thread thread;
    Op *incoming, *active;
    uint32_t count, max_ops, max_transfers;
    int quit;
    _Atomic int owns;
    char seat[256];
    /* The environment the app gave: NAME=value, each ended by a NUL. */
    char *env;
    size_t env_len;
#ifdef _WIN32
    HANDLE wake;
#else
    int wake[2];
#endif
    struct X11 *x11;
    struct Wayland *wayland;
    int is_wsl;
    /* For the worker's loop: go round again at once, or soon. */
    int hurry, retry;
};

/* clipboard.c */
uint64_t otb_now(void);
int otb_reserve(Buf *b, size_t more);
int otb_append(Buf *b, const void *p, size_t n);
void otb_drop(Buf *b, size_t n);
void otb_finish(Op *op, int status, const char *message);
Text *otb_keep(Text *t);
void otb_release(Text *t);
const char *otb_env(const Service *s, const char *name);
/* Whether an operation has to stop: CANCELLED, TIMED_OUT or 0. */
int otb_stop(const Op *op);
/* `type/subtype` of a type without its parameters; 0 when it is text in something but UTF-8. */
size_t otb_essence(const char *mime);
int otb_same_type(const char *a, const char *b);

/* dib.c: BMP (or with `has_file_header` 0, a DIB) to PNG. Answers READ or why not. */
int otb_to_png(const Op *op, const uint8_t *bmp, size_t len, int has_file_header, Buf *out);

/* One of unix.c and windows.c */
int otb_platform_open(Service *s);
void otb_platform_close(Service *s);
void otb_platform_wake(Service *s);
void otb_platform_run(Service *s);

/* The mechanisms of unix.c. `drive` moves an operation on, `leave` takes it off a mechanism.
   Each has `fds` to wait for. */
enum { NEXT = -1 };
void x11_drive(Op *op);
void x11_leave(Op *op);
void x11_step(Service *s);
void x11_close(Service *s);
int x11_fd(Service *s, short *events);
int x11_owns(Service *s);
void wayland_drive(Op *op);
void wayland_leave(Op *op);
void wayland_step(Service *s);
void wayland_close(Service *s);
int wayland_fd(Service *s, short *events);
int wayland_transfers(Service *s, int *fds, int max);
int wayland_owns(Service *s);
void wayland_idle(Service *s);
/* Gives an operation to the next mechanism. */
void otb_next(Op *op, const char *why);
int otb_nonblocking(int fd);

#endif
