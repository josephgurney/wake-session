// Helpers, physics tuning and the water surface: the one wake formula shared by the physics and the shaders.
'use strict';
performance.mark('tyc:game'); // tools/probe.js times the world build from here to 'tyc:built'
/* =====================================================================
   THURSDAY YACHT CLUB — a wakeboarding sim in a single file.
   Physics: rider is a point mass on an inelastic tow rope behind a boat
   moving at constant speed. On the water the board acts like a keel:
   lateral slip is resisted (grip scales with edge angle), forward drag
   is quadratic, and the rope constraint supplies the pendulum geometry
   that lets a progressive edge build speed into the wake. The water is
   an analytic surface (boat-frame wake + ambient chop) sampled by both
   the GPU (shader) and the CPU (physics) from the same formula. Takeoff
   happens when the surface falls away faster than gravity can follow.
   ===================================================================== */

// ---------- helpers ----------
const DEG = Math.PI/180;
const V3 = (x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const UP = V3(0,1,0);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const smoothstep=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const damp=(a,b,l,dt)=>lerp(a,b,1-Math.exp(-l*dt));
const moveToward=(a,b,m)=>Math.abs(b-a)<=m?b:a+Math.sign(b-a)*m;
const wrapAngle=a=>{a=(a+Math.PI)%(2*Math.PI); if(a<0)a+=2*Math.PI; return a-Math.PI;};
const dampAngle=(a,b,l,dt)=>a+wrapAngle(b-a)*(1-Math.exp(-l*dt));
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;}}

