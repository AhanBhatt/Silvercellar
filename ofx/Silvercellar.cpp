// GPL-3.0-only. A process-isolated OpenFX filter for Windows x64.
#define NOMINMAX
#include <windows.h>
#include <objbase.h>
#include <filesystem>
#include <cmath>
#include <algorithm>
#include <mutex>
#include <memory>
#include <string>
#include "ofxImageEffect.h"

extern "C" IMAGE_DOS_HEADER __ImageBase;
namespace fs=std::filesystem;
static OfxHost* host;
static OfxImageEffectSuiteV1* fx;
static OfxPropertySuiteV1* prop;
static OfxParameterSuiteV1* param;
static OfxMessageSuiteV1* msg;
static const char* stocks[]={
#include "stocks.inc"
};
static const char* curves[]={"Rec. 709","Linear 709","sRGB","PQ / Rec. 2020",
    "HLG / Rec. 2020","S-Log3 / S-Gamut3.Cine","LogC3 / ARRI Wide Gamut 3"};
struct Control { const char* id; const char* label; double initial, lo, hi; };
static Control controls[]={
    {"Exposure","Exposure (EV)",0,-5,5}, {"Temperature","White balance",0,-1,1},
    {"Push","Push / pull",0,-3,3},{"Halation","Halation",1,0,3},
    {"Grain","Grain",1,0,3},{"Contrast","Scan contrast",1,.4,1.8},
    {"Balance","Print balance",0,-1,1},{"Mix","Mix",1,0,1}
};
struct Header {
    unsigned magic,w,h,op;
    int frame;
    unsigned stock,curve,seed,paper;
    float values[8];
    char spare[60],error[128];
};
static_assert(sizeof(Header)==256);

static void ok(OfxStatus status) { if(status!=kOfxStatOK) throw status; }

static fs::path executable(){
    wchar_t str[32768];
    if(GetModuleFileNameW((HMODULE)&__ImageBase,str,32768)) {
        auto p=fs::path(str).parent_path().parent_path().parent_path().parent_path() / L"Silvercellar.exe";
        if(fs::is_regular_file(p)) return p;
    }
    DWORD length=sizeof(str);
    if(RegGetValueW(HKEY_CURRENT_USER,L"Software\\Silvercellar",L"InstallPath",RRF_RT_REG_SZ,
                    nullptr,str,&length)==ERROR_SUCCESS){
        auto p=fs::path(str) / L"Silvercellar.exe";
        if(fs::is_regular_file(p)) return p;
    }
    if(GetEnvironmentVariableW(L"LOCALAPPDATA",str,32768)){
        auto p=fs::path(str) / L"Programs\\Silvercellar\\Silvercellar.exe";
        if(fs::is_regular_file(p)) return p;
    }
    throw "Cannot locate Silvercellar.exe. Install the application and register the plug-in again.";
}

