// SPDX-License-Identifier: GPL-3.0-only
// Browser AVC is opt-in. WebCodecs can request hardware acceleration but
// cannot identify the encoder the browser ultimately chooses.
export async function browserAVC({width,height,fps},rate=0){
  const framerate=rate||fps;
  if(!globalThis.VideoEncoder?.isConfigSupported||!globalThis.VideoFrame||
    ![width,height].every(n=>Number.isInteger(n)&&n>0&&n%2===0)||
    !Number.isFinite(framerate)||framerate<=0)return null;
  // High profile levels 4.1, 4.2, 5.1 and 5.2, by 16x16 macroblocks
  // per picture and per second.
  const blocks=Math.ceil(width/16)*Math.ceil(height/16);
  const level=[[41,8192,245760],[42,8704,522240],[51,36864,983040],[52,36864,2073600]]
    .find(([,frame,second])=>blocks<=frame&&blocks*framerate<=second);
  if(!level)return null;
  // Rate control can take longer to settle than a whole segment, erasing
  // grain on every restart. Require explicit per-frame quality control.
  const config={codec:'avc1.6400'+level[0].toString(16),width,height,framerate,
    hardwareAcceleration:'prefer-hardware',avc:{format:'annexb'},latencyMode:'quality',bitrateMode:'quantizer'};
  try{
    const result=await VideoEncoder.isConfigSupported(config);
    if(result.supported&&result.config?.avc?.format==='annexb'&&
      result.config.hardwareAcceleration==='prefer-hardware'&&result.config.bitrateMode==='quantizer')return config;
  }catch{ /* Unsupported codec or browser configuration. */ }
  return null;
}

// Independent segments are concatenated under a single MP4 sample entry.
// Require matching SPS/PPS across them and an IDR at every segment start.
function headers(packet){
  const params=[];
  let start=-1,idr=false;
  for(let i=0;i<=packet.length;i++){
    if(i!==packet.length&&(i<2||packet[i]!==1||packet[i-1]||packet[i-2]))continue;
    if(start>=0){
      const type=packet[start]&31;
      if(type===5)idr=true;
      if(type===7||type===8){
        let end=i;
        if(i<packet.length)end-=2;
        while(end>start&&!packet[end-1])end--;
        params[type]=packet.slice(start,end);
      }
    }
    if(idr)break;
    start=i+1;
  }
  if(!idr||!params[7]||!params[8])throw Error('Missing video headers or keyframe.');
  return params[7].join(',')+';'+params[8].join(',');
}

const sessions=new WeakMap();
export async function encodeAVC(clip,start,times,durations,feed){
  if(!start)sessions.set(clip,{config:await browserAVC(clip)});
  const session=sessions.get(clip);
  if(!session?.config)throw Error('Encoding is unavailable at this size or rate.');
  const packets=[];
  let failure;
  const encoder=new VideoEncoder({
    error:e=>{failure=e;},
    output(chunk){
      if(failure)return;
      // setts below assumes decode and presentation order are identical.
      // A dropped/reordered packet must never silently change a cut.
      if(chunk.timestamp!==times[packets.length]||(!packets.length&&chunk.type!=='key')){
        failure=Error('The browser dropped or reordered frames.');return;
      }
      const bytes=new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);packets.push(bytes);
    }
  });
  try{
    encoder.configure(session.config);
    feed((plane,i)=>{
      const frame=new VideoFrame(plane,{format:'I420',codedWidth:clip.width,codedHeight:clip.height,
        timestamp:times[i],duration:durations[i],transfer:[plane.buffer],
        colorSpace:{primaries:'bt709',transfer:'bt709',matrix:'bt709',fullRange:false}});
      try{encoder.encode(frame,{keyFrame:i===0,avc:{quantizer:16}});}finally{frame.close();}
    });
    await encoder.flush();
    if(failure)throw failure;
    if(packets.length!==times.length)throw Error('Incomplete video segment.');
    const params=headers(packets[0]);
    if(start&&session.params!==params)throw Error('Video parameters changed during export.');
    session.params=params;
    return packets;
  }finally{if(encoder.state!=='closed')encoder.close();}
}
