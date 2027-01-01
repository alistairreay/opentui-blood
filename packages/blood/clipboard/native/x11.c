/* The X11 selection protocol, spoken over the socket itself, so no X library is needed. */
#ifndef _WIN32
#include "clipboard.h"
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

enum { PRIMARY = 1, ATOM = 4, INTEGER = 19, STRING = 31 };
enum { A_CLIPBOARD, A_TARGETS, A_UTF8, A_TEXT, A_PLAIN, A_PLAIN_UTF8, A_PROPERTY, A_INCR, A_PLAIN_UTF8_UPPER, A_TIMESTAMP, A_BMP, A_COUNT };
static const char *const NAMES[A_COUNT] = {
    "CLIPBOARD", "TARGETS", "UTF8_STRING", "TEXT", "text/plain", "text/plain;charset=utf-8", "OPENTUI_CLIPBOARD", "INCR",
    "text/plain;charset=UTF-8", "TIMESTAMP", "image/bmp",
};
enum { CONNECTING, SETUP, ATOMS, READY, DEAD };
/* What a reply on its way is for. */
enum { R_ATOM, R_MIME, R_PROPERTY, R_OWNER, R_SERVED };
/* `Op.phase` of a read. */
enum { IDLE, MIME_ATOM, ASKED, PROPERTY, INCREMENTAL, REFUSED, BAD, DONE, LIMIT, MEMORY };

typedef struct Wait { struct Wait *next; uint64_t sequence; int what; uint32_t index; Op *op; struct Served *served; } Wait;

/* A paste. Large text goes in pieces, one each time the other program deletes the property. */
typedef struct Served {
    struct Served *next;
    Text *text;
    const uint8_t *bytes;
    size_t len, off;
    uint32_t requestor, property, type;
    uint64_t sequence, last;
    /* The request to answer once the property is known to be set. */
    uint32_t time, selection, target;
    int notify, failed, waiting, deleted, ended, incremental;
} Served;

typedef struct { Text *text; uint32_t stamp; } Owned;

struct X11 {
    int fd, state, tries;
    const char *why;
    Buf in, out;
    uint64_t sequence, seen;
    Wait *waits, **end;
    uint32_t atoms[A_COUNT], root, window, id_base, id_mask, ids;
    size_t max_request;
    int screen;
    /* The write or clear under way, and how many timestamps of given-up ones are still to come. */
    Op *mutation;
    int stage, stale;
    uint32_t stamp;
    Owned owned[2];
    Served *served;
    uint32_t serving;
};

typedef struct { int family, number, screen; char path[108]; } Display;

static void dead(struct X11 *x, const char *why) { if (x->state != DEAD) { x->state = DEAD; x->why = why; } }

/* --- Requests --- */

static uint64_t request(struct X11 *x, uint8_t code, uint8_t detail, const void *body, size_t n, const void *tail, size_t m) {
    static const uint8_t zero[4];
    size_t pad = (4 - (n + m) % 4) % 4;
    uint16_t words = (uint16_t)((4 + n + m + pad) / 4);
    uint8_t head[4] = { code, detail };
    memcpy(head + 2, &words, 2);
    if (!otb_append(&x->out, head, 4) || !otb_append(&x->out, body, n) || !otb_append(&x->out, tail, m) || !otb_append(&x->out, zero, pad)) dead(x, "out of memory");
    return ++x->sequence;
}
#define WORDS(...) (uint32_t[]){ __VA_ARGS__ }, sizeof((uint32_t[]){ __VA_ARGS__ })

static void await(struct X11 *x, uint64_t sequence, int what, uint32_t index, Op *op, Served *served) {
    Wait *w = malloc(sizeof *w);
    if (!w) { dead(x, "out of memory"); return; }
    *w = (Wait){ .sequence = sequence, .what = what, .index = index, .op = op, .served = served };
    *x->end = w;
    x->end = &w->next;
}

