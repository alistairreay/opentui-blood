/* The mixer behind `opentui.audio`: miniaudio's engine with sounds, voices, groups, streams, capture
   and a tap. A port of packages/native/src/audio.zig. Every call but the device callbacks comes from
   the app's thread; `lock` keeps the playback callback out while voices and groups change. */
#if defined(__linux__)
#define MA_ENABLE_ONLY_SPECIFIC_BACKENDS
#define MA_ENABLE_ALSA
#define MA_ENABLE_PULSEAUDIO
#define MA_ENABLE_NULL
#elif defined(__APPLE__)
#define MA_ENABLE_ONLY_SPECIFIC_BACKENDS
#define MA_ENABLE_COREAUDIO
#define MA_ENABLE_NULL
/* Frameworks are loaded at run time, so nothing has to be linked. */
#endif
#define MA_NO_ENCODING
#define MA_NO_GENERATION
#define MINIAUDIO_IMPLEMENTATION
#include "../../native/src/vendor/miniaudio/miniaudio.h"

#include <math.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

enum { OK = 0, INVALID = -1, NOT_FOUND = -2, NO_SPACE = -3, DECODE = -4, DEVICE = -5 };
enum { MAX_VOICES = 32, SLOT_BITS = 6, INPUT_BYTES = 256 * 1024, CHUNK = 2048 };
enum { S_INITIALIZING, S_BUFFERING, S_PLAYING, S_ENDED, S_FAILED, S_CANCELLED };
enum { F_MP3 = 1, F_FLAC = 2, F_PCM = 3 };

typedef struct { float *samples; ma_uint64 frames; ma_uint32 channels, rate; int loaded; } Sound;
typedef struct { char *name; ma_sound_group node; float volume; } Group;

typedef struct {
    int active, loop;
    uint32_t sound, group, generation;
    float volume, pan;
    ma_audio_buffer_ref buffer;
    ma_sound node;
} Voice;

typedef struct Stream Stream;
typedef struct { ma_data_source_base base; Stream *stream; } StreamSource;

struct Stream {
    StreamSource source;
    ma_sound node;
    ma_pcm_rb ring;
    ma_mutex lock;
    ma_event wake;
    ma_thread worker;
    uint8_t *input;
    size_t read, write, count;
    _Atomic int ended, cancel, finished, state, started;
    _Atomic uint64_t received, decoded, played;
    _Atomic uint32_t underruns;
    uint32_t format, in_rate, in_channels, rate, capacity, startup, resume, id;
};

typedef struct {
    uint64_t received, decoded, played;
    uint32_t state, sample_rate, buffered, capacity, underruns, reserved;
} StreamStats;

typedef struct { uint64_t frames_mixed; uint32_t sounds, voices; float peak, rms; } Stats;
typedef struct { uint64_t received, read, dropped; uint32_t rate, channels, buffered, capacity; } CaptureStats;

typedef struct {
    ma_context context;
    ma_engine core;
    ma_device device, input;
    ma_mutex lock;
    ma_device_info *devices[2];
    uint32_t device_count[2];
    int selected[2];
    int has_context, has_device, has_input, started, silent;
    Sound *sounds;
    uint32_t sound_count;
    Group **groups;
    uint32_t group_count;
    Voice voices[MAX_VOICES];
    Stream *streams[MAX_VOICES];
    uint32_t stream_generation;
    uint32_t rate, channels;
    Stats stats;
    float *tap;
    uint32_t tap_capacity, tap_write, tap_count;
    ma_pcm_rb capture;
    int has_capture;
    uint32_t capture_channels, capture_capacity;
    _Atomic uint64_t capture_received, capture_read, capture_dropped;
} Engine;

static float clampf(float v, float low, float high) { return v != v ? low : v < low ? low : v > high ? high : v; }

/* --- Voices --- */

static void clear_voice(Voice *v) {
    if (!v->active) return;
    ma_sound_uninit(&v->node);
    ma_audio_buffer_ref_uninit(&v->buffer);
    v->active = 0;
}

static void reap(Engine *e) {
    uint32_t n = 0;
    for (int i = 0; i < MAX_VOICES; i++) {
        Voice *v = &e->voices[i];
        if (v->active && !ma_sound_is_playing(&v->node) && ma_sound_at_end(&v->node)) clear_voice(v);
        n += (uint32_t)(v->active + (e->streams[i] != NULL));
    }
    e->stats.voices = n;
}

static ma_result start_voice_node(Engine *e, Voice *v, uint32_t group) {
    ma_result r = ma_sound_init_from_data_source(&e->core, &v->buffer,
        MA_SOUND_FLAG_NO_SPATIALIZATION | MA_SOUND_FLAG_NO_PITCH, &e->groups[group]->node, &v->node);
    if (r != MA_SUCCESS) return r;
    ma_sound_set_looping(&v->node, v->loop ? MA_TRUE : MA_FALSE);
    ma_sound_set_pan(&v->node, v->pan);
    ma_sound_set_volume(&v->node, v->volume);
    v->group = group;
    return MA_SUCCESS;
}

static Voice *find_voice(Engine *e, uint32_t id) {
    uint32_t slot = id & ((1u << SLOT_BITS) - 1);
    if (slot == 0 || slot > MAX_VOICES) return NULL;
    Voice *v = &e->voices[slot - 1];
    return v->active && v->generation == id >> SLOT_BITS ? v : NULL;
}

/* --- Streams --- */

