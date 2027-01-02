/* A stand-in for a graphics driver, for tools/gpu_test.py on machines without one.
 *
 * Built three times: as libgbm.so.1 (-DGBM), libEGL.so.1 (-DEGL) and libGLESv2.so.2 (-DGLES). A
 * "GPU buffer" is a memfd. Mesa's software OpenGL does the drawing; glFlush copies the picture into
 * the memfd of the buffer it was drawn for. The test's compositor maps the same memfd.
 *
 * FAKE_GPU_BUFFERS=N lets only N buffers be made. */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

struct gbm_bo { int fd; uint32_t width, height; };

#ifdef GBM
void *gbm_create_device(int fd) { static int device; (void)fd; return &device; }
void gbm_device_destroy(void *device) { (void)device; }
static struct gbm_bo *make(uint32_t width, uint32_t height)
{
	static int made;
	const char *most = getenv("FAKE_GPU_BUFFERS");
	struct gbm_bo *bo;

	if (most && made >= atoi(most))
		return NULL;
	made++;
	bo = calloc(1, sizeof *bo);
	bo->width = width;
	bo->height = height;
	bo->fd = memfd_create("fake-gpu", MFD_CLOEXEC);
	if (ftruncate(bo->fd, (off_t)width * height * 4))
		return NULL;
	return bo;
}
struct gbm_bo *gbm_bo_create(void *device, uint32_t width, uint32_t height, uint32_t format, uint32_t flags)
{
	(void)device; (void)format; (void)flags;
	return make(width, height);
}
struct gbm_bo *gbm_bo_create_with_modifiers2(void *device, uint32_t width, uint32_t height, uint32_t format,
					     const uint64_t *modifiers, unsigned count, uint32_t flags)
{
	(void)device; (void)format; (void)flags;
	/* Linear only. */
	for (unsigned i = 0; i < count; i++)
		if (modifiers[i] == 0)
			return make(width, height);
	return NULL;
}
void gbm_bo_destroy(struct gbm_bo *bo) { close(bo->fd); free(bo); }
int gbm_bo_get_plane_count(struct gbm_bo *bo) { (void)bo; return 1; }
int gbm_bo_get_fd_for_plane(struct gbm_bo *bo, int plane) { (void)plane; return dup(bo->fd); }
uint32_t gbm_bo_get_stride_for_plane(struct gbm_bo *bo, int plane) { (void)plane; return bo->width * 4; }
uint32_t gbm_bo_get_offset(struct gbm_bo *bo, int plane) { (void)bo; (void)plane; return 0; }
uint64_t gbm_bo_get_modifier(struct gbm_bo *bo) { (void)bo; return 0; }
#endif

#ifdef EGL
static void *real(const char *name) { return dlsym(RTLD_NEXT, name); }
static void *display(unsigned platform, void *native, const int *attributes)
{
	void *(*get)(const char *) = real("eglGetProcAddress");
	void *(*platform_display)(unsigned, void *, const int *) = get("eglGetPlatformDisplayEXT");

	(void)platform; (void)native;
	return platform_display(0x31dd /* surfaceless */, NULL, attributes);
}
/* An "image" is the buffer: where to copy to, and its size. */
static void *create_image(void *dpy, void *context, unsigned target, void *buffer, const int *attributes)
{
	struct gbm_bo *image = calloc(1, sizeof *image);

	(void)dpy; (void)context; (void)target; (void)buffer;
	for (; attributes[0] != 0x3038; attributes += 2) {
		if (attributes[0] == 0x3057) image->width = attributes[1];
		if (attributes[0] == 0x3056) image->height = attributes[1];
		if (attributes[0] == 0x3272) image->fd = dup(attributes[1]);
	}
	return image;
}
static unsigned destroy_image(void *dpy, struct gbm_bo *image)
{
	(void)dpy;
	close(image->fd);
	free(image);
	return 1;
}
void *eglGetProcAddress(const char *name)
{
	void *(*get)(const char *) = real("eglGetProcAddress");

	if (!strcmp(name, "eglGetPlatformDisplayEXT")) return display;
	if (!strcmp(name, "eglCreateImageKHR")) return create_image;
	if (!strcmp(name, "eglDestroyImageKHR")) return destroy_image;
	if (!strcmp(name, "glEGLImageTargetRenderbufferStorageOES"))
		return dlsym(dlopen("libGLESv2.so.2", RTLD_NOW), "fake_bind_image");
	return get(name);
}
#endif

#ifdef GLES
static struct gbm_bo *bound, *of_frame[256];
static unsigned current;
static void *real(const char *name) { return dlsym(RTLD_NEXT, name); }
void fake_bind_image(unsigned target, void *image)
{
	void (*storage)(unsigned, unsigned, int, int) = real("glRenderbufferStorage");

	bound = image;
	storage(target, 0x8058, bound->width, bound->height);
}
void glBindFramebuffer(unsigned target, unsigned frame)
{
	void (*bind)(unsigned, unsigned) = real("glBindFramebuffer");

	current = frame;
	bind(target, frame);
}
void glFramebufferRenderbuffer(unsigned target, unsigned attachment, unsigned kind, unsigned store)
{
	void (*attach)(unsigned, unsigned, unsigned, unsigned) = real("glFramebufferRenderbuffer");

	of_frame[current % 256] = bound;
	attach(target, attachment, kind, store);
}
const unsigned char *glGetString(unsigned name)
{
	const unsigned char *(*get)(unsigned) = real("glGetString");

	return name == 0x1f01 ? (const unsigned char *)"Fake GPU" : get(name);
}
void glFlush(void)
{
	void (*read_pixels)(int, int, int, int, unsigned, unsigned, void *) = real("glReadPixels");
	struct gbm_bo *to = of_frame[current % 256];
	size_t bytes = (size_t)to->width * to->height * 4;
	uint8_t *memory = mmap(NULL, bytes, PROT_READ | PROT_WRITE, MAP_SHARED, to->fd, 0);

	read_pixels(0, 0, to->width, to->height, 0x1908, 0x1401, memory);
	for (size_t i = 0; i < bytes; i += 4) {
		uint8_t red = memory[i];
		memory[i] = memory[i + 2];
		memory[i + 2] = red;
	}
	munmap(memory, bytes);
}
#endif
