// Silvercellar · GPL-3.0-only
// WebGL2 instanced analytic emulsion rendering. A batch comes exclusively
// from the development engine. Orbiting only changes the camera uniforms.

import {vertex, fragment, quad, composite, focusShader} from './shaders.js';
import {raster} from './software.js';
import {ORIGIN, SECTION, STRIDE, reach, pick, findSite, siteAt} from './geometry.js';
export {ORIGIN, SECTION, reach, orbit} from './geometry.js';

// Optional focus pass. The resolved linear colour carries the projected
// circle-of-confusion radius in alpha. Nearby defocused surfaces can spread
// onto a clear background. Keep the center sample for in-focus silhouettes.
// This objective model is disabled during transport measurements.

function program(gl, vs, fs) {
    const p=gl.createProgram();
    try {
        for (const [type,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]) {
            const s=gl.createShader(type);
            gl.shaderSource(s,source);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) {
                const log=gl.getShaderInfoLog(s);
                gl.deleteShader(s);
                throw new Error('Strata shader compilation failed. '+log);
            }
            gl.attachShader(p,s);
            gl.deleteShader(s);
        }
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error('Strata shader link failed. '+gl.getProgramInfoLog(p));
        const uniforms={};
        for (let i=0; i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS); ++i) {
            const {name}=gl.getActiveUniform(p,i);
            uniforms[name]=gl.getUniformLocation(p,name);
        }
        return {p, uniforms};
    } catch (error) {
        gl.deleteProgram(p);
        throw error;
    }
}

function release(gl, target) {
    if (!target) return;
    for (const texture of target.textures) gl.deleteTexture(texture);
    gl.deleteFramebuffer(target.frame);
}

function allocate(gl, width, height, count, half) {
    const frame=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame);
    const textures=[], draw=[];
    for (let i=0; i<count; ++i) {
        const texture=gl.createTexture();
        textures.push(texture);
        gl.bindTexture(gl.TEXTURE_2D,texture);
        const filter=count===1 ? gl.LINEAR : gl.NEAREST;
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,filter);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texStorage2D(gl.TEXTURE_2D,1,half?gl.RGBA16F:gl.RGBA8,width,height);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,texture,0);
        draw.push(gl.COLOR_ATTACHMENT0+i);
    }
    gl.drawBuffers(draw);
    gl.bindTexture(gl.TEXTURE_2D,null);
    const complete=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    const result={frame,textures,width,height};
    if (complete) return result;
    release(gl,result);
    return null;
}

function bind(gl, texture, slot, name) {
    gl.activeTexture(gl.TEXTURE0+slot);
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.uniform1i(name,slot);
}

function camera(canvas, view) {
    const width=view.width ?? canvas.clientWidth, height=view.height ?? canvas.clientHeight;
    const mono=!!view.mono;
    const cell=view.cell ?? 0, pitch=view.pitch;
    const center=Array.from(view.center);
    if (center[2]==null) center[2]=mono?3:9;
    const mode=view.mode==='light'?2:view.mode==='section'?1:0;
    return {
        width, height, pitch, cell, center, mono, mode,
        rotation:Array.from(view.rotation ?? (mode===1?SECTION:ORIGIN)),
        layer:view.layer ?? -1,
        gap:mono?0:view.gap ?? 0, slice:view.slice ?? 6,
        near:view.near ?? 0, far:view.far ?? (mono?6:18),
        scientific:!!view.scientific, halide:view.precursors ?? !!view.scientific,
        selected:view.selected ?? -1, prism:reach(width,height,pitch,cell),
        exposure:view.exposure ?? 0,
        lightAngle:view.lightAngle ?? 229.53777,
        aperture:mode===2 ? 0 : Math.min(.6,Math.max(0,view.aperture ?? 0)),
        focus:view.focus ?? 0
    };
}

