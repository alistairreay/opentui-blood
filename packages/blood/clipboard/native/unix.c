/* The worker on Linux and macOS: waits for X11, Wayland, pipes and the clipboard programs at once. */
#ifndef _WIN32
#include "clipboard.h"
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <spawn.h>
#include <strings.h>
#include <sys/utsname.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

enum { WAYLAND, X11, PROGRAMS, NONE };
enum { MAX_FDS = 256 };

int otb_nonblocking(int fd) {
    int f = fcntl(fd, F_GETFL);
    return f >= 0 && !fcntl(fd, F_SETFL, f | O_NONBLOCK) && !fcntl(fd, F_SETFD, FD_CLOEXEC);
}

static int has_word(const char *text, const char *word) {
    size_t n = strlen(word);
    for (; *text; text++) if (!strncasecmp(text, word, n)) return 1;
    return 0;
}

int otb_platform_open(Service *s) {
    if (pipe(s->wake)) return 0;
    if (!otb_nonblocking(s->wake[0]) || !otb_nonblocking(s->wake[1])) { otb_platform_close(s); return 0; }
    /* It is good for one connection, and no program started from here could use it. */
    if (otb_env(s, "WAYLAND_SOCKET")) unsetenv("WAYLAND_SOCKET");
    struct utsname u;
    s->is_wsl = otb_env(s, "WSL_DISTRO_NAME") || otb_env(s, "WSL_INTEROP") || (!uname(&u) && (has_word(u.release, "microsoft") || has_word(u.release, "wsl")));
    return 1;
}
void otb_platform_close(Service *s) { close(s->wake[0]); close(s->wake[1]); }
void otb_platform_wake(Service *s) { ssize_t n = write(s->wake[1], "", 1); (void)n; }

/* --- The programs, where nothing else reaches the clipboard --- */

static void stop_program(Op *op) {
    if (op->fd >= 0) close(op->fd);
    if (op->in_fd >= 0) close(op->in_fd);
    op->fd = op->in_fd = -1;
    if (op->pid > 0) {
        kill(-(pid_t)op->pid, SIGKILL);
        while (waitpid((pid_t)op->pid, NULL, 0) < 0 && errno == EINTR) {}
    }
    op->pid = 0;
}

/* 1 when it runs, 0 when it is not installed, -1 on other trouble. */
static int spawn(Op *op, char *const argv[], int in, int out) {
    int a[2] = { -1, -1 }, b[2] = { -1, -1 };
    if ((in && pipe(a)) || (out && pipe(b))) { if (a[0] >= 0) { close(a[0]); close(a[1]); } return -1; }
    int ends[4] = { a[0], a[1], b[0], b[1] };
    for (int i = 0; i < 4; i++) if (ends[i] >= 0) fcntl(ends[i], F_SETFD, FD_CLOEXEC);
    posix_spawn_file_actions_t f;
    posix_spawnattr_t at;
    sigset_t none, pipes;
    sigemptyset(&none);
    sigemptyset(&pipes);
    sigaddset(&pipes, SIGPIPE);
    posix_spawn_file_actions_init(&f);
    posix_spawnattr_init(&at);
    posix_spawnattr_setflags(&at, POSIX_SPAWN_SETPGROUP | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF);
    posix_spawnattr_setsigmask(&at, &none);
    posix_spawnattr_setsigdefault(&at, &pipes);
    /* wl-copy stays behind to serve the text, so it must hold no pipe of ours. */
    if (in) posix_spawn_file_actions_adddup2(&f, a[0], 0); else posix_spawn_file_actions_addopen(&f, 0, "/dev/null", O_RDONLY, 0);
    if (out) posix_spawn_file_actions_adddup2(&f, b[1], 1); else posix_spawn_file_actions_addopen(&f, 1, "/dev/null", O_WRONLY, 0);
    posix_spawn_file_actions_addopen(&f, 2, "/dev/null", O_WRONLY, 0);
    pid_t pid = 0;
    int error = posix_spawnp(&pid, argv[0], &f, &at, argv, environ);
    posix_spawn_file_actions_destroy(&f);
    posix_spawnattr_destroy(&at);
    if (in) close(a[0]);
    if (out) close(b[1]);
    if (error) {
        if (in) close(a[1]);
        if (out) close(b[0]);
        return error == ENOENT ? 0 : -1;
    }
    op->pid = pid;
    if (in) { op->in_fd = a[1]; otb_nonblocking(a[1]); op->in_off = 0; }
    if (out) { op->fd = b[0]; otb_nonblocking(b[0]); }
    return 1;
}

static int hex(int c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'A' && c <= 'F' ? c - 'A' + 10 : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1; }

/* `«data PNGf89504E47...»`, the way osascript prints a picture. */
static int unhex(Buf *b) {
    size_t i = 0, n = 0;
    while (i + 4 <= b->len && memcmp(b->p + i, "PNGf", 4)) i++;
    for (i += 4; i + 1 < b->len && hex(b->p[i]) >= 0 && hex(b->p[i + 1]) >= 0; i += 2) b->p[n++] = (uint8_t)(hex(b->p[i]) << 4 | hex(b->p[i + 1]));
    b->len = n;
    return n > 0;
}

