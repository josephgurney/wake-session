// Audio, DJ Poorly P's music from the boat, and the sound settings.
'use strict';

// ---------- audio ----------
// Mix: engine -> engineBus, spray/wash/wind/splashes -> fxBus, both -> master (M mutes it) -> a limiter, so
// turning everything up in Settings can't clip. The music is the SoundCloud widget's own volume (djVolume).
let AC=null,master,engineBus,fxBus,engineGain,engineOsc,sprayGain,windGain,washGain;
// Settings volumes are 0-100. 75 plays a sound at its level in the original mix; the taper is squared so the slider
// feels even to the ear: 100 is about 5 dB louder, 50 about 7 dB quieter, 0 silent. The boat starts down at 30.
// Only the sliders the player has moved are saved, so a later change to a default still reaches everyone else.
// (The key moved on from 'tyc-sound', which saved every slider, including the boat at its old default of 75.)
const SOUND_KEY='tyc-sound-2', SOUND_DEF={music:75,engine:30,fx:75};
const sound=Object.assign({},SOUND_DEF);
try{ const saved=JSON.parse(localStorage.getItem(SOUND_KEY)||'{}'); for(const k in SOUND_DEF){ const v=Number(saved[k]); if(saved[k]!=null && Number.isFinite(v))sound[k]=clamp(Math.round(v),0,100); } }catch(_){}
const soundLevel=v=>Math.pow(v/75,2);
function applySound(){
  if(AC){ engineBus.gain.value=soundLevel(sound.engine); fxBus.gain.value=soundLevel(sound.fx); master.gain.value=muted?0:0.9; }
  dj.vol=-1;   // push the music volume on the next frame
}
function setMuted(v){ muted=v; applySound(); const c=document.getElementById('vol-mute'); if(c)c.checked=v; }
function initAudio(){
  if(AC)return; try{AC=new (window.AudioContext||window.webkitAudioContext)();}catch(e){return;}
  const lim=AC.createDynamicsCompressor(); lim.threshold.value=-3; lim.knee.value=3; lim.ratio.value=20; lim.attack.value=0.003; lim.release.value=0.25; lim.connect(AC.destination);
  master=AC.createGain(); master.connect(lim);
  engineBus=AC.createGain(); engineBus.connect(master); fxBus=AC.createGain(); fxBus.connect(master); applySound();
  const o1=AC.createOscillator(); o1.type='sawtooth'; o1.frequency.value=58; const o2=AC.createOscillator(); o2.type='square'; o2.frequency.value=116.5;
  const lp=AC.createBiquadFilter(); lp.type='lowpass'; lp.frequency.value=420; lp.Q.value=1.4;
  engineGain=AC.createGain(); engineGain.gain.value=0.05; o1.connect(lp); o2.connect(lp); lp.connect(engineGain); engineGain.connect(engineBus); o1.start(); o2.start(); engineOsc=[o1,o2];
  const buf=AC.createBuffer(1,AC.sampleRate*2,AC.sampleRate); const d=buf.getChannelData(0); for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
  const mk=(type,freq,q,g)=>{const s=AC.createBufferSource();s.buffer=buf;s.loop=true;const f=AC.createBiquadFilter();f.type=type;f.frequency.value=freq;f.Q.value=q;const gn=AC.createGain();gn.gain.value=g;s.connect(f);f.connect(gn);gn.connect(fxBus);s.start();return gn;};
  sprayGain=mk('bandpass',1700,0.5,0); washGain=mk('lowpass',520,0.7,0.05); windGain=mk('highpass',2600,0.4,0);
}
function playSplash(vol){ if(!AC)return; const buf=AC.createBuffer(1,AC.sampleRate*0.7,AC.sampleRate); const d=buf.getChannelData(0); for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,1.6); const s=AC.createBufferSource(); s.buffer=buf; const f=AC.createBiquadFilter(); f.type='lowpass'; f.frequency.value=900; const g=AC.createGain(); g.gain.value=0.7*vol; s.connect(f); f.connect(g); g.connect(fxBus); s.start(); }
function updateAudio(dt){
  if(!AC)return;
  const sp=Math.hypot(R.vel.x,R.vel.z), edge=Math.abs(R.steer);
  const dBoat=camera.position.distanceTo(boat.position); const eng=clamp(1.6/(1+dBoat*0.08),0.05,0.5)*(1-0.35*dj.glow); // the tower speakers drown out some of the drone
  engineGain.gain.value=damp(engineGain.gain.value,eng,6,dt);
  engineOsc[0].frequency.value=58+Math.sin(simTime*3)*0.8; engineOsc[1].frequency.value=116.5+Math.sin(simTime*3)*1.6;
  const sprayT=R.state==='riding'?(0.03+edge*0.22)*(sp/BOAT_SPEED):0;
  sprayGain.gain.value=damp(sprayGain.gain.value,sprayT,8,dt);
  windGain.gain.value=damp(windGain.gain.value,R.state==='air'?0.07:0,6,dt);
  washGain.gain.value=damp(washGain.gain.value,R.state==='riding'?0.06:0.02,4,dt);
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
