// SPDX-License-Identifier: GPL-3.0-only
// Single-use WASI reactor. Never opens a path or requests a thumbnail.
// LibRaw, distributed separately under LGPL-2.1, is built from unmodified source.
#include "libraw/libraw.h"
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <algorithm>

namespace {
constexpr uint32_t pixels_limit = 64 * 1024 * 1024;
constexpr uint32_t input_limit = 128 * 1024 * 1024;
int width, height;
// One isolated reactor per decode. Keep LibRaw's existing demosaiced plane
// alive until the caller has consumed it in strips, without a second WASM
// allocation the size of a full-precision photograph.
LibRaw raw;
float scale;
uint8_t srgb[65536];

bool too_large(unsigned w, unsigned h) {
    return !w || !h || w > 16384 || h > 16384 || w > pixels_limit / h;
}

uint8_t encode(float v) {
    return srgb[static_cast<unsigned>(std::clamp(v, 0.f, 65535.f) + .5f)];
}

int prepare() {
    auto &data = raw.imgdata;
    const int w = data.sizes.width, h = data.sizes.height, flip = data.sizes.flip;
    if (too_large(w,h)) return 2;
    if (!data.image || (data.idata.colors != 1 && data.idata.colors != 3)) return 4;
    width = flip & 4 ? h : w;
    height = flip & 4 ? w : h;
    for (unsigned i=0; i<65536; ++i) {
        const double x = i / 65535.;
        const double s = x <= .0031308 ? 12.92*x : 1.055*std::pow(x,1./2.4)-.055;
        srgb[i] = static_cast<uint8_t>(.5+255*s);
    }
    return 0;
}
}

extern "C" int read_rows(int first, int rows, uint8_t *out, float *linear) {
    if (!out || first<0 || first>=height || rows<1 || rows>height-first) return 4;
    const auto &data=raw.imgdata;
    const int w=data.sizes.width, h=data.sizes.height, flip=data.sizes.flip;
    for (int y=first; y<first+rows; ++y) {
        for (int x=0; x<width; ++x) {
            int sx = (flip&4) ? y : x, sy = (flip&4) ? x : y;
            if (flip&1) sx = w-1-sx;
            if (flip&2) sy = h-1-sy;
            const auto *p = data.image[sy*w+sx];
            float r=p[0], g=p[1], b=p[2];
            if (data.idata.colors == 1) g=b=r;
            // Match silvercellar/imaging.py's Rec.2020 conversion and restore
            // the neutral scale after LibRaw's non-clipping white balance.
            const float x0=scale*( 1.66049100f*r - .58764114f*g - .07284986f*b);
            const float x1=scale*(-.12455047f*r + 1.13289990f*g - .00834942f*b);
            const float x2=scale*(-.01815076f*r - .10057890f*g + 1.11872966f*b);
            if (linear) {
                *linear++ = x0/65535.f;
                *linear++ = x1/65535.f;
                *linear++ = x2/65535.f;
            }
            *out++ = encode(x0);
            *out++ = encode(x1);
            *out++ = encode(x2);
            *out++ = 255;
        }
    }
    return 0;
}

extern "C" int decode(void *input, uint32_t length) {
    if (!input || !length || length > input_limit) return 2;
    try {
        auto &data = raw.imgdata;
        data.rawparams.max_raw_memory_mb=512;
        if (raw.open_buffer(input,length) != LIBRAW_SUCCESS) return 1;
        if (too_large(data.sizes.width,data.sizes.height) ||
            too_large(data.sizes.raw_width,data.sizes.raw_height)) return 2;
        // Optional JPEG and Adobe SDK loaders may be compiled as empty stubs.
        // This build includes LibRaw's own lossless JPEG decoder.
        const char *codec=raw.unpack_function_name();
        if (!codec || std::strstr(codec,"lossy_dng_load_raw") ||
            std::strstr(codec,"kodak_jpeg_load_raw") || std::strstr(codec,"placeholder") ||
            std::strstr(codec,"deflate_dng_load_raw")) return 4;
        auto &p = data.params;
        p.output_color=8;  // Rec.2020
        p.output_bps=16;
        p.gamm[0]=p.gamm[1]=1.;
        p.use_camera_wb=1;
        p.use_auto_wb=0;
        p.no_auto_bright=1;
        p.adjust_maximum_thr=0.f;
        p.highlight=1;
        if (raw.unpack() != LIBRAW_SUCCESS) return 4;
        float low=INFINITY, high=0;
        for (int i=0; i<3; ++i) {
            float v=data.color.cam_mul[i];
            if (std::isfinite(v) && v>0) {
                low=std::min(low,v);
                high=std::max(high,v);
            }
        }
        scale=high>0 ? high/low : 1.f;
        if (!std::isfinite(scale)) return 4;
        if (raw.dcraw_process() != LIBRAW_SUCCESS) return 4;
        return prepare();
    } catch (const std::bad_alloc &) {
        return 3;
    } catch (...) {
        return 4;
    }
}
extern "C" int image_width() { return width; }
extern "C" int image_height() { return height; }