static void intern(struct X11 *x, const char *name, int what, uint32_t index, Op *op) {
    uint16_t body[2] = { (uint16_t)strlen(name), 0 };
    await(x, request(x, 16, what == R_MIME, body, 4, name, strlen(name)), what, index, op, NULL);
}
static uint32_t new_id(struct X11 *x) { return x->id_base | (++x->ids & x->id_mask); }
static uint32_t new_window(struct X11 *x) {
    uint32_t id = new_id(x);
    /* An input-only window that tells of changed properties. */
    request(x, 1, 0, WORDS(id, x->root, 0, 1 | 1u << 16, 2u << 16, 0, 1u << 11, 1u << 22), NULL, 0);
    return id;
}
static uint64_t change_property(struct X11 *x, int append, uint32_t window, uint32_t property, uint32_t type, uint32_t format, const void *p, uint32_t count) {
    uint32_t body[5] = { window, property, type, 0, count };
    ((uint8_t *)&body[3])[0] = (uint8_t)format;
    return request(x, 18, append ? 2 : 0, body, sizeof body, p, (size_t)count * format / 8);
}
static void get_property(struct X11 *x, Op *op, int delete) {
    size_t most = (op->bmp ? op->max_conversion : op->max_bytes) / 4 + 2;
    uint32_t words = most > UINT32_MAX / 4 ? UINT32_MAX / 4 : (uint32_t)most;
    await(x, request(x, 20, (uint8_t)delete, WORDS(op->window, x->atoms[A_PROPERTY], 0, 0, words), NULL, 0), R_PROPERTY, 0, op, NULL);
    op->phase = PROPERTY;
}
static uint32_t selection_of(struct X11 *x, int primary) { return primary ? PRIMARY : x->atoms[A_CLIPBOARD]; }

/* --- Serving pastes --- */

static void notify(struct X11 *x, const Served *v, uint32_t property) {
    uint32_t body[10] = { v->requestor, 0, 0, v->time, v->requestor, v->selection, v->target, property };
    ((uint8_t *)&body[2])[0] = 31;
    request(x, 25, 0, body, 8 + 32, NULL, 0);
}

static void served_end(struct X11 *x, Served *v) {
    int others = 0;
    for (Served **at = &x->served; *at;) {
        if (*at == v) { *at = v->next; continue; }
        others |= (*at)->requestor == v->requestor && (*at)->incremental;
        at = &(*at)->next;
    }
    for (Wait *w = x->waits; w; w = w->next) if (w->served == v) w->served = NULL;
    /* Our own windows keep their events. */
    if (v->incremental && !others && (v->requestor & ~x->id_mask) != x->id_base) request(x, 2, 0, WORDS(v->requestor, 1u << 11, 0), NULL, 0);
    otb_release(v->text);
    x->serving--;
    free(v);
}

/* Follows a change with a request that has a reply, which shows whether the change went through. */
static void check(struct X11 *x, Served *v, uint64_t sequence) {
    v->sequence = sequence;
    v->waiting = 1;
    v->last = otb_now();
    await(x, request(x, 23, 0, WORDS(v->selection), NULL, 0), R_SERVED, 0, NULL, v);
}

static size_t piece(struct X11 *x) { return x->max_request - 32; }

static void serve_more(struct X11 *x, Served *v) {
    size_t n = v->len - v->off;
    if (n > piece(x)) n = piece(x);
    v->deleted = 0;
    v->ended = n == 0;
    uint64_t at = change_property(x, 0, v->requestor, v->property, v->type, 8, v->bytes + v->off, (uint32_t)n);
    v->off += n;
    check(x, v, at);
}

