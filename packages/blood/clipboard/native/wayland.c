/* The Wayland clipboard over the socket itself: ext-data-control-v1 or wlr-data-control-unstable-v1,
   and under WSL, whose compositor has neither, reading through a one-pixel window that takes focus. */
#ifndef _WIN32
#include "clipboard.h"
#include <errno.h>
#include <fcntl.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

enum { CONNECTING, GLOBALS, SEATS, DEVICE, READY, DEAD };
/* What an object of ours is. */
enum { FREE, GONE, REGISTRY, SETUP_SYNC, BARRIER, SEAT, MANAGER, DEVICE_, SOURCE, KEYBOARD, COMPOSITOR, SHM, SHELL, SURFACE, SHELL_SURFACE, POOL, BUFFER, GONE_FD };
enum { MAX_SEATS = 16, RETRIES = 2 };
/* `Op.phase` of a read. */
enum { IDLE, WAITING, RECEIVING };

typedef struct Offer { struct Offer *next; uint32_t id; Buf mimes; } Offer;
typedef struct Source { struct Source *next; uint32_t id; Text *text; int primary; } Source;
typedef struct Pipe { struct Pipe *next; int fd; Text *text; size_t off; uint64_t last; } Pipe;
typedef struct { uint32_t global, id, capabilities; char name[256]; } Seat;

struct Wayland {
    int fd, state, inherited, core;
    const char *why;
    /* Nothing here can serve this seat or this compositor, as opposed to something that broke. */
    int unsupported;
    Buf in, out;
    int fds_in[32], fds_in_count;
    /* A descriptor to send, and where its request starts in `out`. */
    struct { int fd; size_t at; } fds_out[32];
    int fds_out_count;
    uint8_t *kinds;
    uint32_t count, cap;
    uint32_t registry, manager, device, keyboard, surface, shell_surface, pool, buffer, compositor, shm, shell;
    uint32_t ext, wlr, wlr_version, core_manager, g_compositor, g_shm, g_shell, bound_manager;
    Seat seats[MAX_SEATS];
    uint32_t seat_count, seat;
    int too_many_seats;
    int synced;
    uint64_t asked, reached;
    Offer *offers;
    uint32_t offer[2];
    int primary_known;
    Source *sources;
    Pipe *pipes;
    uint32_t pipe_count;
    /* The focused window under WSL. */
    int focus_users, entered, lost, seen, restarts;
};

static void dead(struct Wayland *w, const char *why) { if (w->state != DEAD) { w->state = DEAD; w->why = why; } }

/* --- Requests --- */

static uint32_t create(struct Wayland *w, int kind) {
    uint32_t id = 2;
    while (id < w->count && w->kinds[id] != FREE) id++;
    if (id >= w->cap) {
        uint32_t cap = w->cap ? w->cap * 2 : 64;
        uint8_t *p = realloc(w->kinds, cap);
        if (!p) { dead(w, "out of memory"); return 0; }
        memset(p + w->cap, 0, cap - w->cap);
        w->kinds = p;
        w->cap = cap;
    }
    if (id >= w->count) w->count = id + 1;
    w->kinds[id] = (uint8_t)kind;
    return id;
}
/* Events for an object may still come until the compositor says that its id is free. */
static void gone(struct Wayland *w, uint32_t id) { if (id && id < w->count) w->kinds[id] = w->kinds[id] == SOURCE || w->kinds[id] == KEYBOARD ? GONE_FD : GONE; }
static int kind_of(struct Wayland *w, uint32_t id) { return id < w->count ? w->kinds[id] : FREE; }

