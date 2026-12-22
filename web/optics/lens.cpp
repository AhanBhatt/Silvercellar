// SPDX-License-Identifier: GPL-3.0-only
// Channel-wise companion to silvercellar/optics.py. All optical operations
// are linear. The original sRGB bytes and a quantized depth plane share RGBA.
#include <algorithm>
#include <cmath>
#include <cstdint>
using std::max;
using std::min;
using std::clamp;

namespace {
using byte=uint8_t;
struct Params {
    float pitch,f,n,blades,swirl,soft,ca,distortion,flare,ghost,vig,focus,amount,ratio;
};
float linear[256],u[48],v[48];
byte encoded[65536];
bool initialized=false;
void init(const Params& p) {
    if(!initialized){
        for(int i=0;i<256;i++){
            float x=i/255.f;
            linear[i]=x<=.04045f?x/12.92f:powf((x+.055f)/1.055f,2.4f);
        }
        for(int i=0;i<65536;i++){
            double x=i/65535.;
            encoded[i]=byte(.5+255*(x<=.0031308?x*12.92:1.055*pow(x,1./2.4)-.055));
        }
        initialized=true;
    }
    for(int i=0;i<48;i++){
        double angle=2.399963229728653*i,r=sqrt((i+.5)/48);
        if(p.blades>=3){
            double a=3.141592653589793/p.blades;
            r*=cos(a)/cos(fmod(angle+a,2*a)-a);
        }
        u[i]=r*cos(angle)/p.ratio;
        v[i]=r*sin(angle);
    }
}
inline int reflect(int i,int n){
    if(unsigned(i)<unsigned(n))return i;
    if(n<2)return 0;
    int period=2*(n-1);
    int t=abs(i)%period;
    return t<n?t:period-t;
}

struct Sample {
    int a,b,c,d;
    float x,y;
    Sample(float sx,float sy,int w,int h,bool mirror=false) {
        int left=int(floorf(sx)),top=int(floorf(sy));
        x=sx-left;y=sy-top;
        int x0=mirror?reflect(left,w):clamp(left,0,w-1);
        int x1=mirror?reflect(left+1,w):clamp(left+1,0,w-1);
        int r0=w*(mirror?reflect(top,h):clamp(top,0,h-1));
        int r1=w*(mirror?reflect(top+1,h):clamp(top+1,0,h-1));
        a=r0+x0;b=r0+x1;c=r1+x0;d=r1+x1;
    }
    inline float mix(float l,float r,float j,float k) const{
        return (l+(r-l)*x)*(1-y)+(j+(k-j)*x)*y;
    }
    inline float read(const float *src) const{return mix(src[a],src[b],src[c],src[d]);}
    inline float depth(const byte *src) const{return mix(src[4*a+3],src[4*b+3],src[4*c+3],src[4*d+3]);}
};
float kernel[641];
int gaussian(float sigma) {
    if(sigma<.16f){kernel[0]=1;return 0;}
    sigma=min(160.f,sigma);
    int r=min(640,int(nearbyintf(8*sigma+1))>>1);
    float total=1;kernel[0]=1;
    for(int i=1;i<=r;i++){
        kernel[i]=expf(-.5f*i*i/(sigma*sigma));
        total+=2*kernel[i];
    }
    for(int i=0;i<=r;i++)kernel[i]/=total;
    return r;
}
inline float blur(const float *src,int i,int x,int n,int stride,int radius){
    float sum=src[i]*kernel[0];
    for(int j=1;j<=radius;j++)
        sum+=(src[i-min(x,j)*stride]+src[i+min(n-1-x,j)*stride])*kernel[j];
    return sum;
}


// Separable kernels on the bounded 1024-pixel light map. Accumulate rows
// contiguously to avoid strided gathers through a wide vertical kernel.
void spread(float *in,float *tmp,int w,int h,float sx,float sy,bool mirror=false){
    for(int axis=0;axis<2;axis++){
        float *src=axis?tmp:in,*dst=axis?in:tmp;
        const float sigma=axis?sy:sx;
        int r=gaussian(sigma);
        std::fill_n(dst,w*h,0.f);
        for(int y=0;y<h;y++){
            float *row=dst+y*w;
            for(int step=-r;step<=r;step++){
                float a=kernel[abs(step)];
                if(axis){
                    int j=mirror?reflect(y+step,h):clamp(y+step,0,h-1);
                    float *other=src+j*w;
                    for(int x=0;x<w;x++)row[x]+=a*other[x];
                } else {
                    float *line=src+y*w;
                    int x=0;
                    for(;x<w&&x+step<0;x++)row[x]+=a*line[mirror?reflect(x+step,w):0];
                    for(;x<w&&x+step<w;x++)row[x]+=a*line[x+step];
                    for(;x<w;x++)row[x]+=a*line[mirror?reflect(x+step,w):w-1];
                }
            }
        }
    }
}

void scatter(float *src,int w,int h,float *lights,int sw,int sh,int channel,const Params& p){
    const int size=sw*sh;
    float *copy=lights+size,*temp=copy+size,*out=temp+size;
    float dx=float(w)/sw,dy=float(h)/sh;
    for(int y=0,i=0;y<sh;y++)for(int x=0;x<sw;x++,i++){
        float x0=x*dx,x1=(x+1)*dx,y0=y*dy,y1=(y+1)*dy;
        float value=0;
        for(int j=int(y0);j<h&&j<y1;j++)for(int k=int(x0);k<w&&k<x1;k++)
            value+=src[j*w+k]*(min(x1,float(k+1))-max(x0,float(k)))*
                              (min(y1,float(j+1))-max(y0,float(j)));
        lights[i]=copy[i]=max(0.f,value/(dx*dy)-.72f);
    }
    const float strength=p.flare+.3f*(p.ratio-1);
    spread(copy,temp,sw,sh,22,22);
    for(int i=0;i<size;i++)out[i]=strength*copy[i];
    if(p.ratio!=1){
        const float tint[]={.18f,.28f,.5f};
        std::copy(lights,lights+size,copy);
        spread(copy,temp,sw,sh,65*p.ratio,1,true);
        for(int i=0;i<size;i++)out[i]+=strength*(p.ratio-1)*tint[channel]*copy[i];
    }
    if(p.ghost){
        const float scales[]={-.67f,-.31f,.45f};
        const float rgb[][3]={{.74f,.93f,1},{1,.51f,.32f},{.53f,1,.69f}};
        float cx=(sw-1)*.5f,cy=(sh-1)*.5f;
        for(int g=0;g<3;g++){
            float s=scales[g],sigma=5+9*fabsf(s);
            for(int y=0,i=0;y<sh;y++)for(int x=0;x<sw;x++,i++){
                float xx=cx+(x-cx)/s,yy=cy+(y-cy)/s;
                float fx=clamp(min(1+xx,sw-xx),0.f,1.f);
                float fy=clamp(min(1+yy,sh-yy),0.f,1.f);
                copy[i]=fx*fy*Sample(xx,yy,sw,sh).read(lights);
            }
            spread(copy,temp,sw,sh,sigma,sigma);
            for(int i=0;i<size;i++)out[i]+=p.ghost*rgb[g][channel]*copy[i];
        }
    }
}
}