static void serve(Service *s, struct X11 *x, const uint32_t *e) {
    /* e: type+sequence, time, owner, requestor, selection, target, property */
    Served ask = { .time = e[1], .requestor = e[3], .selection = e[4], .target = e[5], .property = e[6] ? e[6] : e[5] };
    Owned *o = &x->owned[ask.selection == PRIMARY];
    int ours = o->text && (ask.selection == PRIMARY || ask.selection == x->atoms[A_CLIPBOARD]) && (!ask.time || (int32_t)(ask.time - o->stamp) >= 0);
    uint32_t t = ask.target;
    int old = t == STRING && ours && o->text->latin1;
    int text = t == x->atoms[A_UTF8] || t == x->atoms[A_PLAIN_UTF8] || t == x->atoms[A_PLAIN] || t == x->atoms[A_TEXT] || old;
    if (!ours || !(text || t == x->atoms[A_TARGETS] || t == x->atoms[A_TIMESTAMP]) || x->serving >= s->max_transfers) { notify(x, &ask, 0); return; }
    for (Served *v = x->served; v; v = v->next) if (v->requestor == ask.requestor && v->property == ask.property) { notify(x, &ask, 0); return; }
    Served *v = malloc(sizeof *v);
    if (!v) { notify(x, &ask, 0); return; }
    *v = ask;
    v->text = otb_keep(o->text);
    v->notify = 1;
    v->next = x->served;
    x->served = v;
    x->serving++;
    uint64_t at;
    if (t == x->atoms[A_TARGETS]) {
        uint32_t list[7] = { x->atoms[A_TARGETS], x->atoms[A_TIMESTAMP], x->atoms[A_UTF8], x->atoms[A_PLAIN_UTF8], x->atoms[A_PLAIN], x->atoms[A_TEXT], STRING };
        at = change_property(x, 0, v->requestor, v->property, ATOM, 32, list, o->text->latin1 ? 7 : 6);
    } else if (t == x->atoms[A_TIMESTAMP]) {
        at = change_property(x, 0, v->requestor, v->property, INTEGER, 32, &o->stamp, 1);
    } else {
        v->bytes = old ? v->text->latin1 : v->text->data;
        v->len = old ? v->text->latin1_len : v->text->len;
        v->type = t == x->atoms[A_TEXT] ? x->atoms[A_UTF8] : t;
        if (v->len <= piece(x)) at = change_property(x, 0, v->requestor, v->property, v->type, 8, v->bytes, (uint32_t)v->len);
        else {
            uint32_t len = v->len > UINT32_MAX ? UINT32_MAX : (uint32_t)v->len;
            v->incremental = 1;
            /* Its changed properties, and its end. */
            request(x, 2, 0, WORDS(v->requestor, 1u << 11, 1u << 22 | 1u << 17), NULL, 0);
            at = change_property(x, 0, v->requestor, v->property, x->atoms[A_INCR], 32, &len, 1);
        }
    }
    check(x, v, at);
}

static void served_checked(struct X11 *x, Served *v) {
    v->waiting = 0;
    if (v->notify) notify(x, v, v->failed ? 0 : v->property);
    v->notify = 0;
    if (v->failed || !v->incremental || v->ended) { served_end(x, v); return; }
    if (v->deleted) serve_more(x, v);
}

/* --- Reading --- */

static void latin1(Op *op, const uint8_t *p, size_t n) {
    for (size_t i = 0; i < n; i++) {
        uint8_t c[2] = { (uint8_t)(0xc0 | p[i] >> 6), (uint8_t)(0x80 | (p[i] & 0x3f)) };
        if (op->max_bytes - op->data.len < (p[i] < 0x80 ? 1u : 2u)) { op->phase = LIMIT; return; }
        if (!(p[i] < 0x80 ? otb_append(&op->data, p + i, 1) : otb_append(&op->data, c, 2))) { op->phase = MEMORY; return; }
    }
}

static int is_text(struct X11 *x, uint32_t a) {
    return a == x->atoms[A_UTF8] || a == x->atoms[A_PLAIN] || a == x->atoms[A_PLAIN_UTF8] || a == x->atoms[A_PLAIN_UTF8_UPPER] || a == STRING;
}

static void got_property(struct X11 *x, Op *op, const uint8_t *p, size_t len) {
    uint32_t head[8];
    memcpy(head, p, 32);
    uint32_t format = p[1], type = head[2], after = head[3];
    size_t n = (size_t)head[4] * (format / 8);
    if (n > len - 32) { op->phase = BAD; return; }
    p += 32;
    size_t limit = op->bmp ? op->max_conversion : op->max_bytes;
    if (type == x->atoms[A_INCR] && format == 32) {
        uint32_t size = 0;
        /* xclip leaves the size out. */
        if (n >= 4) memcpy(&size, p, 4);
        if (size > limit) { op->phase = LIMIT; return; }
        op->incremental = 1;
        op->phase = INCREMENTAL;
        request(x, 19, 0, WORDS(op->window, x->atoms[A_PROPERTY]), NULL, 0);
        return;
    }
    int text = is_text(x, op->target) || op->target == x->atoms[A_TEXT];
    int fits = text ? (op->type ? type == op->type : is_text(x, type)) : type == op->target;
    if (format != 8 || !fits) { op->phase = op->target == x->atoms[A_TEXT] && !op->type && format == 8 ? REFUSED : BAD; return; }
    op->type = type;
    if (!n && op->incremental) { op->phase = DONE; return; }
    if (after || n > limit - op->data.len) { op->phase = LIMIT; return; }
    op->phase = op->incremental ? INCREMENTAL : DONE;
    if (type == STRING) latin1(op, p, n);
    else if (!otb_append(&op->data, p, n)) op->phase = MEMORY;
    if (op->phase == INCREMENTAL && op->again) { op->again = 0; get_property(x, op, 1); }
    if (op->phase == DONE) request(x, 19, 0, WORDS(op->window, x->atoms[A_PROPERTY]), NULL, 0);
}