/* `shape` has a letter for each argument: u a number or an object, s text, h a descriptor. */
typedef struct { uint32_t u; const char *s; int fd; } Arg;
static void request(struct Wayland *w, uint32_t object, uint32_t opcode, const char *shape, const Arg *a) {
    size_t start = w->out.len;
    uint32_t head[2] = { object, 0 };
    int ok = otb_append(&w->out, head, 8);
    for (int i = 0; shape[i] && ok; i++) {
        if (shape[i] == 'u') ok = otb_append(&w->out, &a[i].u, 4);
        else if (shape[i] == 's') {
            static const uint8_t zero[4];
            uint32_t n = (uint32_t)strlen(a[i].s) + 1;
            ok = otb_append(&w->out, &n, 4) && otb_append(&w->out, a[i].s, n) && otb_append(&w->out, zero, (4 - n % 4) % 4);
        } else {
            int copy = fcntl(a[i].fd, F_DUPFD_CLOEXEC, 3);
            if (copy < 0 || w->fds_out_count == 32) { if (copy >= 0) close(copy); ok = 0; break; }
            w->fds_out[w->fds_out_count].fd = copy;
            w->fds_out[w->fds_out_count++].at = start;
        }
    }
    if (!ok) { dead(w, "cannot send to the Wayland compositor"); return; }
    uint32_t size = (uint32_t)(w->out.len - start) << 16 | opcode;
    memcpy(w->out.p + start + 4, &size, 4);
}
#define SEND(w, object, opcode, shape, ...) request(w, object, opcode, shape, (Arg[]){ __VA_ARGS__ })
#define U(v) { .u = (v) }
#define S(v) { .s = (v) }
#define H(v) { .fd = (v) }
#define NONE_ { 0 }

static void round_trip(struct Wayland *w, int kind) { uint32_t id = create(w, kind); SEND(w, 1, 0, "u", U(id)); }
static uint32_t bind_global(struct Wayland *w, uint32_t global, const char *name, uint32_t version, int kind) {
    uint32_t id = create(w, kind);
    SEND(w, w->registry, 0, "usuu", U(global), S(name), U(version), U(id));
    return id;
}
static void destroy(struct Wayland *w, uint32_t *id, int opcode) {
    if (!*id) return;
    if (opcode >= 0) SEND(w, *id, (uint32_t)opcode, "", NONE_);
    gone(w, *id);
    *id = 0;
}

/* A round trip: once it is back, every selection event from before it has been seen. */
static uint64_t barrier(struct Wayland *w) { round_trip(w, BARRIER); return ++w->asked; }

/* --- Offers, sources and the window for WSL --- */

static Offer *offer_of(struct Wayland *w, uint32_t id) {
    for (Offer *o = w->offers; o; o = o->next) if (o->id == id && id) return o;
    return NULL;
}
static void drop_offer(struct Wayland *w, uint32_t id) {
    for (Offer **at = &w->offers; *at; at = &(*at)->next) {
        Offer *o = *at;
        if (o->id != id) continue;
        *at = o->next;
        SEND(w, id, w->core ? 2 : 1, "", NONE_);
        free(o->mimes.p);
        free(o);
        return;
    }
}
static void select_offer(struct Wayland *w, int primary, uint32_t id) {
    uint32_t old = w->offer[primary];
    w->offer[primary] = id;
    if (old && old != id && old != w->offer[!primary]) drop_offer(w, old);
}

static void drop_source(struct Wayland *w, Source *v) {
    for (Source **at = &w->sources; *at; at = &(*at)->next) if (*at == v) { *at = v->next; break; }
    destroy(w, &v->id, 1);
    otb_release(v->text);
    free(v);
}
static void drop_pipe(struct Wayland *w, Pipe *p) {
    for (Pipe **at = &w->pipes; *at; at = &(*at)->next) if (*at == p) { *at = p->next; break; }
    close(p->fd);
    otb_release(p->text);
    w->pipe_count--;
    free(p);
}

static void hide(struct Wayland *w) {
    destroy(w, &w->buffer, 0);
    destroy(w, &w->pool, 1);
    destroy(w, &w->shell_surface, -1);
    destroy(w, &w->surface, 0);
    w->entered = w->lost = w->seen = 0;
}
static void show(struct Wayland *w) {
#ifdef __linux__
    int fd = memfd_create("opentui-clipboard", MFD_CLOEXEC);
    if (fd < 0) return;
    if (ftruncate(fd, 4)) { close(fd); return; }
    w->surface = create(w, SURFACE);
    SEND(w, w->compositor, 0, "u", U(w->surface));
    w->shell_surface = create(w, SHELL_SURFACE);
    SEND(w, w->shell, 0, "uu", U(w->shell_surface), U(w->surface));
    SEND(w, w->shell_surface, 3, "", NONE_);
    SEND(w, w->shell_surface, 8, "s", S("OpenTUI Clipboard"));
    w->pool = create(w, POOL);
    SEND(w, w->shm, 0, "uhu", U(w->pool), H(fd), U(4));
    w->buffer = create(w, BUFFER);
    SEND(w, w->pool, 0, "uuuuuu", U(w->buffer), U(0), U(1), U(1), U(4), U(0));
    SEND(w, w->surface, 1, "uuu", U(w->buffer), U(0), U(0));
    SEND(w, w->surface, 2, "uuuu", U(0), U(0), U(1), U(1));
    SEND(w, w->surface, 6, "", NONE_);
    close(fd);
#else
    (void)w;
#endif
}