static void finish_state(Stream *s, int to) {
    int from = atomic_load(&s->state);
    while (from < S_ENDED && !atomic_compare_exchange_weak(&s->state, &from, to)) {}
}

static ma_result stream_read(ma_data_source *source, void *out, ma_uint64 frames, ma_uint64 *done) {
    Stream *s = ((StreamSource *)source)->stream;
    float *to = out;
    *done = 0;
    if (to == NULL) return MA_NOT_IMPLEMENTED;
    memset(to, 0, (size_t)frames * 2 * sizeof(float));
    int state = atomic_load(&s->state);
    if (state >= S_ENDED) return MA_AT_END;
    uint32_t ready = ma_pcm_rb_available_read(&s->ring);
    /* A short read before the end of the input is known is an underrun, not the end. */
    int finished = atomic_load(&s->finished);
    if (state == S_BUFFERING) {
        uint32_t need = atomic_load(&s->started) ? s->resume : s->startup;
        if (ready >= need || (finished && ready > 0)) {
            if (atomic_compare_exchange_strong(&s->state, &state, S_PLAYING)) state = S_PLAYING;
            atomic_store(&s->started, 1);
        } else if (finished) {
            finish_state(s, S_ENDED);
            return MA_AT_END;
        }
    }
    if (state != S_PLAYING) { *done = frames; return MA_SUCCESS; }
    uint32_t total = 0;
    while (total < frames) {
        uint32_t n = (uint32_t)(frames - total);
        void *from;
        if (ma_pcm_rb_acquire_read(&s->ring, &n, &from) != MA_SUCCESS || n == 0) break;
        memcpy(to + total * 2, from, n * 2 * sizeof(float));
        if (ma_pcm_rb_commit_read(&s->ring, n) != MA_SUCCESS) break;
        total += n;
    }
    atomic_fetch_add(&s->played, total);
    if (finished && ma_pcm_rb_available_read(&s->ring) == 0) {
        finish_state(s, S_ENDED);
        *done = total;
        return total == 0 ? MA_AT_END : MA_SUCCESS;
    }
    if (total < frames) {
        int playing = S_PLAYING;
        if (atomic_compare_exchange_strong(&s->state, &playing, S_BUFFERING)) atomic_fetch_add(&s->underruns, 1);
    }
    *done = frames;
    return MA_SUCCESS;
}

static ma_result stream_format(ma_data_source *source, ma_format *format, ma_uint32 *channels, ma_uint32 *rate, ma_channel *map, size_t cap) {
    if (format) *format = ma_format_f32;
    if (channels) *channels = 2;
    if (rate) *rate = ((StreamSource *)source)->stream->rate;
    if (map) ma_channel_map_init_standard(ma_standard_channel_map_default, map, cap, 2);
    return MA_SUCCESS;
}

static ma_data_source_vtable stream_vtable = { stream_read, NULL, stream_format, NULL, NULL, NULL, 0 };

/* Waits for input. Returns 0 at its end or when the stream closes. */
static size_t take_input(Stream *s, void *out, size_t want) {
    size_t total = 0;
    /* Raw samples go on as they come; a decoder wants a block. */
    size_t least = s->format == F_PCM ? 1 : want < 2048 ? want : 2048;
    ma_mutex_lock(&s->lock);
    while (total < least) {
        while (s->count == 0 && !atomic_load(&s->ended) && !atomic_load(&s->cancel)) {
            ma_mutex_unlock(&s->lock);
            ma_event_wait(&s->wake);
            ma_mutex_lock(&s->lock);
        }
        if (atomic_load(&s->cancel) || s->count == 0) break;
        size_t n = want - total < s->count ? want - total : s->count;
        if (n > INPUT_BYTES - s->read) n = INPUT_BYTES - s->read;
        memcpy((uint8_t *)out + total, s->input + s->read, n);
        s->read = (s->read + n) % INPUT_BYTES;
        s->count -= n;
        total += n;
    }
    ma_mutex_unlock(&s->lock);
    return total;
}

static ma_result decoder_read(ma_decoder *d, void *out, size_t want, size_t *got) {
    Stream *s = d->pUserData;
    size_t n = want == 0 ? 0 : take_input(s, out, want);
    if (got) *got = n;
    return n > 0 || want == 0 ? MA_SUCCESS : atomic_load(&s->cancel) ? MA_CANCELLED : MA_AT_END;
}

static ma_result decoder_seek(ma_decoder *d, ma_int64 offset, ma_seek_origin origin) {
    uint8_t scratch[4096];
    if (origin != ma_seek_origin_current || offset < 0) return MA_NOT_IMPLEMENTED;
    while (offset > 0) {
        size_t got = take_input(d->pUserData, scratch, offset < 4096 ? (size_t)offset : 4096);
        if (got == 0) return MA_AT_END;
        offset -= (ma_int64)got;
    }
    return MA_SUCCESS;
}

