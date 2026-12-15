// Today's challenge (v0.17): one a day, the same for everyone. It comes from the UTC day number, put through a small hash into the
// table below; each is a test over what the game already says about a trick, a line or a fall. It is shown on the start card and at
// the top of the trick list, ticks when it is done, and a streak of days is kept in localStorage. No network, no clock but the page's.
'use strict';
const DAILY_KEY='tyc-daily';
// A challenge: id; text (what the player reads); kind (which events it looks at: trick, surface, bank, score); mode (one: the first
// event that passes; count: n passes; distinct: n different tricks that pass; streak: n tricks in a row without a fall; seq: the steps,
// in order, inside one line); n; test(E) over the event; steps (seq). E is the one event object, written in place:
//   name, pts (paid), flip, roll (turns), spin (degrees), lay, sw (switch), w2w, held (s on a grab), tweak, clean, airT (s), maxH (m),
//   links, mult (the line as it stands), score (the session's), bonus (a banked line's), butter
const DAILY_TABLE=[
  { id:'spin360',  text:'Land a 360. All the way round.',                 kind:'trick', mode:'one', test:E=>E.spin>=360 },
  { id:'spin540',  text:'Land a 540. Round and a bit.',                   kind:'trick', mode:'one', test:E=>E.spin>=540 },
  { id:'spin720',  text:'Land a 720. Twice round, no sick.',              kind:'trick', mode:'one', test:E=>E.spin>=720 },
  { id:'flip',     text:'Land a flip. Heels over head.',                  kind:'trick', mode:'one', test:E=>E.flip>=1 },
  { id:'roll',     text:'Land a roll. Sideways is a direction.',          kind:'trick', mode:'one', test:E=>E.roll>=1 },
  { id:'flipspin', text:'Flip and spin in the same jump.',                kind:'trick', mode:'one', test:E=>E.flip>=1&&E.spin>=180 },
  { id:'raley',    text:'Land a raley. Lay it out.',                      kind:'trick', mode:'one', test:E=>E.lay },
  { id:'switch',   text:'Land a trick riding switch.',                    kind:'trick', mode:'one', test:E=>E.sw },
  { id:'w2w',      text:'Wake to wake, and land it.',                     kind:'trick', mode:'one', test:E=>E.w2w },
  { id:'grab',     text:'Grab the board and land it.',                    kind:'trick', mode:'one', test:E=>E.held>0 },
  { id:'grab1',    text:'Hold a grab for a whole second.',                kind:'trick', mode:'one', test:E=>E.held>=1 },
  { id:'tweak',    text:'Land a tweaked grab. Bend it.',                  kind:'trick', mode:'one', test:E=>E.tweak },
  { id:'clean180', text:'Land a clean 180. No wobbles.',                  kind:'trick', mode:'one', test:E=>E.spin>=180&&E.spin<360&&E.flip<1&&E.roll<1&&E.clean },
  { id:'big1000',  text:'One trick worth 1,000 or more.',                 kind:'trick', mode:'one', test:E=>E.pts>=1000 },
  { id:'big2000',  text:'One trick worth 2,000 or more.',                 kind:'trick', mode:'one', test:E=>E.pts>=2000 },
  { id:'big4000',  text:'One trick worth 4,000 or more. Show off.',       kind:'trick', mode:'one', test:E=>E.pts>=4000 },
  { id:'air2',     text:'Get 2 metres up.',                               kind:'trick', mode:'one', test:E=>E.maxH>=2 },
  { id:'air3',     text:'Get 3 metres up. Wave to the gulls.',            kind:'trick', mode:'one', test:E=>E.maxH>=3 },
  { id:'hang',     text:'Hang in the air for 1.5 seconds.',               kind:'trick', mode:'one', test:E=>E.airT>=1.5 },
  { id:'hang2',    text:'Two whole seconds of air. Take a breath.',       kind:'trick', mode:'one', test:E=>E.airT>=2 },
  { id:'butter',   text:'Hold a butter slide. Smooth.',                   kind:'surface', mode:'one', test:E=>E.butter },
  { id:'surface',  text:'Turn the board right round on the water.',       kind:'surface', mode:'one', test:E=>!E.butter },
  { id:'three',    text:'Land 3 tricks.',                                 kind:'trick', mode:'count', n:3, test:()=>true },
  { id:'five',     text:'Land 5 tricks. Busy afternoon.',                 kind:'trick', mode:'count', n:5, test:()=>true },
  { id:'distinct3',text:'Land 3 different tricks. No repeats.',           kind:'trick', mode:'distinct', n:3, test:()=>true },
  { id:'spins3',   text:'Land 3 spins.',                                  kind:'trick', mode:'count', n:3, test:E=>E.spin>=180 },
  { id:'flips2',   text:'Land 2 flips. Up, over, again.',                 kind:'trick', mode:'count', n:2, test:E=>E.flip>=1 },
  { id:'grabs3',   text:'Land 3 grabs. Sticky fingers.',                  kind:'trick', mode:'count', n:3, test:E=>E.held>0 },
  { id:'streak3',  text:'Land 3 tricks without a fall.',                  kind:'trick', mode:'streak', n:3, test:()=>true },
  { id:'line3',    text:'Make a line of 3 tricks.',                       kind:'trick', mode:'one', test:E=>E.links>=3 },
  { id:'line4',    text:'Make a line of 4. Keep it going.',               kind:'trick', mode:'one', test:E=>E.links>=4 },
  { id:'line5',    text:'A line of 5. Absolutely not going to happen.',   kind:'trick', mode:'one', test:E=>E.links>=5 },
  { id:'bank500',  text:'Bank a line worth 500 or more.',                 kind:'bank',  mode:'one', test:E=>E.bonus>=500 },
  { id:'spinflip', text:'A spin, then a flip, in one line.',              kind:'trick', mode:'seq', steps:[E=>E.spin>=180,E=>E.flip>=1] },
  { id:'score3000',text:'Reach 3,000 points.',                            kind:'score', mode:'one', test:E=>E.score>=3000 },
  { id:'score6000',text:'Reach 6,000 points. Frame it.',                  kind:'score', mode:'one', test:E=>E.score>=6000 },
];
const DAILY={ table:DAILY_TABLE, now:()=>Date.now(), day:-1, idx:-1, st:null, done:false, last:-1, streak:0 };
const DE={ name:'', pts:0, flip:0, roll:0, spin:0, lay:false, sw:false, w2w:false, held:0, tweak:false, clean:false, airT:0, maxH:0, links:0, mult:1, score:0, bonus:0, butter:false };