/* --- What the compositor sends --- */

typedef struct { const uint8_t *p; size_t len; int bad; } Reader;
static uint32_t number(Reader *r) {
    uint32_t v = 0;
    if (r->len < 4) { r->bad = 1; return 0; }
    memcpy(&v, r->p, 4);
    r->p += 4;
    r->len -= 4;
    return v;
}
static const char *text(Reader *r) {
    size_t n = number(r), room = (n + 3) / 4 * 4;
    if (r->bad || !n || room > r->len || r->p[n - 1]) { r->bad = 1; return ""; }
    const char *s = (const char *)r->p;
    r->p += room;
    r->len -= room;
    return s;
}
static int descriptor(struct Wayland *w) {
    if (!w->fds_in_count) return -1;
    int fd = w->fds_in[0];
    memmove(w->fds_in, w->fds_in + 1, (size_t)--w->fds_in_count * sizeof fd);
    return fd;
}

static void global(struct Wayland *w, uint32_t name, const char *what, uint32_t version) {
#define IS(t) (!strcmp(what, t))
    if (IS("ext_data_control_manager_v1")) w->ext = name;
    else if (IS("zwlr_data_control_manager_v1")) { w->wlr = name; w->wlr_version = version; }
    else if (IS("wl_data_device_manager")) w->core_manager = name;
    else if (IS("wl_compositor")) w->g_compositor = name;
    else if (IS("wl_shm")) w->g_shm = name;
    else if (IS("wl_shell")) w->g_shell = name;
    else if (IS("wl_seat")) {
        if (w->seat_count == MAX_SEATS) { w->too_many_seats = 1; return; }
        Seat *s = &w->seats[w->seat_count++];
        *s = (Seat){ .global = name };
        s->id = bind_global(w, name, "wl_seat", version < 2 ? version : 2, SEAT);
    }
}

static void global_gone(struct Wayland *w, uint32_t name) {
    if (w->ext == name) w->ext = 0;
    if (w->wlr == name) w->wlr = 0;
    if (w->bound_manager == name) dead(w, "the Wayland compositor took its clipboard away");
    for (uint32_t i = 0; i < w->seat_count; i++) {
        if (w->seats[i].global != name) continue;
        if (w->seat == w->seats[i].id) dead(w, "the Wayland seat is gone");
        gone(w, w->seats[i].id);
        w->seats[i] = w->seats[--w->seat_count];
        return;
    }
}

static void device_event(struct Wayland *w, uint32_t opcode, Reader *r) {
    if (opcode == 0) {
        Offer *o = calloc(1, sizeof *o);
        if (!o) { dead(w, "out of memory"); return; }
        o->id = number(r);
        o->next = w->offers;
        w->offers = o;
    } else if (w->core) {
        if (opcode == 1) { for (int i = 0; i < 4; i++) number(r); uint32_t id = number(r); if (id) drop_offer(w, id); }
        else if (opcode == 5) {
            uint32_t id = number(r);
            if (w->surface) { select_offer(w, 0, id); w->seen = 1; }
            else if (id) drop_offer(w, id);
        }
    } else if (opcode == 1) select_offer(w, 0, number(r));
    else if (opcode == 2) dead(w, "the Wayland compositor took its clipboard away");
    else if (opcode == 3) { w->primary_known = 1; select_offer(w, 1, number(r)); }
}

static void send_text(Service *s, struct Wayland *w, uint32_t id, const char *mime, int fd) {
    Source *v = w->sources;
    while (v && v->id != id) v = v->next;
    Pipe *p = v && fd >= 0 && otb_same_type(mime, "text/plain") && w->pipe_count < s->max_transfers ? malloc(sizeof *p) : NULL;
    if (!p || !otb_nonblocking(fd)) { free(p); if (fd >= 0) close(fd); return; }
    *p = (Pipe){ .next = w->pipes, .fd = fd, .text = otb_keep(v->text), .last = otb_now() };
    w->pipes = p;
    w->pipe_count++;
}