static ma_thread_result MA_THREADCALL stream_worker(void *data) {
    Stream *s = data;
    ma_decoder decoder;
    ma_data_converter converter;
    float pcm[CHUNK * 2];
    size_t have = 0, frame = s->in_channels * sizeof(float);
    int is_pcm = s->format == F_PCM, draining = 0;
    ma_uint64 tail = 0;
    ma_result r;
    if (is_pcm) {
        ma_data_converter_config c = ma_data_converter_config_init(ma_format_f32, ma_format_f32, s->in_channels, 2, s->in_rate, s->rate);
        r = ma_data_converter_init(&c, NULL, &converter);
        if (r == MA_SUCCESS) tail = ma_data_converter_get_output_latency(&converter);
    } else {
        ma_decoder_config c = ma_decoder_config_init(ma_format_f32, 2, s->rate);
        c.encodingFormat = s->format == F_MP3 ? ma_encoding_format_mp3 : ma_encoding_format_flac;
        r = ma_decoder_init(decoder_read, decoder_seek, s, &c, &decoder);
    }
    if (r != MA_SUCCESS) {
        if (!atomic_load(&s->cancel)) finish_state(s, S_FAILED);
        return (ma_thread_result)0;
    }
    int from = S_INITIALIZING;
    atomic_compare_exchange_strong(&s->state, &from, S_BUFFERING);
    while (!atomic_load(&s->cancel)) {
        uint32_t room = ma_pcm_rb_available_write(&s->ring);
        if (room == 0) { ma_sleep(1); continue; }
        uint32_t n = room < CHUNK ? room : CHUNK;
        void *to;
        if (ma_pcm_rb_acquire_write(&s->ring, &n, &to) != MA_SUCCESS || n == 0) { finish_state(s, S_FAILED); break; }
        ma_uint64 made = 0;
        int end = 0;
        if (is_pcm) {
            if (!draining && have < frame) {
                size_t got = take_input(s, (uint8_t *)pcm + have, CHUNK * frame - have);
                if (got == 0) draining = 1;
                have += got;
            }
            ma_uint64 in = have / frame, out = n;
            if (in > 0) {
                r = ma_data_converter_process_pcm_frames(&converter, pcm, &in, to, &out);
                have -= (size_t)in * frame;
                memmove(pcm, (uint8_t *)pcm + in * frame, have);
                made = out;
            } else if (draining) {
                /* Silence pushes the last frames out of the resampler. */
                in = CHUNK;
                if (out > tail) out = tail;
                if (out > 0) r = ma_data_converter_process_pcm_frames(&converter, NULL, &in, to, &out);
                tail -= out;
                made = out;
                end = out == 0;
            }
        } else {
            r = ma_decoder_read_pcm_frames(&decoder, to, n, &made);
            end = made == 0;
            if (r == MA_AT_END) r = MA_SUCCESS;
        }
        if (made > 0) {
            ma_pcm_rb_commit_write(&s->ring, (uint32_t)made);
            atomic_fetch_add(&s->decoded, made);
        }
        if (atomic_load(&s->cancel)) break;
        if (r != MA_SUCCESS) { finish_state(s, S_FAILED); break; }
        if (end) {
            if (atomic_load(&s->ended)) atomic_store(&s->finished, 1); else finish_state(s, S_FAILED);
            break;
        }
    }
    if (is_pcm) ma_data_converter_uninit(&converter, NULL); else ma_decoder_uninit(&decoder);
    return (ma_thread_result)0;
}

static Stream **find_stream(Engine *e, uint32_t id) {
    for (int i = 0; i < MAX_VOICES; i++) if (e->streams[i] && e->streams[i]->id == id) return &e->streams[i];
    return NULL;
}

static void free_stream(Stream *s) {
    ma_data_source_uninit(&s->source);
    ma_pcm_rb_uninit(&s->ring);
    ma_event_uninit(&s->wake);
    ma_mutex_uninit(&s->lock);
    free(s->input);
    free(s);
}

static uint32_t to_frames(uint32_t ms, uint32_t rate) { return (uint32_t)(((uint64_t)ms * rate + 999) / 1000); }

/* --- Mixing --- */

static void read_core(Engine *e, float *out, uint32_t frames) {
    ma_uint64 got = 0;
    if (ma_engine_read_pcm_frames(&e->core, out, frames, &got) != MA_SUCCESS) got = 0;
    if (got < frames) memset(out + got * 2, 0, (size_t)(frames - got) * 2 * sizeof(float));
}

static void mix(Engine *e, float *out, uint32_t frames, uint32_t channels) {
    size_t samples = (size_t)frames * channels;
    memset(out, 0, samples * sizeof(float));
    if (e->started) {
        float two[2048];
        for (uint32_t at = 0; at < frames;) {
            uint32_t n = frames - at < 1024 ? frames - at : 1024;
            read_core(e, two, n);
            for (uint32_t i = 0; i < n; i++) {
                float l = two[i * 2], r = two[i * 2 + 1], *to = out + (size_t)(at + i) * channels;
                if (channels == 1) to[0] = clampf((l + r) * 0.5f, -1, 1); else { to[0] = l; to[1] = r; }
                if (e->tap) {
                    e->tap[e->tap_write * 2] = to[0];
                    e->tap[e->tap_write * 2 + 1] = channels > 1 ? to[1] : to[0];
                    e->tap_write = (e->tap_write + 1) % e->tap_capacity;
                    if (e->tap_count < e->tap_capacity) e->tap_count++;
                }
            }
            at += n;
        }
    }
    double sum = 0;
    float peak = 0;
    for (size_t i = 0; i < samples; i++) {
        float a = fabsf(out[i]);
        if (a > peak) peak = a;
        sum += (double)out[i] * out[i];
    }
    e->stats.frames_mixed += frames;
    e->stats.peak = peak;
    e->stats.rms = samples ? (float)sqrt(sum / (double)samples) : 0;
    reap(e);
}