// Phases process row batches to permit cancellation between expensive pupil passes.
extern "C" void lens(int stage,int channel,int start,int end,int w,int h,int sw,int sh,
                     byte *rgba,byte *depth,int dw,int dh,Params *params,float *storage,float *lights,
                     int scene_linear) {
    const Params &p=*params;
    float *a=storage,*b=a+w*h,*tmp=b+w*h;
    const float cx=(w-1)*.5f,cy=(h-1)*.5f,norm=hypotf(float(w),float(h))*.5f;
    const float radialCA=(1-channel)*p.ca/norm;
    const float norm2=.25f*(float(w)*w+float(h)*h);
    const float coc=500*p.amount*p.f*p.f/(p.n*(1000*p.focus-p.f)*p.pitch);
    if(stage==0&&start==0)init(p);
    if(stage==7){scatter(a,w,h,lights,sw,sh,channel,p);return;}
    int radius=(stage>=2&&stage<=5)?gaussian(min(96.f,p.soft*(stage<=3?.45f:1.6f))):0;
    for(int y=start;y<end;y++)for(int x=0,i=y*w;x<w;x++,i++){
        float nx=(x-cx)/norm,ny=(y-cy)/norm,r2=((x-cx)*(x-cx)+(y-cy)*(y-cy))/norm2;
        if(stage==0){
            if(!channel&&p.amount){
                Sample t((x+.5f)*dw/w-.5f,(y+.5f)*dh/h-.5f,dw,dh);
                rgba[i*4+3]=byte(clamp(t.mix(depth[t.a],depth[t.b],depth[t.c],depth[t.d]),6.f,255.f)+.5f);
            }
            float value;
            if(radialCA||p.distortion){
                float k=1+p.distortion*r2+radialCA;
                Sample t(cx+(x-cx)*k,cy+(y-cy)*k,w,h,true);
                const byte *src=rgba+channel;
                value=scene_linear ? t.read(p.amount?b:a) :
                    t.mix(linear[src[t.a*4]],linear[src[t.b*4]],linear[src[t.c*4]],linear[src[t.d*4]]);
            } else value=scene_linear ? (p.amount?b:a)[i] : linear[rgba[4*i+channel]];
            (p.amount?a:b)[i]=value;
        } else if(stage==1){
            float z=rgba[4*i+3];
            float r=min(coc*fabsf(1-z/127.5f),.15f*min(w,h));
            float sum=a[i],weight=1;
            if(r>0){
                for(int k=0;k<48;k++){
                    float radial=p.swirl*(nx*u[k]+ny*v[k]);
                    Sample t(x+r*(u[k]-radial*nx),y+r*(v[k]-radial*ny),w,h);
                    float alpha=clamp(1-(t.depth(rgba)-z)/(.55f*z),0.f,1.f);
                    sum+=alpha*t.read(a);weight+=alpha;
                }
            }
            b[i]=sum/weight;
        } else if(stage==2||stage==4)tmp[i]=blur(b,i,x,w,1,radius);
        else if(stage==3)a[i]=(1-r2)*blur(tmp,i,y,h,w,radius);
        else if(stage==5)a[i]+=r2*blur(tmp,i,y,h,w,radius);
        else if(stage==6)a[i]=(p.soft?a[i]:b[i])*(p.vig?exp2f(-r2*p.vig):1.f);
        else if(stage==8){
            float value=a[i];
            if(lights)value+=Sample((x+.5f)*sw/w-.5f,(y+.5f)*sh/h-.5f,sw,sh).read(lights+3*sw*sh);
            if(scene_linear)b[i]=value;
            rgba[4*i+channel]=encoded[int(clamp(value,0.f,1.f)*65535+.5f)];
        }
    }
}
