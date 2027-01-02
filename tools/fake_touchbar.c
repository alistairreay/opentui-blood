// A stand-in for the kernel's appletbdrm, loaded with LD_PRELOAD by touchbar_test.sh.
// It reads every request through the kernel's own headers, so a wrong size, number or field
// shows. FAKE picks what goes wrong; the last picture goes to FAKE_OUT as the strip is seen.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <drm/drm.h>
#include <drm/drm_fourcc.h>
#include <errno.h>
#include <fcntl.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>

enum { LENGTH = 2008, HEIGHT = 60, PITCH = HEIGHT * 4 + 16, SIZE = 1 << 20, CRTC = 31, CONNECTOR = 41, OLD_FB = 77 };

static int node = -1, dumbs, fbs, flips, early, blanked;
static uint32_t shown, size_of_fb[8];
static double done_at;
static int mode_is(const char *name) { const char *f = getenv("FAKE"); return f && !strcmp(f, name); }
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
static int fail(int code) { errno = code; return -1; }

#define CHECK(x) do { if (!(x)) { fprintf(stderr, "FAKE: wrong request: %s\n", #x); _exit(99); } } while (0)

static struct drm_mode_modeinfo strip_mode(void) {
    struct drm_mode_modeinfo m = { .clock = 8000, .hdisplay = HEIGHT, .hsync_start = HEIGHT, .hsync_end = HEIGHT, .htotal = HEIGHT,
        .vdisplay = LENGTH, .vsync_start = LENGTH, .vsync_end = LENGTH, .vtotal = LENGTH, .vrefresh = 60, .type = 0x48 };
    strcpy(m.name, "60x2008");
    return m;
}

int open(const char *path, int flags, ...) {
    va_list ap; va_start(ap, flags); int mode = va_arg(ap, int); va_end(ap);
    if (strstr(path, "/dev/dri/")) {
        CHECK(strstr(path, "/dev/dri/card7"));  // never any other display
        CHECK((flags & O_ACCMODE) == O_RDWR && flags & O_NONBLOCK && flags & O_CLOEXEC);
        if (mode_is("denied")) return fail(EACCES);
        node = memfd_create("card", MFD_CLOEXEC);
        CHECK(!ftruncate(node, 4 * SIZE));
        return node;
    }
    static int (*real)(const char *, int, ...);
    if (!real) real = dlsym(RTLD_NEXT, "open");
    return real(path, flags, mode);
}