static uint32_t target_of(struct X11 *x, Op *op) {
    if (op->bmp) return x->atoms[A_BMP];
    static const int text[] = { A_PLAIN_UTF8_UPPER, A_PLAIN_UTF8, A_UTF8, A_PLAIN, A_TEXT };
    return op->try_target < 5 ? x->atoms[text[op->try_target]] : STRING;
}

static void ask(struct X11 *x, Op *op, uint32_t target) {
    if (!op->window) op->window = new_window(x);
    op->target = target;
    op->type = 0;
    op->incremental = op->again = 0;
    op->data.len = 0;
    op->phase = ASKED;
    request(x, 19, 0, WORDS(op->window, x->atoms[A_PROPERTY]), NULL, 0);
    request(x, 24, 0, WORDS(op->window, selection_of(x, op->primary), target, x->atoms[A_PROPERTY], 0), NULL, 0);
}

static void drive_read(struct X11 *x, Op *op) {
    while (1) {
        const char *mime = op->want < op->mime_count ? op->mimes[op->want] : "";
        int text = otb_same_type(mime, "text/plain"), next = 0;
        switch (op->phase) {
        case IDLE:
            if (op->want >= op->mime_count) {
                int failed = op->any_failed;
                x11_leave(op);
                otb_finish(op, failed ? FAILED : EMPTY, failed ? "the X11 clipboard's owner sent something else than it offered" : NULL);
                return;
            }
            if (text || op->bmp) { ask(x, op, target_of(x, op)); return; }
            op->phase = MIME_ATOM;
            intern(x, mime, R_MIME, 0, op);
            return;
        case LIMIT: x11_leave(op); otb_finish(op, TOO_LARGE, NULL); return;
        case MEMORY: x11_leave(op); otb_finish(op, FAILED, "out of memory"); return;
        case DONE:
            if (op->bmp) {
                Buf png = { 0 };
                int status = otb_to_png(op, op->data.p, op->data.len, 1, &png);
                free(op->data.p);
                op->data = png;
                if (status == FAILED || status == EMPTY) { op->any_failed |= status == FAILED; next = 1; break; }
                op->mime = op->want;
                x11_leave(op);
                otb_finish(op, status, NULL);
                return;
            }
            /* WSLg answers with empty text when Windows holds a picture. */
            if (!op->data.len && (op->service->is_wsl || !text)) { next = 1; break; }
            op->mime = op->want;
            x11_leave(op);
            otb_finish(op, READ, NULL);
            return;
        case BAD: op->any_failed = 1; next = 1; break;
        case REFUSED: next = 1; break;
        default: return;
        }
        if (!next) return;
        op->phase = IDLE;
        if (text && op->try_target < 5) { op->try_target++; continue; }
        op->try_target = 0;
        if (!op->bmp && otb_same_type(mime, "image/png")) { op->bmp = 1; continue; }
        op->bmp = 0;
        op->want++;
    }
}

/* --- Writing and clearing --- */

static void disown(struct X11 *x, int primary) { otb_release(x->owned[primary].text); x->owned[primary].text = NULL; }

/* Becoming the owner needs the server's time, which comes with the event for a property that gets nothing added. */
static void drive_mutation(struct X11 *x, Op *op) {
    if (x->mutation && x->mutation != op) return;
    if (!x->mutation) {
        x->mutation = op;
        x->stage = 0;
        change_property(x, 1, x->window, x->atoms[A_TIMESTAMP], INTEGER, 8, NULL, 0);
        return;
    }
    if (x->stage == 1) {
        uint32_t selection = selection_of(x, op->primary);
        x->stage = 2;
        request(x, 22, 0, WORDS(op->kind == K_WRITE ? x->window : 0, selection, x->stamp), NULL, 0);
        if (op->kind == K_WRITE) { disown(x, op->primary); x->owned[op->primary] = (Owned){ otb_keep(op->text), x->stamp }; }
        await(x, request(x, 23, 0, WORDS(selection), NULL, 0), R_OWNER, 0, op, NULL);
        return;
    }
    if (x->stage != 3) return;
    int ok = x->stamp == (op->kind == K_WRITE ? x->window : 0);
    x->mutation = NULL;
    op->service->hurry = 1;
    if (ok) { otb_finish(op, op->kind == K_WRITE ? WRITTEN : CLEARED, NULL); return; }
    if (op->kind == K_WRITE) disown(x, op->primary);
    otb_finish(op, FAILED, "another program took the X11 clipboard");
}