// Each effect instance has one private mapped frame and its own long-lived process.
// Only the mapping name and parent PID are placed on the command line.
struct Worker {
    HANDLE map=nullptr,request=nullptr,done=nullptr,proc=nullptr;
    Header* m=nullptr;
    void close(){
        if(proc) {
            m->op=2;
            SetEvent(request);
            if(WaitForSingleObject(proc,2500)==WAIT_TIMEOUT) TerminateProcess(proc,1);
        }
        if(m) UnmapViewOfFile(m);
        for(auto handle : {proc,map,request,done}) if(handle) CloseHandle(handle);
        proc=map=request=done=nullptr;
        m=nullptr;
    }
    ~Worker(){close();}
    void open(int w,int h){
        if(proc && m->w==w && m->h==h && WaitForSingleObject(proc,0)==WAIT_TIMEOUT) return;
        close();
        if(w<=0 || h<=0 || (uint64_t)w*h>140000000) throw "Invalid OFX frame dimensions";
        GUID uid;
        wchar_t text[48];
        if(FAILED(CoCreateGuid(&uid)) || !StringFromGUID2(uid,text,48)) throw "Cannot allocate OFX frame ID";
        std::wstring name=std::wstring(L"Silvercellar.")+text;
        map=CreateFileMappingW(INVALID_HANDLE_VALUE,nullptr,PAGE_READWRITE,0,256+12*w*h,name.c_str());
        request=CreateEventW(nullptr,FALSE,FALSE,(name+L".request").c_str());
        done=CreateEventW(nullptr,FALSE,FALSE,(name+L".done").c_str());
        if(!map || !request || !done) throw "Cannot create OFX communication channel";
        m=(Header*)MapViewOfFile(map,FILE_MAP_ALL_ACCESS,0,0,0);
        if(!m) throw "Cannot map frame";
        m->magic=0x53434D32;
        m->w=w; m->h=h;
        const auto path=executable();
        std::wstring cmd=L"\""+path.wstring()+L"\" --ofx-bridge "+name+L" "+std::to_wstring(GetCurrentProcessId());
        STARTUPINFOW info={sizeof(info)};
        PROCESS_INFORMATION pi{};
        if(!CreateProcessW(path.c_str(),cmd.data(),nullptr,nullptr,FALSE,CREATE_NO_WINDOW,nullptr,
                           path.parent_path().c_str(),&info,&pi)) throw "Could not start Silvercellar.exe";
        proc=pi.hProcess;
        CloseHandle(pi.hThread);
    }
    bool render(OfxImageEffectHandle effect){
        m->op=1;
        m->error[0]=0;
        if(!SetEvent(request)) throw "Worker unavailable";
        HANDLE handles[]={done,proc};
        for(int i=0;i<2400;++i){
            auto result=WaitForMultipleObjects(2,handles,FALSE,100);
            if(result==WAIT_OBJECT_0){
                if(m->error[0]) throw (const char*)m->error;
                return true;
            }
            if(result!=WAIT_TIMEOUT) {close(); throw "Film worker stopped unexpectedly";}
            if(fx->abort(effect)){close();return false;}
        }
        close();
        throw "Film worker timed out";
    }
};

struct Image {
    OfxPropertySetHandle image=nullptr;
    int b[4], stride, channels;
    char* base=nullptr;
    bool premult=false;
    ~Image(){if(image) fx->clipReleaseImage(image);}
    void fetch(OfxImageEffectHandle effect,const char* clip,double time){
        OfxImageClipHandle handle;
        ok(fx->clipGetHandle(effect,clip,&handle,nullptr));
        ok(fx->clipGetImage(handle,time,nullptr,&image));
        char *type=nullptr,*layout=nullptr,*alpha=nullptr;
        ok(prop->propGetString(image,kOfxImageEffectPropPixelDepth,0,&type));
        ok(prop->propGetString(image,kOfxImageEffectPropComponents,0,&layout));
        prop->propGetString(image,kOfxImageEffectPropPreMultiplication,0,&alpha);
        premult=alpha && !strcmp(alpha,kOfxImagePreMultiplied);
        channels=!strcmp(layout,kOfxImageComponentRGBA)?4:!strcmp(layout,kOfxImageComponentRGB)?3:0;
        if(!channels || strcmp(type,kOfxBitDepthFloat)) throw "Silvercellar requires float RGB or RGBA";
        ok(prop->propGetIntN(image,kOfxImagePropBounds,4,b));
        ok(prop->propGetInt(image,kOfxImagePropRowBytes,0,&stride));
        ok(prop->propGetPointer(image,kOfxImagePropData,0,(void**)&base));
        if(!base || !stride) throw "Missing image buffer";
    }
    float* at(int x,int y) const {
        return (float*)(base+ptrdiff_t(y-b[1])*stride)+(x-b[0])*channels;
    }
};