static void event(Service *s, struct Wayland *w, uint32_t id, uint32_t opcode, Reader *r) {
    if (id == 1) {
        if (opcode == 0) { dead(w, "the Wayland compositor refused a request"); return; }
        uint32_t freed = number(r);
        if (freed < w->count) w->kinds[freed] = FREE;
        return;
    }
    if (id >= 0xff000000) {
        Offer *o = offer_of(w, id);
        if (!o || opcode) return;
        const char *mime = text(r);
        size_t n = strlen(mime) + 1;
        if (!r->bad && n > 1 && n <= MAX_MIME + 1 && o->mimes.len < 65536) otb_append(&o->mimes, mime, n);
        return;
    }
    switch (kind_of(w, id)) {
    case REGISTRY:
        if (opcode == 0) { uint32_t name = number(r); const char *what = text(r); uint32_t version = number(r); if (!r->bad) global(w, name, what, version); }
        else global_gone(w, number(r));
        break;
    case SETUP_SYNC: w->synced = 1; gone(w, id); break;
    case BARRIER: w->reached++; gone(w, id); break;
    case SEAT:
        for (uint32_t i = 0; i < w->seat_count; i++) {
            Seat *seat = &w->seats[i];
            if (seat->id != id) continue;
            if (opcode == 0) {
                uint32_t had = seat->capabilities;
                seat->capabilities = number(r);
                if (w->core && w->seat == id && had & 2 && !(seat->capabilities & 2)) dead(w, "the Wayland seat lost its keyboard");
            } else snprintf(seat->name, sizeof seat->name, "%s", text(r));
        }
        break;
    case DEVICE_: device_event(w, opcode, r); break;
    case SOURCE:
        if (opcode == 0) { const char *mime = text(r); send_text(s, w, id, mime, descriptor(w)); }
        else for (Source *v = w->sources; v; v = v->next) if (v->id == id) { drop_source(w, v); break; }
        break;
    case KEYBOARD:
        if (opcode == 0) { int fd = descriptor(w); if (fd >= 0) close(fd); }
        else if (opcode == 1) { number(r); if (w->surface && number(r) == w->surface) w->entered = 1; }
        else if (opcode == 2) {
            number(r);
            if (w->surface && number(r) == w->surface) { w->entered = w->seen = 0; w->lost = 1; select_offer(w, 0, 0); }
        }
        break;
    case SHELL_SURFACE: if (opcode == 0) { uint32_t serial = number(r); SEND(w, id, 0, "u", U(serial)); } break;
    case GONE_FD: if (opcode == 0) { int fd = descriptor(w); if (fd >= 0) close(fd); } break;
    default: break;
    }
}

static void messages(Service *s, struct Wayland *w) {
    size_t at = 0;
    while (w->state != DEAD && w->in.len - at >= 8) {
        uint32_t h[2];
        memcpy(h, w->in.p + at, 8);
        size_t size = h[1] >> 16;
        if (size < 8 || size % 4) { dead(w, "the Wayland compositor sent nonsense"); break; }
        if (w->in.len - at < size) break;
        Reader r = { w->in.p + at + 8, size - 8, 0 };
        event(s, w, h[0], h[1] & 0xffff, &r);
        if (r.bad) dead(w, "the Wayland compositor sent nonsense");
        at += size;
    }
    otb_drop(&w->in, at);
}

/* --- The connection --- */

static int dial(const char *dir, const char *name) {
    struct sockaddr_un to = { .sun_family = AF_UNIX };
    int n = dir ? snprintf(to.sun_path, sizeof to.sun_path, "%s/%s", dir, name) : snprintf(to.sun_path, sizeof to.sun_path, "%s", name);
    if (n < 0 || (size_t)n >= sizeof to.sun_path) return -1;
    int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    if (fd < 0) return -1;
    otb_nonblocking(fd);
    if (!connect(fd, (struct sockaddr *)&to, sizeof to)) return fd;
    int full = errno == EAGAIN;
    close(fd);
    return full ? -2 : -1;
}