/* --- What the server sends --- */

static Op *by_window(Service *s, uint32_t window) {
    for (Op *op = s->active; op; op = op->next) if (op->window == window && window) return op;
    return NULL;
}

static void event(Service *s, struct X11 *x, const uint32_t *e, int type) {
    if (type == 31) {
        /* time, requestor, selection, target, property */
        Op *op = by_window(s, e[2]);
        if (!op || op->phase != ASKED) return;
        if (e[4] != op->target && !(op->target == x->atoms[A_TEXT] && e[4] == STRING)) return;
        if (e[5]) get_property(x, op, 0); else op->phase = REFUSED;
    } else if (type == 30) serve(s, x, e);
    else if (type == 29) {
        /* time, owner, selection */
        int primary = e[3] == PRIMARY;
        Owned *o = &x->owned[primary];
        if (e[2] == x->window && o->text && (int32_t)(e[1] - o->stamp) >= 0) disown(x, primary);
    } else if (type == 17) {
        for (Served *v = x->served, *next; v; v = next) { next = v->next; if (v->requestor == e[2]) served_end(x, v); }
    } else if (type == 28) {
        /* window, atom, time, state */
        int deleted = ((const uint8_t *)&e[4])[0];
        if (e[1] == x->window) {
            if (e[2] != x->atoms[A_TIMESTAMP] || deleted) return;
            if (x->stale) { x->stale--; return; }
            if (x->mutation && x->stage == 0) { x->stage = 1; x->stamp = e[3]; }
            return;
        }
        Op *op = by_window(s, e[1]);
        if (op && e[2] == x->atoms[A_PROPERTY] && !deleted) {
            if (op->phase == INCREMENTAL) get_property(x, op, 1);
            else if (op->phase == PROPERTY && op->incremental) op->again = 1;
        }
        for (Served *v = x->served; v && deleted; v = v->next) {
            if (v->requestor != e[1] || v->property != e[2] || !v->incremental) continue;
            if (v->ended && !v->waiting) served_end(x, v);
            else if (v->waiting) v->deleted = 1;
            else serve_more(x, v);
            return;
        }
    }
}

static void answer(struct X11 *x, Wait *w, const uint8_t *p, size_t len) {
    int ok = p[0] == 1;
    uint32_t v;
    memcpy(&v, p + 8, 4);
    if (w->what == R_ATOM) {
        if (!ok || !v) { dead(x, "the X server refused an atom"); return; }
        x->atoms[w->index] = v;
        if (w->index + 1 == A_COUNT) { x->state = READY; x->window = new_window(x); }
    } else if (w->what == R_SERVED) { if (w->served) served_checked(x, w->served); }
    else if (!w->op) return;
    else if (w->what == R_MIME) { if (ok && v) ask(x, w->op, v); else w->op->phase = REFUSED; }
    else if (w->what == R_PROPERTY) { if (ok) got_property(x, w->op, p, len); else w->op->phase = BAD; }
    else { x->stage = 3; x->stamp = ok ? v : UINT32_MAX; }
}