/* The calls that hold the lock are short, so the callback waits for them. */
static void on_playback(ma_device *device, void *out, const void *in, ma_uint32 frames) {
    Engine *e = device->pUserData;
    (void)in;
    ma_mutex_lock(&e->lock);
    mix(e, out, frames, device->playback.channels);
    ma_mutex_unlock(&e->lock);
}

static void on_capture(ma_device *device, void *out, const void *in, ma_uint32 frames) {
    Engine *e = device->pUserData;
    (void)out;
    uint32_t total = 0;
    while (total < frames) {
        ma_uint32 n = frames - total;
        void *to;
        if (ma_pcm_rb_acquire_write(&e->capture, &n, &to) != MA_SUCCESS || n == 0) break;
        memcpy(to, (const float *)in + (size_t)total * e->capture_channels, (size_t)n * e->capture_channels * sizeof(float));
        ma_pcm_rb_commit_write(&e->capture, n);
        total += n;
    }
    atomic_fetch_add(&e->capture_received, frames);
    atomic_fetch_add(&e->capture_dropped, frames - total);
}

#if defined(__linux__)
static void quiet(const char *file, int line, const char *function, int err, const char *fmt, ...) {
    (void)file; (void)line; (void)function; (void)err; (void)fmt;
}
#endif

static int open_context(Engine *e) {
    if (e->has_context) return OK;
    ma_backend none[] = { ma_backend_null };
#if defined(__linux__)
    ma_backend real[] = { ma_backend_pulseaudio, ma_backend_alsa };
    ma_uint32 count = 2;
#elif defined(__APPLE__)
    ma_backend real[] = { ma_backend_coreaudio };
    ma_uint32 count = 1;
#else
    ma_backend *real = NULL;
    ma_uint32 count = 0;
#endif
    if (ma_context_init(e->silent ? none : real, e->silent ? 1 : count, NULL, &e->context) != MA_SUCCESS) return DEVICE;
    e->has_context = 1;
#if defined(__linux__)
    /* libasound writes its errors to stderr, over the app's screen. */
    if (e->context.backend == ma_backend_alsa) {
        ma_proc set = ma_dlsym(ma_context_get_log(&e->context), e->context.alsa.asoundSO, "snd_lib_error_set_handler");
        if (set) ((int (*)(void (*)(const char *, int, const char *, int, const char *, ...)))set)(quiet);
    }
#endif
    return OK;
}

/* --- Calls from Blood. An engine is its address; 0 is none. --- */

#define ENGINE(h) Engine *e = (Engine *)(uintptr_t)(h)

static int32_t add_group(Engine *e, const uint8_t *name, size_t len, uint32_t *id) {
    for (uint32_t i = 0; i < e->group_count; i++)
        if (strlen(e->groups[i]->name) == len && memcmp(e->groups[i]->name, name, len) == 0) { *id = i; return OK; }
    Group **more = realloc(e->groups, (e->group_count + 1) * sizeof(Group *));
    if (!more) return NO_SPACE;
    e->groups = more;
    Group *g = calloc(1, sizeof(Group));
    char *copy = g ? malloc(len + 1) : NULL;
    if (!copy) { free(g); return NO_SPACE; }
    memcpy(copy, name, len);
    copy[len] = 0;
    g->name = copy;
    g->volume = 1;
    if (ma_sound_group_init(&e->core, 0, NULL, &g->node) != MA_SUCCESS) { free(copy); free(g); return DEVICE; }
    e->groups[e->group_count] = g;
    *id = e->group_count++;
    return OK;
}

uint64_t otb_audio_create(uint32_t rate, uint32_t channels, int32_t silent) {
    if (channels == 0) channels = 2;
    if (channels > MA_MAX_CHANNELS) return 0;
    Engine *e = calloc(1, sizeof(Engine));
    if (!e) return 0;
    ma_engine_config c = ma_engine_config_init();
    c.noDevice = MA_TRUE;
    c.channels = 2;
    c.sampleRate = rate ? rate : 48000;
    if (ma_engine_init(&c, &e->core) != MA_SUCCESS) { free(e); return 0; }
    ma_mutex_init(&e->lock);
    e->rate = ma_engine_get_sample_rate(&e->core);
    e->channels = channels;
    e->silent = silent;
    e->selected[0] = e->selected[1] = -1;
    uint32_t id;
    add_group(e, (const uint8_t *)"default", 7, &id);
    return (uint64_t)(uintptr_t)e;
}

uint32_t otb_audio_rate(uint64_t h) { ENGINE(h); return e->rate; }

int32_t otb_audio_start(uint64_t h, uint32_t period_frames, uint32_t period_ms, uint32_t periods, int32_t conservative, int32_t exclusive) {
    ENGINE(h);
    if (e->has_device) { ma_mutex_lock(&e->lock); e->started = 1; ma_mutex_unlock(&e->lock); return OK; }
    int r = open_context(e);
    if (r != OK) return r;
    ma_device_config c = ma_device_config_init(ma_device_type_playback);
    c.sampleRate = e->rate;
    c.periodSizeInFrames = period_frames;
    c.periodSizeInMilliseconds = period_ms;
    c.periods = periods;
    c.performanceProfile = conservative ? ma_performance_profile_conservative : ma_performance_profile_low_latency;
    c.playback.format = ma_format_f32;
    c.playback.channels = e->channels;
    c.playback.shareMode = exclusive ? ma_share_mode_exclusive : ma_share_mode_shared;
    c.playback.pDeviceID = e->selected[0] >= 0 ? &e->devices[0][e->selected[0]].id : NULL;
    c.dataCallback = on_playback;
    c.pUserData = e;
    if (ma_device_init(&e->context, &c, &e->device) != MA_SUCCESS) return DEVICE;
    int was = e->started;
    e->started = 1;
    if (ma_device_start(&e->device) != MA_SUCCESS) {
        ma_device_uninit(&e->device);
        e->started = was;
        return DEVICE;
    }
    e->has_device = 1;
    return OK;
}