struct Instance {
    std::mutex lock;
    Worker worker;
    OfxParamSetHandle parameters;
    template <typename T> T get(const char* id, double time) const {
        OfxParamHandle p;
        T value{};
        ok(param->paramGetHandle(parameters,id,&p,nullptr));
        ok(param->paramGetValueAtTime(p,time,&value));
        return value;
    }
    void render(OfxImageEffectHandle effect,OfxPropertySetHandle args){
        std::lock_guard<std::mutex> guard(lock);
        double t;
        int window[4];
        ok(prop->propGetDouble(args,kOfxPropTime,0,&t));
        ok(prop->propGetIntN(args,kOfxImageEffectPropRenderWindow,4,window));
        Image src,dst;
        src.fetch(effect,kOfxImageEffectSimpleSourceClipName,t);
        dst.fetch(effect,kOfxImageEffectOutputClipName,t);
        int w=src.b[2]-src.b[0],h=src.b[3]-src.b[1];
        worker.open(w,h);
        auto m=worker.m;
        m->frame=int(std::floor(t+.5));
        m->stock=get<int>("Stock",t);
        m->curve=get<int>("Transfer",t);
        m->seed=get<int>("Seed",t);
        m->paper=get<int>("Paper",t);
        for(int i=0;i<8;++i) m->values[i]=float(get<double>(controls[i].id,t));
        auto rgb=(float*)(m+1);
        for(int y=src.b[1];y<src.b[3];++y){
            auto target=rgb+size_t(src.b[3]-1-y)*w*3;
            auto pixel=src.at(src.b[0],y);
            for(int x=0;x<w;++x,pixel+=src.channels){
                float scale=src.channels==4 && src.premult ? (pixel[3]>1e-7f?1.f/pixel[3]:0.f):1.f;
                for(int c=0;c<3;++c) *target++=pixel[c]*scale;
            }
        }
        if(!worker.render(effect)) return;
        for(int y=std::max(window[1],dst.b[1]);y<std::min(window[3],dst.b[3]);++y){
            for(int x=std::max(window[0],dst.b[0]);x<std::min(window[2],dst.b[2]);++x){
                auto target=dst.at(x,y);
                if(x<src.b[0] || y<src.b[1] || x>=src.b[2] || y>=src.b[3]){
                    std::fill_n(target,dst.channels,0.f); continue;
                }
                auto pixel=rgb+(size_t(src.b[3]-1-y)*w+x-src.b[0])*3;
                float a=src.channels==4 ? src.at(x,y)[3]:1.f;
                for(int c=0;c<3;++c) target[c]=pixel[c]*(dst.premult ? a:1.f);
                if(dst.channels==4) target[3]=a;
            }
        }
    }
};

static void describe(OfxPropertySetHandle p){
    prop->propSetString(p,kOfxPropLabel,0,"Silvercellar");
    prop->propSetString(p,kOfxImageEffectPluginPropGrouping,0,"Silvercellar");
    prop->propSetString(p,kOfxImageEffectPropSupportedContexts,0,kOfxImageEffectContextFilter);
    prop->propSetString(p,kOfxImageEffectPropSupportedContexts,1,kOfxImageEffectContextGeneral);
    prop->propSetString(p,kOfxImageEffectPropSupportedPixelDepths,0,kOfxBitDepthFloat);
    prop->propSetString(p,kOfxImageEffectPluginRenderThreadSafety,0,kOfxImageEffectRenderInstanceSafe);
    prop->propSetInt(p,kOfxImageEffectPropSupportsTiles,0,0);
    prop->propSetInt(p,kOfxImageEffectPluginPropHostFrameThreading,0,0);
    prop->propSetInt(p,kOfxImageEffectPropTemporalClipAccess,0,0);
}
static void context(OfxImageEffectHandle effect){
    OfxPropertySetHandle p;
    for(const char* name : {kOfxImageEffectSimpleSourceClipName,kOfxImageEffectOutputClipName}){
        ok(fx->clipDefine(effect,name,&p));
        prop->propSetString(p,kOfxImageEffectPropSupportedComponents,0,kOfxImageComponentRGBA);
        prop->propSetString(p,kOfxImageEffectPropSupportedComponents,1,kOfxImageComponentRGB);
        prop->propSetInt(p,kOfxImageEffectPropSupportsTiles,0,0);
    }
    OfxParamSetHandle set;
    ok(fx->getParamSet(effect,&set));
    auto define=[&](const char* type,const char* id,const char* label){
        ok(param->paramDefine(set,type,id,&p));
        prop->propSetString(p,kOfxPropLabel,0,label);
    };
    define(kOfxParamTypeChoice,"Stock","Film stock");
    for(int i=0;i<std::size(stocks);++i) prop->propSetString(p,kOfxParamPropChoiceOption,i,stocks[i]);
    define(kOfxParamTypeChoice,"Transfer","Input and output");
    for(int i=0;i<std::size(curves);++i) prop->propSetString(p,kOfxParamPropChoiceOption,i,curves[i]);
    for(auto c:controls){
        define(kOfxParamTypeDouble,c.id,c.label);
        prop->propSetDouble(p,kOfxParamPropDefault,0,c.initial);
        prop->propSetDouble(p,kOfxParamPropMin,0,c.lo);
        prop->propSetDouble(p,kOfxParamPropMax,0,c.hi);
        prop->propSetDouble(p,kOfxParamPropDisplayMin,0,c.lo);
        prop->propSetDouble(p,kOfxParamPropDisplayMax,0,c.hi);
        prop->propSetDouble(p,kOfxParamPropIncrement,0,.01);
    }
    define(kOfxParamTypeBoolean,"Paper","Paper print");
    define(kOfxParamTypeInteger,"Seed","Grain seed");
    prop->propSetInt(p,kOfxParamPropDefault,0,1);
    prop->propSetInt(p,kOfxParamPropMin,0,0);
    prop->propSetInt(p,kOfxParamPropMax,0,2147483647);
}