static void packets(Service *s, struct X11 *x) {
    size_t at = 0;
    while (x->state != DEAD && x->in.len - at >= (x->state == SETUP ? 8 : 32)) {
        uint8_t *p = x->in.p + at;
        uint16_t h[4];
        memcpy(h, p, 8);
        if (x->state == SETUP) {
            size_t len = 8 + (size_t)h[3] * 4;
            if (x->in.len - at < len) break;
            if (p[0] != 1 || len < 40) { dead(x, "the X server refused the connection"); return; }
            uint32_t f[2];
            uint16_t vendor, most;
            memcpy(f, p + 12, 8);
            memcpy(&vendor, p + 24, 2);
            memcpy(&most, p + 26, 2);
            x->id_base = f[0];
            x->id_mask = f[1];
            x->max_request = (size_t)most * 4;
            uint32_t roots = p[28], formats = p[29];
            size_t q = 40 + (vendor + 3u) / 4 * 4 + formats * 8;
            for (uint32_t r = 0; r < roots && q + 40 <= len; r++) {
                if ((int)r == x->screen) memcpy(&x->root, p + q, 4);
                uint32_t depths = p[q + 39];
                q += 40;
                for (uint32_t d = 0; d < depths && q + 8 <= len; d++) { uint16_t visuals; memcpy(&visuals, p + q + 2, 2); q += 8 + (size_t)visuals * 24; }
            }
            if (!x->root || x->max_request < 4096) { dead(x, "the X server has no such screen"); return; }
            at += len;
            x->state = ATOMS;
            for (uint32_t i = 0; i < A_COUNT; i++) intern(x, NAMES[i], R_ATOM, i, NULL);
            continue;
        }
        uint32_t extra = 0;
        int type = p[0] & 0x7f;
        if (type == 1 || type == 35) memcpy(&extra, p + 4, 4);
        size_t len = 32 + (size_t)extra * 4;
        if (x->in.len - at < len) { if (!otb_reserve(&x->in, len)) dead(x, "out of memory"); break; }
        uint32_t aligned[8];
        memcpy(aligned, p, 32);
        if (type != 11) {
            uint64_t full = (x->seen & ~0xffffull) | h[1];
            if (full < x->seen) full += 0x10000;
            x->seen = full;
            if (type == 0) for (Served *v = x->served; v; v = v->next) if (v->waiting && v->sequence == full) v->failed = 1;
            if (type < 2) {
                Wait *w = x->waits;
                if (w && w->sequence == full) {
                    x->waits = w->next;
                    if (!w->next) x->end = &x->waits;
                    answer(x, w, p, len);
                    free(w);
                }
            } else event(s, x, aligned, type);
        }
        at += len;
    }
    otb_drop(&x->in, at);
}

/* --- The connection --- */

static int parse_number(const char *p, const char **end) {
    int v = 0;
    const char *at = p;
    while (*p >= '0' && *p <= '9' && v < 100000) v = v * 10 + (*p++ - '0');
    *end = p;
    return p == at || v > 65535 ? -1 : v;
}

static int parse_display(const char *text, Display *d) {
    *d = (Display){ .family = AF_UNIX };
    const char *end;
    if (text[0] == '/') {
        const char *base = strrchr(text, '/') + 1;
        if (base[0] != 'X' || strlen(text) >= sizeof d->path || (d->number = parse_number(base + 1, &end)) < 0 || *end) return 0;
        strcpy(d->path, text);
        return 1;
    }
    const char *colon = strrchr(text, ':');
    if (!colon || (d->number = parse_number(colon + 1, &end)) < 0) return 0;
    if (*end == '.' && (d->screen = parse_number(end + 1, &end)) < 0) return 0;
    if (*end) return 0;
    size_t n = (size_t)(colon - text);
#define HOST(t) (n == strlen(t) && !memcmp(text, t, n))
    if (!n || HOST("unix") || HOST("unix/") || (n > 5 && !memcmp(colon - 5, "/unix", 5))) return 1;
    /* Only this machine's ends, among them the ones ssh -X makes. */
    if (HOST("localhost") || HOST("::1") || HOST("[::1]")) d->family = AF_INET6;
    else if (HOST("127.0.0.1")) d->family = AF_INET;
    else return 0;
    return d->number <= 59535;
}

static uint32_t be16(const uint8_t *p) { return (uint32_t)p[0] << 8 | p[1]; }

/* The best MIT-MAGIC-COOKIE-1 in the authority file. */
static size_t cookie(Service *s, const Display *d, int family, uint8_t out[256]) {
    char path[4096];
    const char *named = otb_env(s, "XAUTHORITY"), *home = otb_env(s, "HOME");
    if (!named && !home) return 0;
    if ((size_t)snprintf(path, sizeof path, named ? "%s" : "%s/.Xauthority", named ? named : home) >= sizeof path) return 0;
    int fd = open(path, O_RDONLY | O_NONBLOCK | O_CLOEXEC);
    struct stat st;
    Buf b = { 0 };
    if (fd < 0) return 0;
    if (!fstat(fd, &st) && S_ISREG(st.st_mode) && st.st_size <= 1 << 20 && otb_reserve(&b, (size_t)st.st_size + 1)) {
        ssize_t n;
        while (b.len < (size_t)st.st_size && (n = read(fd, b.p + b.len, (size_t)st.st_size - b.len)) > 0) b.len += (size_t)n;
    }
    close(fd);
    char host[256] = "", number[8];
    const char *given = otb_env(s, "XAUTHLOCALHOSTNAME");
    if (given) snprintf(host, sizeof host, "%s", given); else gethostname(host, sizeof host - 1);
    snprintf(number, sizeof number, "%d", d->number);
    static const uint8_t one[16] = { [15] = 1 }, four[4] = { 127, 0, 0, 1 };
    size_t got = 0, at = 0;
    int best = 0;
    while (at + 2 <= b.len) {
        uint32_t kind = be16(b.p + at);
        const uint8_t *f[4];
        size_t n[4];
        int ok = 1;
        at += 2;
        for (int i = 0; i < 4 && ok; i++) {
            if (at + 2 > b.len || at + 2 + be16(b.p + at) > b.len) { ok = 0; break; }
            n[i] = be16(b.p + at);
            f[i] = b.p + at + 2;
            at += 2 + n[i];
        }
        if (!ok) break;
        if (n[2] != 18 || memcmp(f[2], "MIT-MAGIC-COOKIE-1", 18) || n[3] > 256) continue;
        if (n[1] && (n[1] != strlen(number) || memcmp(f[1], number, n[1]))) continue;
        int score = kind == 65535 ? 1 : kind == 256 && n[0] == strlen(host) && !memcmp(f[0], host, n[0]) ? 4
            : kind == 0 && family == AF_INET && n[0] == 4 && !memcmp(f[0], four, 4) ? 5
            : kind == 6 && family == AF_INET6 && n[0] == 16 && !memcmp(f[0], one, 16) ? 5 : 0;
        if (score <= best) continue;
        best = score;
        got = n[3];
        memcpy(out, f[3], got);
    }
    free(b.p);
    return got;
}

