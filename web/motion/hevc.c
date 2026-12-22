// SPDX-License-Identifier: GPL-3.0-only
// Main 10 single-worker encoder. Kvazaar's zero-thread mode executes jobs
// synchronously. No shared memory, COOP/COEP or GPU codec is required.
#include "kvazaar.h"
#include <stdlib.h>
#include <string.h>

static const kvz_api *api;
static kvz_encoder *encoder;
static unsigned width, height;
static uint8_t *encoded;
static uint16_t *source;

void finish(void) {
  if (encoder) api->encoder_close(encoder);
  encoder = NULL;
  free(encoded); encoded = NULL;
  free(source); source = NULL;
}

uint16_t *start(unsigned w, unsigned h, int fps, int trc) {
  if (!w || !h || (w | h) & 1 || w > 16384 || h > 16384 || w*h > 64000000) return NULL;
  width = w; height = h;
  api = kvz_api_get(10);
  if (!api) return NULL;
  kvz_config *cfg = api->config_alloc();
  if (!cfg || !api->config_init(cfg)) return NULL;
  api->config_parse(cfg, "preset", "fast");
  cfg->width = w; cfg->height = h; cfg->input_bitdepth = 10;
  cfg->framerate_num = fps; cfg->framerate_denom = 1000;
  cfg->qp = 16; cfg->gop_len = 0; cfg->intra_period = 0;
  cfg->vui.transfer = trc;
  cfg->vui.colorprim = cfg->vui.colormatrix = trc == 1 ? 1 : 9;
  cfg->threads = cfg->owf = cfg->wpp = cfg->cpuid = 0;
  cfg->add_encoder_info = cfg->calc_psnr = 0;
  encoder = api->encoder_open(cfg);
  api->config_destroy(cfg);
  if (!encoder) return NULL;
  source = malloc(w*h*3);
  return source;
}

uint8_t *packet(void) { return encoded; }

uint32_t push(int index) {
  unsigned pw=(width+7)&~7u, ph=(height+7)&~7u;
  kvz_picture *pic=api->picture_alloc(pw,ph);
  if (!pic) return 0;
  pic->pts=index;
  const uint16_t *in=source;
  for (int c=0;c<3;c++){
    unsigned w=width>>(c!=0),h=height>>(c!=0);
    unsigned stride=pw>>(c!=0),rows=ph>>(c!=0);
    for (unsigned y=0;y<rows;y++){
      uint16_t *out=pic->data[c]+stride*y;
      memcpy(out,in+(y<h?y:h-1)*w,w*2);
      for(unsigned x=w;x<stride;x++) out[x]=out[w-1];
    }
    in+=w*h;
  }
  kvz_data_chunk *data=NULL;
  uint32_t len=0;
  int ok=api->encoder_encode(encoder,pic,&data,&len,NULL,NULL,NULL);
  api->picture_free(pic);
  free(encoded);
  encoded=ok && len ? malloc(len) : NULL;
  if(encoded){
    uint8_t *p=encoded;
    for(kvz_data_chunk *part=data;part;part=part->next){
      memcpy(p,part->data,part->len);
      p+=part->len;
    }
  }
  if (data) api->chunk_free(data);
  return encoded ? len : 0;
}