static int start_program(Op *op) {
#ifdef __APPLE__
    if (op->primary) return 0;
    if (op->kind == K_WRITE) return spawn(op, (char *[]){ "pbcopy", NULL }, 1, 0);
    if (op->kind == K_CLEAR) return spawn(op, (char *[]){ "osascript", "-e", "set the clipboard to \"\"", NULL }, 0, 0);
    if (otb_same_type(op->mimes[op->want], "text/plain")) return spawn(op, (char *[]){ "pbpaste", NULL }, 0, 1);
    if (otb_same_type(op->mimes[op->want], "image/png")) return spawn(op, (char *[]){ "osascript", "-e", "the clipboard as \xc2\xabclass PNGf\xc2\xbb", NULL }, 0, 1);
    return 0;
#else
    if (!otb_env(op->service, "WAYLAND_DISPLAY")) return 0;
    char *argv[12];
    int n = 0;
    argv[n++] = op->kind == K_READ ? "wl-paste" : "wl-copy";
    if (op->service->seat[0]) { argv[n++] = "--seat"; argv[n++] = op->service->seat; }
    if (op->primary) argv[n++] = "--primary";
    if (op->kind == K_CLEAR) argv[n++] = "--clear";
    else {
        static char *const text[] = { "text/plain;charset=utf-8", "UTF8_STRING", "text/plain" };
        if (op->kind == K_READ) argv[n++] = "--no-newline";
        argv[n++] = "--type";
        argv[n++] = op->kind == K_WRITE ? text[0] : otb_same_type(op->mimes[op->want], "text/plain") ? text[op->try_target] : op->mimes[op->want];
    }
    argv[n] = NULL;
    return spawn(op, argv, op->kind == K_WRITE, op->kind == K_READ);
#endif
}

static void program_drive(Op *op) {
    while (!op->pid) {
        if (op->kind == K_READ && op->want >= op->mime_count) {
            otb_finish(op, op->any_failed ? FAILED : op->started ? EMPTY : UNSUPPORTED, op->any_failed ? "the clipboard program failed" : NULL);
            return;
        }
        int r = start_program(op);
        if (r < 0) { otb_finish(op, FAILED, "cannot start a clipboard program"); return; }
        if (r) { op->started = 1; break; }
        if (op->kind != K_READ) { otb_next(op, NULL); return; }
        op->want++;
    }
    if (op->in_fd >= 0) {
        while (op->in_off < op->text->len) {
            ssize_t n = write(op->in_fd, op->text->data + op->in_off, op->text->len - op->in_off);
            if (n < 0 && errno == EAGAIN) return;
            if (n <= 0) break;
            op->in_off += (size_t)n;
        }
        close(op->in_fd);
        op->in_fd = -1;
    }
    /* A picture on macOS comes as hexadecimal digits. */
    size_t limit = op->max_bytes > SIZE_MAX / 2 - 64 ? op->max_bytes : op->max_bytes * 2 + 64;
#ifndef __APPLE__
    limit = op->max_bytes;
#endif
    while (op->fd >= 0) {
        uint8_t b[65536];
        ssize_t n = read(op->fd, b, sizeof b);
        if (n < 0 && errno == EAGAIN) return;
        if (n < 0) { stop_program(op); otb_finish(op, FAILED, "cannot read from a clipboard program"); return; }
        if (!n) { close(op->fd); op->fd = -1; break; }
        if ((size_t)n > limit - op->data.len) { stop_program(op); otb_finish(op, TOO_LARGE, NULL); return; }
        if (!otb_append(&op->data, b, (size_t)n)) { stop_program(op); otb_finish(op, FAILED, "out of memory"); return; }
    }
    int status = 0;
    pid_t done = waitpid((pid_t)op->pid, &status, WNOHANG);
    if (!done || (done < 0 && errno == EINTR)) return;
    op->pid = 0;
    op->service->hurry = 1;
    int ok = done > 0 && WIFEXITED(status) && WEXITSTATUS(status) == 0;
    if (op->kind != K_READ) {
        otb_finish(op, !ok ? FAILED : op->kind == K_WRITE ? WRITTEN : CLEARED, ok ? NULL : "the clipboard program failed");
        return;
    }
    int text = otb_same_type(op->mimes[op->want], "text/plain");
#ifdef __APPLE__
    if (ok && !text) ok = unhex(&op->data);
    if (ok && op->data.len > op->max_bytes) { otb_finish(op, TOO_LARGE, NULL); return; }
#else
    (void)unhex;
#endif
    if (ok && op->data.len) { op->mime = op->want; otb_finish(op, READ, NULL); return; }
    op->data.len = 0;
#ifndef __APPLE__
    if (text && op->try_target < 2) { op->try_target++; return; }
#endif
    (void)text;
    op->try_target = 0;
    op->want++;
}