int32_t otb_audio_start_mixer(uint64_t h, int32_t on) {
    ENGINE(h);
    ma_mutex_lock(&e->lock);
    e->started = on;
    ma_mutex_unlock(&e->lock);
    return OK;
}

int32_t otb_audio_stop(uint64_t h) {
    ENGINE(h);
    otb_audio_start_mixer(h, 0);
    if (e->has_device) ma_device_uninit(&e->device);
    e->has_device = 0;
    return OK;
}

/* The name of the sound system in use. */
uint32_t otb_audio_backend(uint64_t h, uint8_t *out, size_t cap) {
    ENGINE(h);
    if (!e->has_context) return 0;
    const char *name = ma_get_backend_name(e->context.backend);
    size_t n = strlen(name) < cap ? strlen(name) : cap;
    memcpy(out, name, n);
    return (uint32_t)n;
}

int32_t otb_audio_load(uint64_t h, const uint8_t *data, size_t len, uint32_t *id) {
    ENGINE(h);
    if (len == 0) return INVALID;
    ma_decoder_config c = ma_decoder_config_init(ma_format_f32, 0, 0);
    ma_decoder d;
    if (ma_decoder_init_memory(data, len, &c, &d) != MA_SUCCESS) return DECODE;
    Sound s = { .channels = d.outputChannels, .rate = d.outputSampleRate, .loaded = 1 };
    ma_uint64 cap = 0;
    int bad = s.channels == 0 || s.rate == 0;
    while (!bad) {
        if (s.frames == cap) {
            cap = cap ? cap * 2 : 48000;
            float *more = realloc(s.samples, (size_t)(cap * s.channels) * sizeof(float));
            if (!more) { ma_decoder_uninit(&d); free(s.samples); return NO_SPACE; }
            s.samples = more;
        }
        ma_uint64 got = 0;
        ma_result r = ma_decoder_read_pcm_frames(&d, s.samples + s.frames * s.channels, cap - s.frames, &got);
        s.frames += got;
        if (r != MA_SUCCESS && r != MA_AT_END) bad = 1;
        if (r == MA_AT_END || got == 0) break;
    }
    ma_decoder_uninit(&d);
    if (bad) { free(s.samples); return DECODE; }
    if (s.frames > 0) {
        float *fit = realloc(s.samples, (size_t)(s.frames * s.channels) * sizeof(float));
        if (fit) s.samples = fit;
    }
    Sound *more = realloc(e->sounds, (e->sound_count + 1) * sizeof(Sound));
    if (!more) { free(s.samples); return NO_SPACE; }
    e->sounds = more;
    e->sounds[e->sound_count++] = s;
    e->stats.sounds++;
    *id = e->sound_count;
    return OK;
}

int32_t otb_audio_unload(uint64_t h, uint32_t id) {
    ENGINE(h);
    if (id == 0 || id > e->sound_count || !e->sounds[id - 1].loaded) return NOT_FOUND;
    ma_mutex_lock(&e->lock);
    for (int i = 0; i < MAX_VOICES; i++) if (e->voices[i].active && e->voices[i].sound == id) clear_voice(&e->voices[i]);
    reap(e);
    ma_mutex_unlock(&e->lock);
    free(e->sounds[id - 1].samples);
    e->sounds[id - 1] = (Sound){ 0 };
    e->stats.sounds--;
    return OK;
}

int32_t otb_audio_group(uint64_t h, const uint8_t *name, size_t len, uint32_t *id) {
    ENGINE(h);
    ma_mutex_lock(&e->lock);
    int32_t r = add_group(e, name, len, id);
    ma_mutex_unlock(&e->lock);
    return r;
}

int32_t otb_audio_play(uint64_t h, uint32_t sound, float volume, float pan, int32_t loop, uint32_t group, uint32_t *id) {
    ENGINE(h);
    if (sound == 0 || sound > e->sound_count || !e->sounds[sound - 1].loaded) return NOT_FOUND;
    if (group >= e->group_count) return INVALID;
    ma_mutex_lock(&e->lock);
    reap(e);
    int32_t r = NO_SPACE;
    for (int i = 0; i < MAX_VOICES && e->stats.voices < MAX_VOICES; i++) {
        Voice *v = &e->voices[i];
        if (v->active) continue;
        Sound *s = &e->sounds[sound - 1];
        r = DEVICE;
        if (ma_audio_buffer_ref_init(ma_format_f32, s->channels, s->samples, s->frames, &v->buffer) != MA_SUCCESS) break;
        v->buffer.sampleRate = s->rate;
        v->volume = clampf(volume, 0, 4);
        v->pan = clampf(pan, -1, 1);
        v->loop = loop;
        v->sound = sound;
        if (start_voice_node(e, v, group) != MA_SUCCESS) { ma_audio_buffer_ref_uninit(&v->buffer); break; }
        v->active = 1;
        if (ma_sound_start(&v->node) != MA_SUCCESS) { clear_voice(v); break; }
        /* Generation 0 is never given out, so voice 0 is no voice. */
        v->generation = v->generation >= UINT32_MAX >> SLOT_BITS ? 1 : v->generation + 1;
        *id = v->generation << SLOT_BITS | (uint32_t)(i + 1);
        r = OK;
        break;
    }
    reap(e);
    ma_mutex_unlock(&e->lock);
    return r;
}

