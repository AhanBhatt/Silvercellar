// GPL-3.0-only. A worker calls the same native development routine as Windows.
#include "../../silvercellar/physical/renderer.cu"
#include <cstring>

namespace {
float unit(uint32_t h,int shift) { return (((h>>shift)&255)+.5f)/256.f; }
float linear(int n){
    float x=n/255.f;
    return x<.04045f?x/12.92f:powf((x+.055f)/1.055f,2.4f);
}
uint8_t encoded(float x){
    x=clip(x,0,1);
    return uint8_t(255.f*(x<=.0031308f ? 12.92f*x : 1.055f*powf(x,1.f/2.4f)-.055f)+.5f);
}
void spread(std::vector<float>& img,int w,int h,float sigma) {
    if(sigma<.16f) return;
    sigma=std::min(96.f,sigma);
    std::vector<float> temp(img.size());
    int radius=int(std::nearbyint(sigma*8.f+1.f))/2;
    std::vector<float> kernel(radius+1);
    float sum=0;
    for(int i=0;i<=radius;i++){
        kernel[i]=expf(-.5f*i*i/(sigma*sigma));
        sum+=kernel[i]*(i?2:1);
    }
    for(auto& v:kernel) v/=sum;
    for(int axis=0;axis<2;axis++){
        int step=axis?w*3:3, extent=axis?h:w;
        for(int i=0;i<int(img.size());i++){
            int pos=axis?i/step:(i/3)%w;
            float s=img[i]*kernel[0];
            for(int d=1;d<=radius;d++)
                s+=(img[i-std::min(d,pos)*step]+img[i+std::min(d,extent-1-pos)*step])*kernel[d];
            temp[i]=s;
        }
        img.swap(temp);
    }
}
void scan(std::vector<float>& out, int w,int h,float pitch,const double* k,const double* cal) {
    if(k[0]){
        auto soft=out;
        spread(soft,w,h,24.f/pitch);
        for(int i=0;i<w*h*3;i++) out[i]=.986f*out[i]+.012f*soft[i]+.002f;
    }
    if(k[1]!=2 || k[2]!=0)
        for(auto& v:out) v=.18f*powf(fmaxf(0,v)/.18f,exp2f((k[1]-2)*.2f))*exp2f(k[2]);
    if(k[3]){
        spread(out,w,h,k[3]/pitch);
        auto low=out;
        spread(low,w,h,std::max(.6f,12.f/pitch));
        for(int i=0;i<w*h*3;i+=3){
            for(int c=i;c<i+3;c++) out[c]+=k[4]*(out[c]-low[c]);
            float y=.2126f*out[i]+.7152f*out[i+1]+.0722f*out[i+2];
            for(int c=0;c<3;c++){
                float v=fmaxf(0.f,(y+k[10]*(out[i+c]-y))*k[7+c]);
                out[i+c]=.18f*powf(v/.18f,k[6])+powf(10.f,-k[5]);
            }
        }
    }
    if(cal){
        for(int i=0;i<w*h*3;i+=3){
            float r=clip(out[i],0,1),g=clip(out[i+1],0,1),b=clip(out[i+2],0,1);
            float y=.2126f*r+.7152f*g+.0722f*b;
            float v[]={1,r,g,b,sqrtf(r*g),sqrtf(g*b),sqrtf(b*r),sqrtf(y),y*y,y*y*y};
            for(int c=0;c<3;c++){
                float delta=0;
                for(int j=0;j<10;j++) delta+=v[j]*float(cal[3*j+c]);
                out[i+c]+=clip(delta,-.4f,.4f);
            }
        }
    }
    if(k[11]){
        for(int i=0;i<w*h*3;i+=3){
            float y=.2126f*out[i]+.7152f*out[i+1]+.0722f*out[i+2];
            float a=clip((y-.18f)/.82f,0,1);
            float v=exp2f(k[11]*a*a*(3-2*a));
            for(int c=i;c<i+3;c++) out[c]*=v;
        }
    }
}
}