// ---------- tuning ----------
const G=9.81;
const BOAT_SPEED=9.4;        // m/s ≈ 21 mph
const ROPE_LEN=19.8;         // 65 ft
const PYLON_H=2.35, PYLON_Z=-0.4, STERN_OFF=3.3;
const EDGE_MAX=30*DEG;       // max board yaw relative to travel
const EDGE_ROLL=40*DEG;      // visual edge angle at full input
const GRIP=8.5, A_MAX=8.5, DRAG=0.03, EDGE_LD=3.0; // the edge's side force comes with drag, like a keel: lift/drag ratio
// An edge is built, not switched on: quick to a working angle (EDGE_WORK of full, at EDGE_FAST a second), then the rest
// comes as the rider leans further out against the line, at EDGE_SLOW; it lets go at EDGE_RELEASE. So a tap is a small
// edge and a full one takes most of a second of commitment (0.24 s to 60 percent, 0.84 s to full, 0.16 s to let go).
// A stick, which is already proportional, builds EDGE_STICK times as fast as a key. Riding switch it builds slower and
// never gets to quite as much. These four set what a cut reaches: tools/jump_bench.py holds them to its ranges.
const EDGE_FAST=2.8, EDGE_SLOW=0.62, EDGE_WORK=0.55, EDGE_RELEASE=6, EDGE_STICK=1.25;
const SWITCH_BUILD=0.8, SWITCH_EDGE=0.95;
// The board has a heading of its own: R.slide, radians off the carve line, turned by the slide input. Across the flow
// the fins let go: the side force falls to SLIDE_GRIP of itself and the board scrubs (SCRUB m/s2 square on), so the
// rider slows toward the boat's speed and the line does the towing, at about 0.7 body weights. A held input takes the
// board out to SLIDE_HOLD, just past square, and keeps it there (a butter slide); let go past square and it comes on
// round to riding the other way up (a surface 180: at SLIDE_WRAP short of backwards the stance changes hands), let go
// short of square and it swings back. SLIDE_W is how hard the rider turns it (rad/s, as a critically damped spring),
// SLIDE_RATE and SLIDE_ACC the most it turns at; SLIDE_BACK brings a flat board back in line, and an edge that is
// biting holds it there much harder (SLIDE_FIN), so a slide input on a hard edge is a slash, not a slide.
const SLIDE_HOLD=100*DEG, SLIDE_W=9, SLIDE_RATE=6.3, SLIDE_ACC=60, SLIDE_BACK=8, SLIDE_FIN=24, SLIDE_WRAP=10*DEG;
// A board already past SLIDE_ON on its way round to backwards is not pulled back by the same input pressed again: the
// press aims at the next square ahead, through the change of stance. So press, let go, press again is a 360 however
// early the second press comes, and a press held from the start is still a butter.
const SLIDE_ON=135*DEG;
// Committed to the wake: a rider on an edge of COMMIT_EDGE or more (or loading the line, or popping) and less than
// WAKE_COMMIT seconds from a crest at the speed they are closing on it. While that lasts, and from there on up the
// wake's face (the last WAKE_FACE m to the crest) whatever the edge does, slide and press inputs wait: held through the
// lip they are the flip or roll they always were, and the jump is the one it would have been. A rider who lets the edge
// go before the face has the board back, and can slide it off the lip.
const WAKE_COMMIT=1.0, COMMIT_EDGE=0.3, WAKE_FACE=1.5;
const SLIDE_GRIP=0.15, SCRUB=5.5;
// Catching an edge. Sliding, the rider keeps SLIDE_TRAIL of their weight on the trailing edge unasked. Lean the other
// way, onto the edge that leads, by more than CATCH_LEAN while the board is more across than along and moving sideways
// at CATCH_SPEED m/s or more, for CATCH_TIME, and it digs in: the board stops, taking some of the speed with it (the
// body leaves with CATCH_KEEP of it), and the rider is thrown downstream over it (CATCH_THROW times a landing's kick)
// and down onto the water (CATCH_SLAM of the same).
const SLIDE_TRAIL=0.3, CATCH_LEAN=0.3, CATCH_SPEED=4, CATCH_TIME=0.15, CATCH_KEEP=0.65, CATCH_THROW=1.4, CATCH_SLAM=0.6;
// Small flat points for the surface moves, by half turns; a butter slide is one held BUTTER_TIME within 30 degrees of square
// A press: on in 1/PRESS_RATE s; the board keeps 1-PRESS_GRIP of its side force and ploughs PRESS_DRAG m/s^2 off its speed.
// Pressed, a held slide input spins the board freely at PRESS_SPIN times a slide's top rate (PRESS_TURN: how fast it gets
// there, 1/s) and the spring home is PRESS_LOOSE weaker. As shown: the board pitched PRESS_PITCH about a point PRESS_PIVOT m
// from its middle toward the end that is down, the hips PRESS_HIPS m toward that end and PRESS_SIT lower in the crouch.
const PRESS_RATE=4.5, PRESS_GRIP=0.35, PRESS_DRAG=0.5, PRESS_SPIN=1.25, PRESS_TURN=8, PRESS_LOOSE=0.6, PRESS_PITCH=15*DEG;
const PRESS_PIVOT=0.36, PRESS_HIPS=0.13, PRESS_SIT=0.1;
// The handle. Pulled in it shortens the line by REACH_IN m: the arms pull at REACH_PULL a second up to ARM_HOLD body
// weights on the line, less from there to ARM_MAX, where they only hold, and past it they are dragged out at ARM_YIELD a
// second for each body weight more. (ARM_MAX is the top of the bench's range for a hard cut: arms that gave at 1.3 would
// give in the middle of every cut the bench holds, and the handle would be a way of taking load off the line.)
// Let out (at REACH_RATE a second) the arms have REACH_OUT m of give: that much of the line's stretch comes on at
// REACH_SOFT of its stiffness, with ARM_DAMP of its damping at the start of it.
const REACH_IN=0.4, REACH_PULL=0.7, ARM_HOLD=1.3, ARM_MAX=1.5, ARM_YIELD=12, REACH_RATE=2.5, REACH_OUT=0.25, REACH_SOFT=0.3, ARM_DAMP=0.5;
// As shown: how much shorter the arms are pulled in and how much longer let out (of their reach), and how far a sliding
// rider sits down into it (added to the crouch, square to the flow).
const ARMS_IN=0.3, ARMS_OUT=0.05, SLIDE_SIT=0.12;
const SURF_PTS=[0,50,150,250,400], BUTTER_PTS=80, BUTTER_TIME=0.8, SURF_SETTLE=0.25;
// The raley (v0.14). Off the lip with the heel edge still in it (R.lipEdge: the edge as it was held into the wake, a peak
// that fades at EDGE_FADE a second, so letting go on the face to pop does not lose it) and a loaded line (R.lipLoad: the
// same for the line's pull, in body weights, fading at LOAD_FADE a second), a handle let out RALEY_REACH or more of the
// way, at the lip or in the first RALEY_WINDOW s of the air, lets the board swing up behind. It takes RALEY_OUT s to lay
// out; it stays out while the handle is held out, and for RALEY_HOLD s of air whatever the hands do; then the board
// comes back under in RALEY_IN s. Touching down more than RALEY_LAND of the way out is a fall. As shown: the body
// RALEY_TILT off upright, head toward the boat. It pays RALEY_PTS and RALEY_STYLE more for each second fully laid out.
const EDGE_FADE=1, LOAD_FADE=1, EDGE_SAID=0.25;   // EDGE_SAID: this much of an edge at the lip is an approach worth naming
const RALEY_EDGE=0.6, RALEY_LOAD=0.9, RALEY_REACH=0.3, RALEY_WINDOW=0.25, RALEY_OUT=0.25, RALEY_HOLD=0.5, RALEY_IN=0.3, RALEY_LAND=0.35;
const RALEY_TILT=104*DEG, RALEY_PTS=500, RALEY_STYLE=400;
// Lines. A trick landed starts a line or joins the one alive: the next has LINE_WINDOW s of riding (the air does not
// count) to land in. Each trick not yet in the line is a link, and the links set the multiplier (LINE_MULT, by links);
// the same trick again pays LINE_REPEAT of itself (second, third, fourth time on) and is no link. Every trick's own
// points are scored as it lands; what the multiplier adds on top is held until the line lapses, when it is banked, and
// a fall loses it. A surface move pays its flat points and tops the clock back up to LINE_SURF s, LINE_SURF_MAX times
// between airs: it keeps a line alive and never starts one or adds a link.
const LINE_WINDOW=5, LINE_SURF=3.5, LINE_SURF_MAX=2, LINE_MULT=[1,1,1.25,1.5,1.75,2], LINE_REPEAT=[1,0.5,0.25,0.1];
const GOAL_GRAB=1, GOAL_SWITCH=10, GOAL_BIG=2000;   // session goals: a grab held this long (s), this long riding switch (s), a trick worth this much
// Rotation in the air. Angular momentum is set at the lip and then conserved: rotation inputs in the takeoff window turn
// the body (charge L, harder off a bigger pop); after that the same inputs only change body shape. Holding the rotation
// tucks (spins about 1.7x faster, inverts nearly 3x), letting go relaxes, pushing the other way opens up to slow it for
// the landing. Rate = L / I(shape). I is in kg m^2 (diver and rider estimates); L in those units times degrees/s.
const ROT={spin:{open:3.8,tight:2.0,Lmax:960,period:180},flip:{open:13,tight:4.5,Lmax:1450,period:360},roll:{open:13,tight:4.5,Lmax:1450,period:360}};
const TAKEOFF_WINDOW=0.45, CHARGE_TIME=0.25; // when a rotation can still be started after leaving the lip; how long a full one takes to wind in
const ASSIST_MAX=25;          // degrees: the most the rider can reorient in the last moment before landing
const RIDER_M=80;            // rider plus board, kg
const ROPE_K=2000, ROPE_C=240; // poly-E line: stretches 2-3% under a hard cut; damped by the arms and body
const HANDLE_MAX=2.8;        // line pull, in body weights, that rips the handle out of the rider's hands
const ABSORB=2.4;            // vertical speed (m/s) relaxed legs soak up going over a wake, like skiing moguls