static void setHost(OfxHost* h){host=h;}
static OfxStatus entry(const char* action,const void* handle,OfxPropertySetHandle in,OfxPropertySetHandle out){
    auto effect=(OfxImageEffectHandle)handle;
    try{
        if(!strcmp(action,kOfxActionLoad)){
            fx=(OfxImageEffectSuiteV1*)host->fetchSuite(host->host,kOfxImageEffectSuite,1);
            prop=(OfxPropertySuiteV1*)host->fetchSuite(host->host,kOfxPropertySuite,1);
            param=(OfxParameterSuiteV1*)host->fetchSuite(host->host,kOfxParameterSuite,1);
            msg=(OfxMessageSuiteV1*)host->fetchSuite(host->host,kOfxMessageSuite,1);
            return fx && prop && param ? kOfxStatOK : kOfxStatErrMissingHostFeature;
        }
        if(!strcmp(action,kOfxActionUnload)) return kOfxStatOK;
        if(!effect) return kOfxStatReplyDefault;
        OfxPropertySetHandle p;
        ok(fx->getPropertySet(effect,&p));
        if(!strcmp(action,kOfxActionDescribe)) describe(p);
        else if(!strcmp(action,kOfxImageEffectActionDescribeInContext)) context(effect);
        else if(!strcmp(action,kOfxActionCreateInstance)){
            auto inst=std::make_unique<Instance>();
            ok(fx->getParamSet(effect,&inst->parameters));
            ok(prop->propSetPointer(p,kOfxPropInstanceData,0,inst.get()));
            inst.release();
        }else if(!strcmp(action,kOfxImageEffectActionRender) || !strcmp(action,kOfxActionDestroyInstance)){
            void* ptr=nullptr;
            ok(prop->propGetPointer(p,kOfxPropInstanceData,0,&ptr));
            if(!ptr) return kOfxStatErrBadHandle;
            auto inst=(Instance*)ptr;
            if(!strcmp(action,kOfxActionDestroyInstance)){
                delete inst;
                prop->propSetPointer(p,kOfxPropInstanceData,0,nullptr);
            }else inst->render(effect,in);
        }else if(!strcmp(action,kOfxImageEffectActionGetClipPreferences)){
            prop->propSetInt(out,kOfxImageEffectFrameVarying,0,1);
        }else return kOfxStatReplyDefault;
        return kOfxStatOK;
    }catch(OfxStatus code){return code;}
    catch(const char* error){
        if(msg) msg->message(effect,kOfxMessageError,"SilvercellarError","%s",error);
    }catch(...){}
    return kOfxStatFailed;
}
static OfxPlugin plugin={kOfxImageEffectPluginApi,1,"org.silvercellar.Film",2,0,setHost,entry};
extern "C" OfxExport int OfxGetNumberOfPlugins(){return 1;}
extern "C" OfxExport OfxPlugin* OfxGetPlugin(int i){return i==0?&plugin:nullptr;}