/* 1 connected or connecting, 0 try again later, -1 nobody there. */
static int try_connect(struct X11 *x, const Display *d, int second, int *family) {
    union { struct sockaddr a; struct sockaddr_un u; struct sockaddr_in v4; struct sockaddr_in6 v6; } to = { 0 };
    socklen_t len = sizeof to.u;
    *family = d->family == AF_INET6 && second ? AF_INET : d->family;
    if (*family == AF_UNIX) {
        to.u.sun_family = AF_UNIX;
        if (d->path[0]) { if (second) return -1; strcpy(to.u.sun_path, d->path); }
        else {
#ifdef __linux__
            int abstract = !second;
#else
            int abstract = 0;
            if (!second) return -1;
#endif
            int n = snprintf(to.u.sun_path + abstract, sizeof to.u.sun_path - 1, "/tmp/.X11-unix/X%d", d->number);
            if (abstract) len = (socklen_t)(offsetof(struct sockaddr_un, sun_path) + 1 + (size_t)n);
        }
    } else if (*family == AF_INET6) {
        to.v6 = (struct sockaddr_in6){ .sin6_family = AF_INET6, .sin6_port = htons((uint16_t)(6000 + d->number)), .sin6_addr = IN6ADDR_LOOPBACK_INIT };
        len = sizeof to.v6;
    } else {
        to.v4 = (struct sockaddr_in){ .sin_family = AF_INET, .sin_port = htons((uint16_t)(6000 + d->number)), .sin_addr.s_addr = htonl(INADDR_LOOPBACK) };
        len = sizeof to.v4;
    }
    int fd = socket(*family, SOCK_STREAM, 0);
    if (fd < 0) return -1;
    otb_nonblocking(fd);
    if (!connect(fd, &to.a, len) || errno == EINPROGRESS) { x->fd = fd; return 1; }
    int full = errno == EAGAIN;
    close(fd);
    return full ? 0 : -1;
}

static void open_display(Service *s) {
    struct X11 *x = s->x11;
    Display d;
    const char *name = otb_env(s, "DISPLAY");
    if (!name || !parse_display(name, &d)) { dead(x, "cannot use this X display"); return; }
    x->screen = d.screen;
    for (; x->tries < 2; x->tries++) {
        int family, r = try_connect(x, &d, x->tries, &family);
        if (!r) { s->retry = 1; return; }
        if (r < 0) continue;
        uint8_t key[256], zero[4] = { 0 };
        size_t n = cookie(s, &d, family, key);
        uint16_t order = 1, head[6] = { 0, 11, 0, n ? 18 : 0, (uint16_t)n, 0 };
        ((uint8_t *)head)[0] = *(uint8_t *)&order ? 'l' : 'B';
        otb_append(&x->out, head, 12);
        if (n) { otb_append(&x->out, "MIT-MAGIC-COOKIE-1\0", 20); otb_append(&x->out, key, n); otb_append(&x->out, zero, (4 - n % 4) % 4); }
        x->state = SETUP;
        return;
    }
    dead(x, "no X server answers on this display");
}

