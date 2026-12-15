// Clips (v0.17): a clip of the replay, drawn off screen a frame at a time at 720x1280 and 30 frames a second, and a photo of it.
// Nothing is filmed: each frame is the recording drawn again (js/19-replay.js) and handed to the browser's own encoder (WebCodecs
// H.264), then boxed into an MP4 by the small muxer below. Where there is no H.264 encoder the browser's MediaRecorder films it
// instead (WebM, in real time). No network, no library: this file is all of it.
'use strict';
const CLIP={ busy:false, cancel:false, note:'', last:null, w:720, h:1280, fps:30, card:1.5, bitrate:3000000, path:'', progress:0, tail:2.4 };

// ---------------------------------------------------------------------------------------------------------------------
// The MP4 muxer: a file type box, a movie box (one video track, and an audio track if there is sound), then the media data.
// The movie goes first so the file plays from the first byte (and shares) without a pass over it. A track is
// { kind:'video'|'audio', timescale, dur (ticks), delta (ticks a sample lasts), sizes[], keys[] (video: 1-based), entry (the
// sample entry box), w, h }; its samples sit in one run in the media data, the tracks one after the other.
const mp4={
  cat(...p){ let n=0; for(const x of p)n+=typeof x==='number'?1:x.length; const o=new Uint8Array(n); let i=0; for(const x of p){ if(typeof x==='number')o[i++]=x; else { o.set(x,i); i+=x.length; } } return o; },
  u16(n){ return Uint8Array.of((n>>8)&255,n&255); },
  u32(n){ return Uint8Array.of((n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255); },
  str(s){ const o=new Uint8Array(s.length); for(let i=0;i<s.length;i++)o[i]=s.charCodeAt(i)&255; return o; },
  box(type,...p){ const body=mp4.cat(...p); return mp4.cat(mp4.u32(body.length+8),mp4.str(type),body); },
  full(type,ver,flags,...p){ return mp4.box(type,Uint8Array.of(ver,(flags>>16)&255,(flags>>8)&255,flags&255),...p); },
  list(a){ const o=new Uint8Array(a.length*4), dv=new DataView(o.buffer); for(let i=0;i<a.length;i++)dv.setUint32(i*4,a[i]); return o; },
  moov(tracks,base,movieMs){
    const m=mp4, Z=n=>new Uint8Array(n);
    const matrix=m.cat(m.u32(0x10000),Z(12),m.u32(0x10000),Z(12),m.u32(0x40000000));
    const mvhd=m.full('mvhd',0,0,m.u32(0),m.u32(0),m.u32(1000),m.u32(movieMs),m.u32(0x10000),m.u16(0x100),Z(10),matrix,Z(24),m.u32(tracks.length+1));
    const traks=[]; let off=base;
    tracks.forEach((T,ix)=>{
      const n=T.sizes.length, vid=T.kind==='video';
      const tkhd=m.full('tkhd',0,3,m.u32(0),m.u32(0),m.u32(ix+1),Z(4),m.u32(Math.round(T.dur/T.timescale*1000)),Z(8),m.u16(0),m.u16(0),m.u16(vid?0:0x100),m.u16(0),matrix,m.u32(vid?T.w*65536:0),m.u32(vid?T.h*65536:0));
      const mdhd=m.full('mdhd',0,0,m.u32(0),m.u32(0),m.u32(T.timescale),m.u32(T.dur),m.u16(0x55c4),m.u16(0));
      const hdlr=m.full('hdlr',0,0,Z(4),m.str(vid?'vide':'soun'),Z(12),m.str(vid?'VideoHandler':'SoundHandler'),Z(1));
      const dinf=m.box('dinf',m.full('dref',0,0,m.u32(1),m.full('url ',0,1)));
      const stsd=m.full('stsd',0,0,m.u32(1),T.entry);
      const stts=m.full('stts',0,0,m.u32(1),m.u32(n),m.u32(T.delta));
      const stsc=m.full('stsc',0,0,m.u32(1),m.u32(1),m.u32(n),m.u32(1));
      const stsz=m.full('stsz',0,0,m.u32(0),m.u32(n),m.list(T.sizes));
      const stco=m.full('stco',0,0,m.u32(1),m.u32(off));
      const stss=vid&&T.keys.length?m.full('stss',0,0,m.u32(T.keys.length),m.list(T.keys)):new Uint8Array(0);
      const stbl=m.box('stbl',stsd,stts,stss,stsc,stsz,stco);
      const minf=m.box('minf',vid?m.full('vmhd',0,1,Z(8)):m.full('smhd',0,0,Z(4)),dinf,stbl);
      traks.push(m.box('trak',tkhd,m.box('mdia',mdhd,hdlr,minf)));
      for(let i=0;i<n;i++)off+=T.sizes[i];
    });
    return m.box('moov',mvhd,...traks);
  },
  // the file as Blob parts: ftyp, moov, then the media data (every track's samples, one track after the other)
  file(tracks,chunks,movieMs){
    const m=mp4, ftyp=m.box('ftyp',m.str('isom'),m.u32(512),m.str('isom'),m.str('iso2'),m.str('avc1'),m.str('mp41'));
    const len=m.moov(tracks,0,movieMs).length; let data=0; for(const c of chunks)data+=c.length;
    const moov=m.moov(tracks,ftyp.length+len+8,movieMs);
    return [ftyp,moov,m.cat(m.u32(data+8),m.str('mdat')),...chunks];
  },
  avc1(w,h,avcC){ const m=mp4, Z=n=>new Uint8Array(n);
    return m.box('avc1',Z(6),m.u16(1),Z(16),m.u16(w),m.u16(h),m.u32(0x480000),m.u32(0x480000),Z(4),m.u16(1),Z(32),m.u16(0x18),m.u16(0xffff),m.box('avcC',avcC)); },
  // AAC: an mp4a entry with the esds that carries the codec's own config bytes
  mp4a(ch,rate,cfg){ const m=mp4, Z=n=>new Uint8Array(n), c=Array.from(cfg);
    const es=Uint8Array.of(3,23+c.length,0,1,0, 4,15+c.length,0x40,0x15,0,0,0, 0,0,0,0, 0,0,0,0, 5,c.length,...c, 6,1,2);
    return m.box('mp4a',Z(6),m.u16(1),Z(8),m.u16(ch),m.u16(16),Z(4),m.u16(rate),m.u16(0),m.full('esds',0,0,es)); },
  // Opus: an Opus entry with its dOps (channels, the codec's pre-skip and the input rate)
  opus(ch,rate,pre){ const m=mp4, Z=n=>new Uint8Array(n);
    return m.box('Opus',Z(6),m.u16(1),Z(8),m.u16(ch),m.u16(16),Z(4),m.u16(48000),m.u16(0),m.box('dOps',0,ch,m.u16(pre),m.u32(rate),m.u16(0),0)); },
};

// ---------------------------------------------------------------------------------------------------------------------
// What this browser can do: an H.264 encoder (WebCodecs) for an MP4, else MediaRecorder for a WebM, else nothing. And whether it
// can encode sound (AAC for the MP4; this file muxes Opus too, for a browser that has only that).
async function clipCaps(){
  if(CLIP.caps)return CLIP.caps;
  const c={ video:false, aac:false, opus:false, mr:'', share:false };
  try{ if(typeof VideoEncoder!=='undefined'&&typeof VideoFrame!=='undefined'){
    const s=await VideoEncoder.isConfigSupported({codec:'avc1.42E01F',width:CLIP.w,height:CLIP.h,bitrate:CLIP.bitrate,framerate:CLIP.fps,avc:{format:'avc'}}); c.video=!!s.supported; } }catch(_){}
  try{ if(typeof AudioEncoder!=='undefined'){
    const a=await AudioEncoder.isConfigSupported({codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:128000}); c.aac=!!a.supported;
    const o=await AudioEncoder.isConfigSupported({codec:'opus',sampleRate:48000,numberOfChannels:2,bitrate:96000}); c.opus=!!o.supported; } }catch(_){}
  try{ if(typeof MediaRecorder!=='undefined'){ for(const t of ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm','video/mp4'])if(MediaRecorder.isTypeSupported(t)){ c.mr=t; break; } } }catch(_){}
  CLIP.caps=c; return c;
}
const clipWait=ms=>new Promise(r=>setTimeout(r,ms));
function clipSay(msg){ CLIP.note=msg||''; if(typeof replayNote==='function')replayNote(msg); }

// ---------------------------------------------------------------------------------------------------------------------
// The picture: the game drawn at the size asked, then a 2D canvas on top for the score, the callouts and the end card
const CLIP_FONT='"Barlow Condensed","Arial Narrow",Impact,sans-serif', CLIP_NAVY='#1f1b48', CLIP_YELLOW='#ffed00', CLIP_PINK='#e6007e';
function clipRound(g,x,y,w,h,r){ g.beginPath(); g.moveTo(x+r,y); g.arcTo(x+w,y,x+w,y+h,r); g.arcTo(x+w,y+h,x,y+h,r); g.arcTo(x,y+h,x,y,r); g.arcTo(x,y,x+w,y,r); g.closePath(); }
function clipCanvas(w,h){ let c=CLIP.cv; if(!c){ c=CLIP.cv=document.createElement('canvas'); CLIP.g=c.getContext('2d'); } if(c.width!==w||c.height!==h){ c.width=w; c.height=h; } return CLIP.g; }
// the game at w x h (the page's renderer is put back by clipRestore)
function clipSize(w,h){
  if(!CLIP.saved)CLIP.saved={ pr:renderer.getPixelRatio(), view:camera.view&&camera.view.enabled };
  renderer.setPixelRatio(1); sizeTo(w,h); camera.clearViewOffset(); camera.updateProjectionMatrix();
}
function clipRestore(){
  if(!CLIP.saved)return; camera.zoom=1; renderer.setPixelRatio(1); renderer.setPixelRatio(CLIP.saved.pr); CLIP.saved=null; resize(); canvas.style.visibility='';
  if(REPLAY.on)replayFit();
}
// draw the replay at recording time t into the 2D canvas: the world, then the score and any callout live at that moment
// The vertical frame keeps the rider in the middle of the picture: the camera's view is slid across the picture so he sits at the
// middle across and a little above the middle down, easing from frame to frame so it never jumps, with the lens a touch in.
const CLIP_AIM={ x:0.5, y:0.54, zoom:1.25, ease:0.22 }, _cv=new THREE.Vector3();
function clipAim(w,h,snap){
  camera.zoom=CLIP_AIM.zoom; camera.clearViewOffset(); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  _cv.copy(rider.position); _cv.y+=0.8; _cv.project(camera);
  const tx=(_cv.x*0.5+0.5)*w-w*CLIP_AIM.x, ty=(0.5-_cv.y*0.5)*h-h*CLIP_AIM.y, A=CLIP.aim||(CLIP.aim={ x:0, y:0 });
  if(snap){ A.x=tx; A.y=ty; } else { A.x+=(tx-A.x)*CLIP_AIM.ease; A.y+=(ty-A.y)*CLIP_AIM.ease; }
  camera.setViewOffset(w,h,Math.round(A.x),Math.round(A.y),w,h); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
}
function clipDraw(g,w,h,t,ot,o){
  replayShow(t); updateCamera(1/60,false); updateCamera(1/60,false); scrollWorld(); clipAim(w,h,ot===0);
  renderer.shadowMap.needsUpdate=true; renderReflection(); renderPost();
  g.drawImage(canvas,0,0,w,h);
  if(o.hud!==false)clipHud(g,w,h,t,ot,o);
}
function clipHud(g,w,h,t,ot,o){
  const P=RPB, s=w/720, sc=P.F[RPS.a*P.FS+P.oS], links=P.F[RPS.a*P.FS+P.oS+1], mult=P.F[RPS.a*P.FS+P.oS+2];
  g.save(); g.scale(s,s); g.textBaseline='alphabetic';
  // the score, top left
  clipRound(g,28,34,250,links>0?112:84,14); g.fillStyle='rgba(31,27,72,.72)'; g.fill();
  g.fillStyle='#b8b4d8'; g.font='700 20px '+CLIP_FONT; g.fillText('SCORE',46,64);
  g.fillStyle='#f4f8fa'; g.font='800 52px '+CLIP_FONT; g.fillText(Math.round(sc).toLocaleString('en-GB'),46,118-(links>0?10:12)+(links>0?0:0));
  if(links>0){ g.fillStyle=CLIP_YELLOW; g.font='800 26px '+CLIP_FONT; g.fillText('LINE x'+mult+'  ·  '+links+(links===1?' trick':' tricks'),46,140); }
  // the wordmark, top right
  if(typeof LOBSTER_IMG!=='undefined'&&LOBSTER_IMG.complete&&LOBSTER_IMG.naturalWidth)g.drawImage(LOBSTER_IMG,720-28-176,40,176,176*LOBSTER_IMG.naturalHeight/LOBSTER_IMG.naturalWidth);
  // what the game said, while it would still be up: the newest callout
  let best=-1; for(let j=0;j<RPV.n;j++){ const i=(RPV.h-RPV.n+j+RP_EV)%RP_EV; if(RPV.K[i]!==RPV_TRICK||RPV.T[i]>t+1e-6||t-RPV.T[i]>CLIP.tail*o.speed)continue; best=i; }
  if(best>=0){ const age=(t-RPV.T[best])/o.speed, k=Math.min(1,age/0.12), fade=Math.min(1,(CLIP.tail-age)/0.4), bail=RPV.X[best]===1; g.globalAlpha=Math.max(0,Math.min(1,fade))*k;
    g.textAlign='center'; g.lineJoin='round'; g.lineWidth=10; g.strokeStyle=CLIP_NAVY;
    const name=String(RPV.N[best]).toUpperCase(), pts=RPV.P[best]; let fs=84; g.font='800 '+fs+'px '+CLIP_FONT; while(g.measureText(name).width>650&&fs>40){ fs-=4; g.font='800 '+fs+'px '+CLIP_FONT; }
    const y=1040+(1-k)*20; g.strokeText(name,360,y); g.fillStyle=bail?CLIP_PINK:CLIP_YELLOW; g.fillText(name,360,y);
    if(pts){ g.font='800 64px '+CLIP_FONT; g.strokeText(pts,360,y+68); g.fillStyle='#fff'; g.fillText(pts,360,y+68); }
    g.textAlign='left'; g.globalAlpha=1; }
  g.restore();
}
// the end card: Lobster navy, the wordmark, the club's name, and what the clip was of
function clipCard(g,w,h,alpha,o){
  const s=w/720; g.save(); g.scale(s,s); g.globalAlpha=alpha; g.fillStyle=CLIP_NAVY; g.fillRect(0,0,720,1280);
  g.fillStyle=CLIP_PINK; g.fillRect(0,1190,720,90); g.fillStyle=CLIP_YELLOW; g.fillRect(0,1182,720,8);
  g.textAlign='center'; g.textBaseline='alphabetic';
  if(typeof LOBSTER_IMG!=='undefined'&&LOBSTER_IMG.complete&&LOBSTER_IMG.naturalWidth){ const lw=560, lh=lw*LOBSTER_IMG.naturalHeight/LOBSTER_IMG.naturalWidth; g.drawImage(LOBSTER_IMG,(720-lw)/2,250,lw,lh); }
  g.fillStyle=CLIP_YELLOW; let ts=92; g.font='800 '+ts+'px '+CLIP_FONT; while(g.measureText('THURSDAY YACHT CLUB').width>660&&ts>40){ ts-=4; g.font='800 '+ts+'px '+CLIP_FONT; } g.fillText('THURSDAY YACHT CLUB',360,540);
  let fs=76; const name=String(o.name||'').toUpperCase(); g.font='800 '+fs+'px '+CLIP_FONT; while(g.measureText(name).width>640&&fs>36){ fs-=4; g.font='800 '+fs+'px '+CLIP_FONT; }
  g.fillStyle='#fff'; g.fillText(name,360,700);
  if(o.pts){ g.fillStyle=CLIP_PINK; g.font='800 150px '+CLIP_FONT; g.fillText(o.pts,360,860); g.fillStyle='#b8b4d8'; g.font='700 30px '+CLIP_FONT; g.fillText(o.sub||'',360,920); }
  g.fillStyle='#fff'; g.font='700 34px '+CLIP_FONT; g.fillText('Come and ride the lake',360,1245);
  g.restore();
}
// what the card says: the line's name and points, or the best trick in the cut, or a fall
function clipSubject(a,b){
  let best=null, bp=-1, n=0, bail=null;
  for(let j=0;j<RPV.n;j++){ const i=(RPV.h-RPV.n+j+RP_EV)%RP_EV; if(RPV.K[i]!==RPV_TRICK||RPV.T[i]<a||RPV.T[i]>b)continue;
    if(RPV.X[i]){ bail=i; continue; } const v=parseInt(String(RPV.P[i]).replace(/[^0-9]/g,''),10)||0; n++; if(v>=bp){ bp=v; best=i; } }
  if(best!==null)return { name:String(RPV.N[best]), pts:RPV.P[best], sub:n>1?n+' tricks in the line':'' };
  if(bail!==null)return { name:'No Risk, No Story', pts:'', sub:'' };
  return { name:'Good ride', pts:'', sub:'' };
}

// ---------------------------------------------------------------------------------------------------------------------
// Making it. One frame at a time: the recording drawn at 720x1280, handed to the encoder, the page given back between frames so the
// progress moves and Cancel works. The game's loop does nothing while this runs (CLIP.busy), and the replay's state is put back after.
const CLIP_UI={ prog:document.getElementById('rp-prog'), title:document.getElementById('rp-prog-t'), say:document.getElementById('rp-prog-s'), bar:document.querySelector('#rp-bar i'),
  cancel:document.getElementById('rp-cancel'), share:document.getElementById('rp-share'), save:document.getElementById('rp-save'), clip:document.getElementById('rp-clip'), photo:document.getElementById('rp-photo') };
function clipPanel(title,say,frac,done){
  const U=CLIP_UI; U.prog.hidden=false; U.title.textContent=title; U.say.textContent=say||''; U.bar.style.transform='scaleX('+Math.max(0,Math.min(1,frac||0))+')';
  U.cancel.textContent=done?'Close':'Cancel'; const f=done&&CLIP.last&&CLIP.last.blob;
  U.save.hidden=!f; U.share.hidden=!(f&&clipCanShare(CLIP.last)); CLIP.progress=frac||0;
}
function clipFile(L){ return new File([L.blob],L.name,{type:L.type}); }
function clipCanShare(L){ try{ return typeof navigator!=='undefined'&&typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&navigator.canShare({files:[clipFile(L)]}); }catch(_){ return false; } }
function clipName(ext){ const d=new Date(); const p=n=>(n<10?'0':'')+n; return 'thursday-yacht-club-'+d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'-'+p(d.getHours())+p(d.getMinutes())+p(d.getSeconds())+'.'+ext; }
async function clipShare(){ const L=CLIP.last; if(!L||!clipCanShare(L))return false; try{ await navigator.share({files:[clipFile(L)],title:'Thursday Yacht Club',text:L.title||''}); return true; }catch(_){ return false; } }
function clipSave(){ const L=CLIP.last; if(!L)return false; const u=URL.createObjectURL(L.blob), a=document.createElement('a'); a.href=u; a.download=L.name; a.rel='noopener'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(u),30000); return true; }
function clipCancel(){ if(CLIP.busy)CLIP.cancel=true; else CLIP_UI.prog.hidden=true; }
const clipYield=()=>new Promise(r=>setTimeout(r,0));

// what is drawn at frame i of n (the cut's frames, then the end card's)
function clipFrameAt(g,i,nClip,o){
  if(i<nClip)clipDraw(g,CLIP.w,CLIP.h,o.a+i/CLIP.fps*o.speed,i/CLIP.fps,o);
  else clipCard(g,CLIP.w,CLIP.h,Math.min(1,(i-nClip+1)/9),o.card);
}
// ---------------------------------------------------------------------------------------------------------------------
// The sound. The game's own sound graph (buildAudio, js/14-audio.js) is built again on an OfflineAudioContext and driven by the same
// updateAudio the live game runs, one step for each frame of the clip, from the recorded state; the splashes and landings the
// recording kept are played again. It renders faster than real time and the music (the DJ panel) is not in it. Then the
// browser's own AudioEncoder (AAC, or Opus where that is all it has) makes the audio track the muxer boxes in beside the picture.
function clipSoundOpen(nClip,n,fps,speed){
  const rate=48000, ctx=new OfflineAudioContext(2,Math.ceil(n/fps*rate),rate), A=buildAudio(ctx,ctx.destination);
  A.engineBus.gain.value=soundLevel(sound.engine); A.fxBus.gain.value=soundLevel(sound.fx); A.master.gain.value=0.9;
  const S={ ctx, A, sus:[], done:null, k:0, nClip, fps, speed, rate };
  for(let k=0;k<nClip;k++)S.sus.push(ctx.suspend(k/fps).catch(()=>{}));
  S.done=ctx.startRendering(); S.done.catch(()=>{});
  return S;
}
// frame i of the clip has been drawn at recording time t: run the game's sound for it
async function clipSoundStep(S,i,t){
  await S.sus[i]; const A=S.A, keepAU=AU, keepPaused=paused;
  AU=A; paused=false;   // eslint-disable-line no-global-assign
  try{
    updateAudio(1/S.fps);
    for(let j=0;j<RPV.n;j++){ const e=(RPV.h-RPV.n+j+RP_EV)%RP_EV, te=RPV.T[e]; if(te<t-1e-9||te>=t+S.speed/S.fps-1e-9)continue;
      if(RPV.K[e]===RPV_SPLASH)sndSplash(A,RPV.A[e],RPV.B[e]?0.6:-1); else if(RPV.K[e]===RPV_LAND){ sndSlap(A,RPV.A[e]); sndThump(A,RPV.A[e]); } }
    if(i===S.nClip-1)A.master.gain.setTargetAtTime(0,S.ctx.currentTime+1/S.fps,0.2);   // under the end card it dies away
  } finally { AU=keepAU; paused=keepPaused; }   // eslint-disable-line no-global-assign
  S.k=i+1; S.ctx.resume();
}
// a clip stopped half way: let the offline graph run out so nothing is left waiting
async function clipSoundDrain(S){ try{ for(let k=S.k;k<S.nClip;k++){ await S.sus[k]; S.ctx.resume(); } await S.done; }catch(_){} }
async function clipEncodeAudio(buf,codec){
  const rate=buf.sampleRate, L=buf.getChannelData(0), R2=buf.getChannelData(Math.min(1,buf.numberOfChannels-1)), data=[], sizes=[]; let cfg=null, delta=0, err=null;
  const enc=new AudioEncoder({ output:(c,m)=>{ const u=new Uint8Array(c.byteLength); c.copyTo(u); data.push(u); sizes.push(u.length); if(!delta&&c.duration)delta=Math.round(c.duration*rate/1e6);
      if(!cfg&&m&&m.decoderConfig&&m.decoderConfig.description){ const d=m.decoderConfig.description; cfg=new Uint8Array(d.buffer?d.buffer.slice(d.byteOffset,d.byteOffset+d.byteLength):d); } }, error:e=>{ err=e; } });
  enc.configure(codec==='aac'?{ codec:'mp4a.40.2', sampleRate:rate, numberOfChannels:2, bitrate:128000 }:{ codec:'opus', sampleRate:rate, numberOfChannels:2, bitrate:96000 });
  for(let o=0;o<L.length;o+=4800){ const n=Math.min(4800,L.length-o), d=new Float32Array(n*2); d.set(L.subarray(o,o+n),0); d.set(R2.subarray(o,o+n),n);
    const ad=new AudioData({ format:'f32-planar', sampleRate:rate, numberOfFrames:n, numberOfChannels:2, timestamp:Math.round(o/rate*1e6), data:d }); enc.encode(ad); ad.close(); if(err)throw err; }
  await enc.flush(); enc.close(); if(err)throw err;
  if(!data.length||!delta)throw new Error('the sound encoder gave nothing');
  let entry; if(codec==='aac'){ if(!cfg)throw new Error('no AAC config'); entry=mp4.mp4a(2,rate,cfg); }
  else entry=mp4.opus(2,rate,cfg&&cfg.length>11?(cfg[10]|(cfg[11]<<8)):312);
  return { track:{ kind:'audio', timescale:rate, dur:sizes.length*delta, delta, sizes, keys:[], entry }, data, codec };
}

async function clipMake(opts){
  const o=Object.assign({ speed:REPLAY.speed, hud:true },opts||{});
  if(CLIP.busy||!REPLAY.on)return null;
  if(o.a===undefined){ o.a=REPLAY.a; o.b=REPLAY.b; }
  o.a=Math.max(REPLAY.t0,o.a); o.b=Math.min(REPLAY.t1,o.b); if((o.b-o.a)/o.speed>30)o.b=o.a+30*o.speed;
  const nClip=Math.max(1,Math.round((o.b-o.a)/o.speed*CLIP.fps)), nCard=Math.round(CLIP.card*CLIP.fps), n=nClip+nCard, fps=CLIP.fps, W=CLIP.w, H=CLIP.h;
  const caps=await clipCaps(), useMP4=caps.video&&o.force!=='webm', useMR=!useMP4&&!!caps.mr;
  if(!useMP4&&!useMR){ clipSay('This browser cannot make a clip. The photo still works.'); return null; }
  o.card=clipSubject(o.a,o.b); const t0=performance.now(), keepT=REPLAY.t, keepPlaying=REPLAY.playing;
  CLIP.busy=true; CLIP.cancel=false; CLIP.last=null; REPLAY.playing=false; replayUI(); CLIP.path=useMP4?'webcodecs-h264-mp4':'mediarecorder-webm';
  CLIP_UI.cancel.focus({preventScroll:true}); RPU.bar.inert=true; canvas.style.visibility='hidden';
  const acodec=useMP4&&o.sound!==false&&typeof OfflineAudioContext!=='undefined'&&typeof AudioEncoder!=='undefined'&&typeof buildAudio==='function'?(o.audio==='opus'?(caps.opus?'opus':''):(caps.aac?'aac':caps.opus?'opus':'')):'';
  let snd=null, silent=useMP4?(acodec?'':'This browser has no sound encoder, so this clip has no sound.'):'Clips filmed this way have no sound.';
  let enc=null, rec=null, stream=null, ok=false, out=null; const chunks=[], sizes=[], keys=[]; let avcC=null, err=null;
  try{
    clipPanel('Making your clip','Getting ready',0);
    clipSize(W,H); const g=clipCanvas(W,H); replaySeek(o.a);
    if(acodec){ try{ snd=clipSoundOpen(nClip,n,fps,o.speed); }catch(e){ snd=null; silent='The sound would not start, so this clip has no sound.'; } }
    if(useMP4){
      enc=new VideoEncoder({ output:(c,m)=>{ const u=new Uint8Array(c.byteLength); c.copyTo(u); chunks.push(u); sizes.push(u.length); if(c.type==='key')keys.push(sizes.length); if(!avcC&&m&&m.decoderConfig&&m.decoderConfig.description)avcC=new Uint8Array(m.decoderConfig.description.buffer?m.decoderConfig.description.buffer.slice(m.decoderConfig.description.byteOffset,m.decoderConfig.description.byteOffset+m.decoderConfig.description.byteLength):m.decoderConfig.description); }, error:e=>{ err=e; } });
      enc.configure({ codec:'avc1.42E01F', width:W, height:H, bitrate:CLIP.bitrate, framerate:fps, avc:{format:'avc'}, latencyMode:'quality' });
    } else {
      stream=CLIP.cv.captureStream(0); const vt=stream.getVideoTracks()[0], parts=[];
      rec=new MediaRecorder(stream,{ mimeType:caps.mr, videoBitsPerSecond:CLIP.bitrate }); rec.ondataavailable=e=>{ if(e.data&&e.data.size)parts.push(e.data); }; CLIP.mrParts=parts; CLIP.mrTrack=vt;
      rec.start(); await clipYield(); rec.pause();
    }
    for(let i=0;i<n;i++){
      if(CLIP.cancel||!REPLAY.on)break; if(err)throw err;
      clipFrameAt(g,i,nClip,o);
      if(snd&&i<nClip){ try{ await clipSoundStep(snd,i,o.a+i/fps*o.speed); }catch(e){ silent='The sound went wrong, so this clip has no sound.'; clipSoundDrain(snd); snd=null; } }
      if(useMP4){
        const vf=new VideoFrame(CLIP.cv,{ timestamp:Math.round(i*1e6/fps), duration:Math.round(1e6/fps) }); enc.encode(vf,{ keyFrame:i%fps===0 }); vf.close();
        while(enc.encodeQueueSize>3&&!CLIP.cancel)await clipWait(2);
      } else { rec.resume(); CLIP.mrTrack.requestFrame(); await clipWait(1000/fps); rec.pause(); }
      if(i%2===0||i===n-1){ clipPanel('Making your clip',(i<nClip?'Drawing it':'Adding the end card')+' · '+Math.round(i/n*100)+'%',i/n); await clipYield(); }
    }
    if(!CLIP.cancel&&REPLAY.on){
      clipPanel('Making your clip','Finishing off',0.99);
      if(useMP4){
        await enc.flush(); if(err)throw err; if(!avcC||sizes.length!==n)throw new Error('the encoder gave '+sizes.length+' frames of '+n);
        const track={ kind:'video', timescale:fps, dur:n, delta:1, sizes, keys, entry:mp4.avc1(W,H,avcC), w:W, h:H }, tracks=[track], parts=chunks.slice(); let acd='';
        if(snd){ try{ clipPanel('Making your clip','Adding the sound',0.99); const buf=await snd.done; snd.k=nClip; const A=await clipEncodeAudio(buf,acodec); tracks.push(A.track); for(const u of A.data)parts.push(u); acd=acodec; let pk=0; const ch=buf.getChannelData(0); for(let q=0;q<ch.length;q++)pk=Math.max(pk,Math.abs(ch[q])); CLIP.soundPeak=pk; }
          catch(e){ silent='The sound would not encode ('+String(e&&e.message||e).slice(0,60)+'), so this clip has no sound.'; tracks.length=1; parts.length=chunks.length; } snd=null; }
        out={ blob:new Blob(mp4.file(tracks,parts,Math.round(n/fps*1000)),{type:'video/mp4'}), type:'video/mp4', name:clipName('mp4'), codec:'avc1.42E01F'+(acd?'+'+acd:''), container:'mp4', audio:acd, silent:acd?'':silent };
      } else {
        const done=new Promise(r=>{ rec.onstop=r; }); rec.resume(); await clipWait(60); rec.stop(); await done;
        out={ audio:'', silent, blob:new Blob(CLIP.mrParts,{type:caps.mr.split(';')[0]}), type:caps.mr.split(';')[0], name:clipName(caps.mr.indexOf('mp4')>=0?'mp4':'webm'), codec:caps.mr, container:caps.mr.indexOf('mp4')>=0?'mp4':'webm' };
      }
      ok=true;
    }
  }catch(e){ err=e; }
  finally{
    try{ if(enc&&enc.state!=='closed')enc.close(); }catch(_){} try{ if(rec&&rec.state!=='inactive')rec.stop(); }catch(_){} if(stream)for(const t of stream.getTracks())t.stop(); CLIP.mrParts=CLIP.mrTrack=null;
    if(snd)await clipSoundDrain(snd);
    clipRestore(); RPU.bar.inert=false; CLIP.busy=false;
    if(REPLAY.on){ replaySeek(keepT); replayUI(); }
  }
  if(ok&&out){ CLIP.last=Object.assign(out,{ frames:n, clipFrames:nClip, cardFrames:nCard, w:W, h:H, fps, bytes:out.blob.size, ms:performance.now()-t0, path:CLIP.path, title:o.card.name+(o.card.pts?' '+o.card.pts:''), a:o.a, b:o.b, speed:o.speed });
    clipPanel('Your clip is ready',(CLIP.last.bytes/1e6).toFixed(1)+' MB. '+(CLIP.last.silent||'With sound.'),1,true); return CLIP.last; }
  if(err){ clipPanel('That did not work',String(err&&err.message||err).slice(0,120)+'. Nothing was saved.',0,true); CLIP.error=String(err&&err.message||err); }
  else { CLIP_UI.prog.hidden=true; }
  return null;
}

// a still of the picture as it is on the screen now: 1080x1350, a small logo bottom right
async function clipPhoto(){
  if(CLIP.busy||!REPLAY.on)return null; CLIP.busy=true; const t=REPLAY.t; let out=null, err=null;
  canvas.style.visibility='hidden';
  try{
    const W=1080, H=1350; clipSize(W,H); const g=clipCanvas(W,H); replaySeek(t);
    replayShow(t); updateCamera(1/60,false); scrollWorld(); clipAim(W,H,true); renderer.shadowMap.needsUpdate=true; renderReflection(); renderPost(); g.drawImage(canvas,0,0,W,H);
    g.save(); const lw=230; g.globalAlpha=0.95;
    if(typeof LOBSTER_IMG!=='undefined'&&LOBSTER_IMG.complete&&LOBSTER_IMG.naturalWidth){ const lh=lw*LOBSTER_IMG.naturalHeight/LOBSTER_IMG.naturalWidth; g.shadowColor='rgba(31,27,72,.7)'; g.shadowBlur=12; g.drawImage(LOBSTER_IMG,W-lw-36,H-lh-36,lw,lh); }
    g.restore();
    const blob=await new Promise(r=>CLIP.cv.toBlob(r,'image/jpeg',0.92));
    if(!blob)throw new Error('the picture would not save');
    out={ blob, type:'image/jpeg', name:clipName('jpg'), w:W, h:H, bytes:blob.size, kind:'photo', title:'Thursday Yacht Club' };
  }catch(e){ err=e; }
  finally{ clipRestore(); CLIP.busy=false; if(REPLAY.on){ replaySeek(t); replayUI(); } }
  if(out){ CLIP.last=out; clipPanel('Your photo is ready',(out.bytes/1e3).toFixed(0)+' kB.',1,true); return out; }
  clipPanel('That did not work',String(err&&err.message||err).slice(0,120),0,true); return null;
}
CLIP_UI.clip.addEventListener('click',()=>{ clipMake(); });
CLIP_UI.photo.addEventListener('click',()=>{ clipPhoto(); });
CLIP_UI.cancel.addEventListener('click',()=>{ if(CLIP.busy)CLIP.cancel=true; else { CLIP_UI.prog.hidden=true; CLIP_UI.clip.focus({preventScroll:true}); } });
CLIP_UI.share.addEventListener('click',()=>{ clipShare(); });
CLIP_UI.save.addEventListener('click',()=>{ clipSave(); });

// say, before anyone makes one, what this browser leaves out
clipCaps().then(c=>{ CLIP.note=!c.video&&!c.mr?'This browser cannot make clips. Photos still work.':!c.video?'Clips from this browser have no sound.':(!c.aac&&!c.opus)?'Clips from this browser have no sound.':''; if(REPLAY.on)replayNote(CLIP.note); });