extern "C" void tile(const double* p, const uint8_t* pixels, uint8_t* rgba,
    const Profile* f,const float* spectral,const float* density,const float* pre,
    const float* sigma,const float* table,const float* neg,float* base,float* logh) {
    Geometry g{};
    g.x0=p[0];g.y0=p[1];g.pitch=p[2];g.source_pitch=p[3];
    g.w=p[4];g.h=p[5];g.ox=p[6];g.oy=p[7];g.ow=p[8];g.oh=p[9];
    g.stock=p[10];g.mode=base?2:0;g.layer=p[11];g.paper=p[12];g.preview=p[13];
    g.seed=p[14];g.exposure=p[15];g.wb=p[16];g.push=p[17];g.halation=p[18];
    g.grain=p[19];g.contrast=p[20];g.balance=p[21];g.spacing=p[22];
    g.fog=p[23];g.cross_process=p[24];g.bleach=p[25];g.print_blur=p[26];
    g.frame_w=p[81];g.frame_h=p[82];g.ambient=p[83];g.blue_light=p[84];
    int n=g.w*g.h;
    std::vector<float> src(3*n);
    float lut[256];
    for(int i=0;i<256;i++){
        float v=linear(i)*exp2f(p[28]);
        lut[i]=v/(1.f+p[29]*fmaxf(0,v-.18f))+.018f*p[30];
    }
    if(p[49]){
        const float* sampled=reinterpret_cast<const float*>(pixels);
        float gain=exp2f(p[28]);
        for(int i=0;i<n*3;i++){
            float v=sampled[i]*gain;
            src[i]=v/(1.f+p[29]*fmaxf(0,v-.18f))+.018f*p[30];
        }
    } else {
        for(int i=0;i<n;i++) for(int c=0;c<3;c++) src[i*3+c]=lut[pixels[i*4+c]];
    }
    if(p[31]){
        auto soft=src,halo=src;
        spread(soft,g.w,g.h,30.f/g.source_pitch);
        spread(halo,g.w,g.h,115.f/g.source_pitch);
        for(int i=0;i<n*3;i++) src[i]+=p[31]*.43f*(.7f*soft[i]+.3f*halo[i]-src[i]);
    }
    if(base){
        process(&g,f,src.data(),base,logh,spectral,density,pre,sigma,table,neg);
        return;
    }
    int m=g.ow*g.oh;
    std::vector<float> out(m*3),lightbox(p[27]?m*3:0);
    process(&g,f,src.data(),out.data(),p[27]?lightbox.data():nullptr,spectral,density,pre,sigma,table,neg);
    if(p[27]) out.swap(lightbox);
    else if(g.layer<0) scan(out,g.ow,g.oh,g.pitch,p+32,p[50]?p+51:nullptr);
    if(p[48]){std::memcpy(rgba,out.data(),m*3*sizeof(float));return;}
    for(int i=0;i<m;i++){
        for(int c=0;c<3;c++) rgba[4*i+c]=encoded(out[3*i+c]);
        rgba[4*i+3]=255;
    }
}

// Site addresses and depth conditional on development follow emulsion.Field.
// Sample the unresized photographs even after a reduced-resolution preview.
extern "C" int sites(const double* p,const float* base,const float* logh,const float* sigma,
                     float* out,int firstX,int firstY,int nx,int ny,int stride,
                     int layers,int reversal,int cap) {
    const int w=p[8],h=p[9];
    const int ox=std::lround(p[0]/p[3]),oy=std::lround(p[1]/p[3]);
    const float cell=p[22],pitch=p[3],rho=reversal?-.65f:.65f;
    int n=0;
    for(int c=0;c<layers;c++){
        uint32_t key=mix(uint32_t(p[14])+uint32_t(c)*0x9e3779b9u);
        for(int j=0;j<ny;j++) for(int i=0;i<nx;i++){
            int x=firstX+i*stride,y=firstY+j*stride;
            uint32_t s=mix(uint32_t(x)^mix(uint32_t(y)^key));
            double tx=(x+double(unit(s,0)))*cell,ty=(y+double(unit(s,8)))*cell;
            if(tx<p[44] || ty<p[45] || tx>=p[46] || ty>=p[47]) continue;
            if(n>=cap) return -1;
            float* r=out+18*n++;
            r[0]=(x+unit(s,0))*cell;r[1]=(y+unit(s,8))*cell;
            int k=3*(limit(int(floorf(r[1]/pitch))-oy,h)*w+limit(int(floorf(r[0]/pitch))-ox,w))+c;
            float d=base[k],prob=clip(.14f+.37f*d,.12f,.87f);
            float u=float(mix(s^0x9e3779b9u)>>8)/16777216.f;
            float a=rho*(1-2*u),v0=unit(s,24),v=2*v0/(1+a+sqrtf((1+a)*(1+a)-4*a*v0));
            bool active=u<prob,dye=active && layers>1;
            uint32_t shape=mix(s^0xce23c999u),size=mix(s^0x4788b5d1u);
            float normal=(unit(size,0)+unit(size,8)+unit(size,16)+unit(size,24)-2)*sqrtf(3.f);
            float before=clip(.2f*cell*expf(.47f*normal),.17f,2.f);
            float radius=(1.03f+((s>>16)&255)*(.86f/255.f))*cell;
            float t=unit(shape,24);
            r[2]=(layers-1-c)*6+.6f+4.8f*v;
            r[3]=dye?.34f*radius:before;
            r[4]=r[3]*(.55f+.44f*unit(shape,16));
            r[5]=fminf(dye?.64f+t*.66f:active?before*(.3f+.5f*t):.05f+.015f*t,.55f*(.6f+4.8f*fminf(v,1-v)));
            r[6]=6.283185307f*unit(shape,0);r[7]=.3f+.7f*unit(shape,8);
            r[8]=c;r[9]=active?(dye?2:1):0;r[10]=logh[k];r[11]=prob+rho*(1-2*v)*prob*(1-prob);
            float scale=curve(sigma,d,c)*dyeWeight(int(p[10]),d)*float(p[19])*(1+.15f*float(p[17]))*45.f*cell*
                (.75f/radius)*(.75f/radius)*(layers==1?1.f:.96f)/sqrtf(prob*(1-prob));
            r[12]=active?scale:0;r[13]=scale*(active-prob);
            r[14]=x;r[15]=y;std::memcpy(r+16,&s,4);r[17]=radius;
        }
    }
    return n;
}
