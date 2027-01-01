/* A plugin without Blood, for the loader's tests: one text, which counts the keys it hears. With PLAIN_ABI,
 * PLAIN_GARBAGE or PLAIN_CUT defined it breaks the rules in that way. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../opentui_plugin.h"

#ifndef PLAIN_ABI
#define PLAIN_ABI OPENTUI_PLUGIN_ABI
#endif

typedef struct {
    uint8_t out[1024];
    size_t len, record;
    int keys;
    uint32_t mount;
} Plugin;

static void put(Plugin *p, uint64_t v, int bytes) {
    for (int i = 0; i < bytes; i++) p->out[p->len++] = (uint8_t)(v >> (8 * i));
}
static void set32(Plugin *p, size_t at, uint32_t v) {
    for (int i = 0; i < 4; i++) p->out[at + i] = (uint8_t)(v >> (8 * i));
}
static uint64_t get(const uint8_t *b, int bytes) {
    uint64_t v = 0;
    for (int i = 0; i < bytes; i++) v |= (uint64_t)b[i] << (8 * i);
    return v;
}
static void seal(Plugin *p) {
    if (p->record) set32(p, p->record + 4, (uint32_t)(p->len - p->record - 8));
}
static void open_record(Plugin *p, int op) {
    seal(p);
    p->record = p->len;
    put(p, op, 2), put(p, 0, 2), put(p, 0, 4);
}
static void integer(Plugin *p, int key, int64_t v) { put(p, key, 2), put(p, 1, 2), put(p, 8, 4), put(p, (uint64_t)v, 8); }
static void text(Plugin *p, int key, const char *s) {
    put(p, key, 2), put(p, 3, 2), put(p, strlen(s), 4);
    memcpy(p->out + p->len, s, strlen(s));
    p->len += strlen(s);
}

uint32_t opentui_plugin_abi(void) { return PLAIN_ABI; }
uint64_t opentui_plugin_open(void) { return (uint64_t)(uintptr_t)calloc(1, sizeof(Plugin)); }

uint64_t opentui_plugin_call(uint64_t handle, const uint8_t *m, size_t n) {
    Plugin *p = (Plugin *)(uintptr_t)handle;
    memcpy(p->out, "OTUI\1\0\0\0\0\0\0\0", 12);
    p->len = 12, p->record = 0;
    for (size_t at = 12; at < n;) {
        int op = (int)get(m + at, 2);
        size_t end = at + 8 + get(m + at + 4, 4);
        uint32_t mount = 0;
        for (at += 8; at < end; at += 8 + get(m + at + 4, 4))
            if (get(m + at, 2) == OPENTUI_KEY_MOUNT) mount = (uint32_t)get(m + at + 8, 8);
        if (op == OPENTUI_START) {
            open_record(p, OPENTUI_MANIFEST);
            text(p, OPENTUI_KEY_NAME, "plain"), integer(p, OPENTUI_KEY_WANTS, 1);
            open_record(p, OPENTUI_SLOT);
            text(p, OPENTUI_KEY_SLOT, "bar");
        }
        if (op == OPENTUI_MOUNT) {
            p->mount = mount;
            open_record(p, OPENTUI_CREATE);
            integer(p, OPENTUI_KEY_MOUNT, mount), integer(p, OPENTUI_KEY_NODE, 1), integer(p, OPENTUI_KEY_PARENT, 0);
            integer(p, OPENTUI_KEY_KIND, OPENTUI_NODE_TEXT), text(p, OPENTUI_PROP_TEXT, "plain C");
            open_record(p, 9999); /* an op of some later version */
            integer(p, OPENTUI_KEY_MOUNT, mount);
        }
        if (op == OPENTUI_KEY) {
            char line[32];
            snprintf(line, sizeof line, "%d keys", ++p->keys);
            open_record(p, OPENTUI_SET);
            integer(p, OPENTUI_KEY_MOUNT, p->mount), integer(p, OPENTUI_KEY_NODE, 1), text(p, OPENTUI_PROP_TEXT, line);
        }
        at = end;
    }
    seal(p);
    if (p->len == 12) return 1;
    set32(p, 8, (uint32_t)p->len);
#ifdef PLAIN_GARBAGE
    if (p->keys) memset(p->out + 12, 0xff, p->len - 12);
#endif
#ifdef PLAIN_CUT
    if (p->keys) return (uint64_t)1 << 40;
#endif
    return 1 + p->len;
}

uint64_t opentui_plugin_take(uint64_t handle, uint8_t *into, size_t room) {
    Plugin *p = (Plugin *)(uintptr_t)handle;
    memcpy(into, p->out, p->len < room ? p->len : room);
    return p->len;
}

uint32_t opentui_plugin_close(uint64_t handle) {
    free((void *)(uintptr_t)handle);
    return 1;
}