static void open_display(Service *s) {
    struct Wayland *w = s->wayland;
    const char *socket = otb_env(s, "WAYLAND_SOCKET"), *name = otb_env(s, "WAYLAND_DISPLAY"), *dir = otb_env(s, "XDG_RUNTIME_DIR");
    int fd = -1;
    if (socket) {
        /* A socket from the parent process is good for one connection. */
        static _Atomic int used;
        if (!atomic_exchange(&used, 1)) fd = atoi(socket);
        if (fd < 0 || !otb_nonblocking(fd)) fd = -1;
        w->inherited = fd >= 0;
    }
    if (fd < 0 && name && name[0] == '/') fd = dial(NULL, name);
    else if (fd < 0 && name && dir && dir[0] == '/') fd = dial(dir, name);
    if (fd == -1 && name && s->is_wsl) fd = dial("/mnt/wslg/runtime-dir", name);
    if (fd == -2) { s->retry = 1; return; }
    if (fd < 0) { w->unsupported = 1; dead(w, "cannot connect to the Wayland compositor"); return; }
    w->fd = fd;
    w->state = GLOBALS;
    w->registry = create(w, REGISTRY);
    SEND(w, 1, 1, "u", U(w->registry));
    round_trip(w, SETUP_SYNC);
}

static void io(struct Wayland *w) {
    while (w->out.len && w->state != DEAD && w->fd >= 0) {
        /* Descriptors go with the first byte of their request, one at a time. */
        size_t n = w->out.len;
        int with = w->fds_out_count && w->fds_out[0].at == 0;
        if (w->fds_out_count > with && w->fds_out[with].at < n) n = w->fds_out[with].at;
        struct iovec v = { w->out.p, n };
        union { struct cmsghdr h; char b[CMSG_SPACE(sizeof(int))]; } c;
        memset(&c, 0, sizeof c);
        struct msghdr m = { .msg_iov = &v, .msg_iovlen = 1 };
        if (with) {
            m.msg_control = c.b;
            m.msg_controllen = sizeof c.b;
            struct cmsghdr *h = CMSG_FIRSTHDR(&m);
            h->cmsg_level = SOL_SOCKET;
            h->cmsg_type = SCM_RIGHTS;
            h->cmsg_len = CMSG_LEN(sizeof(int));
            memcpy(CMSG_DATA(h), &w->fds_out[0].fd, sizeof(int));
        }
        ssize_t sent = sendmsg(w->fd, &m, MSG_DONTWAIT
#ifdef MSG_NOSIGNAL
            | MSG_NOSIGNAL
#endif
        );
        if (sent < 0 && errno == EINTR) continue;
        if (sent < 0 && errno == EAGAIN) return;
        /* What the compositor said before it hung up may explain it, so reading goes first. */
        if (sent <= 0) { w->out.len = 0; return; }
        if (with) { close(w->fds_out[0].fd); memmove(w->fds_out, w->fds_out + 1, (size_t)--w->fds_out_count * sizeof w->fds_out[0]); }
        for (int i = 0; i < w->fds_out_count; i++) w->fds_out[i].at -= (size_t)sent;
        otb_drop(&w->out, (size_t)sent);
    }
}

static void receive(struct Wayland *w, int *more) {
    union { struct cmsghdr h; char b[CMSG_SPACE(28 * sizeof(int))]; } c;
    *more = 0;
    if (!otb_reserve(&w->in, 16384)) { dead(w, "out of memory"); return; }
    struct iovec v = { w->in.p + w->in.len, w->in.cap - w->in.len };
    struct msghdr m = { .msg_iov = &v, .msg_iovlen = 1, .msg_control = c.b, .msg_controllen = sizeof c.b };
    ssize_t n = recvmsg(w->fd, &m, MSG_DONTWAIT
#ifdef MSG_CMSG_CLOEXEC
        | MSG_CMSG_CLOEXEC
#endif
    );
    if (n < 0 && errno == EINTR) { *more = 1; return; }
    if (n < 0 && errno == EAGAIN) return;
    if (n <= 0) { dead(w, "the Wayland compositor closed the connection"); return; }
    for (struct cmsghdr *h = CMSG_FIRSTHDR(&m); h; h = CMSG_NXTHDR(&m, h)) {
        if (h->cmsg_level != SOL_SOCKET || h->cmsg_type != SCM_RIGHTS) continue;
        for (size_t i = 0; i < (h->cmsg_len - CMSG_LEN(0)) / sizeof(int); i++) {
            int fd;
            memcpy(&fd, CMSG_DATA(h) + i * sizeof fd, sizeof fd);
            if (w->fds_in_count == 32) { close(fd); dead(w, "the Wayland compositor sent too many descriptors"); }
            else w->fds_in[w->fds_in_count++] = fd;
        }
    }
    w->in.len += (size_t)n;
    *more = 1;
}