export class Strata {
    constructor(canvas, options={}) {
        this.canvas=canvas;
        this.options=options;
        this.gl=canvas.getContext('webgl2',{
            alpha:false, antialias:false, depth:false, stencil:false,
            powerPreference:'high-performance', preserveDrawingBuffer:false
        });
        this.lost=false;
        this.disposed=false;
        this.data=new Float32Array();
        this.seeds=new Uint32Array(this.data.buffer);
        if(!this.gl){
            this.software=canvas.getContext('2d',{alpha:false});
            if(!this.software)throw new Error('Unable to open a drawing surface for Strata.');
            return;
        }
        this.onLost=event=>{
            event.preventDefault();
            this.lost=true;
            options.onLost?.();
        };
        this.onRestored=()=>{
            try {
                this.init();
                this.lost=false;
                if (this.view) this.render(this.view);
                options.onRestored?.();
            } catch (error) {
                this.lost=true;
                options.onError?.(error);
            }
        };
        canvas.addEventListener('webglcontextlost',this.onLost);
        canvas.addEventListener('webglcontextrestored',this.onRestored);
        try { this.init(); }
        catch (error) { this.dispose(); throw error; }
    }

    init() {
        const gl=this.gl;
        this.upload=null;
        this.stack=this.lens=this.peak=null;
        this.half=this.options.half!==false &&
            !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
        this.drawProgram=program(gl,vertex,fragment);
        this.resolveProgram=program(gl,quad,composite);
        this.focusProgram=null;
        this.maxSize=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
        this.maxPixels=this.options.maxPixels ?? ((navigator.deviceMemory || 8)<=4?3_000_000:8_000_000);
        this.vao=gl.createVertexArray();
        gl.bindVertexArray(this.vao);
        this.vbo=gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER,this.vbo);
        for (const [slot,size,field] of [[0,4,0],[1,4,4],[2,2,8],[3,4,10],[4,1,16],[5,1,17],[6,2,14]]) {
            if (slot===4) gl.vertexAttribIPointer(slot,size,gl.UNSIGNED_INT,STRIDE*4,field*4);
            else gl.vertexAttribPointer(slot,size,gl.FLOAT,false,STRIDE*4,field*4);
            gl.enableVertexAttribArray(slot);
            gl.vertexAttribDivisor(slot,1);
        }
        this.corners=gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER,this.corners);
        gl.bufferData(gl.ARRAY_BUFFER,new Int8Array([-1,-1, 1,-1, -1,1, 1,1]),gl.STATIC_DRAW);
        gl.vertexAttribPointer(7,2,gl.BYTE,false,2,0);
        gl.enableVertexAttribArray(7);
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER,null);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.DITHER);
        gl.disable(gl.CULL_FACE);
    }

    get precision() { return this.software?'software':this.half?'float16':'unorm8'; }

    // The caller owns a single immutable 18-word record array. Keep the hash
    // word as uint32 even when its bit pattern would encode a float NaN.
    setBatch(data) {
        if (!(data instanceof Float32Array) || data.length%STRIDE) throw new TypeError('Invalid Strata batch.');
        this.data=data;
        this.seeds=new Uint32Array(data.buffer,data.byteOffset,data.length);
        this.upload=null;
    }

    findSite(address) { return findSite(this.data,address); }
    siteAt(index) { return siteAt(this.data,this.seeds,index,this.view?.cell ?? 0); }
    pick(x,y) {
        return this.view && !this.lost && !this.disposed ? pick(this.data,this.seeds,this.view,x,y) : null;
    }

    resize(view) {
        const gl=this.gl, w=gl.drawingBufferWidth, h=gl.drawingBufferHeight;
        if (w===0 || h===0) return false;
        const ratio=Math.min(1,this.maxSize/w,this.maxSize/h,Math.sqrt(this.maxPixels/(w*h)));
        const width=Math.max(1,Math.round(w*ratio)), height=Math.max(1,Math.round(h*ratio));
        if (this.stack?.width!==width || this.stack?.height!==height) {
            release(gl,this.stack);
            release(gl,this.lens);
            release(gl,this.peak);
            this.lens=this.peak=null;
            this.stack=allocate(gl,width,height,2,this.half);
            if (!this.stack && this.half) {
                this.half=false;
                this.stack=allocate(gl,width,height,2,false);
            }
            if (!this.stack) throw new Error('Insufficient memory for Strata accumulation.');
        }
        if (!this.half && !this.peak && view.mode!==2) {
            this.peak=allocate(gl,width,height,1,false);
            if (!this.peak) throw new Error('Insufficient memory for normalized Strata blending.');
        }
        if (view.aperture>0 && !this.lens) {
            this.focusProgram ??= program(gl,quad,focusShader);
            this.lens=allocate(gl,width,height,1,this.half);
            if (!this.lens) throw new Error('Insufficient memory for the focus pass.');
        }
        return true;
    }

    draw(view) {
        this.view=camera(this.canvas,view);
        if(this.software&&!this.disposed)return raster(this.software,this.view,this.data,this.seeds);
        if (!this.lost && !this.disposed) return this.render(this.view);
        return false;
    }

    render(view) {
        const gl=this.gl;
        const {mode,pitch,center,cell,rotation:r,width,height,scientific,mono,gap}=view;
        if (!(width>0 && height>0 && pitch>0) || gl.isContextLost() || !this.resize(view)) return false;
        const buffer=this.stack;
        const outWidth=gl.drawingBufferWidth, outHeight=gl.drawingBufferHeight;
        gl.bindFramebuffer(gl.FRAMEBUFFER,buffer.frame);
        gl.viewport(0,0,buffer.width,buffer.height);
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        if (mode===2 && !this.half) {
            gl.clearColor(1,1,1,0);
            gl.blendFuncSeparate(gl.ZERO,gl.ONE_MINUS_SRC_COLOR,gl.ONE,gl.ONE);
        } else {
            gl.clearColor(0,0,0,0);
            gl.blendFunc(gl.ONE,gl.ONE);
        }
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bindVertexArray(this.vao);
        if (this.upload!==this.data) {
            gl.bindBuffer(gl.ARRAY_BUFFER,this.vbo);
            gl.bufferData(gl.ARRAY_BUFFER,this.data,gl.DYNAMIC_DRAW);
            gl.bindBuffer(gl.ARRAY_BUFFER,null);
            this.upload=this.data;
        }
        gl.useProgram(this.drawProgram.p);
        const u=this.drawProgram.uniforms;
        gl.uniform2f(u.screen,width,height);
        gl.uniform3f(u.center,...center);
        gl.uniform3f(u.rightAxis,r[0],r[1],r[2]);
        gl.uniform3f(u.downAxis,r[3],r[4],r[5]);
        gl.uniform3f(u.forward,r[6],r[7],r[8]);
        gl.uniform1f(u.cellSize,cell);
        if (cell>0) {
            const x=center[0]/cell, y=center[1]/cell;
            gl.uniform2f(u.originCell,Math.floor(x),Math.floor(y));
            gl.uniform2f(u.originFraction,x-Math.floor(x),y-Math.floor(y));
        }
        gl.uniform1f(u.pitch,pitch);
        gl.uniform1f(u.gap,gap);
        gl.uniform1f(u.slab,view.slice*.5);
        gl.uniform1f(u.prism,view.prism);
        gl.uniform2f(u.zClip,view.near,view.far);
        gl.uniform1i(u.layerFilter,view.layer);
        gl.uniform1i(u.selected,view.selected);
        gl.uniform1i(u.mode,mode);
        gl.uniform1i(u.mono,+mono);
        gl.uniform1i(u.halide,+view.halide);
        gl.uniform1i(u.scientific,+scientific);
        gl.uniform1i(u.unorm,+!this.half);
        const angle=view.lightAngle*Math.PI/180;
        gl.uniform3f(u.illumination,Math.cos(angle)*.89376,Math.sin(angle)*.89376,.54);
        gl.uniform1f(u.lamp,2**view.exposure);
        if (this.data.length) {
            if (!this.half && mode!==2) {
                gl.bindFramebuffer(gl.FRAMEBUFFER,this.peak.frame);
                gl.blendEquation(gl.MAX);
                gl.clear(gl.COLOR_BUFFER_BIT);
                bind(gl,buffer.textures[0],0,u.peakTex);
                gl.uniform1i(u.unorm,2);
                gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,this.data.length/STRIDE);
                gl.bindFramebuffer(gl.FRAMEBUFFER,buffer.frame);
                gl.blendEquation(gl.FUNC_ADD);
                bind(gl,this.peak.textures[0],0,u.peakTex);
                gl.uniform1i(u.unorm,1);
            }
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,this.data.length/STRIDE);
        }
        gl.bindVertexArray(null);
        gl.disable(gl.BLEND);

        const lens=view.aperture>0 ? this.lens : null;
        gl.bindFramebuffer(gl.FRAMEBUFFER,lens?.frame ?? null);
        gl.viewport(0,0,lens?buffer.width:outWidth,lens?buffer.height:outHeight);
        gl.useProgram(this.resolveProgram.p);
        const v=this.resolveProgram.uniforms;
        bind(gl,buffer.textures[0],0,v.lightTex);
        bind(gl,buffer.textures[1],1,v.mediumTex);
        gl.uniform1i(v.mode,mode);
        gl.uniform1i(v.scientific,+scientific);
        gl.uniform1i(v.unorm,+!this.half);
        // Geometric blur radius at the object plane. Assume n=1.5 for
        // gelatin. The cap bounds sampling cost and preserves legibility.
        const blurCap=15;
        const slope=Math.tan(Math.asin(view.aperture/1.5));
        gl.uniform1f(v.blurFactor,slope/(pitch*blurCap));
        gl.uniform1f(v.focus,view.focus);
        gl.uniform1f(v.depthScale,22+2*gap);
        gl.drawArrays(gl.TRIANGLES,0,3);
        gl.bindTexture(gl.TEXTURE_2D,null);
        gl.activeTexture(gl.TEXTURE0);
        if (lens) {
            gl.bindFramebuffer(gl.FRAMEBUFFER,null);
            gl.viewport(0,0,outWidth,outHeight);
            gl.useProgram(this.focusProgram.p);
            const f=this.focusProgram.uniforms;
            bind(gl,lens.textures[0],0,f.surface);
            gl.uniform2f(f.disk,blurCap/width,blurCap/height);
            gl.drawArrays(gl.TRIANGLES,0,3);
        }
        gl.bindTexture(gl.TEXTURE_2D,null);
        return true;
    }

    dispose() {
        if (this.disposed) return;
        this.disposed=true;
        if(this.software){this.data=this.seeds=this.view=this.software=null;return;}
        this.canvas.removeEventListener('webglcontextlost',this.onLost);
        this.canvas.removeEventListener('webglcontextrestored',this.onRestored);
        const gl=this.gl;
        if (!gl.isContextLost()) {
            release(gl,this.stack);
            release(gl,this.lens);
            release(gl,this.peak);
            for (const prog of [this.drawProgram,this.resolveProgram,this.focusProgram]) {
                if (prog) gl.deleteProgram(prog.p);
            }
            if (this.corners) gl.deleteBuffer(this.corners);
            if (this.vbo) gl.deleteBuffer(this.vbo);
            if (this.vao) gl.deleteVertexArray(this.vao);
            gl.useProgram(null);
        }
        this.upload=this.view=null;
        this.data=new Float32Array();
        this.seeds=new Uint32Array(this.data.buffer);
    }
}
