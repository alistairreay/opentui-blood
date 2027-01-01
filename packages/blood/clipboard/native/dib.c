/* Uncompressed Windows bitmaps to PNG, as packages/native/src/clipboard/windows-dib.zig does it:
   the Sub filter, and runs of whole pixels packed with deflate's fixed codes. */
#include "clipboard.h"

typedef struct { uint32_t mask, shift, max; } Mask;
typedef struct {
    uint32_t width, height, bits, channels;
    int top_down, masked;
    size_t stride, at;
    Mask m[4];
} Dib;

static uint32_t le(const uint8_t *p, int n) {
    uint32_t v = 0;
    for (int i = 0; i < n; i++) v |= (uint32_t)p[i] << (8 * i);
    return v;
}

static int mask(Mask *m, uint32_t v, uint32_t bits, int optional) {
    *m = (Mask){ v, 0, 0 };
    if (!v) return optional;
    if (bits < 32 && v >> bits) return 0;
    while (!(v >> m->shift & 1)) m->shift++;
    m->max = v >> m->shift;
    return m->max == UINT32_MAX || !(m->max & (m->max + 1));
}

static int parse(const Op *op, const uint8_t *d, size_t len, size_t offset, Dib *o) {
    if (len < 40) return FAILED;
    uint32_t size = le(d, 4);
    if (size != 40 && size != 52 && size != 56 && size != 108 && size != 124) return EMPTY;
    if (size > len) return FAILED;
    if (size >= 108 && le(d + 56, 4) != 0x73524742 && le(d + 56, 4) != 0x57696e20) return EMPTY;
    int32_t w = (int32_t)le(d + 4, 4), h = (int32_t)le(d + 8, 4);
    if (w <= 0 || !h || h == INT32_MIN || le(d + 12, 2) != 1) return FAILED;
    uint32_t bits = le(d + 14, 2), packing = le(d + 16, 4);
    if (bits != 16 && bits != 24 && bits != 32) return EMPTY;
    if (packing != 0 && packing != 3 && packing != 6) return EMPTY;
    if (bits == 24 && packing) return EMPTY;
    if (h < 0 && packing == 6) return FAILED;
    o->width = (uint32_t)w;
    o->height = h < 0 ? (uint32_t)-h : (uint32_t)h;
    o->top_down = h < 0;
    o->bits = bits;
    uint64_t pixels = (uint64_t)o->width * o->height;
    if (pixels > op->max_pixels || pixels * 4 > op->max_conversion) return TOO_LARGE;

    uint32_t v[4] = { 0 };
    size_t extra = 0;
    if (!packing) {
        if (bits == 16) { v[0] = 0x7c00; v[1] = 0x3e0; v[2] = 0x1f; }
        else if (bits == 32 && size >= 108 && le(d + 52, 4)) { v[0] = 0xff0000; v[1] = 0xff00; v[2] = 0xff; v[3] = le(d + 52, 4); }
    } else {
        int alpha = size == 40 ? packing == 6 : size >= 56;
        if (packing == 6 && size == 52) return EMPTY;
        if (size == 40) extra = packing == 6 ? 16 : 12;
        if (len < 40 + extra) return FAILED;
        for (int i = 0; i < 3 + alpha; i++) v[i] = le(d + 40 + 4 * i, 4);
    }
    o->masked = bits == 16 || packing || v[3];
    if (o->masked) {
        for (int i = 0; i < 4; i++) {
            if (!mask(&o->m[i], v[i], bits, i == 3)) return FAILED;
            for (int j = 0; j < i; j++) if (v[i] & v[j]) return FAILED;
        }
    }
    o->channels = o->masked && v[3] ? 4 : 3;
    uint64_t least = (uint64_t)size + extra + (uint64_t)le(d + 32, 4) * 4;
    uint64_t stride = ((uint64_t)o->width * bits + 31) / 32 * 4;
    uint64_t at = offset == SIZE_MAX ? least : offset;
    if (at < least || at > len || stride > (len - at) / o->height) return FAILED;
    o->stride = (size_t)stride;
    o->at = (size_t)at;
    return READ;
}

typedef struct { Buf *out; size_t limit; uint32_t bits, count, a, b; int failed; } Deflate;

