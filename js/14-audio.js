// Audio, DJ Poorly P's music from the boat, and the sound settings.
'use strict';

// ---------- audio ----------
// Mix: engine -> engineBus, everything else -> fxBus, both -> master (M mutes it) -> a limiter, so turning everything
// up in Settings can't clip. The music is the SoundCloud widget's own volume (djVolume).
// buildAudio(ctx,dest) makes the whole graph once, on any context (tools/probe.js checkSound builds one on an
// OfflineAudioContext to measure it), and nothing is made after that: every sound is a voice that is already running
// into a gain at zero. The beds and the sounds that follow the ride (spray, wash, wind, the edge hiss, the slide scrub,
// the rope's creak) have their gains and filters set once a frame by updateAudio; the one-shots (splash, slap, thump,
// twang, whip) have an envelope scheduled on their gain when their moment comes, read off the rider's state changing
// from one frame to the next. AC is the page's context, AU the graph the game is playing on.
let AC=null, AU=null;
// Settings volumes are 0-100. 75 plays a sound at its level in the original mix; the taper is squared so the slider
// feels even to the ear: 100 is about 5 dB louder, 50 about 7 dB quieter, 0 silent. The boat starts down at 30.
// Only the sliders the player has moved are saved, so a later change to a default still reaches everyone else.
// (The key moved on from 'tyc-sound', which saved every slider, including the boat at its old default of 75.)
const SOUND_KEY='tyc-sound-2', SOUND_DEF={music:75,engine:30,fx:75};
const sound=Object.assign({},SOUND_DEF);
try{ const saved=JSON.parse(localStorage.getItem(SOUND_KEY)||'{}'); for(const k in SOUND_DEF){ const v=Number(saved[k]); if(saved[k]!=null && Number.isFinite(v))sound[k]=clamp(Math.round(v),0,100); } }catch(_){}
const soundLevel=v=>Math.pow(v/75,2);
function applySound(){
  if(AU){ AU.engineBus.gain.value=soundLevel(sound.engine); AU.fxBus.gain.value=soundLevel(sound.fx); AU.master.gain.value=muted?0:0.9; }
  dj.vol=-1;   // push the music volume on the next frame
}
function setMuted(v){ muted=v; applySound(); const c=document.getElementById('vol-mute'); if(c)c.checked=v; }
function initAudio(){
  if(AC)return; try{AC=new (window.AudioContext||window.webkitAudioContext)();}catch(e){return;}
  try{ AU=buildAudio(AC,AC.destination); applySound(); }catch(e){ AU=null; }   // a browser short of a node type rides on in silence
}
// The levels, as gains on each voice before the effects bus (the bus is 1 at 75 on the slider, 1.78 at 100).
const SND={
  hiss:0.2, hissLo:2400, hissEdge:1500, hissLoad:1900, hissPan:0.7,   // the edge hiss: its gain at a full edge on a loaded line; its band's centre (Hz) flat, plus this at full edge, plus this with the line loaded; how far to one side
  scrub:0.2,                       // the slide scrub with the board square at the boat's speed
  slide:0.16, knock:[0.12,0.4],    // a slide along a feature (plastic on plastic, higher and harder than the water's scrub); the knock of the board on or off one, softest to hardest
  creak:1.0, creakLo:1.1, creakHi:1.5, creakFor:0.9,   // the rope's creak: its gain at creakHi body weights on the line; nothing below creakLo; how long a held load goes on creaking (s)
  slap:[0.14,0.4], thump:0.26, thumpLo:3.5,   // the board's slap, softest to hardest landing; the thump under a heavy one, from thumpLo m/s into the water
  twang:[0.05,0.3], twangLo:0.15, twangHi:2,   // the line snapping tight: softest to hardest, by the speed it closed at (m/s)
  whip:[0.3,0.9], whipLo:1.2, whipHi:3.2,      // the wind at the top of an air this high (m)
  landTop:7.5,                     // the hardest landing that is still ridden away (m/s into the water: js/11-game.js land)
};
function buildAudio(ctx,dest){
  const A={ctx, was:null, lastL:null, taut:true, slackT:0, whipped:false, vy:0, hiss:0, hissHz:SND.hissLo, pan:0, scrub:0, creak:0, creakLeft:1,
    spray:0, wind:0, wash:0.05, engine:0.05, slide:0, onF:false, tKnock:-1, tSplash:-1, tSlap:-1, tThump:-1, tTwang:-1, tWhip:-1};
  const gain=(v,to)=>{ const g=ctx.createGain(); g.gain.value=v; if(to)g.connect(to); return g; };
  const filt=(type,hz,q,to)=>{ const f=ctx.createBiquadFilter(); f.type=type; f.frequency.value=hz; f.Q.value=q; f.connect(to); return f; };
  const osc=(type,hz,to)=>{ const o=ctx.createOscillator(); o.type=type; o.frequency.value=hz; o.connect(to); o.start(); return o; };
  const lim=A.lim=ctx.createDynamicsCompressor(); lim.threshold.value=-3; lim.knee.value=3; lim.ratio.value=20; lim.attack.value=0.003; lim.release.value=0.25;
  // The limiter leans on a loud mix but lets the tops of its waves through (the boat at 100 rode over full scale), so a
  // ceiling comes after it: nothing at all below 0.8 of full scale, then rounded off toward 0.98, never reaching it.
  const top=ctx.createWaveShaper(), cv=new Float32Array(2049);
  for(let i=0;i<cv.length;i++){ const x=i/1024-1, a=Math.abs(x); cv[i]=a<=0.8?x:Math.sign(x)*(0.8+0.18*Math.tanh((a-0.8)/0.18)); }
  top.curve=cv; lim.connect(top); top.connect(dest);
  A.master=gain(0.9,lim); A.engineBus=gain(1,A.master); const fx=A.fxBus=gain(1,A.master);
  for(const b of [A.master,fx]){ b.channelCount=2; b.channelCountMode='explicit'; }   // the hiss sits to one side; the rest is in the middle
  // the boat: two oscillators through a lowpass
  A.engineG=gain(0.05,A.engineBus); const elp=filt('lowpass',420,1.4,A.engineG); A.engineOsc=[osc('sawtooth',58,elp),osc('square',116.5,elp)];
  // two seconds of white noise, looped, played from three places in it so the voices don't sum as one signal
  // (dealt from its own seeded hand, so the same graph always plays, and measures, the same)
  const buf=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate), d=buf.getChannelData(0); let seed=0x2545f491;
  for(let i=0;i<d.length;i++){ seed^=seed<<13; seed^=seed>>>17; seed^=seed<<5; d[i]=(seed>>>0)/2147483648-1; }
  const noise=at=>{ const s=ctx.createBufferSource(); s.buffer=buf; s.loop=true; s.start(0,at); return s; };
  const nBed=noise(0), nEdge=noise(0.37), nHit=noise(1.13), nSlow=noise(0.71);
  // the beds: spray off the board, the boat's wash, wind in the air
  A.sprayG=gain(0,fx); nBed.connect(filt('bandpass',1700,0.5,A.sprayG));
  A.washG=gain(0.05,fx); nBed.connect(filt('lowpass',520,0.7,A.washG));
  A.windG=gain(0,fx); nBed.connect(filt('highpass',2600,0.4,A.windG));
  // slow noise (a few hertz), for what should not hold steady: the scrub's grain and the creak's rate
  const slow=gain(22,null); nSlow.connect(filt('lowpass',9,0.7,slow));
  // the edge hiss: a band of noise that climbs and opens with the edge and the load, panned to the spray's side
  A.hissP=ctx.createStereoPanner?ctx.createStereoPanner():null; if(A.hissP)A.hissP.connect(fx);
  A.hissG=gain(0,A.hissP||fx);
  A.hissF=filt('bandpass',SND.hissLo,0.7,A.hissG); nEdge.connect(A.hissF);
  // the slide scrub: lower and rougher, its level wandering with the slow noise
  A.scrubG=gain(0,fx); const grain=gain(1,A.scrubG); slow.connect(gain(1.1,grain.gain)); A.scrubF=filt('bandpass',620,1.1,grain); nEdge.connect(A.scrubF);
  // the slide along a feature: bright and thin, wandering with the slow noise; the knock: a short low note over a click of noise
  A.slideG=gain(0,fx); const grain2=gain(1,A.slideG); slow.connect(gain(0.9,grain2.gain)); A.slideF=filt('bandpass',1250,2.2,grain2); nEdge.connect(A.slideF);
  A.knockG=gain(0,fx); A.knockF=filt('bandpass',520,1.4,A.knockG); nHit.connect(A.knockF); A.knockO=osc('sine',150,A.knockG);
  // the creak: a slow sawtooth is a string of ticks, and a narrow band makes each one ring: fibres letting go under load
  A.creakG=gain(0,fx); A.creakF=filt('bandpass',820,7,A.creakG); A.creakO=osc('sawtooth',22,A.creakF); slow.connect(gain(7,A.creakO.frequency));
  // the one-shots, each a voice waiting at zero
  A.splashG=gain(0,fx); A.splashF=filt('lowpass',900,0.7,A.splashG); nHit.connect(A.splashF);
  A.slapG=gain(0,fx); A.slapF=filt('bandpass',2000,1,A.slapG); nHit.connect(A.slapF);
  A.thumpG=gain(0,fx); A.thumpO=osc('sine',60,A.thumpG);
  A.twangG=gain(0,fx); const tw=filt('lowpass',1100,0.7,A.twangG); A.twangO=[osc('triangle',90,tw),osc('sine',250,gain(0.3,tw))];
  A.whipG=gain(0,fx); A.whipF=filt('bandpass',900,3,A.whipG); nHit.connect(A.whipF);
  return A;
}
// An envelope on a waiting voice: up to peak in att seconds from wherever it is, then dying away with time constant tau.
function sndEnv(A,g,peak,att,tau){
  const t=A.ctx.currentTime, p=g.gain; p.cancelScheduledValues(t); p.setValueAtTime(p.value,t);
  p.linearRampToValueAtTime(peak,t+att); p.setTargetAtTime(0,t+att,tau); p.setValueAtTime(0,t+att+9*tau);
}
// Each one-shot takes the graph and what it follows. A voice that has only just sounded is left to ring (and on a
// context that is not running, where the clock stands still, nothing queues up).
// A splash: vol as the game asks for it (a landing's is by how hard it came down); fall 0..1 makes it a fall's, bigger
// and longer and more of a crash the faster the rider went in.
function sndSplash(A,vol,fall){
  const t=A.ctx.currentTime; if(t-A.tSplash<0.05)return; A.tSplash=t;
  A.splashF.frequency.value=fall>=0?750+650*fall:900;
  sndEnv(A,A.splashG,0.7*vol*(fall>=0?0.45+0.9*fall*fall:1),0.004,fall>=0?0.16+0.2*fall:0.2);
}
// The board's slap on the water, by the speed it came down at (m/s into the surface): short and bright, an ollie's soft.
function sndSlap(A,vn){
  const t=A.ctx.currentTime; if(t-A.tSlap<0.08)return; A.tSlap=t;
  const k=clamp((vn-0.5)/(SND.landTop-0.5),0,1); A.slapF.frequency.value=1500+1500*k;
  sndEnv(A,A.slapG,lerp(SND.slap[0],SND.slap[1],k),0.002,0.028+0.022*k);
}
// The weight of a heavy landing: a low note falling away. Nothing for a light one.
function sndThump(A,vn){
  const k=smoothstep(SND.thumpLo,SND.landTop,vn), t=A.ctx.currentTime; if(k<0.02||t-A.tThump<0.12)return; A.tThump=t;
  const f=A.thumpO.frequency; f.cancelScheduledValues(t); f.setValueAtTime(125,t); f.exponentialRampToValueAtTime(48,t+0.1);
  sndEnv(A,A.thumpG,SND.thump*k,0.006,0.08+0.05*k);
}
// The line snapping tight, by how fast it closed (m/s): a low pluck, higher and longer the harder it snaps.
function sndTwang(A,rate){
  const k=Math.pow(clamp((rate-SND.twangLo)/(SND.twangHi-SND.twangLo),0,1),0.7), t=A.ctx.currentTime; if(rate<SND.twangLo||t-A.tTwang<0.25)return; A.tTwang=t;
  const hz=84+44*k, a=A.twangO[0].frequency, b=A.twangO[1].frequency;
  a.cancelScheduledValues(t); a.setValueAtTime(hz*1.5,t); a.exponentialRampToValueAtTime(hz,t+0.045);
  b.cancelScheduledValues(t); b.setValueAtTime(hz*4.1,t); b.exponentialRampToValueAtTime(hz*2.76,t+0.045);
  sndEnv(A,A.twangG,lerp(SND.twang[0],SND.twang[1],k),0.003,0.07+0.09*k);
}
// A whip of wind over the top of a big air: a narrow band swept up and back, k 0..1 by the height.
function sndWhip(A,k){
  const t=A.ctx.currentTime; if(k<=0||t-A.tWhip<0.5)return; A.tWhip=t;
  const f=A.whipF.frequency; f.cancelScheduledValues(t); f.setValueAtTime(700,t); f.exponentialRampToValueAtTime(1900+900*k,t+0.15); f.exponentialRampToValueAtTime(850,t+0.55);
  sndEnv(A,A.whipG,lerp(SND.whip[0],SND.whip[1],k),0.15,0.1);
}
// The game's own call (js/11-game.js: a landing, by how hard; a fall, always 1). A fall's is scaled here by the speed
// the rider went in at: over the water, and down (a landing that failed has its downward speed in R.lastLanding).
// The board knocking on or off a feature, by the speed it met it at (m/s): hollow plastic, short.
function sndKnock(A,v){
  const k=clamp(v/6,0,1), t=A.ctx.currentTime; if(t-A.tKnock<0.08)return; A.tKnock=t;
  A.knockF.frequency.value=480+260*k; A.knockO.frequency.value=130+50*k;
  sndEnv(A,A.knockG,lerp(SND.knock[0],SND.knock[1],k),0.002,0.035+0.03*k);
}
function playSplash(vol){
  replayEvent(RPV_SPLASH,vol,R.state==='bail'?1:0);   // a clip's sound plays it again
  const A=AU; if(!A)return;
  if(R.state!=='bail'||R.bailT!==0){ sndSplash(A,vol,-1); return; }
  const L=R.lastLanding, down=L&&L!==A.lastL?L.vn:Math.max(0,-R.vel.y);
  sndSplash(A,vol,0.35*clamp((Math.hypot(R.vel.x,R.vel.z)-7)/7,0,1)+0.65*clamp(down/7.5,0,1));
}
function updateAudio(dt){
  const A=AU; if(!A)return;
  const st=R.state, riding=st==='riding', sp=Math.hypot(R.vel.x,R.vel.z), spd=sp/BOAT_SPEED, edge=Math.abs(R.steer);
  const dBoat=camera.position.distanceTo(boat.position); const eng=clamp(1.6/(1+dBoat*0.08),0.05,0.5)*(1-0.35*dj.glow); // the tower speakers drown out some of the drone
  A.engineG.gain.value=A.engine=damp(A.engine,eng,6,dt);
  A.engineOsc[0].frequency.value=58+Math.sin(simTime*3)*0.8; A.engineOsc[1].frequency.value=116.5+Math.sin(simTime*3)*1.6;
  const onF=riding&&R.on>=0;   // on a feature: no water under the board
  A.sprayG.gain.value=A.spray=damp(A.spray,riding&&!onF?(0.03+edge*0.22)*spd:0,8,dt);
  A.windG.gain.value=A.wind=damp(A.wind,st==='air'?0.07:0,6,dt);
  A.washG.gain.value=A.wash=damp(A.wash,riding?0.06:0.02,4,dt);
  // ---- what follows the ride: nothing riding flat on a calm line, and nothing while Settings holds the ride still
  const live=riding&&!paused, ss=Math.sin(R.slide), across=ss*ss, pw=Math.pow(clamp(spd,0,1.5),1.5), load=R.tension/(RIDER_M*G);
  // the edge hiss: the rail's bite, as the roost has it (js/12-visuals.js), and more of it, brighter, the harder the line pulls
  const cut=live?smoothstep(0.12,0.9,edge*(1-across))*pw:0, pull=smoothstep(0.5,1.4,load);
  A.hissG.gain.value=A.hiss=damp(A.hiss,SND.hiss*cut*(0.4+0.6*pull),10,dt);
  { const c1=Math.min(1,cut); A.hissF.frequency.value=A.hissHz=damp(A.hissHz,SND.hissLo+SND.hissEdge*c1+SND.hissLoad*c1*pull,8,dt); }
  if(A.hissP){   // to the side the spray goes: off the rail, out of the turn, as the camera sees it
    const e=camera.matrixWorld.elements, yaw=R.boardYaw, side=R.steer>0?-1:R.steer<0?1:0;
    A.hissP.pan.value=A.pan=damp(A.pan,clamp((Math.cos(yaw)*e[0]-Math.sin(yaw)*e[2])*side,-1,1)*SND.hissPan,6,dt); }
  // the slide scrub: the board across the flow, and a little for a pressed end ploughing
  A.scrubG.gain.value=A.scrub=damp(A.scrub,live&&!onF?SND.scrub*clamp(across+0.3*Math.abs(R.press),0,1)*pw:0,10,dt);
  A.slideG.gain.value=A.slide=damp(A.slide,live&&onF?SND.slide*clamp(0.45+across+0.3*Math.abs(R.press),0,1)*pw:0,10,dt);
  // the creak: only near the top of a hard cut, quicker the more is on the line. A line has only so much creak in it:
  // held at that load it settles (creakLeft runs out in SND.creakFor seconds) and creaks again once it has been eased
  const ck=live?smoothstep(SND.creakLo,SND.creakHi,load):0;
  A.creakLeft=ck>0?Math.max(0,A.creakLeft-dt/SND.creakFor):Math.min(1,A.creakLeft+dt/1.5);
  A.creakG.gain.value=A.creak=damp(A.creak,SND.creak*ck*Math.min(1,A.creakLeft*3),ck>0?14:8,dt); A.creakO.frequency.value=19+24*ck;
  // ---- the moments, from the state changing since the last frame
  if(A.was===null){ A.was=st; A.lastL=R.lastLanding; A.taut=true; }
  // the board came down (R.lastLanding is a new one each time): the slap, and the thump under a heavy one, whether or not it was ridden away
  const L=R.lastLanding, landed=L!==A.lastL&&!!L; A.lastL=L;
  if(landed){ if(onF)sndKnock(A,L.vn); else sndSlap(A,L.vn); sndThump(A,L.vn); }
  else if(st==='bail'&&A.was==='air')sndThump(A,-A.vy);   // or the body did, without the board
  if(onF!==A.onF){ if(!landed)sndKnock(A,Math.max(0.8*sp*0.4,0.5)); A.onF=onF; }   // up onto a feature, or off it onto the water: a knock
  // the line: slack for a moment, then tight again
  if(st==='bail'){ A.taut=true; A.slackT=0; }
  else if(R.ropeTaut){
    if(!A.taut&&A.slackT>0.1){ const p=pylonPos(), x=R.pos.x-p.x, y=R.pos.y-p.y, z=R.pos.z-p.z;
      sndTwang(A,(R.vel.x*x+R.vel.y*y+(R.vel.z-BOAT_SPEED)*z)/Math.hypot(x,y,z)); }
    A.taut=true; A.slackT=0; }
  else { A.taut=false; A.slackT+=dt; }
  // the top of an air: just before it, so the whip peaks as the rider does
  if(st==='air'){ const vy=R.vel.y;
    if(!A.whipped&&vy>0&&vy<G*0.14){ A.whipped=true; sndWhip(A,smoothstep(SND.whipLo,SND.whipHi,R.maxH+vy*vy/(2*G))); } }
  else A.whipped=false;
  A.was=st; A.vy=R.vel.y;
}