int ioctl(int fd, unsigned long request, ...) {
    va_list ap; va_start(ap, request); void *arg = va_arg(ap, void *); va_end(ap);
    static int (*real)(int, unsigned long, void *);
    if (!real) real = dlsym(RTLD_NEXT, "ioctl");
    if (fd != node || fd < 0) return real(fd, request, arg);
    switch (request) {
    case DRM_IOCTL_SET_MASTER: return mode_is("busy") ? fail(EACCES) : 0;
    case DRM_IOCTL_MODE_GETRESOURCES: {
        struct drm_mode_card_res *r = arg;
        CHECK(r->count_crtcs >= 1 && r->count_connectors >= 1 && !r->count_fbs && !r->count_encoders);
        *(uint32_t *)(uintptr_t)r->crtc_id_ptr = CRTC;
        *(uint32_t *)(uintptr_t)r->connector_id_ptr = CONNECTOR;
        r->count_crtcs = r->count_connectors = r->count_encoders = 1;
        return 0; }
    case DRM_IOCTL_MODE_GETCONNECTOR: {
        struct drm_mode_get_connector *c = arg;
        CHECK(c->connector_id == CONNECTOR && !c->count_props && !c->count_encoders);
        if (c->count_modes) *(struct drm_mode_modeinfo *)(uintptr_t)c->modes_ptr = strip_mode();
        c->count_modes = 1; c->count_props = 5; c->count_encoders = 1; c->connection = 1;
        return 0; }
    case DRM_IOCTL_MODE_GETCRTC: {
        struct drm_mode_crtc *c = arg;
        CHECK(c->crtc_id == CRTC);
        if (mode_is("previous")) { c->fb_id = OLD_FB; c->mode_valid = 1; c->mode = strip_mode(); }
        return 0; }
    case DRM_IOCTL_MODE_SETCRTC: {
        struct drm_mode_crtc *c = arg;
        struct drm_mode_modeinfo m = strip_mode();
        CHECK(c->crtc_id == CRTC && c->count_connectors == 1 && c->mode_valid && !c->x && !c->y);
        CHECK(*(uint32_t *)(uintptr_t)c->set_connectors_ptr == CONNECTOR && !memcmp(&c->mode, &m, sizeof m));
        CHECK(c->fb_id == OLD_FB || (c->fb_id > 0 && c->fb_id < 8 && size_of_fb[c->fb_id]));
        shown = c->fb_id;
        return 0; }
    case DRM_IOCTL_MODE_CREATE_DUMB: {
        struct drm_mode_create_dumb *d = arg;
        CHECK(d->width == HEIGHT && d->height == LENGTH && d->bpp == 32 && !d->flags);
        d->handle = ++dumbs; d->pitch = PITCH; d->size = PITCH * LENGTH;
        return 0; }
    case DRM_IOCTL_MODE_MAP_DUMB: {
        struct drm_mode_map_dumb *d = arg;
        CHECK(d->handle >= 1 && d->handle <= 2);
        d->offset = d->handle * (uint64_t)SIZE;
        return 0; }
    case DRM_IOCTL_MODE_ADDFB: {
        struct drm_mode_fb_cmd *f = arg;
        CHECK(f->width == HEIGHT && f->height == LENGTH && f->pitch == PITCH && f->bpp == 32 && f->depth == 24);
        f->fb_id = ++fbs + 2; size_of_fb[f->fb_id] = f->handle;
        return 0; }
    case DRM_IOCTL_MODE_PAGE_FLIP: {
        struct drm_mode_crtc_page_flip *p = arg;
        CHECK(p->crtc_id == CRTC && p->fb_id < 8 && size_of_fb[p->fb_id] && p->flags == DRM_MODE_PAGE_FLIP_EVENT && !p->reserved);
        CHECK(p->fb_id != shown);
        if (mode_is("unplugged") && flips == 30) return fail(ENODEV);
        if (done_at) { early++; return fail(EBUSY); }
        if (flips == 5 && !blanked++) return fail(EBUSY);
        flips++; shown = p->fb_id; done_at = now() + (mode_is("slow") ? 0.1 : 0.012);
        return 0; }
    case DRM_IOCTL_MODE_RMFB: {
        uint32_t id = *(uint32_t *)arg;
        CHECK(id < 8 && size_of_fb[id]);
        if (id == shown) shown = 0;
        size_of_fb[id] = 0; fbs--;
        return 0; }
    case DRM_IOCTL_MODE_DESTROY_DUMB: dumbs--; return 0;
    }
    fprintf(stderr, "FAKE: unknown request %#lx\n", request);
    _exit(99);
}

static void keep_picture(void) {
    const char *out = getenv("FAKE_OUT");
    if (!out || !*out || flips < 1) return;
    uint8_t *m = mmap(0, 4 * SIZE, PROT_READ, MAP_SHARED, node, 0);
    uint8_t *fb = m + size_of_fb[shown] * (size_t)SIZE;
    FILE *f = fopen(out, "w");
    fprintf(f, "P6\n%d %d\n255\n", LENGTH, HEIGHT);
    // tiny-dfr turns its picture by 90 degrees and moves it right by the height.
    for (int y = 0; y < HEIGHT; y++) for (int x = 0; x < LENGTH; x++) {
        uint32_t p = *(uint32_t *)(fb + x * PITCH + (HEIGHT - 1 - y) * 4);
        fputc(p >> 16, f); fputc(p >> 8, f); fputc(p, f);
    }
    fclose(f);
    munmap(m, 4 * SIZE);
}

ssize_t read(int fd, void *buffer, size_t size) {
    static ssize_t (*real)(int, void *, size_t);
    if (!real) real = dlsym(RTLD_NEXT, "read");
    if (fd != node || fd < 0) return real(fd, buffer, size);
    if (!done_at || now() < done_at) return fail(EAGAIN);
    struct drm_event_vblank e = { .base = { DRM_EVENT_FLIP_COMPLETE, sizeof e }, .crtc_id = CRTC };
    CHECK(size >= sizeof e);
    memcpy(buffer, &e, sizeof e);
    done_at = 0;
    if (flips % 30 == 0) keep_picture();
    return sizeof e;
}

int close(int fd) {
    static int (*real)(int);
    if (!real) real = dlsym(RTLD_NEXT, "close");
    if (fd == node && fd >= 0) {
        fprintf(stderr, "FAKE: closed, flips %s, early %d, shown %u, left %d+%d\n", flips > 2 ? "many" : flips ? "few" : "none", early, shown, fbs, dumbs);
        node = -1;
    }
    return real(fd);
}
