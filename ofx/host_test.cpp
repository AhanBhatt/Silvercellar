// Minimal OpenFX suite implementation for testing the real .ofx and worker.
// This is a test harness, not Blackmagic Design's DaVinci Resolve.
#define NOMINMAX
#include <windows.h>
#include <cassert>
#include <cmath>
#include <algorithm>
#include <cstdarg>
#include <cstdio>
#include <process.h>
#include <vector>
#include "ofxImageEffect.h"
static constexpr int w=192,h=108,stride=w*4+8;
static std::vector<float> src(stride*h,.25f),dst(stride*h,-1.f);
static double timecode=3,mix=1;
static void* instance;
static int nControls=0,nLooks=0;
static OfxStatus valueAtTime(OfxParamHandle p,OfxTime t,...){
    auto key=(const char*)p;
    va_list ap;
    va_start(ap,t);
    if(!strcmp(key,"Stock")||!strcmp(key,"Transfer")||!strcmp(key,"Seed")||!strcmp(key,"Paper"))
        *va_arg(ap,int*)=0;
    else
        *va_arg(ap,double*)=!strcmp(key,"Mix") ? mix : !strcmp(key,"Contrast") || !strcmp(key,"Halation") ||
            !strcmp(key,"Grain") ? 1. : 0.;
    va_end(ap);
    return 0;
}
static OfxPropertySuiteV1 prop{};
static OfxParameterSuiteV1 param{};
static OfxImageEffectSuiteV1 fx{};
static const void* fetch(OfxPropertySetHandle,const char* name,int){
    if(!strcmp(name,kOfxPropertySuite)) return &prop;
    if(!strcmp(name,kOfxImageEffectSuite)) return &fx;
    if(!strcmp(name,kOfxParameterSuite)) return &param;
    return nullptr;
}
int wmain(int argc,wchar_t** argv){
    if(argc==4 && !wcscmp(argv[1],L"--ofx-bridge")){
        auto python=_wgetenv(L"SILVERCELLAR_TEST_PYTHON");
        return (int)_wspawnl(_P_WAIT,python,L"python",L"-m",L"silvercellar.ofx_bridge",argv[2],argv[3],nullptr);
    }
    assert(argc==2);
    HMODULE module=LoadLibraryW(argv[1]);
    assert(module);
    auto count=(int(*)())GetProcAddress(module,"OfxGetNumberOfPlugins");
    auto get=(OfxPlugin*(*)(int))GetProcAddress(module,"OfxGetPlugin");
    assert(count && get && count()==1 && !get(1));
    auto plugin=get(0);
    OfxHost host={nullptr,fetch};
    plugin->setHost(&host);
    prop.propSetString=[](OfxPropertySetHandle,const char* name,int i,const char*){
        if(!strcmp(name,kOfxParamPropChoiceOption)) nLooks=std::max(nLooks,i+1);
        return 0;};
    prop.propSetDouble=[](OfxPropertySetHandle,const char*,int,double){return 0;};
    prop.propSetInt=[](OfxPropertySetHandle,const char*,int,int){return 0;};
    prop.propSetPointer=[](OfxPropertySetHandle,const char*,int,void* p){instance=p;return 0;};
    prop.propGetPointer=[](OfxPropertySetHandle p,const char* key,int,void** v){
        *v=!strcmp(key,kOfxPropInstanceData)? instance:(void*)p;return 0;};
    prop.propGetString=[](OfxPropertySetHandle,const char* key,int,char** v){
        *v=(char*)(!strcmp(key,kOfxImageEffectPropPixelDepth)?kOfxBitDepthFloat:
            !strcmp(key,kOfxImageEffectPropComponents)?kOfxImageComponentRGBA:kOfxImagePreMultiplied);
        return 0;};
    prop.propGetDouble=[](OfxPropertySetHandle,const char*,int,double* v){*v=timecode;return 0;};
    prop.propGetInt=[](OfxPropertySetHandle,const char*,int,int* v){*v=-stride*4;return 0;};
    prop.propGetIntN=[](OfxPropertySetHandle,const char*,int,int* a){
        a[0]=-2;a[1]=3;a[2]=w-2;a[3]=h+3;return 0;};
    param.paramDefine=[](OfxParamSetHandle,const char*,const char*,OfxPropertySetHandle* h){
        *h=nullptr;++nControls;return 0;};
    param.paramGetHandle=[](OfxParamSetHandle,const char* id,OfxParamHandle* h,OfxPropertySetHandle*){
        *h=(OfxParamHandle)id;return 0;};
    param.paramGetValueAtTime=valueAtTime;
    fx.getPropertySet=[](OfxImageEffectHandle,OfxPropertySetHandle* p){*p=nullptr;return 0;};
    fx.getParamSet=[](OfxImageEffectHandle,OfxParamSetHandle* p){*p=nullptr;return 0;};
    fx.clipDefine=[](OfxImageEffectHandle,const char*,OfxPropertySetHandle* p){*p=nullptr;return 0;};
    fx.clipGetHandle=[](OfxImageEffectHandle,const char* id,OfxImageClipHandle* c,OfxPropertySetHandle*){
        auto& a=(!strcmp(id,"Source"))?src:dst;
        *c=(OfxImageClipHandle)&a[(h-1)*stride];return 0;};
    fx.clipGetImage=[](OfxImageClipHandle c,OfxTime,const OfxRectD*,OfxPropertySetHandle* p){
        *p=(OfxPropertySetHandle)c;return 0;};
    fx.clipReleaseImage=[](OfxPropertySetHandle){return 0;};
    fx.abort=[](OfxImageEffectHandle){return 0;};
    auto send=[&](const char* action){
        int code=plugin->mainEntry(action,&host,nullptr,nullptr);
        if(code!=kOfxStatOK) fprintf(stderr,"Action %s failed, code %d\n",action,code);
        assert(code==kOfxStatOK);
    };
    send(kOfxActionLoad);
    send(kOfxActionDescribe);
    send(kOfxImageEffectActionDescribeInContext);
    assert(nControls==12 && nLooks>=6);
    send(kOfxActionCreateInstance);
    for(int y=0;y<h;++y) for(int x=0;x<w;++x) src[y*stride+4*x+3]=.5;
    send(kOfxImageEffectActionRender);
    auto first=dst;
    for(int y=0;y<h;++y){
        for(int x=0;x<w;++x){
            assert(std::isfinite(dst[y*stride+4*x]));
            assert(dst[y*stride+4*x+3]==.5);
        }
        assert(dst[y*stride+w*4]==-1);
    }
    timecode=17; send(kOfxImageEffectActionRender); assert(first!=dst);
    timecode=3; send(kOfxImageEffectActionRender); assert(first==dst);
    mix=0; send(kOfxImageEffectActionRender);
    assert(dst.front()==src.front());
    send(kOfxActionDestroyInstance);
    assert(!instance);
    send(kOfxActionUnload);
    FreeLibrary(module);
    printf("Passed: %d stocks, %d controls, premultiplied RGBA, negative row stride, seek 3/17/3, bypass.\n",nLooks,nControls);
    return 0;
}