static void put(Deflate *d, const void *p, size_t n) {
    if (d->failed) return;
    if (n > d->limit - d->out->len) d->failed = TOO_LARGE;
    else if (!otb_append(d->out, p, n)) d->failed = FAILED;
}
static void bits(Deflate *d, uint32_t v, uint32_t n) {
    d->bits |= v << d->count;
    d->count += n;
    while (d->count >= 8) {
        uint8_t c = (uint8_t)d->bits;
        put(d, &c, 1);
        d->bits >>= 8;
        d->count -= 8;
    }
}
static void code(Deflate *d, uint32_t v, uint32_t n) {
    uint32_t r = 0;
    for (uint32_t i = 0; i < n; i++) r |= (v >> i & 1) << (n - 1 - i);
    bits(d, r, n);
}
static void symbol(Deflate *d, uint32_t s) {
    if (s < 144) code(d, 0x30 + s, 8);
    else if (s < 256) code(d, 0x190 + s - 144, 9);
    else if (s < 280) code(d, s - 256, 7);
    else code(d, 0xc0 + s - 280, 8);
}
static void length(Deflate *d, uint32_t n) {
    static const uint16_t base[] = { 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258 };
    static const uint8_t extra[] = { 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0 };
    int i = 28;
    while (base[i] > n) i--;
    symbol(d, 257 + (uint32_t)i);
    bits(d, n - base[i], extra[i]);
}
/* Bytes that repeat the one before, which the Sub filter makes of plain areas and even slopes. */
static void row(Deflate *d, const uint8_t *p, size_t n) {
    for (size_t i = 0; i < n; i++) { d->a = (d->a + p[i]) % 65521; d->b = (d->b + d->a) % 65521; }
    for (size_t i = 0; i < n;) {
        size_t run = 1;
        while (i + run < n && run < 259 && p[i + run] == p[i]) run++;
        symbol(d, p[i]);
        if (run >= 4) { length(d, (uint32_t)run - 1); code(d, 0, 5); i += run; }
        else i++;
    }
}

static uint32_t crc(uint32_t c, const uint8_t *p, size_t n) {
    while (n--) {
        c ^= *p++;
        for (int k = 0; k < 8; k++) c = c & 1 ? c >> 1 ^ 0xedb88320 : c >> 1;
    }
    return c;
}
static void be(uint8_t *p, uint32_t v) { p[0] = (uint8_t)(v >> 24); p[1] = (uint8_t)(v >> 16); p[2] = (uint8_t)(v >> 8); p[3] = (uint8_t)v; }
static void chunk(Deflate *d, const char *name, const uint8_t *p, size_t n) {
    uint8_t head[8], tail[4];
    be(head, (uint32_t)n);
    memcpy(head + 4, name, 4);
    put(d, head, 8);
    put(d, p, n);
    be(tail, ~crc(crc(~0u, head + 4, 4), p, n));
    put(d, tail, 4);
}

static uint8_t sample(uint32_t v, Mask m) { return (uint8_t)(((uint64_t)((v & m.mask) >> m.shift) * 255 + m.max / 2) / m.max); }

int otb_to_png(const Op *op, const uint8_t *bmp, size_t len, int has_file_header, Buf *out) {
    size_t offset = SIZE_MAX;
    if (has_file_header) {
        if (len < 14 || bmp[0] != 'B' || bmp[1] != 'M') return FAILED;
        offset = le(bmp + 10, 4);
        if (offset < 14) return FAILED;
        offset -= 14;
        bmp += 14;
        len -= 14;
    }
    Dib dib = { 0 };
    int status = parse(op, bmp, len, offset, &dib);
    if (status != READ) return status;
    size_t row_len = (size_t)dib.width * dib.channels + 1;
    uint8_t *line = malloc(row_len);
    if (!line) return FAILED;

    Deflate d = { .out = out, .limit = op->max_bytes, .a = 1 };
    uint8_t head[13] = { [8] = 8, [9] = dib.channels == 4 ? 6 : 2 };
    be(head, dib.width);
    be(head + 4, dib.height);
    put(&d, "\x89PNG\r\n\x1a\n", 8);
    chunk(&d, "IHDR", head, 13);
    size_t start = out->len;
    put(&d, "\0\0\0\0IDAT\x78\x01", 10);
    bits(&d, 3, 3);
    for (uint32_t y = 0; y < dib.height && !d.failed && !(status = otb_stop(op)); y++) {
        const uint8_t *s = bmp + dib.at + dib.stride * (dib.top_down ? y : dib.height - 1 - y);
        uint8_t left[4] = { 0 }, c[4] = { 0, 0, 0, 255 }, *o = line;
        *o++ = 1;
        for (uint32_t x = 0; x < dib.width; x++) {
            if (!dib.masked) { const uint8_t *q = s + (size_t)x * (dib.bits / 8); c[0] = q[2]; c[1] = q[1]; c[2] = q[0]; }
            else {
                uint32_t v = le(s + (size_t)x * (dib.bits / 8), (int)dib.bits / 8);
                for (uint32_t i = 0; i < dib.channels; i++) c[i] = sample(v, dib.m[i]);
            }
            for (uint32_t i = 0; i < dib.channels; i++) { *o++ = (uint8_t)(c[i] - left[i]); left[i] = c[i]; }
        }
        row(&d, line, row_len);
    }
    free(line);
    if (status == CANCELLED || status == TIMED_OUT) return status;
    symbol(&d, 256);
    if (d.count) bits(&d, 0, 8 - d.count);
    uint8_t sum[4];
    be(sum, d.b << 16 | d.a);
    put(&d, sum, 4);
    if (d.failed) return d.failed;
    size_t body = out->len - start - 8;
    if (body > 0x7fffffff) return TOO_LARGE;
    be(out->p + start, (uint32_t)body);
    be(sum, ~crc(~0u, out->p + start + 4, body + 4));
    put(&d, sum, 4);
    chunk(&d, "IEND", NULL, 0);
    return d.failed ? d.failed : READ;
}