// ---------- water surface (shared CPU/GPU) ----------
// The wake, from measured wakes (Goudey & Girod 2015: a ballasted 23 ft wake boat at 22 mph) and how riders describe
// them. Lateral offset u, distance d behind the transom, s = |u| - crest (positive outside). One side, outside in:
// flat lake, a dip (near the boat deeper than the crest is tall), a concave ramp kicking to about 30 degrees at a crisp
// lip, a gentler back face (the wave runs outward, so its back is the long side) with a ripple or two behind it, then
// the trough: one wide hollow the hull digs between the wakes, with the prop wash boiling down the middle. The crests
// fan out at about 9 degrees (Rabaud & Moisy: narrower than Kelvin's 19.5 at this boat's Froude number), so a 65 ft
// line meets them 7.3 m apart. Close to the boat it's steep and narrow; further back lower, wider and rounder, and it
// fades slowly, so the V runs a long way down the lake. ph is the stern's lake position mod WAKE_PH_PERIOD (reduced on
// the CPU, so no shader takes sin() of a raw world position): it fixes the boil to the water, not the boat.
const WAKE_PH_PERIOD=12;
const WAKE_GLSL = `
float wakeTrough(float d){ return d <= 0.0 ? 0.0 : 0.46*exp(-pow(d/24.0, 1.3)); }
// the terms that depend only on d, worked out once when a pixel samples the wake more than once
struct WakeK { float xc, A, T, D, W, Lb, rho, rip, boil, ramp; };
WakeK wakeK(float d){
  WakeK k;
  k.xc = 1.1 + 0.155*d;
  k.A = 0.354*(1.0 - 0.58*exp(-d/4.5))*pow(1.0 + max(d - 14.0, 0.0)/28.6, -0.3);
  k.T = wakeTrough(d);
  k.D = 0.5 + 0.95*exp(-d/16.0); k.W = 1.3 + 0.051*d; k.Lb = 1.3 + 0.04*d;
  k.rho = 0.35 + 0.5*(1.0 - exp(-d/60.0));
  k.rip = k.A*0.13*exp(-d/120.0);
  k.boil = 0.035*smoothstep(0.0, 2.0, d)*(1.0 - smoothstep(15.0, 40.0, d));
  k.ramp = smoothstep(0.0, 0.6, d);
  return k;
}
// the height at offset u, before the ramp-in at the transom
float wakeP(float u, float d, float ph, WakeK k){
  float au = abs(u), s = au - k.xc, h;
  if (s >= 0.0) {
    if (s < k.W) { float r = 1.0 - s/k.W; h = k.A*((1.0 + k.D)*r*r - k.D); }
    else h = -k.A*k.D*(1.0 - smoothstep(0.0, k.W, s - k.W));
  } else {
    float t = -s, lam = 1.5, t0 = k.Lb - 0.3, t1 = t0 + 0.6;
    h = -k.T + (k.A + k.T)*(1.0 - smoothstep(0.0, k.Lb, t));
    h += k.rip*pow(k.rho, (t - t1)/lam)*cos(6.2831853*(t - t1)/lam)*smoothstep(t0, t1, t)*smoothstep(0.5, 1.3, au);
  }
  float z = ph - d;
  h += k.boil*(1.0 - smoothstep(0.5, 1.4, au))*sin(1.5707963*z + 2.2*u + 0.4)*cos(1.0471976*z - 1.6*u + 1.1);
  return h;
}
vec2 wake(float u, float d, float ph){
  if (d <= 0.0) return vec2(0.0);
  WakeK k = wakeK(d);
  float s = abs(u) - k.xc;
  return vec2(k.ramp*wakeP(u, d, ph, k), exp(-s*s/0.2));
}
float ambient(float x, float z, float t){
  return 0.045*sin(x*0.5+z*0.25+t*1.1) + 0.035*sin(x*0.22-z*0.45+t*0.8) + 0.015*sin((x+z)*1.2+t*2.0);
}`;
// Whitewater, for the water shader (needs NOISE_GLSL, WAKE_GLSL, uTime, uDetail). The wake is steady in the boat's frame,
// so where foam sits and how old it is come from the formula. C(d) is how hard the crest is breaking d metres behind the
// transom. The cap is white across the crest; lace is what it leaves behind: water crosses the crest a = -s/0.155 m of
// travel ago (the crest moves out 0.155 m a metre), at d0 = d - a, carrying C(d0) of foam that fades over L metres
// (about 2 s). Water inside the transom's width never crosses a crest. The middle is the prop wash, wide and long.
// Every pattern is in lake coordinates, so the foam streams back past the boat instead of riding along with it.
const FOAM_GLSL = `
float crestStrength(float d){ return smoothstep(0.3, 2.0, d)*(0.42 + 0.58*exp(-d/12.0))*(1.0 - smoothstep(38.0, 68.0, d)); }
// (cap, lace, middle): how strong each is here, 0 to 1
vec3 foamMasks(float u, float d, WakeK k){
  float au = abs(u), s = au - k.xc, C = crestStrength(d);
  float cap = s >= 0.0 ? 1.0 - smoothstep(0.0, 0.3 + 0.35*exp(-d/8.0), s) : 1.0 - smoothstep(0.1, 1.0, -s);
  cap *= C;
  float lc = 0.0;
  if (s < 0.0 && au > 1.1) { float a = -s/0.155, d0 = d - a; if (d0 > 0.3) lc = min(1.0, 1.4*crestStrength(d0)*exp(-a/26.0))*smoothstep(0.2, 0.9, -s); }
  float hw = 0.9 + 0.028*d;
  float mid = (1.0 - smoothstep(0.45*hw, hw, au))*smoothstep(0.0, 1.2, d)*(0.4 + 0.6*exp(-d/11.0))*(1.0 - smoothstep(90.0, 170.0, d));
  return vec3(cap, lc, mid);
}
// the pixel's footprint on the lake (dFdx, dFdy of the lake position), set by the water shader before whitewater(), and
// how close the lens is: 1 within about 5 m, 0 from 13 m out (fwNear). Near the lens the foam gets finer structure
// and crisper edges; from 13 m out (every overhead view the foam checks take, and the far wake) it is drawn as before
vec2 fwDx, fwDy; float fwNear; float fwFloor;
// cycles of a pattern with frequencies f (per metre, across and along the course) over one pixel: the larger of its sides
float cyc(vec2 f){ return max(length(f*fwDx), length(f*fwDy)); }
// how much of such a pattern a pixel can show: 1 while it's coarse against the pixel, 0 by the time a cycle is under two
// pixels, where it would only shimmer as the lake streams past
float detail(vec2 f){ return 1.0 - smoothstep(0.25, 0.6, cyc(f)); }
// value noise at frequencies f, faded toward its mean as the pixel outgrows it, and not worked out at all once it has
float vnF(vec2 xz, vec2 f, vec2 off){ float w = detail(f); return w < 0.01 ? 0.5 : mix(0.5, vnoise(xz*f + off), w); }
// m is how strong a layer is, n its pattern (roughly 0 to 1): strong is solid white, weak only the pattern's peaks. aa is
// about how much n changes across one pixel: the edge is never sharper than that, so it slides smoothly as the foam
// streams past instead of crawling a pixel at a time
// (fwFloor, the softest an edge may be: 0.2 of the pattern from 13 m out, crisper near the lens where a pixel is small)
float cover(float m, float n, float aa){ if (m < 0.02) return 0.0; float w = max(fwFloor, aa), c = 1.1 - m; return smoothstep(c - 0.5*w, c + 0.5*w, n); }
// the share a layer of strength m covers on average: what it settles to as its pattern fades
float coverAvg(float m){ return smoothstep(0.25, 0.95, m); }
// ridged noise: bright where the noise crosses its middle, so raised to a power it draws veins (0.29 on average)
float ridge(vec2 p){ return 1.0 - abs(2.0*vnoise(p) - 1.0); }
// foam drawn out along the track in veins and wisps (the crest lays it down as it runs out at 9 degrees), wobbled; one
// plain octave on low. Returns (pattern, how much of its detail the pixel shows, how much it changes across the pixel)
vec3 streaks(vec2 xz, float t){
  vec2 f = vec2(2.1, 0.6); float w1 = detail(f);
  if (w1 < 0.01) return vec3(0.29, 0.0, 0.0);
  vec2 p = xz*f; float a1 = 2.4*cyc(f)*w1;
  if (uDetail < 0.5) return vec3(mix(0.29, pow(ridge(p + vec2(0.0, t*0.05)), 2.5), w1), w1, a1);
  float w2 = detail(vec2(4.83, 1.38));
  p += 0.5*vec2(vnoise(p*0.7 + 3.0), vnoise(p*0.7 + 9.0));
  float a = pow(ridge(p + vec2(0.0, t*0.05)), 2.5), b = w2 < 0.01 ? 0.29 : pow(ridge(p*2.3 + 5.0), 2.5);
  return vec3(0.6*mix(0.29, a, w1) + 0.4*mix(0.29, b, w2), 0.6*w1 + 0.4*w2, 0.6*a1 + 0.4*2.4*cyc(vec2(4.83, 1.38))*w2);
}
// (coverage, aeration) at lake position xz. On low, one noise lookup a layer and no bubbles. Every octave keeps under
// about 2 cycles a metre along the course: the lake slides 16 cm under the cameras each frame (they ride with the boat),
// and anything finer along it boils from frame to frame. Real foam rushing past blurs into streaks the same way
vec2 whitewater(vec2 xz, float u, float d, WakeK k){
  vec3 m = foamMasks(u, d, k);
  float aer = clamp(0.8*m.x + 1.1*m.y + 0.9*m.z, 0.0, 1.0), mm = max(m.x, max(m.y, m.z));
  if (mm < 0.02) return vec2(0.0, aer);
  bool hi = uDetail > 0.5;
  // near the lens: lace. Smooth noise fine across the course and no finer than 2 cycles a metre along it (the lake
  // slides 16 cm a frame under the cameras; ridged noise's creases are finer than that and boil), warped so it wanders:
  // its lows punch holes in the foam and fray its edges into threads, and a finer octave on high breaks them up again. Faded by the pixel's footprint
  // like every octave, and by distance, so it is all gone by 13 m. nd is added to each layer's pattern (about zero on
  // average, so the share the foam covers stays put), ndA to how fast it changes across the pixel
  fwFloor = 0.2; float nd = 0.0, ndA = 0.0;
  if (fwNear > 0.01) {
    fwFloor = mix(0.2, 0.09, fwNear);
    vec2 g1 = vec2(12.0, 1.6); float w1 = hi ? detail(g1)*fwNear : 0.0;
    if (w1 > 0.01) {
      vec2 q = xz + vec2(0.22*vnoise(xz*vec2(2.3, 0.9) + 7.0), 0.0);
      nd = 0.8*w1*(vnoise(q*g1 + 11.0) - 0.5); ndA = 0.75*w1*2.0*cyc(g1);
      vec2 g2 = vec2(28.0, 2.0); float w2 = uDetail > 1.5 ? detail(g2)*fwNear : 0.0;
      if (w2 > 0.01) { nd += 0.45*w2*(vnoise(q*g2 + 5.0) - 0.5); ndA += 0.45*w2*cyc(g2); }
    }
  }
  // fine bubbles, warped so they don't line up
  float wb = hi ? detail(vec2(9.0, 1.8)) : 0.0, bub = 0.5, bubA = 0.0;
  if (wb > 0.01) { vec2 bp = xz*vec2(9.0, 1.8) + 1.5*vec2(vnoise(xz*vec2(1.9, 0.9)), vnoise(xz*vec2(1.9, 0.9) + 5.0));
    bub = mix(0.5, 0.55*vnoise(bp) + 0.45*vnF(xz, vec2(19.0, 1.9), vec2(-uTime*0.2)), wb); bubA = cyc(vec2(9.0, 1.8))*wb; }
  float f = 0.0;
  // the cap: clumps with bubbly holes
  if (m.x > 0.02) { vec2 f1 = vec2(2.4, 0.9); float w = detail(f1), w5 = hi ? detail(vec2(5.0, 1.4)) : 0.0;
    float n = 0.55*vnF(xz, f1, vec2(0.0, uTime*0.1)) + 0.3*(hi ? vnF(xz, vec2(5.0, 1.4), vec2(-uTime*0.08)) : 0.5) + 0.22*bub + nd;
    float aa = 1.5*(0.55*cyc(f1)*w + 0.3*cyc(vec2(5.0, 1.4))*w5 + 0.22*bubA + ndA);
    f = max(f, mix(cover(m.x, n, aa), coverAvg(m.x), 1.0 - w)); }
  // lace: streaks, in patches
  if (m.y > 0.02) { vec3 s = streaks(xz + 3.7, uTime); float pt = hi ? vnF(xz, vec2(0.6, 0.2), vec2(5.3)) : 0.5;
    float aa = (s.z + 0.4*bubA)*(0.45 + 0.7*pt) + 0.5*ndA;
    f = max(f, mix(cover(m.y, s.x*(0.45 + 0.7*pt)*(0.6 + 0.6*bub) + 0.5*nd, aa), 0.4*coverAvg(m.y), 1.0 - s.y)); }
  // the middle: churn streaked along the track
  if (m.z > 0.02) { vec2 f1 = vec2(2.0, 0.4), f2 = vec2(4.6, 0.92); float w = detail(f1);
    float n = 0.4*vnF(xz, f1, vec2(0.0, uTime*0.2)) + 0.12*bub + nd, aa = 1.5*(0.4*cyc(f1)*w + 0.12*bubA + ndA);
    if (hi) { vec3 s = streaks(xz + 9.1, uTime); n += 0.25*vnF(xz, f2, vec2(-uTime*0.1, 0.0)) + 0.38*s.x; aa += 1.5*0.25*cyc(f2)*detail(f2) + 0.38*s.z; }
    else n += 0.25*0.5 + 0.38*0.29;
    f = max(f, mix(cover(m.z, n, aa), 0.8*coverAvg(m.z), 1.0 - w)); }
  return vec2(f, aer);
}`;
// The same, line for line, for the physics (tools/probe.js checkWakeGPU() holds them to within a millimetre).
function wakeTrough(d){ return d<=0?0:0.46*Math.exp(-Math.pow(d/24,1.3)); }
function wakeH(u,d,ph=0){
  if(d<=0) return 0;
  const xc=1.1+0.155*d;
  const A=0.354*(1-0.58*Math.exp(-d/4.5))*Math.pow(1+Math.max(d-14,0)/28.6,-0.3);
  const T=wakeTrough(d);
  const au=Math.abs(u), s=au-xc; let h;
  if(s>=0){
    const D=0.5+0.95*Math.exp(-d/16), W=1.3+0.051*d;
    if(s<W){ const r=1-s/W; h=A*((1+D)*r*r-D); }
    else h=-A*D*(1-smoothstep(0,W,s-W));
  } else {
    const t=-s, Lb=1.3+0.04*d;
    h=-T+(A+T)*(1-smoothstep(0,Lb,t));
    const lam=1.5, t0=Lb-0.3, t1=t0+0.6, rho=0.35+0.5*(1-Math.exp(-d/60));
    h+=A*0.13*Math.exp(-d/120)*Math.pow(rho,(t-t1)/lam)*Math.cos(6.2831853*(t-t1)/lam)*smoothstep(t0,t1,t)*smoothstep(0.5,1.3,au);
  }
  const z=ph-d;
  h+=0.035*smoothstep(0,2,d)*(1-smoothstep(15,40,d))*(1-smoothstep(0.5,1.4,au))
    *Math.sin(1.5707963*z+2.2*u+0.4)*Math.cos(1.0471976*z-1.6*u+1.1);
  return smoothstep(0,0.6,d)*h;
}
const crestX = d => 1.1 + Math.max(0,d)*0.155;
// how hard the crest is breaking d metres behind the transom: FOAM_GLSL's crestStrength, for the crest spray
const crestStrength = d => smoothstep(0.3,2,d)*(0.42+0.58*Math.exp(-d/12))*(1-smoothstep(38,68,d));
// a takeoff counts as a wake jump within a metre of a crest: not from the dip outside it or the trough inside
function nearCrest(u,d){ return Math.abs(Math.abs(u)-crestX(d))<1; }
// wake to wake: taken off one side, down on the other past the far crest
function wakeToWake(takeoffU,x,d){ return Math.sign(x)===-Math.sign(takeoffU||1) && Math.abs(x)>crestX(d); }
// the stern's place on the lake, reduced: what wakeH and the shaders' uWakePh take as ph
const wakePh = boatZ => { const z=(boatZ-STERN_OFF)%WAKE_PH_PERIOD; return z<0?z+WAKE_PH_PERIOD:z; };
function ambientH(x,z,t){ return 0.045*Math.sin(x*0.5+z*0.25+t*1.1)+0.035*Math.sin(x*0.22-z*0.45+t*0.8)+0.015*Math.sin((x+z)*1.2+t*2.0); }
function waterAt(x,z,boatZ,t){ return wakeH(x, boatZ-STERN_OFF-z, wakePh(boatZ)) + ambientH(x,z,t); }
function surfaceNormal(x,z,boatZ,t,out){
  const e=0.12;
  const hx=(waterAt(x-e,z,boatZ,t)-waterAt(x+e,z,boatZ,t))/(2*e);
  const hz=(waterAt(x,z-e,boatZ,t)-waterAt(x,z+e,boatZ,t))/(2*e);
  return out.set(hx,1,hz).normalize();
}