/* --- Mechanisms --- */

void otb_next(Op *op, const char *why) {
    Service *s = op->service;
    if (why && !op->message[0]) snprintf(op->message, sizeof op->message, "%s", why);
    op->how++;
    s->hurry = 1;
    op->started = op->any_failed = op->bmp = 0;
    op->want = op->try_target = op->phase = 0;
    op->barrier = 0;
    op->data.len = 0;
    if (op->how == WAYLAND && !otb_env(s, "WAYLAND_DISPLAY") && !otb_env(s, "WAYLAND_SOCKET")) op->how = X11;
    /* Taking an X11 selection crashes WSLg's compositor (microsoft/wslg#1519). */
    if (op->how == X11 && (!otb_env(s, "DISPLAY") || (s->is_wsl && op->kind != K_READ))) op->how = PROGRAMS;
#ifdef __APPLE__
    if (op->how < PROGRAMS && !otb_env(s, "DISPLAY")) op->how = PROGRAMS;
#endif
    if (op->how >= NONE) otb_finish(op, UNSUPPORTED, NULL);
}

static void leave(Op *op) {
    if (op->how == WAYLAND) wayland_leave(op);
    else if (op->how == X11) x11_leave(op);
    else if (op->how == PROGRAMS) stop_program(op);
}

static void drive(Service *s) {
    for (Op *op = s->active, *next; op; op = next) {
        /* Driving an operation can take it off the list and free it, and touches no other. */
        next = op->next;
        int stop = otb_stop(op), earlier = 0, how = op->how;
        for (Op *e = s->active; op->kind != K_READ && e != op; e = e->next) earlier |= e->kind != K_READ && e->primary == op->primary;
        if (stop) { leave(op); otb_finish(op, stop, NULL); }
        else if (earlier) continue;
        else if (how == WAYLAND) wayland_drive(op);
        else if (how == X11) x11_drive(op);
        else program_drive(op);
    }
}

void otb_platform_run(Service *s) {
    sigset_t all;
    sigfillset(&all);
    pthread_sigmask(SIG_SETMASK, &all, NULL);
    while (1) {
        char junk[64];
        while (read(s->wake[0], junk, sizeof junk) > 0) {}
        pthread_mutex_lock(&s->lock);
        Op *more = s->incoming;
        int quit = s->quit;
        s->incoming = NULL;
        pthread_mutex_unlock(&s->lock);
        Op **end = &s->active;
        while (*end) end = &(*end)->next;
        *end = more;
        for (Op *op = more, *next; op; op = next) { next = op->next; op->how = -1; if (!quit) otb_next(op, NULL); }
        if (quit) break;

        s->hurry = s->retry = 0;
        x11_step(s);
        wayland_step(s);
        drive(s);
        atomic_store(&s->owns, x11_owns(s) || wayland_owns(s));
        if (!s->active) wayland_idle(s);

        struct pollfd fds[MAX_FDS] = { { .fd = s->wake[0], .events = POLLIN } };
        int n = 1, pipes[64];
        uint64_t now = otb_now(), until = UINT64_MAX;
        short events = 0;
        int fd = x11_fd(s, &events);
        if (fd >= 0) fds[n++] = (struct pollfd){ .fd = fd, .events = events };
        fd = wayland_fd(s, &events);
        if (fd >= 0) fds[n++] = (struct pollfd){ .fd = fd, .events = events };
        int writers = wayland_transfers(s, pipes, 64);
        for (int i = 0; i < writers; i++) fds[n++] = (struct pollfd){ .fd = pipes[i], .events = POLLOUT };
        if (x11_owns(s) || wayland_owns(s)) until = now + 1000000000ull;
        for (Op *op = s->active; op; op = op->next) {
            if (op->deadline < until) until = op->deadline;
            if (op->pid > 0 && op->fd < 0 && op->in_fd < 0 && now + 5000000 < until) until = now + 5000000;
            if (op->fd >= 0 && n < MAX_FDS) fds[n++] = (struct pollfd){ .fd = op->fd, .events = POLLIN };
            if (op->in_fd >= 0 && n < MAX_FDS) fds[n++] = (struct pollfd){ .fd = op->in_fd, .events = POLLOUT };
            /* A connection whose queue is full is tried again. */
            if (s->retry && now + 20000000 < until) until = now + 20000000;
        }
        uint64_t ms = until == UINT64_MAX ? UINT64_MAX : until <= now ? 0 : (until - now + 999999) / 1000000;
        poll(fds, (nfds_t)n, s->hurry ? 0 : ms > 1000000 ? until == UINT64_MAX ? -1 : 1000000 : (int)ms);
    }
    while (s->active) { Op *op = s->active; if (op->how >= 0) leave(op); otb_finish(op, CANCELLED, NULL); }
    x11_close(s);
    wayland_close(s);
    atomic_store(&s->owns, 0);
}
#endif
