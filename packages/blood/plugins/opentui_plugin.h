/* The interface between an OpenTUI app written in Blood and a plugin loaded at run time, version 1.0.
 *
 * Build a shared library that exports the five functions below, and give its path to PluginLoader.load.
 * All calls come from one thread, one at a time. Plugins written in Blood use guest.blood instead.
 *
 * Everything else crosses as messages, little-endian and packed:
 *
 *   message:  "OTUI"  u16 major  u16 minor  u32 bytes in all, header included   record*
 *   record:   u16 op   u16 0  u32 bytes of fields   field*
 *   field:    u16 key  u8 type  u8 0  u32 bytes of value   value
 *   value:    type 1: i64   2: f64   3: UTF-8 text, no NUL
 *             4: a size, u8 kind (0 auto, 1 cells, 2 percent) then f64
 *             5: a list of texts, each u32 bytes then the text
 *
 * Skip ops, keys and types that you do not know. A field that is left out has its default. The keys of the
 * renderables' options, and the numbers that stand for their enums, are listed in props.blood.
 */
#ifndef OPENTUI_PLUGIN_H
#define OPENTUI_PLUGIN_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define OPENTUI_PLUGIN_ABI 0x00010000u

#if defined(__GNUC__)
#define OPENTUI_PLUGIN_EXPORT __attribute__((visibility("default")))
#else
#define OPENTUI_PLUGIN_EXPORT
#endif

/* Returns OPENTUI_PLUGIN_ABI: the major version in the high half, the minor one in the low half. */
OPENTUI_PLUGIN_EXPORT uint32_t opentui_plugin_abi(void);
/* Makes an instance of the plugin and returns its handle, or 0. */
OPENTUI_PLUGIN_EXPORT uint64_t opentui_plugin_open(void);
/* Takes one message, which is only valid during the call. Returns 1 plus the length of the answer, or 0 if the
 * plugin can no longer go on. The answer is a message too, and a length of 0 is no answer. */
OPENTUI_PLUGIN_EXPORT uint64_t opentui_plugin_call(uint64_t handle, const uint8_t *message, size_t length);
/* Copies the last answer, at most `room` bytes of it, and returns its whole length. */
OPENTUI_PLUGIN_EXPORT uint64_t opentui_plugin_take(uint64_t handle, uint8_t *into, size_t room);
/* Frees the instance. Returns 1, or 0 for a handle that is no good. */
OPENTUI_PLUGIN_EXPORT uint32_t opentui_plugin_close(uint64_t handle);

/* From the app. Those about a renderable carry MOUNT and NODE. */
enum {
    OPENTUI_START = 1,             /* CONFIG WIDTH HEIGHT; answer with MANIFEST and SLOTs, or FAIL */
    OPENTUI_MOUNT = 2,             /* MOUNT SLOT TEXT (the slot's data); answer with CREATEs, or FAIL */
    OPENTUI_DATA = 3,              /* MOUNT TEXT */
    OPENTUI_UNMOUNT = 4,           /* MOUNT; its renderables are gone */
    OPENTUI_ACTIVATE = 5,          /* MOUNT */
    OPENTUI_DEACTIVATE = 6,        /* MOUNT */
    OPENTUI_KEY = 7,               /* NAME TEXT MODIFIERS INDEX (the base layout's character, if known) */
    OPENTUI_INPUT = 8,             /* TEXT */
    OPENTUI_CHANGE = 9,            /* TEXT */
    OPENTUI_SUBMIT = 10,           /* TEXT */
    OPENTUI_PASTE = 11,            /* TEXT */
    OPENTUI_SELECTION_CHANGED = 12, /* INDEX */
    OPENTUI_ITEM_SELECTED = 13,    /* INDEX */
    OPENTUI_SLIDER_CHANGE = 14,    /* VALUE (f64) */
    OPENTUI_MOUSE = 15,            /* KIND BUTTON X Y MODIFIERS */
    OPENTUI_FOCUS_CHANGED = 16,    /* VALUE (i64, 1 gained) */
    OPENTUI_RESIZE = 17,           /* WIDTH HEIGHT */
    OPENTUI_TICK = 18,             /* MS */
    OPENTUI_STOP = 19,             /* the last one */
    OPENTUI_MESSAGE = 20           /* both ways: NAME TEXT */
};