static Seat *pick_seat(Service *s, struct Wayland *w) {
    const char *wish = s->seat[0] ? s->seat : otb_env(s, "XDG_SEAT");
    for (uint32_t i = 0; wish && i < w->seat_count; i++) if (!strcmp(w->seats[i].name, wish)) return &w->seats[i];
    return s->seat[0] || w->too_many_seats || w->seat_count != 1 ? NULL : &w->seats[0];
}

static int core_works(Service *s, struct Wayland *w) { return s->is_wsl && w->core_manager && w->g_compositor && w->g_shm && w->g_shell; }

static void set_up(Service *s, struct Wayland *w) {
    w->synced = 0;
    if (w->state == GLOBALS) {
        if (!w->ext && !w->wlr && !core_works(s, w)) { w->unsupported = 1; dead(w, "this Wayland compositor has no data-control protocol"); return; }
        w->state = SEATS;
    } else if (w->state == SEATS) {
        Seat *seat = pick_seat(s, w);
        if (!seat) { w->unsupported = 1; dead(w, s->seat[0] ? "no Wayland seat of that name" : "cannot tell which Wayland seat to use"); return; }
        w->seat = seat->id;
        w->core = !w->ext && !w->wlr;
        w->bound_manager = w->ext ? w->ext : w->wlr ? w->wlr : w->core_manager;
        if (w->core) {
            if (!(seat->capabilities & 2)) { w->unsupported = 1; dead(w, "the Wayland seat has no keyboard"); return; }
            w->compositor = bind_global(w, w->g_compositor, "wl_compositor", 2, COMPOSITOR);
            w->shm = bind_global(w, w->g_shm, "wl_shm", 1, SHM);
            w->shell = bind_global(w, w->g_shell, "wl_shell", 1, SHELL);
        }
        w->manager = bind_global(w, w->bound_manager, w->ext ? "ext_data_control_manager_v1" : w->wlr ? "zwlr_data_control_manager_v1" : "wl_data_device_manager",
            w->ext || w->core || w->wlr_version < 2 ? 1 : 2, MANAGER);
        w->device = create(w, DEVICE_);
        SEND(w, w->manager, 1, "uu", U(w->device), U(seat->id));
        if (w->core) { w->keyboard = create(w, KEYBOARD); SEND(w, seat->id, 1, "u", U(w->keyboard)); }
        w->state = DEVICE;
    } else { w->state = READY; return; }
    round_trip(w, SETUP_SYNC);
}

static void feed_pipes(struct Wayland *w) {
    uint64_t now = otb_now();
    for (Pipe *p = w->pipes, *next; p; p = next) {
        next = p->next;
        while (1) {
            size_t n = p->text->len - p->off;
            ssize_t m = n ? write(p->fd, p->text->data + p->off, n > 65536 ? 65536 : n) : 0;
            if (m < 0 && errno == EINTR) continue;
            if (m > 0) { p->off += (size_t)m; p->last = now; continue; }
            if (!(m < 0 && errno == EAGAIN && now < p->last + IDLE_NS)) drop_pipe(w, p);
            break;
        }
    }
}

void wayland_step(Service *s) {
    struct Wayland *w = s->wayland;
    if (!w) return;
    feed_pipes(w);
    if (w->state == CONNECTING) open_display(s);
    if (w->state == CONNECTING || w->state == DEAD) return;
    int more = 1;
    while (more && w->state != DEAD) {
        io(w);
        receive(w, &more);
        messages(s, w);
        while (w->synced && w->state != DEAD && w->state != READY) set_up(s, w);
    }
    io(w);
    feed_pipes(w);
}

static void shut(Service *s) {
    struct Wayland *w = s->wayland;
    if (!w) return;
    if (w->fd >= 0) close(w->fd);
    for (int i = 0; i < w->fds_in_count; i++) close(w->fds_in[i]);
    for (int i = 0; i < w->fds_out_count; i++) close(w->fds_out[i].fd);
    while (w->offers) { Offer *o = w->offers; w->offers = o->next; free(o->mimes.p); free(o); }
    while (w->sources) { Source *v = w->sources; w->sources = v->next; otb_release(v->text); free(v); }
    while (w->pipes) drop_pipe(w, w->pipes);
    free(w->in.p);
    free(w->out.p);
    free(w->kinds);
    free(w);
    s->wayland = NULL;
}
void wayland_close(Service *s) { shut(s); }