// the day: whole days since 1 January 1970, UTC
const dailyDay=(ms=DAILY.now())=>Math.floor(ms/86400000);
// a small integer hash (a murmur-style finisher): the same day always gives the same number, and neighbours give unrelated ones
function dailyHash(n){ let h=(n|0)^0x9e3779b9; h=Math.imul(h^(h>>>16),0x85ebca6b); h=Math.imul(h^(h>>>13),0xc2b2ae35); return (h^(h>>>16))>>>0; }
const dailyGcd=(a,b)=>b?dailyGcd(b,a%b):a;
// day -> a place in the table. A table's worth of days is one round: the hash of the round picks a step that is coprime with the
// table's length, so inside a round no challenge comes twice, and the next round goes in a different order.
function dailyIndex(day,N=DAILY_TABLE.length){
  const round=Math.floor(day/N), pos=day-round*N, h=dailyHash(round*7919+1);
  let step=1+(h%(N-1)); while(dailyGcd(step,N)!==1)step=step%(N-1)+1;
  return (pos*step+(dailyHash(round*104729+3)%N))%N;
}
function dailyNew(i){ return { i, n:0, j:0, seen:[] }; }
// one event, to the state of a challenge; true once it is done
function dailyApply(S,kind,E){
  const C=DAILY_TABLE[S.i];
  if(kind==='fall'){ if(C.mode==='streak')S.n=0; if(C.mode==='seq')S.j=0; return false; }
  if(kind==='bank'&&C.mode==='seq')S.j=0;
  if(C.kind==='score'?(kind!=='trick'&&kind!=='bank'&&kind!=='surface'):C.kind!==kind)return false;
  switch(C.mode){
    case 'one': return !!C.test(E);
    case 'count': if(C.test(E))S.n++; return S.n>=C.n;
    case 'distinct': if(C.test(E)&&S.seen.indexOf(E.name)<0)S.seen.push(E.name); return S.seen.length>=C.n;
    case 'streak': S.n++; return S.n>=C.n;
    case 'seq': if(kind==='trick'&&C.steps[S.j](E))S.j++; return S.j>=C.steps.length;
  }
  return false;
}
function dailyLoad(){
  let o=null; try{ o=JSON.parse(localStorage.getItem(DAILY_KEY)||'null'); }catch(_){}
  const day=dailyDay(); DAILY.day=day; DAILY.idx=dailyIndex(day); DAILY.st=dailyNew(DAILY.idx);
  DAILY.last=o&&Number.isFinite(o.last)?o.last:-1; DAILY.streak=o&&Number.isFinite(o.streak)?o.streak:0; DAILY.done=DAILY.last===day;
}
// the streak as it stands: alive while the last day done was today or yesterday
const dailyStreak=()=>DAILY.last>=DAILY.day-1?DAILY.streak:0;
function dailySave(){ try{ localStorage.setItem(DAILY_KEY,JSON.stringify({ last:DAILY.last, streak:DAILY.streak })); }catch(_){} }
// the page has been open over midnight UTC: it is a new day, a new challenge
function dailyRoll(){ if(dailyDay()!==DAILY.day){ dailyLoad(); dailyRender(); } }
function dailyFinish(){
  if(DAILY.done)return; DAILY.done=true;
  DAILY.streak=DAILY.last===DAILY.day-1?DAILY.streak+1:1; DAILY.last=DAILY.day; dailySave(); dailyRender();
  if(typeof lineSay==='function')lineSay(`Today's challenge: done${DAILY.streak>1?' · '+DAILY.streak+' days running':''}`);
}
function dailyFeed(kind){ dailyRoll(); if(DAILY.done)return; if(dailyApply(DAILY.st,kind,DE))dailyFinish(); }
// the game's own calls (js/11-game.js): a trick landed, a slide on the water, a line banked, a fall
function dailyTrick(name,pts,flip,roll,spin,lay,sw,w2w,held,tweak,clean,airT,maxH){
  const E=DE; E.name=name; E.pts=pts; E.flip=flip; E.roll=roll; E.spin=spin; E.lay=lay; E.sw=sw; E.w2w=w2w; E.held=held; E.tweak=tweak; E.clean=clean; E.airT=airT; E.maxH=maxH;
  E.links=LINE.links; E.mult=LINE.mult; E.score=SESSION.score; E.butter=false; dailyFeed('trick');
}
function dailySurface(name){ const E=DE; E.name=name; E.butter=name==='Butter Slide'; E.score=SESSION.score; dailyFeed('surface'); }
function dailyBank(links,mult,bonus){ const E=DE; E.links=links; E.mult=mult; E.bonus=bonus; E.score=SESSION.score; dailyFeed('bank'); }
function dailyFall(){ dailyRoll(); if(!DAILY.done)dailyApply(DAILY.st,'fall',DE); }

// what is shown: the start card, and the top of the trick list
const DAILY_UI={ start:document.getElementById('daily-start'), text:document.getElementById('ds-text'), streak:document.getElementById('ds-streak') };
const dailyText=()=>DAILY_TABLE[DAILY.idx].text;
function dailyStreakText(){ const s=dailyStreak(); return s>0?`${s} day${s===1?'':'s'} running`:'No streak yet'; }
function dailyRender(){
  const U=DAILY_UI; if(!U.start)return;
  U.start.classList.toggle('done',DAILY.done); U.text.textContent=dailyText(); U.streak.textContent=(DAILY.done?'Done. ':'')+dailyStreakText();
}
function dailyBook(){
  dailyRoll();
  return `<h3>Today's challenge</h3><ul class="tricks daily"><li class="${DAILY.done?'on':''}"><i aria-hidden="true">${DAILY.done?'✓':''}</i><b>${dailyText()}</b><span>${DAILY.done?'Done. ':''}${dailyStreakText()}</span>${DAILY.done?'<em class="sr">done</em>':''}</li></ul>`;
}
dailyLoad(); dailyRender();