static void io(struct X11 *x) {
    while (x->out.len) {
        ssize_t n = send(x->fd, x->out.p, x->out.len, MSG_DONTWAIT
#ifdef MSG_NOSIGNAL
            | MSG_NOSIGNAL
#endif
        );
        if (n < 0 && (errno == EAGAIN || errno == EINPROGRESS || errno == ENOTCONN)) return;
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) {
            /* A TCP connection that nobody took shows here. The other address is next. */
            if (x->state == SETUP && x->tries == 0) { close(x->fd); x->fd = -1; x->out.len = 0; x->tries = 1; x->state = CONNECTING; }
            else dead(x, "the X server closed the connection");
            return;
        }
        otb_drop(&x->out, (size_t)n);
    }
}

void x11_step(Service *s) {
    struct X11 *x = s->x11;
    if (!x) return;
    for (int i = 0; i < 2 && x->state == CONNECTING; i++) {
        open_display(s);
        if (x->state == SETUP) io(x);
    }
    if (x->state == CONNECTING || x->state == DEAD) return;
    io(x);
    if (x->state == CONNECTING) { s->hurry = 1; return; }
    while (x->state != DEAD && x->state != CONNECTING && !x->out.len) {
        if (!otb_reserve(&x->in, 65536)) { dead(x, "out of memory"); break; }
        ssize_t n = recv(x->fd, x->in.p + x->in.len, x->in.cap - x->in.len, MSG_DONTWAIT);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0 && (errno == EAGAIN || errno == ENOTCONN)) break;
        if (n <= 0) { dead(x, "the X server closed the connection"); break; }
        x->in.len += (size_t)n;
        packets(s, x);
        io(x);
    }
    uint64_t now = otb_now();
    for (Served *v = x->served, *next; v; v = next) { next = v->next; if (now > v->last + IDLE_NS) served_end(x, v); }
}

void x11_close(Service *s) {
    struct X11 *x = s->x11;
    if (!x) return;
    if (x->fd >= 0) close(x->fd);
    while (x->waits) { Wait *w = x->waits; x->waits = w->next; free(w); }
    while (x->served) { Served *v = x->served; x->served = v->next; otb_release(v->text); free(v); }
    disown(x, 0);
    disown(x, 1);
    free(x->in.p);
    free(x->out.p);
    free(x);
    s->x11 = NULL;
}

void x11_leave(Op *op) {
    struct X11 *x = op->service->x11;
    if (!x) return;
    for (Wait *w = x->waits; w; w = w->next) if (w->op == op) w->op = NULL;
    if (x->mutation == op) { x->mutation = NULL; if (x->stage == 0) x->stale++; }
    if (op->window && x->state == READY) { request(x, 4, 0, WORDS(op->window), NULL, 0); io(x); }
    op->window = 0;
    op->phase = IDLE;
}

void x11_drive(Op *op) {
    Service *s = op->service;
    int others = 0, here = 0, how = op->how;
    for (Op *o = s->active; o; o = o->next) others |= o != op && o->how == how && o->started;
    /* A connection that broke before is no reason to fail now. */
    if (!op->started && !others && s->x11 && s->x11->state == DEAD) x11_close(s);
    op->started = 1;
    if (!s->x11) {
        s->x11 = calloc(1, sizeof *s->x11);
        if (!s->x11) { otb_finish(op, FAILED, "out of memory"); return; }
        s->x11->fd = -1;
        s->x11->end = &s->x11->waits;
        x11_step(s);
    }
    struct X11 *x = s->x11;
    if (x->state == READY) {
        if (op->kind == K_READ) drive_read(x, op); else drive_mutation(x, op);
        io(x);
    }
    if (x->state != DEAD) return;
    /* The operation may have finished just now, so look for it, and close once nobody is left here. */
    int began = x->root != 0;
    for (Op *o = s->active; o; o = o->next) here |= o == op;
    if (here) {
        const char *why = x->why;
        x11_leave(op);
        if (began) otb_finish(op, FAILED, why); else otb_next(op, why);
    }
    if (here && !others) x11_close(s);
}

int x11_fd(Service *s, short *events) {
    struct X11 *x = s->x11;
    if (!x || x->fd < 0 || x->state == DEAD) return -1;
    *events = (short)(x->out.len ? 5 : 1); /* POLLIN, and POLLOUT while there is something to send */
    return x->fd;
}
int x11_owns(Service *s) { return s->x11 && s->x11->state != DEAD && (s->x11->owned[0].text || s->x11->owned[1].text || s->x11->served); }
#endif