/* A quiet connection would still be told of every copy anywhere, so it is closed until it is needed. */
void wayland_idle(Service *s) {
    struct Wayland *w = s->wayland;
    if (w && (w->state == DEAD || (!w->inherited && !w->sources && !w->pipes && !w->out.len && w->reached == w->asked))) shut(s);
}

/* --- Operations --- */

static void unfocus(struct Wayland *w, Op *op) { if (op->focus && !--w->focus_users && w->state != DEAD) { hide(w); select_offer(w, 0, 0); } op->focus = 0; }

void wayland_leave(Op *op) {
    struct Wayland *w = op->service->wayland;
    if (op->fd >= 0) close(op->fd);
    op->fd = -1;
    op->phase = IDLE;
    op->barrier = 0;
    if (w) { unfocus(w, op); io(w); }
}

static void again(struct Wayland *w, Op *op) { op->phase = IDLE; op->barrier = 0; op->want = 0; op->data.len = 0; (void)w; }

/* Finds the best wanted type that the offer has from `op->want` on. A BMP stands in for a PNG. */
static const char *match(Op *op, const Offer *o) {
    for (; op->want < op->mime_count; op->want++, op->try_target = 0) {
        const char *want = op->mimes[op->want];
        for (int bmp = 0; bmp < 1 + otb_same_type(want, "image/png"); bmp++) {
            if (bmp < (int)op->try_target) continue;
            for (size_t i = 0; i < o->mimes.len; i += strlen((char *)o->mimes.p + i) + 1) {
                const char *has = (char *)o->mimes.p + i;
                if (!otb_same_type(has, bmp ? "image/bmp" : want)) continue;
                op->bmp = bmp;
                return has;
            }
        }
        /* X11 programs behind Xwayland may offer text under its X11 name alone. */
        for (size_t i = 0; otb_same_type(want, "text/plain") && i < o->mimes.len; i += strlen((char *)o->mimes.p + i) + 1)
            if (!strcmp((char *)o->mimes.p + i, "UTF8_STRING")) { op->bmp = 0; return (char *)o->mimes.p + i; }
    }
    return NULL;
}

static void drive_read(struct Wayland *w, Op *op) {
    int failed;
    if (op->phase == RECEIVING) {
        size_t limit = op->bmp ? op->max_conversion : op->max_bytes;
        while (1) {
            uint8_t b[65536];
            ssize_t n = read(op->fd, b, sizeof b);
            if (n < 0 && errno == EINTR) continue;
            if (n < 0 && errno == EAGAIN) return;
            if (n > 0) {
                if ((size_t)n > limit - op->data.len) { wayland_leave(op); otb_finish(op, TOO_LARGE, NULL); return; }
                if (!otb_append(&op->data, b, (size_t)n)) { wayland_leave(op); otb_finish(op, FAILED, "out of memory"); return; }
                continue;
            }
            close(op->fd);
            op->fd = -1;
            if (n < 0) { op->any_failed = 1; op->data.len = 0; op->want++; op->phase = IDLE; break; }
            int text = otb_same_type(op->mimes[op->want], "text/plain");
            if (!op->data.len && !text) {
                /* A picture of no bytes means that its owner went away meanwhile. Look at what is there now. */
                if (op->retries++ < RETRIES) again(w, op); else { op->want++; op->phase = IDLE; }
                break;
            }
            if (op->bmp) {
                Buf png = { 0 };
                int status = otb_to_png(op, op->data.p, op->data.len, 1, &png);
                free(op->data.p);
                op->data = png;
                if (status == FAILED || status == EMPTY) { op->any_failed |= status == FAILED; op->data.len = 0; op->want++; op->phase = IDLE; break; }
                op->mime = op->want;
                wayland_leave(op);
                otb_finish(op, status, NULL);
                return;
            }
            op->mime = op->want;
            wayland_leave(op);
            otb_finish(op, READ, NULL);
            return;
        }
    }
    if (op->primary && !w->primary_known) { wayland_leave(op); otb_next(op, "this Wayland compositor has no primary selection"); return; }
    if (w->core) {
        if (!op->focus) { op->focus = 1; if (!w->focus_users++) { w->restarts = 0; select_offer(w, 0, 0); show(w); } }
        if (w->lost && w->restarts < RETRIES) { w->restarts++; hide(w); show(w); }
        if (!w->surface || w->lost) { wayland_leave(op); otb_finish(op, FAILED, "the clipboard window lost the focus"); return; }
        if (!w->entered || !w->seen) return;
    }
    if (!op->barrier) op->barrier = barrier(w);
    if (w->reached < op->barrier) return;
    Offer *o = offer_of(w, w->offer[op->primary]);
    const char *mime = o ? match(op, o) : NULL;
    if (!mime) { failed = op->any_failed; wayland_leave(op); otb_finish(op, failed ? FAILED : EMPTY, failed ? "cannot read what the Wayland clipboard's owner sent" : NULL); return; }
    int p[2];
    if (pipe(p)) { wayland_leave(op); otb_finish(op, FAILED, "cannot make a pipe"); return; }
    fcntl(p[1], F_SETFD, FD_CLOEXEC);
    otb_nonblocking(p[0]);
    /* The other program's end stays one that waits. */
    SEND(w, o->id, w->core ? 1 : 0, "sh", S(mime), H(p[1]));
    close(p[1]);
    op->fd = p[0];
    op->phase = RECEIVING;
}