/* What: 0 stop, 1 volume, 2 pan, 3 whether it plays. */
int32_t otb_audio_voice(uint64_t h, uint32_t id, uint32_t what, float value) {
    ENGINE(h);
    ma_mutex_lock(&e->lock);
    reap(e);
    Voice *v = find_voice(e, id);
    int32_t r = v ? OK : NOT_FOUND;
    if (v && what == 0) clear_voice(v);
    if (v && what == 1) ma_sound_set_volume(&v->node, v->volume = clampf(value, 0, 4));
    if (v && what == 2) ma_sound_set_pan(&v->node, v->pan = clampf(value, -1, 1));
    reap(e);
    ma_mutex_unlock(&e->lock);
    return r;
}

int32_t otb_audio_voice_group(uint64_t h, uint32_t id, uint32_t group) {
    ENGINE(h);
    if (group >= e->group_count) return INVALID;
    ma_mutex_lock(&e->lock);
    Voice *v = find_voice(e, id);
    int32_t r = v ? OK : NOT_FOUND;
    if (v && ma_node_attach_output_bus(&v->node, 0, &e->groups[group]->node, 0) != MA_SUCCESS) r = DEVICE;
    if (r == OK) v->group = group;
    ma_mutex_unlock(&e->lock);
    return r;
}

int32_t otb_audio_group_volume(uint64_t h, uint32_t group, float volume) {
    ENGINE(h);
    if (group >= e->group_count) return INVALID;
    e->groups[group]->volume = clampf(volume, 0, 4);
    ma_sound_group_set_volume(&e->groups[group]->node, e->groups[group]->volume);
    return OK;
}

int32_t otb_audio_master_volume(uint64_t h, float volume) {
    ENGINE(h);
    return ma_engine_set_volume(&e->core, clampf(volume, 0, 4)) == MA_SUCCESS ? OK : DEVICE;
}

/* Mixes without a device. `len` counts samples. */
int32_t otb_audio_mix(uint64_t h, float *out, size_t len, uint32_t channels) {
    ENGINE(h);
    if (channels == 0) return INVALID;
    ma_mutex_lock(&e->lock);
    mix(e, out, (uint32_t)(len / channels), channels);
    ma_mutex_unlock(&e->lock);
    return OK;
}

int32_t otb_audio_tap(uint64_t h, uint32_t capacity) {
    ENGINE(h);
    float *next = capacity ? calloc(capacity, 2 * sizeof(float)) : NULL;
    if (capacity && !next) return NO_SPACE;
    ma_mutex_lock(&e->lock);
    float *old = e->tap;
    e->tap = next;
    e->tap_capacity = capacity;
    e->tap_write = e->tap_count = 0;
    ma_mutex_unlock(&e->lock);
    free(old);
    return OK;
}

/* The newest frames of the mix, in stereo. Returns how many. */
uint32_t otb_audio_read_tap(uint64_t h, float *out, size_t len) {
    ENGINE(h);
    ma_mutex_lock(&e->lock);
    uint32_t n = (uint32_t)(len / 2);
    if (n > e->tap_count) n = e->tap_count;
    for (uint32_t i = 0; i < n; i++) {
        uint32_t at = (e->tap_write + e->tap_capacity - n + i) % e->tap_capacity;
        out[i * 2] = e->tap[at * 2];
        out[i * 2 + 1] = e->tap[at * 2 + 1];
    }
    ma_mutex_unlock(&e->lock);
    return n;
}

void otb_audio_stats(uint64_t h, Stats *out) {
    ENGINE(h);
    ma_mutex_lock(&e->lock);
    reap(e);
    *out = e->stats;
    ma_mutex_unlock(&e->lock);
}

/* kind: 0 playback, 1 capture. */
int32_t otb_audio_refresh(uint64_t h, uint32_t kind) {
    ENGINE(h);
    int r = open_context(e);
    if (r != OK) return r;
    ma_device_info *play, *record;
    ma_uint32 plays, records;
    if (ma_context_get_devices(&e->context, &play, &plays, &record, &records) != MA_SUCCESS) return DEVICE;
    ma_device_info *from = kind ? record : play;
    ma_uint32 n = kind ? records : plays;
    ma_device_info *copy = malloc((n ? n : 1) * sizeof(ma_device_info));
    if (!copy) return NO_SPACE;
    if (n) memcpy(copy, from, n * sizeof(ma_device_info));
    free(e->devices[kind]);
    e->devices[kind] = copy;
    e->device_count[kind] = n;
    if (e->selected[kind] >= (int)n) e->selected[kind] = -1;
    return (int32_t)n;
}

int32_t otb_audio_device(uint64_t h, uint32_t kind, uint32_t index, uint8_t *out, size_t cap, uint32_t *is_default) {
    ENGINE(h);
    if (index >= e->device_count[kind]) return NOT_FOUND;
    ma_device_info *d = &e->devices[kind][index];
    size_t n = strlen(d->name) < cap ? strlen(d->name) : cap;
    memcpy(out, d->name, n);
    *is_default = d->isDefault;
    return (int32_t)n;
}

/* index -1 goes back to the default device. */
int32_t otb_audio_select(uint64_t h, uint32_t kind, int32_t index) {
    ENGINE(h);
    if (index >= (int32_t)e->device_count[kind]) return NOT_FOUND;
    e->selected[kind] = index < 0 ? -1 : index;
    return OK;
}