// ---------- the park (js/17-park.js): floating features on the boat lake ----------
// Sizes are metres. A feature is a height over the water along its length (s) and across it (d): a ramp up at each end of
// a box, rail or pipe, a plateau, and a kicker that is all ramp with a drop behind the lip.
const PARK_PERIOD=100, PARK_Z0=90;   // the course repeats every 100 m of lake, and starts 90 m up it so the first runs never see it
const PARK_STEP=0.06;     // the most the water-level rider can ride up onto: higher is a wall (a fall), lower is a ramp
const PARK_DROP=0.10;     // a surface that falls away more than this in one physics step (a lip, a side) throws the rider
const PARK_RAMP=2.4;      // the ramp at each end of a box, rail or pipe, 0.4 m high over 2.4 m: about 1.6 m/s at 9.4
const PARK_SUPPORT=[0.05,0.30];   // how much of the board hangs past a feature's own half width, in line and square to it
const PARK_CASE={kicker:5.5,box:6.5,rail:6.5,pipe:6.5};   // closing speed onto a feature (m/s) past which it is a fall
const PARK_TOE=0.15;      // the lowest part of a ramp follows the water under it, so the toe is no step
const PARK_LOW=0.004;     // a feature's top no higher than this over the water is not there
const PARK_CAM=0.35;   // the lens stays this far over a feature's top
const PARK_SIT=0.12, PARK_ARMS=0.05, PARK_ARMOUT=0.04;   // on a feature the knees are softer, the arms longer and a little out
const PARK_GAP=250, PARK_TRANSFER=300;   // points for a gap (over a feature, down beyond it) and a transfer (off one onto another)