static void drive_mutation(struct Wayland *w, Op *op) {
    if (w->core) { otb_next(op, "this Wayland compositor has no data-control protocol, which writing needs"); return; }
    if (op->primary && !w->primary_known) { otb_next(op, "this Wayland compositor has no primary selection"); return; }
    uint32_t id = 0;
    if (op->kind == K_WRITE) {
        Source *v = calloc(1, sizeof *v);
        if (!v) { otb_finish(op, FAILED, "out of memory"); return; }
        v->id = id = create(w, SOURCE);
        v->text = otb_keep(op->text);
        v->primary = op->primary;
        v->next = w->sources;
        w->sources = v;
        SEND(w, w->manager, 0, "u", U(id));
        static const char *const names[] = { "text/plain;charset=utf-8", "text/plain", "UTF8_STRING", "STRING", "TEXT" };
        for (int i = 0; i < 5; i++) SEND(w, id, 0, "s", S(names[i]));
    }
    SEND(w, w->device, op->primary ? 2 : 0, "u", U(id));
    /* A source of ours that this replaces is dropped when the compositor says so. The round trip
       keeps the connection open until the request has been seen. */
    barrier(w);
    if (w->state != DEAD) otb_finish(op, op->kind == K_WRITE ? WRITTEN : CLEARED, NULL);
}

void wayland_drive(Op *op) {
    Service *s = op->service;
    int others = 0, here = 0, how = op->how;
    for (Op *o = s->active; o; o = o->next) others |= o != op && o->how == how && o->started;
    if (!op->started && !others && s->wayland && s->wayland->state == DEAD) shut(s);
    op->started = 1;
    if (!s->wayland) {
        s->wayland = calloc(1, sizeof *s->wayland);
        if (!s->wayland) { otb_finish(op, FAILED, "out of memory"); return; }
        s->wayland->fd = -1;
        wayland_step(s);
    }
    struct Wayland *w = s->wayland;
    if (w->state == READY) {
        if (op->kind == K_READ) drive_read(w, op); else drive_mutation(w, op);
        io(w);
    }
    if (w->state != DEAD) return;
    for (Op *o = s->active; o; o = o->next) here |= o == op && o->how == how;
    if (here) {
        const char *why = w->why;
        int unsupported = w->unsupported;
        wayland_leave(op);
        if (unsupported) otb_next(op, why); else otb_finish(op, FAILED, why);
    }
    if (here && !others) shut(s);
}

int wayland_fd(Service *s, short *events) {
    struct Wayland *w = s->wayland;
    if (!w || w->fd < 0 || w->state == DEAD) return -1;
    *events = (short)(w->out.len ? 5 : 1);
    return w->fd;
}
int wayland_transfers(Service *s, int *fds, int max) {
    int n = 0;
    for (Pipe *p = s->wayland ? s->wayland->pipes : NULL; p && n < max; p = p->next) fds[n++] = p->fd;
    return n;
}
int wayland_owns(Service *s) { return s->wayland && (s->wayland->sources || s->wayland->pipes); }
#endif