int32_t otb_audio_stop_capture(uint64_t h) {
    ENGINE(h);
    if (e->has_input) ma_device_uninit(&e->input);
    e->has_input = 0;
    return OK;
}

static void free_capture(Engine *e) {
    if (e->has_capture) ma_pcm_rb_uninit(&e->capture);
    e->has_capture = 0;
}

int32_t otb_audio_start_capture(uint64_t h, uint32_t channels, uint32_t capacity) {
    ENGINE(h);
    if (channels == 0 || channels > MA_MAX_CHANNELS || capacity == 0) return INVALID;
    if (e->has_input) return OK;
    int r = open_context(e);
    if (r != OK) return r;
    free_capture(e);
    if (ma_pcm_rb_init(ma_format_f32, channels, capacity, NULL, NULL, &e->capture) != MA_SUCCESS) return NO_SPACE;
    e->has_capture = 1;
    e->capture_channels = channels;
    e->capture_capacity = capacity;
    atomic_store(&e->capture_received, 0);
    atomic_store(&e->capture_read, 0);
    atomic_store(&e->capture_dropped, 0);
    ma_device_config c = ma_device_config_init(ma_device_type_capture);
    c.sampleRate = e->rate;
    c.capture.format = ma_format_f32;
    c.capture.channels = channels;
    c.capture.pDeviceID = e->selected[1] >= 0 ? &e->devices[1][e->selected[1]].id : NULL;
    c.dataCallback = on_capture;
    c.pUserData = e;
    if (ma_device_init(&e->context, &c, &e->input) != MA_SUCCESS) return DEVICE;
    if (ma_device_start(&e->input) != MA_SUCCESS) { ma_device_uninit(&e->input); return DEVICE; }
    e->has_input = 1;
    return OK;
}

/* Returns frames; what was captured stays readable after a stop. */
uint32_t otb_audio_read_capture(uint64_t h, float *out, size_t len) {
    ENGINE(h);
    if (!e->has_capture) return 0;
    uint32_t want = (uint32_t)(len / e->capture_channels), total = 0;
    while (total < want) {
        ma_uint32 n = want - total;
        void *from;
        if (ma_pcm_rb_acquire_read(&e->capture, &n, &from) != MA_SUCCESS || n == 0) break;
        memcpy(out + (size_t)total * e->capture_channels, from, (size_t)n * e->capture_channels * sizeof(float));
        ma_pcm_rb_commit_read(&e->capture, n);
        total += n;
    }
    atomic_fetch_add(&e->capture_read, total);
    return total;
}

void otb_audio_capture_stats(uint64_t h, CaptureStats *out) {
    ENGINE(h);
    *out = (CaptureStats){ atomic_load(&e->capture_received), atomic_load(&e->capture_read), atomic_load(&e->capture_dropped),
        e->rate, e->capture_channels, e->has_capture ? ma_pcm_rb_available_read(&e->capture) : 0, e->capture_capacity };
}

int32_t otb_audio_open_stream(uint64_t h, uint32_t format, uint32_t rate, uint32_t channels, uint32_t capacity_ms,
    uint32_t startup_ms, uint32_t resume_ms, float volume, float pan, uint32_t group, uint32_t *id) {
    ENGINE(h);
    if (format < F_MP3 || format > F_PCM || group >= e->group_count) return INVALID;
    if (format == F_PCM && (channels < 1 || channels > 2 || rate < 8000 || rate > 192000)) return INVALID;
    if (capacity_ms == 0 || capacity_ms > 60000 || startup_ms > capacity_ms || resume_ms > capacity_ms) return INVALID;
    int slot = -1;
    ma_mutex_lock(&e->lock);
    reap(e);
    if (e->stats.voices < MAX_VOICES) for (int i = MAX_VOICES - 1; i >= 0; i--) if (!e->streams[i]) slot = i;
    ma_mutex_unlock(&e->lock);
    if (slot < 0) return NO_SPACE;
    Stream *s = calloc(1, sizeof(Stream));
    if (!s) return NO_SPACE;
    s->input = malloc(INPUT_BYTES);
    s->format = format;
    s->in_rate = rate;
    s->in_channels = format == F_PCM ? channels : 2;
    s->rate = e->rate;
    s->capacity = to_frames(capacity_ms, e->rate);
    s->startup = to_frames(startup_ms, e->rate);
    s->resume = to_frames(resume_ms, e->rate);
    s->source.stream = s;
    if (!s->input || ma_pcm_rb_init(ma_format_f32, 2, s->capacity, NULL, NULL, &s->ring) != MA_SUCCESS) { free(s->input); free(s); return NO_SPACE; }
    ma_mutex_init(&s->lock);
    ma_event_init(&s->wake);
    ma_data_source_config c = ma_data_source_config_init();
    c.vtable = &stream_vtable;
    ma_data_source_init(&c, &s->source);
    ma_mutex_lock(&e->lock);
    ma_result r = ma_sound_init_from_data_source(&e->core, &s->source, MA_SOUND_FLAG_NO_SPATIALIZATION | MA_SOUND_FLAG_NO_PITCH,
        &e->groups[group]->node, &s->node);
    if (r == MA_SUCCESS) {
        ma_sound_set_pan(&s->node, clampf(pan, -1, 1));
        ma_sound_set_volume(&s->node, clampf(volume, 0, 4));
        if (ma_thread_create(&s->worker, ma_thread_priority_normal, 0, stream_worker, s, NULL) != MA_SUCCESS) {
            ma_sound_uninit(&s->node);
            r = MA_ERROR;
        } else {
            ma_sound_start(&s->node);
            e->stream_generation = e->stream_generation == UINT32_MAX ? 1 : e->stream_generation + 1;
            *id = s->id = e->stream_generation;
            e->streams[slot] = s;
            reap(e);
        }
    }
    ma_mutex_unlock(&e->lock);
    if (r != MA_SUCCESS) { free_stream(s); return DEVICE; }
    return OK;
}