/* To the app. */
enum {
    OPENTUI_MANIFEST = 100,        /* NAME (the id) VERSION ORDER WANTS */
    OPENTUI_SLOT = 101,            /* SLOT KEEP; one for each slot it fills */
    OPENTUI_FAIL = 102,            /* TEXT */
    OPENTUI_REPORT = 103,          /* TEXT; an error that stops nothing */
    OPENTUI_HANDLED = 104,         /* keeps the KEY from everyone else */
    OPENTUI_CREATE = 110,          /* MOUNT NODE (a new number, not 0) PARENT (0 is the slot's box) KIND, options */
    OPENTUI_UPDATE = 111,          /* MOUNT NODE, all options of a box or text anew */
    OPENTUI_REMOVE = 112,          /* MOUNT NODE */
    OPENTUI_MOVE = 113,            /* MOUNT NODE INDEX */
    OPENTUI_SET = 114,             /* MOUNT NODE, and what changes */
    OPENTUI_FOCUS = 115,           /* MOUNT NODE */
    OPENTUI_SCROLL = 116           /* MOUNT NODE, Y (to this row) or INDEX (by so many) */
};

enum {
    OPENTUI_KEY_MOUNT = 1,
    OPENTUI_KEY_NODE = 2,
    OPENTUI_KEY_PARENT = 3,
    OPENTUI_KEY_KIND = 4,
    OPENTUI_KEY_NAME = 5,
    OPENTUI_KEY_TEXT = 6,
    OPENTUI_KEY_INDEX = 7,
    OPENTUI_KEY_VALUE = 8,
    OPENTUI_KEY_MODIFIERS = 9,     /* 1 ctrl, 2 shift, 4 alt, 8 super, 16 a repeat */
    OPENTUI_KEY_BUTTON = 10,
    OPENTUI_KEY_X = 11,
    OPENTUI_KEY_Y = 12,
    OPENTUI_KEY_WIDTH = 13,
    OPENTUI_KEY_HEIGHT = 14,
    OPENTUI_KEY_MS = 15,
    OPENTUI_KEY_SLOT = 16,
    OPENTUI_KEY_KEEP = 17,
    OPENTUI_KEY_ORDER = 18,
    OPENTUI_KEY_VERSION = 19,
    OPENTUI_KEY_WANTS = 20,        /* 1 keys, 2 mouse, 4 ticks */
    OPENTUI_KEY_CONFIG = 21,
    /* A few of the options; the rest are in props.blood. */
    OPENTUI_PROP_TEXT = 201,
    OPENTUI_PROP_FG = 202,
    OPENTUI_PROP_BG = 203,
    OPENTUI_PROP_BORDER = 214,
    OPENTUI_PROP_TITLE = 219
};

/* KIND of OPENTUI_CREATE. */
enum {
    OPENTUI_NODE_GROUP = 0,
    OPENTUI_NODE_BOX = 1,
    OPENTUI_NODE_TEXT = 2,
    OPENTUI_NODE_INPUT = 3,
    OPENTUI_NODE_TEXTAREA = 4,
    OPENTUI_NODE_SELECT = 5,
    OPENTUI_NODE_TAB_SELECT = 6,
    OPENTUI_NODE_SLIDER = 7,
    OPENTUI_NODE_SCROLL_BOX = 8,
    OPENTUI_NODE_ASCII_FONT = 9,
    OPENTUI_NODE_CODE = 10
};

#ifdef __cplusplus
}
#endif

#endif