// ---------- DJ Poorly P: music from the boat ----------
// Poorly P drives the boat and plays his SoundCloud through the tower speakers. The SoundCloud widget is a hidden
// iframe, like the head unit under the dash, and the DJ panel is its remote. Each entry in DJ_SETS can be a track,
// a set or a whole profile: next steps through the tracks inside one, then moves on to the next entry.
// Use full soundcloud.com addresses: on.soundcloud.com share links don't always resolve inside the widget.
// Poorly P's picks first, then the rest of his profile.
const DJ_SETS=[
  'https://soundcloud.com/paul-prouse/ukg-vol2',
  'https://soundcloud.com/paul-prouse/ukg-vol-5',
  'https://soundcloud.com/paul-prouse/hard-techno-vol-3',
  'https://soundcloud.com/paul-prouse',
];
const DJ_VOL=85;             // widget volume (0-100) with the camera on the boat; it eases off down the line
const dj={w:null,ready:false,playing:false,want:false,failed:false,set:0,idx:0,n:0,pos:0,prog:0,vol:-1,glow:0,blockAt:0,errs:0,bootT:0,progT:0,url:'',gen:0,readyGen:-1};
const djEl={panel:document.getElementById('dj'),title:document.getElementById('dj-title'),by:document.getElementById('dj-by'),art:document.getElementById('dj-art'),bar:document.getElementById('dj-bar'),play:document.getElementById('dj-play'),frame:document.getElementById('sc')};
const djWidgetUrl=url=>'https://w.soundcloud.com/player/?'+new URLSearchParams({url,auto_play:'false',visual:'false',show_comments:'false',show_reposts:'false',show_teaser:'false',hide_related:'true',buying:'false',sharing:'false',download:'false',color:'#ffed00'});
function djStatus(title,by,href){
  djEl.title.textContent=title; djEl.by.textContent='';
  if(href){ const a=document.createElement('a'); a.href=href; a.target='_blank'; a.rel='noopener'; a.textContent=by; djEl.by.append(a); } else djEl.by.textContent=by||'';
}
function djPanel(){ djEl.panel.classList.toggle('playing',dj.playing); djEl.play.setAttribute('aria-label',dj.playing?'Pause':'Play'); }
function djFail(msg){ dj.failed=true; dj.ready=false; dj.playing=false; dj.blockAt=0; djPanel(); const u=DJ_SETS[dj.set], home=/^https:\/\/soundcloud\.com\/[^/?#]+/.exec(u); djStatus(msg,"Open Poorly P's SoundCloud ↗",home?home[0]:u); }
function djBoot(){
  const s=document.createElement('script'); s.src='https://w.soundcloud.com/player/api.js'; s.async=true;
  s.onload=()=>{ if(!window.SC||!SC.Widget){ djFail("Couldn't reach SoundCloud"); return; }
    djEl.frame.src=djWidgetUrl(DJ_SETS[dj.set]); dj.w=SC.Widget(djEl.frame); djBind(); };
  s.onerror=()=>djFail("Couldn't reach SoundCloud");
  document.head.appendChild(s);
  dj.bootT=setTimeout(()=>{ if(!dj.ready && !dj.failed)djFail("Couldn't reach SoundCloud"); },15000);
}
function djBind(){
  const E=SC.Widget.Events, w=dj.w;
  w.bind(E.READY,djReady);
  w.bind(E.PLAY,()=>{ dj.playing=true; dj.blockAt=0; dj.errs=0; djEl.frame.classList.remove('show'); djNowPlaying(); });
  w.bind(E.PAUSE,()=>{ dj.playing=false; djPanel(); });
  w.bind(E.PLAY_PROGRESS,e=>{ dj.pos=e.currentPosition||0; dj.prog=e.relativePosition||0; });
  // A playlist usually moves on by itself. If nothing has started a moment after a tune ends (the end of the list,
  // or a widget that doesn't advance), Poorly P puts the next one on: round to the top again, or on to the next set.
  w.bind(E.FINISH,()=>{ dj.playing=false; djPanel(); setTimeout(()=>{ if(dj.want && !dj.playing)djNext(); },2500); });
  // a tune or link that won't play is skipped; only give up once every entry has had a go
  w.bind(E.ERROR,()=>{ if(++dj.errs>DJ_SETS.length+dj.n){ djFail("Couldn't play Poorly P's tunes"); return; }
    if(dj.ready){ if(dj.want)djNext(); } else if(DJ_SETS.length>1)djLoadSet(dj.set+1); else djFail("Couldn't find Poorly P's tunes"); });
}
function djReady(){
  if(dj.readyGen===dj.gen)return;   // the load callback and the READY event both report in; take the first
  dj.readyGen=dj.gen; clearTimeout(dj.bootT);
  dj.w.getSounds(list=>{
    dj.n=(list||[]).length;
    if(!dj.n){ if(DJ_SETS.length>1 && ++dj.errs<=DJ_SETS.length)djLoadSet(dj.set+1); else djFail("Couldn't find Poorly P's tunes"); return; }
    dj.ready=true; dj.failed=false; dj.vol=-1;
    if(dj.want)djPlay(); else djStatus('Starts when you take the handle',DJ_SETS.length>1?"Poorly P's mixes on SoundCloud":`${dj.n} tune${dj.n>1?'s':''} on SoundCloud`);
  });
}
function djNowPlaying(){
  djPanel();
  dj.w.getCurrentSoundIndex(i=>{ dj.idx=i||0; });
  dj.w.getCurrentSound(s=>{
    if(!s)return;
    const by=(s.user&&s.user.username)||'DJ Poorly P';
    djStatus(s.title||'Untitled',`${by} on SoundCloud ↗`,s.permalink_url);
    const art=(s.artwork_url||(s.user&&s.user.avatar_url)||'').replace('-large.','-t200x200.');
    djEl.art.style.backgroundImage=/^https:\/\/[^"'()\s]+$/.test(art)?`url("${art}")`:'';
    if(s.permalink_url!==dj.url){ dj.url=s.permalink_url; djEl.panel.classList.remove('flash'); void djEl.panel.offsetWidth; djEl.panel.classList.add('flash'); }
  });
}
function djVolume(){
  // louder on the boat than 20 m down the line; M mutes the music with everything else
  const d=camera.position.distanceTo(boat.position);
  const v=muted?0:Math.min(100,Math.round(DJ_VOL*(0.6+0.4*10/(10+d))*soundLevel(sound.music)));
  if(v!==dj.vol && (Math.abs(v-dj.vol)>=2 || v===0)){ dj.vol=v; dj.w.setVolume(v); }
}
function djPlay(){
  dj.want=true;
  if(!dj.ready){ if(!dj.failed)djStatus('Tuning in…','Poorly P is picking a tune'); return; }
  if(!dj.playing && !djEl.frame.classList.contains('show'))djStatus('Tuning in…','Poorly P is picking a tune');
  djVolume(); dj.w.play(); dj.blockAt=performance.now()+4000;
}
function djPause(){ dj.want=false; dj.blockAt=0; if(dj.ready)dj.w.pause(); }
function djToggle(){ if(dj.playing||(dj.want&&dj.blockAt))djPause(); else djPlay(); }
function djLoadSet(i){
  dj.set=(i+DJ_SETS.length)%DJ_SETS.length; dj.gen++; dj.ready=false; dj.idx=0; dj.pos=0; dj.prog=0;
  djStatus('Tuning in…','Poorly P is changing records');   // djReady sets the volume and then plays
  dj.w.load(DJ_SETS[dj.set],{auto_play:false,visual:false,show_comments:false,show_reposts:false,show_teaser:false,hide_related:true,buying:false,sharing:false,download:false,color:'#ffed00',callback:djReady});
}
function djSkip(i){ dj.idx=i; dj.pos=0; dj.prog=0; dj.want=true; dj.w.skip(i); djVolume(); dj.w.play(); dj.blockAt=performance.now()+4000; }
function djNext(){
  if(!dj.ready)return; dj.want=true;
  if(dj.idx<dj.n-1)djSkip(dj.idx+1);
  else if(DJ_SETS.length>1)djLoadSet(dj.set+1);
  else if(dj.n>1)djSkip(0);
  else { dj.w.seekTo(0); djPlay(); }
}
function djPrev(){
  if(!dj.ready)return; dj.want=true;
  if(dj.pos>4000||(dj.idx===0&&DJ_SETS.length===1&&dj.n===1)){ dj.w.seekTo(0); djPlay(); }   // a few seconds in, back to the top of this tune
  else if(dj.idx>0)djSkip(dj.idx-1);
  else if(DJ_SETS.length>1)djLoadSet(dj.set-1);
  else djSkip(dj.n-1);
}
function djUpdate(dt){
  dj.glow=damp(dj.glow,dj.playing?1:0,2.5,dt);
  djLed.color.setHSL((simTime*0.035)%1,0.85,0.55).convertSRGBToLinear().multiplyScalar(0.03+5*dj.glow);
  if(!dj.ready)return;
  // Some browsers (Safari mostly) won't let a hidden player start. If nothing is playing a few seconds after asking,
  // show the SoundCloud player itself so one tap inside it starts the set; it tucks away again once music plays.
  if(dj.blockAt && performance.now()>dj.blockAt){ dj.blockAt=0; if(dj.want && !dj.playing){ djEl.frame.classList.add('show'); djStatus('Tap play below ↓','Your browser asks for one tap'); djRoll(false); } }
  djVolume();
  dj.progT+=dt; if(dj.progT>0.25){ dj.progT=0; djEl.bar.style.width=(clamp(dj.prog,0,1)*100).toFixed(1)+'%'; }
}
// a mouse or touch press hands the keyboard straight back to the game, so Space pops instead of pausing the music
for(const [id,fn] of [['dj-play',djToggle],['dj-next',djNext],['dj-prev',djPrev]])
  document.getElementById(id).addEventListener('click',e=>{ fn(); if(e.detail)canvas.focus(); });
// On a phone the deck rolls up to one line: what's playing and play/pause. The chevron, or a tap on the title, opens
// the full deck, and it rolls itself up again once it's been left alone for a few seconds (not while Safari is still
// waiting for a tap on the SoundCloud player). The full-size HUD ignores all this and always shows the whole deck.
const djMore=document.getElementById('dj-more'); let djRollT=0;
function djRoll(up){
  djEl.panel.classList.toggle('rolled',up);
  djMore.setAttribute('aria-expanded',String(!up)); djMore.setAttribute('aria-label',up?'Show the music player':'Hide the music player');
  clearTimeout(djRollT); if(!up)djRollT=setTimeout(()=>djRoll(!djEl.frame.classList.contains('show')),8000);
}
djMore.addEventListener('click',e=>{ djRoll(!djEl.panel.classList.contains('rolled')); if(e.detail)canvas.focus(); });
djEl.panel.querySelector('.row').addEventListener('click',()=>{ if(djEl.panel.classList.contains('rolled'))djRoll(false); });
djEl.panel.addEventListener('pointerdown',()=>{ if(!djEl.panel.classList.contains('rolled'))djRoll(false); });   // a tap on the open deck keeps it open a while longer

// ---------- settings: sound volumes and the lens effects, over a paused ride ----------
const settingsEl=document.getElementById('settings');
let paused=false, fxPreviewT=0;
for(const k of Object.keys(SOUND_DEF)){
  const input=document.getElementById('vol-'+k), out=settingsEl.querySelector(`output[for="vol-${k}"]`);
  input.value=sound[k]; out.textContent=sound[k];
  input.addEventListener('input',()=>{
    sound[k]=Number(input.value); out.textContent=input.value; applySound();
    // the effects have nothing playing while the ride is paused, so a splash lets you hear the new level
    if(k==='fx' && performance.now()-fxPreviewT>250){ fxPreviewT=performance.now(); playSplash(0.6); }
  });
  input.addEventListener('change',()=>{
    const moved={}; for(const j in SOUND_DEF)if(sound[j]!==SOUND_DEF[j])moved[j]=sound[j];
    try{ localStorage.setItem(SOUND_KEY,JSON.stringify(moved)); }catch(_){}
  });
}
document.getElementById('vol-mute').addEventListener('change',e=>setMuted(e.target.checked));
// lens effects: the speed blur and the drops on the glass (js/03-post.js). On unless switched off; the fisheye stays.
const LENS_KEY='tyc-lens', lensEl=document.getElementById('set-lens');
try{ const v=localStorage.getItem(LENS_KEY); if(v==='0'||v==='1')lens.fx=v==='1'; }catch(_){}
lensEl.checked=lens.fx;
lensEl.addEventListener('change',()=>{ lens.fx=lensEl.checked; if(!lens.fx)lensClear(); try{ localStorage.setItem(LENS_KEY,lens.fx?'1':'0'); }catch(_){} });
// light: which look the lake wears (js/04-sky.js keeps the choice)
for(const el of settingsEl.querySelectorAll('input[name="set-light"]')){
  el.checked=el.value===currentLook;
  el.addEventListener('change',()=>{ if(el.checked)setLook(el.value); });
}
// controls: Flick or Simple (js/15-input.js keeps the choice, and puts the switch where it was left)
for(const el of settingsEl.querySelectorAll('input[name="set-controls"]'))el.addEventListener('change',()=>{ if(el.checked)setScheme(el.value,true); });
// the thumb guide on or off, and the first ride again from the top (both js/15-input.js's)
document.getElementById('set-overlay').addEventListener('change',e=>setOverlay(e.target.checked,true));
document.getElementById('set-ride').addEventListener('click',()=>{ settingsEl.close(); rideStart(true); });
function openSettings(){
  if(settingsEl.open)return;
  // let go of everything held, so nothing pops or grabs when the ride starts again
  for(const k in keys)keys[k]=false; for(const k in R.grabHeld)R.grabHeld[k]=false; R.loading=false; R.popRequest=false;
  touch.steer=touch.flip=touch.roll=0; for(const k in touch.grab)touch.grab[k]=false; flickLetGo();
  document.getElementById('vol-mute').checked=muted;
  paused=true; settingsEl.showModal();
}
settingsEl.addEventListener('close',()=>{ paused=false; canvas.focus(); });
settingsEl.addEventListener('click',e=>{ if(e.target===settingsEl)settingsEl.close(); });   // a click on the dimmed backdrop
document.getElementById('dj-set').addEventListener('click',openSettings);