/* Returns the bytes taken, 0 when the input buffer is full. */
int32_t otb_audio_write_stream(uint64_t h, uint32_t id, const uint8_t *data, size_t len) {
    ENGINE(h);
    Stream **slot = find_stream(e, id);
    if (!slot) return NOT_FOUND;
    Stream *s = *slot;
    if (atomic_load(&s->ended) || atomic_load(&s->state) >= S_ENDED) return INVALID;
    ma_mutex_lock(&s->lock);
    size_t n = INPUT_BYTES - s->count < len ? INPUT_BYTES - s->count : len;
    size_t first = INPUT_BYTES - s->write < n ? INPUT_BYTES - s->write : n;
    memcpy(s->input + s->write, data, first);
    memcpy(s->input, data + first, n - first);
    s->write = (s->write + n) % INPUT_BYTES;
    s->count += n;
    ma_mutex_unlock(&s->lock);
    atomic_fetch_add(&s->received, n);
    ma_event_signal(&s->wake);
    return (int32_t)n;
}

int32_t otb_audio_end_stream(uint64_t h, uint32_t id) {
    ENGINE(h);
    Stream **slot = find_stream(e, id);
    if (!slot) return NOT_FOUND;
    ma_mutex_lock(&(*slot)->lock);
    atomic_store(&(*slot)->ended, 1);
    ma_mutex_unlock(&(*slot)->lock);
    ma_event_signal(&(*slot)->wake);
    return OK;
}

int32_t otb_audio_close_stream(uint64_t h, uint32_t id) {
    ENGINE(h);
    Stream **slot = find_stream(e, id);
    if (!slot) return NOT_FOUND;
    Stream *s = *slot;
    ma_mutex_lock(&e->lock);
    finish_state(s, S_CANCELLED);
    ma_sound_uninit(&s->node);
    *slot = NULL;
    reap(e);
    ma_mutex_unlock(&e->lock);
    ma_mutex_lock(&s->lock);
    atomic_store(&s->cancel, 1);
    ma_mutex_unlock(&s->lock);
    ma_event_signal(&s->wake);
    ma_thread_wait(&s->worker);
    free_stream(s);
    return OK;
}

/* What: 1 volume, 2 pan, 3 group. */
int32_t otb_audio_set_stream(uint64_t h, uint32_t id, uint32_t what, float value) {
    ENGINE(h);
    Stream **slot = find_stream(e, id);
    if (!slot) return NOT_FOUND;
    if (what == 1) ma_sound_set_volume(&(*slot)->node, clampf(value, 0, 4));
    if (what == 2) ma_sound_set_pan(&(*slot)->node, clampf(value, -1, 1));
    if (what == 3) {
        uint32_t group = (uint32_t)value;
        if (group >= e->group_count) return INVALID;
        if (ma_node_attach_output_bus(&(*slot)->node, 0, &e->groups[group]->node, 0) != MA_SUCCESS) return DEVICE;
    }
    return OK;
}

/* Holds a stream where it is; its buffer stays. */
int32_t otb_audio_hold_stream(uint64_t h, uint32_t id, int32_t hold) {
    ENGINE(h);
    Stream **slot = find_stream(e, id);
    if (!slot) return NOT_FOUND;
    if (hold) ma_sound_stop(&(*slot)->node); else ma_sound_start(&(*slot)->node);
    return OK;
}

int32_t otb_audio_stream_stats(uint64_t h, uint32_t id, StreamStats *out) {
    ENGINE(h);
    Stream **slot = find_stream(e, id);
    if (!slot) return NOT_FOUND;
    Stream *s = *slot;
    *out = (StreamStats){ atomic_load(&s->received), atomic_load(&s->decoded), atomic_load(&s->played), (uint32_t)atomic_load(&s->state),
        s->rate, ma_pcm_rb_available_read(&s->ring), s->capacity, atomic_load(&s->underruns), 0 };
    return OK;
}

void otb_audio_destroy(uint64_t h) {
    ENGINE(h);
    otb_audio_stop(h);
    otb_audio_stop_capture(h);
    free_capture(e);
    for (int i = 0; i < MAX_VOICES; i++) {
        if (e->streams[i]) otb_audio_close_stream(h, e->streams[i]->id);
        clear_voice(&e->voices[i]);
    }
    for (uint32_t i = 0; i < e->group_count; i++) {
        ma_sound_group_uninit(&e->groups[i]->node);
        free(e->groups[i]->name);
        free(e->groups[i]);
    }
    for (uint32_t i = 0; i < e->sound_count; i++) free(e->sounds[i].samples);
    free(e->groups);
    free(e->sounds);
    free(e->tap);
    free(e->devices[0]);
    free(e->devices[1]);
    ma_engine_uninit(&e->core);
    if (e->has_context) ma_context_uninit(&e->context);
    ma_mutex_uninit(&e->lock);
    free(e);
}
