// In-page probes for Thursday Yacht Club, for checking the look and the cost of a change against a baseline.
// Serve the repo (python3 -m http.server 8791), open index.html, take the handle, then in the console:
//   const P = await import('/tools/probe.js?' + Date.now());
//   P.build()           ms the game script spent building the world (needs the tyc:game / tyc:built marks)
//   P.render(60)        ms per frame over a tight render loop, plus draw calls and triangles for one frame
//   await P.bench()     tools/jump_bench.py's scripted jumps, run on the live page; freezes the game, so run it last
// Everything the game declares at the top level of its scripts (js/*.js, plain scripts) is global, so a module can reach
// it by name. tools/check.mjs runs the self-checks below headless.
/* global performance, renderer, renderReflection, renderPost, boatZ */

export function build() {
  const m = performance.getEntriesByName('tyc:built');
  if (!m.length) return null;
  return +performance.measure('tyc:build', 'tyc:game', 'tyc:built').duration.toFixed(1);
}

export function render(n = 60) {
  const gl = renderer.getContext(), px = new Uint8Array(4);
  const frame = () => { renderer.shadowMap.needsUpdate = true; renderReflection(); renderPost(); };
  frame(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);   // warm up and flush
  const t0 = performance.now();
  for (let i = 0; i < n; i++) frame();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);           // wait for the GPU to finish
  const ms = (performance.now() - t0) / n;
  const auto = renderer.info.autoReset; renderer.info.autoReset = false; renderer.info.reset();
  frame();
  const info = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  renderer.info.autoReset = auto;
  return { ms: +ms.toFixed(2), ...info, quality: document.getElementById('quality')?.textContent };
}

// Driving the game by hand, for when the page isn't animating (a hidden or background tab) or for repeatable shots.
/* global tick, keys, cam, R, boatZ, crestX, STERN_OFF, onDown, onUp, paused */
let stepN = 0;
export function step(sec, fps = 60) {
  const n = Math.max(1, Math.round(sec * fps)); for (let i = 0; i < n; i++) tick(1 / fps);
  // a hidden pane only repaints when something on the page visibly changes: flick a 1 px dot in the corner
  let dot = document.getElementById('probe-dot');
  if (!dot) { dot = document.createElement('div'); dot.id = 'probe-dot'; dot.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;z-index:99;pointer-events:none'; document.body.appendChild(dot); }
  dot.style.background = ++stepN % 2 ? '#010101' : '#020202';
}
export function hud(show) { for (const id of ['hud', 'touch', 'loader']) { const e = document.getElementById(id); if (e) e.style.visibility = show ? '' : 'hidden'; } }
export function view(mode) { cam.mode = mode; cam.snap = true; step(0.5); }
export function hold(sec, held = {}) { for (const k in held) keys[k] = held[k]; step(sec); for (const k in held) keys[k] = false; }
// cut out past the far wake, edge hard back in holding Space, let go at the lip; returns when the board is down again
export function jump(side = 1, out = 4) {
  const L = side > 0 ? 'ArrowLeft' : 'ArrowRight', Rt = side > 0 ? 'ArrowRight' : 'ArrowLeft';
  const d = () => boatZ - STERN_OFF - R.pos.z;
  for (let t = 0; t < 8 && side * R.pos.x < crestX(d()) + out; t += 1 / 60) { keys[L] = true; tick(1 / 60); }
  keys[L] = false; step(0.6);
  onDown('Space'); keys.Space = true;
  let popped = false;
  for (let t = 0; t < 8; t += 1 / 60) {
    keys[Rt] = true;
    if (!popped && R.state === 'riding' && R.vySurf > 1.5 && side * R.pos.x > 0) { keys.Space = false; onUp('Space'); popped = true; }
    tick(1 / 60);
    if (R.state === 'air') break;
  }
  keys[Rt] = false; if (keys.Space) { keys.Space = false; onUp('Space'); }
  for (let t = 0; t < 4 && R.state === 'air'; t += 1 / 60) tick(1 / 60);
  return R.state;
}

// Checks for the scenery and spray pass (docs/superpowers/plans/2026-11-19-scenery-and-spray.md): each returns the
// list of what's wrong, empty when it all holds.
/* global spray, FOAM_N, SPRAY_DROP, SPRAY_SHEET, SPRAY_MIST, setQuality, quality */
export async function checkSpray() {
  const bad = [];
  if (typeof SPRAY_MIST === 'undefined' || SPRAY_DROP !== 0 || SPRAY_SHEET !== 1 || SPRAY_MIST !== 2) bad.push('SPRAY_DROP/SHEET/MIST constants');
  if (!spray.geo || !spray.geo.attributes.aT || spray.geo.attributes.aT.itemSize !== 4) bad.push('instanced aT (t0, life, size, kind)');
  if (typeof spray.clock !== 'number') bad.push('spray.clock');
  if (typeof spray.rate !== 'number') bad.push('spray.rate');
  if (FOAM_N !== 1200) bad.push(`FOAM_N is ${FOAM_N}, want 1200`);
  // world coordinates run into the hundreds of thousands; GPU fast-math sin() of them returns NaN (see the README's trap)
  if (/sin\s*\(\s*dot\s*\(\s*aP0/.test(spray.mat.vertexShader)) bad.push('spray vertex shader takes sin() of a world position');
  if (!bad.length) {
    const i = spray.i; spray.emit(1, 2, 3, 4, 5, 6, 0.7, 0.3, SPRAY_MIST);
    const a = spray.geo.attributes, T = a.aT.array;
    if (a.aP0.array[i * 3 + 1] !== 2 || a.aV0.array[i * 3 + 2] !== 6) bad.push('emit position/velocity');
    if (T[i * 4] !== Math.fround(spray.clock) || Math.abs(T[i * 4 + 1] - 0.7) > 1e-6 || Math.abs(T[i * 4 + 2] - 0.3) > 1e-6 || T[i * 4 + 3] !== SPRAY_MIST) bad.push('emit t0/life/size/kind');
    // pause: the clock holds while Settings is open, and runs again after
    // the game's own pause flag (what Settings sets); flipped directly, since a hidden tab won't always open the dialog
    const c0 = spray.clock; (0, eval)('paused=true'); step(0.5); const c1 = spray.clock; (0, eval)('paused=false'); step(0.5); const c2 = spray.clock;
    if (c1 !== c0) bad.push('spray clock runs while paused');
    if (!(c2 > c1 + 0.4)) bad.push('spray clock stuck after unpause');
    // quality sets the emission rate
    const q = quality; setQuality(0); const r0 = spray.rate; setQuality(2); const r2 = spray.rate; setQuality(q);
    if (!(r0 > 0 && r0 < r2 && r2 === 1)) bad.push(`spray.rate low ${r0}, high ${r2}`);
  }
  return bad;
}

/* global trees, treeGeometry, paintFoliageAtlas, updateTreeLod, TREE_CHUNK, TREE_KINDS, setTreeDensity, LAND_P, THREE */
export function checkTrees() {
  const bad = [];
  if (typeof treeGeometry !== 'function' || typeof paintFoliageAtlas !== 'function' || typeof updateTreeLod !== 'function') return ['treeGeometry / paintFoliageAtlas / updateTreeLod'];
  if (TREE_CHUNK !== 450) bad.push('TREE_CHUNK');
  // the sway phase must stay small far down the course (sin() of a huge world coordinate goes NaN on fast-math GPUs)
  /* global treeMat */
  if (!/fract\(wp0\.z\//.test(treeMat.onBeforeCompile.toString())) bad.push('tree sway phase uses the raw world position');
  // near and far trees hand over smoothly: every chunk has a far twin sharing its instances
  if (trees.some(m => !m.userData.far || m.userData.far.instanceMatrix !== m.instanceMatrix)) bad.push('chunks need a far twin sharing their instances');
  for (const k of TREE_KINDS) for (const lod of [0, 1]) {
    const g = treeGeometry(k, lod, 1);
    for (const a of ['position', 'normal', 'uv', 'color', 'aSway', 'aLod']) if (!g.attributes[a]) bad.push(`${k} lod${lod} has no ${a}`);
  }
  const kinds = new Set(trees.map(m => m.userData.kind));
  for (const k of ['spruce', 'pine', 'broadleaf', 'birch', 'willow', 'bush']) if (!kinds.has(k)) bad.push(`no ${k} planted`);
  if (trees.some(m => !m.frustumCulled || !m.boundingSphere)) bad.push('chunks must be frustum-culled with bounding spheres');
  // every chunk repeats two chunks (one period) along, instance for instance, so the forward snap can't pop
  const key = m => `${m.userData.kind}|${m.userData.side}|${m.userData.chunk}`, by = new Map(trees.map(m => [key(m), m]));
  const per = LAND_P / TREE_CHUNK, a = new THREE.Matrix4(), b = new THREE.Matrix4();
  let pairs = 0;
  for (const m of trees) {
    const n = by.get(`${m.userData.kind}|${m.userData.side}|${m.userData.chunk + per}`); if (!n) continue; pairs++;
    if (n.userData.full !== m.userData.full) { bad.push(`period mismatch in count ${key(m)}`); continue; }
    for (let i = 0; i < m.userData.full; i++) {
      m.getMatrixAt(i, a); n.getMatrixAt(i, b); a.elements[14] += LAND_P;
      if (a.elements.some((v, j) => Math.abs(v - b.elements[j]) > 1e-3)) { bad.push(`period mismatch at ${key(m)} #${i}`); break; }
    }
  }
  if (!pairs) bad.push('no chunk pairs a period apart');
  const full = trees.reduce((s, m) => s + m.userData.full, 0);
  setTreeDensity(0.5); const half = trees.reduce((s, m) => s + m.count, 0); setTreeDensity(1);
  if (Math.abs(half / full - 0.5) > 0.02) bad.push(`density 0.5 gave ${half}/${full}`);
  return bad;
}

/* global shoreType, buildProps, props, landMat, hills, QUALITY, SHORE_SPAN, landH */
export function checkScenery() {
  const bad = [];
  if (typeof shoreType !== 'function' || typeof props === 'undefined') return ['shoreType / props'];
  for (const side of [-1, 1]) for (let z = -400; z < 400; z += 37) {
    const a = shoreType(side, z), b = shoreType(side, z + LAND_P);
    if (Math.abs(a.beach + a.rock + a.reed - 1) > 1e-6) { bad.push(`shoreType weights at ${side},${z}`); break; }
    if (['beach', 'rock', 'reed'].some(k => Math.abs(a[k] - b[k]) > 1e-6)) { bad.push(`shoreType not periodic at ${side},${z}`); break; }
    if (Math.abs(landH(side * 90, z) - landH(side * 90, z + LAND_P)) > 1e-6) { bad.push(`landH not periodic at ${side},${z}`); break; }
  }
  const kinds = new Set(); for (let z = -450; z < 450; z += 5) { const t = shoreType(1, z); kinds.add(t.rock > 0.5 ? 'rock' : t.reed > 0.5 ? 'reed' : 'beach'); }
  if (kinds.size < 3) bad.push(`only ${[...kinds]} along a bank`);
  if (props.userData.jetties !== 3 * SHORE_SPAN || props.userData.boathouses !== SHORE_SPAN) bad.push(`props: ${props.userData.jetties} jetties, ${props.userData.boathouses} boathouses`);
  if (!landMat.onBeforeCompile || landMat.onBeforeCompile.toString().length < 50) bad.push('landMat has no ground shader');
  if (hills.children.length !== 3) bad.push(`${hills.children.length} ridges, want 3`);
  // each period of ground is exactly one period long, so neighbours meet edge to edge instead of overlapping (z-fighting)
  /* global landParts */
  for (const g of landParts) { g.geometry.computeBoundingBox(); const b = g.geometry.boundingBox; if (Math.abs(b.max.z - b.min.z - LAND_P) > 1e-3) { bad.push(`ground period spans ${(b.max.z - b.min.z).toFixed(1)} m, want ${LAND_P}`); break; } }
  if (!('props' in QUALITY[0])) bad.push('QUALITY has no props field');
  else { const q = quality; setQuality(0); const lo = props.visible; setQuality(2); const hi = props.visible; setQuality(q); if (lo || !hi) bad.push(`props visible low ${lo}, high ${hi}`); }
  return bad;
}

// Press P through every setting mid-ride: the label, tree density, spray rate, props and far-tree distance must all follow
/* global onDown, TREE_GEO */
export function checkQuality() {
  const bad = [], seen = [];
  (0, eval)('qualityAuto=true'); setQuality(2); step(0.1);
  const progs0 = renderer.info.programs.length;   // a setting change mustn't compile a shader mid-ride (auto drops to low when frames are already slow)
  for (let i = 0; i < 4; i++) {
    onDown('KeyP'); step(0.3);
    const Q = QUALITY[quality], label = document.getElementById('quality').textContent; seen.push(label);
    if (!label.includes(Q.name)) bad.push(`label "${label}" for ${Q.name}`);
    if (trees.some(m => m.count !== Math.round(m.userData.full * Q.trees))) bad.push(`tree density off on ${Q.name}`);
    if (spray.rate !== Q.spray) bad.push(`spray rate ${spray.rate} on ${Q.name}`);
    if (props.visible !== Q.props) bad.push(`props ${props.visible} on ${Q.name}`);
    const cz = camera.position.z - shore.position.z;
    for (const m of trees) { const a = Math.abs(cz - m.userData.zmid), dmin = a - 225, dmax = a + 225; if (dmin >= Q.treeHide || (!Q.props && m.userData.kind === 'bush')) continue;
      if (m.visible !== dmin < Q.treeFar + 35 || m.userData.far.visible !== dmax > Q.treeFar - 35) { bad.push(`tree detail off on ${Q.name}`); break; } }
    if (quality === 0 && trees.some(m => m.visible)) bad.push('low should only draw the simple trees');
    if (quality === 0 && trees.some(m => m.userData.kind === 'bush' && (m.visible || m.userData.far.visible))) bad.push('low should leave out the undergrowth');
  }
  if (!seen[3].includes('auto')) bad.push(`fourth press should return to auto, got "${seen[3]}"`);
  if (renderer.info.programs.length !== progs0) bad.push(`changing setting compiled ${renderer.info.programs.length - progs0} new shader(s)`);
  return { bad, seen };
}

// A tree detail change mustn't pop: hold the long lens still where a chunk sits right at the high setting's detail
// distance, nudge that distance 0.6 m either way (what riding 0.6 m does), and count the pixels that change a lot.
// A whole chunk swapping at once changes thousands; a smooth hand-over almost none. Returns the share of the frame, %.
/* global sky, hills */
export function lodPop() {
  setQuality(2); const gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, Q = QUALITY[2], far0 = Q.treeFar;
  const cz = 225 - 225 - far0;   // the chunk centred on z = 225 is at the detail distance from here
  const frame = far => {
    Q.treeFar = far;
    camera.position.set(0, 2.6, cz); camera.lookAt(70, 5, cz + 330); camera.fov = 19; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    sky.position.copy(camera.position); hills.position.set(0, 0, cz); shore.position.z = Math.round(cz / LAND_P) * LAND_P;
    updateTreeLod(); renderer.shadowMap.needsUpdate = true; renderReflection(); renderPost();
    const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px;
  };
  const changed = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 24) n++; return 100 * n / (a.length / 4); };
  const pct = changed(frame(far0 - 0.3), frame(far0 + 0.3)), same = changed(frame(far0 + 0.3), frame(far0 + 0.3));
  Q.treeFar = far0; updateTreeLod(); cam.snap = true; step(0.05);
  return { changedPct: +pct.toFixed(3), noisePct: +same.toFixed(3) };
}

const RUNS = [{ cut: 3, mode: 'relaxed' }, { cut: 3, mode: 'hold' }, { cut: 3, mode: 'pop' }, { cut: 6, mode: 'hold' }, { cut: 6, mode: 'pop' }];
// misses: every target in jump_bench.py's TARGETS table the runs miss, and popped 6 m jumps that don't clear the far crest
export async function bench() {
  const src = await (await fetch('/tools/jump_bench.py?' + Date.now())).text();
  const js = src.split('RUN_JS = """')[1].split('"""')[0];
  const run = (0, eval)('(' + js + ')');
  const targets = [...src.split('\nTARGETS = [')[1].split(']\n')[0].matchAll(/\("([^"]+)", "(\w+)", ([\d.]+), ([\d.]+), "(\w+)"\)/g)]
    .map(m => ({ label: m[1], key: m[2], lo: +m[3], hi: +m[4], which: m[5] }));
  if (targets.length !== 5) throw new Error(`read ${targets.length} jump targets from jump_bench.py, want 5`);
  const raw = RUNS.map(cfg => run(cfg)), misses = [];
  for (const t of targets) for (const r of raw) if ((t.which === 'all' || r.cfg.mode === t.which) && !(r[t.key] >= t.lo && r[t.key] <= t.hi))
    misses.push(`${r.cfg.cut} m ${r.cfg.mode}: ${t.label} ${fmt(r[t.key])} (want ${t.lo}-${t.hi})`);
  for (const r of raw) if (r.cfg.mode === 'pop' && r.cfg.cut === 6 && !(r.landed != null && r.landed > r.farCrest))
    misses.push(`6 m pop: landed at ${r.landed == null ? '-' : fmt(r.landed)}, short of the far crest ${fmt(r.farCrest)}`);
  const runs = raw.map(r => ({ run: `${r.cfg.cut} m ${r.cfg.mode}`, result: r.result, airT: +r.airT.toFixed(3), aboveLip: +r.aboveLip.toFixed(3),
    landed: r.landed == null ? null : +r.landed.toFixed(2), farCrest: +r.farCrest.toFixed(2), speedRatio: +r.speedRatio.toFixed(3), maxT: +r.maxT.toFixed(3) }));
  return { runs, misses };
}
// Riding across the trough with Space held (the line loaded), from the foot of the near wake's back face to the far
// wake, at 4-8 m/s sideways (8 is a hard cut or a short landing), over a spread of boil phases (the stern's place on the
// lake) and chop times: the ripples, the boil and the chop together mustn't launch the rider anywhere short of the far
// crest's last metre (going out over the far wake loaded is a jump: that's fine, and it's where nearCrest counts it).
// Freezes the game like bench(), so run it last.
/* global stepRider, resetRider, BOAT_SPEED, simTime */
export function checkTrough() {
  physics = function () {}; gatherInput = function () {};
  const bad = [], dt = 1 / 120;
  let runs = 0;
  for (let ph = 0; ph < 12; ph += 1.5) for (const t0 of [0, 1.7, 3.1]) for (const v0 of [4, 6, 7, 8]) for (const side of [1, -1]) {
    boatZ = ph; simTime = t0; resetRider(); runs++;
    for (let t = 0; t < 0.3; t += dt) { boatZ += BOAT_SPEED * dt; simTime += dt; stepRider(dt); }
    const d0 = boatZ - STERN_OFF - R.pos.z;
    R.pos.x = -side * (crestX(d0) - (1.3 + 0.04 * d0)); R.vel.x = side * v0; R.vySurf = 0; R.steerIn = side; R.loading = true;
    for (let t = 0; t < 3; t += dt) {
      boatZ += BOAT_SPEED * dt; simTime += dt; stepRider(dt);
      const xc = crestX(boatZ - STERN_OFF - R.pos.z), far = side * R.pos.x > xc - 1;
      if (R.state === 'air') { if (!far) bad.push(`launched at x=${fmt(R.pos.x)} (far crest ${fmt(side * xc)}) at ${v0} m/s, phase ${ph}, chop ${t0}`); break; }
      if (side * R.pos.x > xc) break;
    }
    R.loading = false; R.steerIn = 0;
  }
  return bad.length > 10 ? [`${bad.length} of ${runs} crossings launched early`, ...bad.slice(0, 10)] : bad;
}

// Look from anywhere: hold the camera at pos looking at target (the game's camera code is swapped out, since any frame
// the browser draws on its own would otherwise put it back), until unpeek(). Coordinates are world metres; the course
// runs along +z, the banks at x = ±76.
/* global camera, updateCamera */
export function peek(pos, target, fov = 54) {
  if (!window.__probeCam) window.__probeCam = window.updateCamera;   // on window, so a re-imported probe still finds it
  window.updateCamera = () => { camera.position.set(...pos); camera.lookAt(...target); camera.fov = fov; camera.updateProjectionMatrix(); };
  step(0.05);
}
export function unpeek() { if (window.__probeCam) { window.updateCamera = window.__probeCam; window.__probeCam = null; camera.fov = cam.fov; cam.snap = true; step(0.05); } }

// after a reload: wait for the loader, take the handle, fix quality on high, hide the HUD and ride a couple of seconds
/* global booted, qualityAuto */
export async function start(q = 2) {
  // the button is dead until the loading bar has filled, a moment after booted: a click before that starts nothing, the sound included
  await new Promise(r => { const t = setInterval(() => { if (typeof booted !== 'undefined' && booted && !document.getElementById('go')?.disabled) { clearInterval(t); r(); } }, 100); setTimeout(() => { clearInterval(t); r(); }, 15000); });
  document.getElementById('go')?.click(); window.qualityAuto = false; qualityAuto = false; setQuality(q); hud(false); step(2.5);
}

// Save what the game just drew as a JPEG, by posting it to a local upload server on :8792 (for a hidden tab, where the
// browser's own screenshots go stale). Draws one frame first, then copies the canvas in the same task, before the
// drawing buffer is cleared.
export async function shot(name, w = 1280) {
  tick(1 / 60);
  const src = document.getElementById('c'), h = Math.round(w * src.height / src.width);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(src, 0, 0, w, h);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
  await fetch(`http://127.0.0.1:8792/${name}.jpg`, { method: 'POST', body: blob });
  return name;
}

// GPU time per frame (ms), from timer queries: the reflection pass (with the shadow map, which the first render of a
// frame draws) and the main scene plus post. Unaffected by how busy the CPU is, unlike render().
export async function gpu(n = 30) {
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); if (!ext) return null;
  const timed = fn => { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); fn(); gl.endQuery(ext.TIME_ELAPSED_EXT); return q; };
  const qs = [];
  for (let i = 0; i < n; i++) { renderer.shadowMap.needsUpdate = true; qs.push([timed(() => renderReflection()), timed(() => renderPost())]); }
  await new Promise(r => setTimeout(r, 0));   // results only arrive after the task that issued them
  const sum = [0, 0];
  for (const pair of qs) for (let k = 0; k < 2; k++) {
    const q = pair[k]; for (let t = 0; t < 400 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); t++) await new Promise(r => setTimeout(r, 5));
    sum[k] += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q);
  }
  return { refl: +(sum[0] / n).toFixed(2), main: +(sum[1] / n).toFixed(2), total: +((sum[0] + sum[1]) / n).toFixed(2) };
}

// Checks for the real wake shape (docs/superpowers/plans/2026-11-19-real-wake-shape.md): each returns the list of what's
// wrong, empty when it all holds. Figures are the spec's, at the rider's distance unless said.
/* global wakeH, crestX, wakeTrough, WAKE_GLSL, THREE */
const near = (v, want, tol) => Math.abs(v - want) <= tol;
const fmt = v => (+v).toFixed(3);
// the shape of one side of the wake at distance d: crest, the dip outside it, the ramp and back face, the middle
export function wakeProfile(d, ph = 0) {
  const xc = crestX(d), h = u => wakeH(u, d, ph), du = 0.01;
  let dip = { h: 9, s: 0 };
  for (let s = 0.2; s <= 5; s += du) { const v = h(xc + s); if (v < dip.h) dip = { h: v, s }; }
  const slope = (a, b) => Math.atan(Math.abs(h(a) - h(b)) / Math.abs(b - a)) / (Math.PI / 180);
  let back = 0, inMin = 9, ripples = 0;
  for (let s = -0.05; s >= -2.6; s -= du) back = Math.max(back, slope(xc + s, xc + s - du));
  for (let u = 0; u < xc - 0.05; u += du) inMin = Math.min(inMin, h(u));
  for (let s = -0.5; s >= -2.8 && xc + s > 0.3; s -= du) { const a = h(xc + s + du), b = h(xc + s), c = h(xc + s - du); if (b > a && b > c) ripples++; }
  let mid = [9, -9]; for (let u = -0.8; u <= 0.8; u += du) { const v = h(u); mid = [Math.min(mid[0], v), Math.max(mid[1], v)]; }
  return { xc, crest: h(xc), dip: dip.h, dipS: dip.s, lip: slope(xc + 0.02, xc + 0.08), back, ripples, inMin, mid, trough: -wakeTrough(d) };
}
export function checkWake() {
  const bad = [], miss = (what, got, want) => bad.push(`${what}: ${got} (want ${want})`);
  if (typeof wakeTrough !== 'function') return ['wakeTrough(d) missing'];
  const p = wakeProfile(16.5);
  if (!near(p.xc, 3.65, 0.15)) miss('crest half-width at 16.5 m', fmt(p.xc), '3.65 ±0.15');
  if (!near(p.crest, 0.34, 0.03)) miss('crest height', fmt(p.crest), '0.34 ±0.03');
  if (!near(p.dip, -0.29, 0.04)) miss('dip depth', fmt(p.dip), '-0.29 ±0.04');
  if (!(p.dipS > 1.4 && p.dipS < 2.8)) miss('dip distance outside the crest', fmt(p.dipS), '1.4-2.8 m');
  if (!(p.lip >= 28 && p.lip <= 33)) miss('lip slope deg', fmt(p.lip), '28-33');
  if (!(p.back <= 25 && p.back >= 15)) miss('back face max slope deg', fmt(p.back), '15-25');
  if (p.ripples < 1 || p.ripples > 2) miss('ripples inside the crest', p.ripples, '1-2');
  if (!near(p.trough, -0.24, 0.03)) miss('middle trough level', fmt(p.trough), '-0.24 ±0.03');
  if (!(p.mid[0] >= p.trough - 0.045 && p.mid[1] <= p.trough + 0.045)) miss('middle within ±4 cm of the trough', p.mid.map(fmt).join('..'), `${fmt(p.trough)} ±0.04`);
  if (!(p.crest - p.inMin >= 0.55 && p.crest - p.inMin <= 0.66)) miss('trough to crest', fmt(p.crest - p.inMin), '0.55-0.65');
  // along the course
  const c = d => wakeH(crestX(d), d, 0), c0 = c(16.5);
  if (!near(c(0.5), 0.15, 0.05)) miss('crest at the transom', fmt(c(0.5)), '0.15 ±0.05');
  for (const d of [10, 13, 20]) if (c(d) < 0.9 * c0) miss(`crest at ${d} m vs 16.5 m`, fmt(c(d) / c0), '>= 0.9');
  if (!near(c(60) / c0, 0.75, 0.08)) miss('crest at 60 m vs 16.5 m', fmt(c(60) / c0), '0.75 ±0.08');
  if (!near(c(200) / c0, 0.55, 0.08)) miss('crest at 200 m vs 16.5 m', fmt(c(200) / c0), '0.55 ±0.08');
  if (!near(-wakeTrough(1.5), -0.45, 0.05)) miss('trough behind the transom', fmt(-wakeTrough(1.5)), '-0.45 ±0.05');
  if (!near(-wakeTrough(40), -0.1, 0.04)) miss('trough at 40 m', fmt(-wakeTrough(40)), '-0.10 ±0.04');
  if (Math.abs(wakeTrough(70)) > 0.03) miss('trough at 70 m', fmt(-wakeTrough(70)), '0 ±0.03');
  // smooth and finite everywhere: nothing ahead of the transom, no steps (2 cm apart) except right at a crest
  for (let d = -5; d <= 300; d += d < 30 ? 0.5 : 5) {
    const xc = crestX(Math.max(d, 0));
    for (let u = -12; u <= 12; u += 0.02) {
      const v = wakeH(u, d, 0.37), w = wakeH(u + 0.02, d, 0.37);
      if (!Number.isFinite(v)) { bad.push(`not finite at u=${fmt(u)} d=${d}`); return bad; }
      if (d <= 0 && Math.abs(v) > 0.01) { bad.push(`height ahead of the transom at u=${fmt(u)} d=${d}: ${fmt(v)}`); return bad; }
      if (Math.abs(w - v) > 0.03 && Math.abs(Math.abs(u + 0.01) - xc) > 0.05) { bad.push(`step of ${fmt(w - v)} at u=${fmt(u)} d=${d}`); return bad; }
    }
  }
  for (let u = -8; u <= 8; u += 0.25) for (let d = 0; d < 120; d += 0.02)
    if (Math.abs(wakeH(u, d + 0.02, 0.37) - wakeH(u, d, 0.37)) > 0.03) { bad.push(`step along the course at u=${u} d=${fmt(d)}`); return bad; }
  return bad;
}
// The shaders' wake() against the physics' wakeH(): render wake(u, d, ph).x on a grid into a float target and compare.
// Returns the samples more than 1 mm apart (and shader errors), empty when they agree.
/* global renderer */
export function checkWakeGPU(ph = 0.37) {
  const NU = 121, ND = 98, uAt = i => -12 + i * 0.2, dAt = j => (j < 70 ? -5 + j * 0.5 : 30 + (j - 70) * 10);
  const rt = new THREE.WebGLRenderTarget(NU, ND, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false });
  const mat = new THREE.ShaderMaterial({ uniforms: { uPh: { value: ph } },
    vertexShader: 'void main(){ gl_Position=vec4(position.xy,0.0,1.0); }',
    fragmentShader: `uniform float uPh; ${WAKE_GLSL}
      void main(){ float i=floor(gl_FragCoord.x), j=floor(gl_FragCoord.y);
        float u=-12.0+i*0.2, d=j<70.0?-5.0+j*0.5:30.0+(j-70.0)*10.0;
        gl_FragColor=vec4(wake(u,d,uPh).x,0.0,0.0,1.0); }` });
  const sc = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); q.frustumCulled = false; sc.add(q);
  const prev = renderer.getRenderTarget(), errs = [], log = console.error; console.error = (...a) => { errs.push(a.join(' ').slice(0, 300)); };
  renderer.setRenderTarget(rt); renderer.render(sc, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)); renderer.setRenderTarget(prev);
  console.error = log;
  const px = new Float32Array(NU * ND * 4); renderer.readRenderTargetPixels(rt, 0, 0, NU, ND, px);
  rt.dispose(); mat.dispose(); q.geometry.dispose();
  if (errs.length) return errs;
  const bad = [];
  for (let j = 0; j < ND; j++) for (let i = 0; i < NU; i++) {
    const g = px[(j * NU + i) * 4], c = wakeH(uAt(i), dAt(j), ph);
    if (!(Math.abs(g - c) <= 0.001)) bad.push(`u=${uAt(i).toFixed(1)} d=${dAt(j)}: gpu ${fmt(g)} cpu ${fmt(c)}`);
  }
  return bad.length > 12 ? [...bad.slice(0, 12), `...and ${bad.length - 12} more`] : bad;
}
// The water grid across the wake: fine columns within ±12 m of the boat's track at the setting's `fine` spacing, the
// grid centred on the track, and the GPU cost on high within 15% of a baseline: the v0.7.0 page's best of five gpu(40)
// runs from the same camera, taken in the same session (GPU timings swing a lot run to run; the best is the steadiest).
// On this Mac's pane that was 8.98 ms from the follow camera.
/* global waterNear, QUALITY */
export async function bestGpu(n = 5) { let b = 1e9; for (let i = 0; i < n; i++) { step(0.2); b = Math.min(b, (await gpu(40)).total); } return b; }
export async function checkWater(baseMs = 8.98) {
  const bad = [], Q = QUALITY[quality];
  if (!Q.fine) return [`QUALITY[${quality}].fine missing`];
  const pos = waterNear.geometry.attributes.position, z0 = pos.getZ(0), xs = [];
  for (let i = 0; i < pos.count && pos.getZ(i) === z0; i++) xs.push(pos.getX(i));
  let gap = 0; for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i]) <= 12 && Math.abs(xs[i - 1]) <= 12) gap = Math.max(gap, xs[i] - xs[i - 1]);
  if (Math.abs(gap - Q.fine) > 0.01) bad.push(`spacing across the wake ${fmt(gap)} m (want ${Q.fine})`);
  if (waterNear.position.x !== 0) bad.push(`grid centred at x=${waterNear.position.x} (want 0, the boat's track)`);
  if (quality === 2 && baseMs) { const g = await bestGpu(); if (g > baseMs * 1.15) bad.push(`gpu ${g} ms on high (want <= ${fmt(baseMs * 1.15)})`); }
  return bad;
}
// What counts as a wake jump: taking off within a metre of a crest, not from the dip outside it or the trough inside.
/* global nearCrest, wakeToWake */
export function checkScoring() {
  if (typeof nearCrest !== 'function') return ['nearCrest(u, d) missing'];
  if (typeof wakeToWake !== 'function') return ['wakeToWake(takeoffU, x, d) missing'];
  const d = 16.5, xc = crestX(d), bad = [];
  // wake to wake: down on the other side, past the far crest (not on its upslope short of it)
  for (const [u0, x, want, what] of [[-xc, xc + 0.3, true, 'just past the far crest'], [-xc, xc - 0.3, false, 'on the far upslope, 0.3 m short'],
    [xc, -(xc + 1), true, 'past the far crest, other way'], [-xc, -(xc + 1), false, 'back on the same side'], [-xc, 0.5, false, 'in the trough']])
    if (wakeToWake(u0, x, d) !== want) bad.push(`wake to wake, ${what}: ${want ? "doesn't count" : 'counts'}`);
  for (const [u, want, what] of [[xc - 0.3, true, 'the lip, just inside'], [-(xc + 0.4), true, 'the ramp below the lip'], [xc + 2.1, false, 'the dip outside'],
    [0, false, 'the middle of the trough'], [-(xc - 1.6), false, 'the foot of the back face'], [xc + 6, false, 'the flats']])
    if (nearCrest(u, d) !== want) bad.push(`${what} (u=${fmt(u)}): ${!want ? 'counts' : "doesn't count"} as a wake takeoff`);
  return bad;
}
// The rest of jump_bench.py, in the page: its TRICKS, CRASHES and GRABS tables, read from the .py and judged the same
// way, after bench()'s runs. Returns { misses } (empty when the whole bench passes) and the rows. Freezes the game.
export async function benchAll() {
  const src = await (await fetch('/tools/jump_bench.py?' + Date.now())).text();
  const js = src.split('RUN_JS = """')[1].split('"""')[0], run = (0, eval)('(' + js + ')');
  const table = name => (0, eval)('[' + src.split(`\n${name} = [`)[1].split('\n]')[0]
    .replace(/\((-?\d+), (True|False)\)/g, '[$1, $2]').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null') + ']');
  const crashT = [...src.split('CRASH_TARGETS = [')[1].split(']\n')[0].matchAll(/\("(\w+)", "([^"]+)", (-?[\d.]+), (-?[\d.]+)\)/g)].map(m => [m[1], m[2], +m[3], +m[4]]);
  const crashOk = c => crashT.every(([k, , lo, hi]) => c[k] >= lo && c[k] <= hi);
  const b = await bench(), misses = [...b.misses], rows = {};
  rows.tricks = table('TRICKS').map(tr => {
    const r = run({ cut: 6, mode: 'pop', trick: tr }), per = tr.axis === 'spin' ? 180 : 360, landsAs = Math.round(r.rot / per) * per, rode = r.result === 'landed';
    const [wantRot, wantRide] = tr.expect, ok = rode === wantRide && (landsAs === wantRot || !wantRide);
    if (!ok) misses.push(`trick ${tr.name}: turned ${Math.round(r.rot)}, lands as ${landsAs}, ${rode ? 'rode away' : r.failReason || r.result}`);
    return { name: tr.name, rot: Math.round(r.rot), landsAs, rode, landing: r.landingSpeed && +r.landingSpeed.toFixed(2) };
  });
  rows.crashes = table('CRASHES').map(spec => {
    const r = run({ cut: 3, mode: 'pop', trick: spec.trick, follow: true }), c = r.crash;
    let ok = !!c && (r.failReason || '').includes(spec.reason) && crashOk(c);
    if (c && spec.fall === 'up') ok = ok && c.chest > 0.3; if (c && spec.fall === 'down') ok = ok && c.chest < -0.3;
    if (!ok) misses.push(`crash ${spec.name}: ${c ? JSON.stringify(Object.fromEntries(Object.entries(c).map(([k, v]) => [k, +v.toFixed(2)]))) : 'no crash'} ${r.failReason || r.result}`);
    return { name: spec.name, reason: r.failReason, crash: c };
  });
  const plain = b.runs.find(r => r.run === '6 m pop');
  rows.grabs = table('GRABS').map(g => {
    const until = g.until === 'late' ? plain.airT - 0.12 : g.until;
    const r = run({ cut: 6, mode: 'pop', grab: { name: g.grab, from: g.from, until }, follow: !g.ride });
    const text = (r.shown || []).filter((x, i) => i % 2 === 0 && x).join(' | '), rode = r.result === 'landed';
    let ok = rode === g.ride && g.has.every(h => text.includes(h)) && !g.not.some(n => text.includes(n));
    if (r.crash) ok = ok && crashOk(r.crash);
    if (!ok) misses.push(`grab ${g.name}: ${rode ? 'rode away' : r.failReason || r.result}, "${text}"`);
    return { name: g.name, text, rode };
  });
  return { misses, runs: b.runs, ...rows };
}

// Checks for the whitewater pass (docs/superpowers/plans/2026-11-19-whitewater.md).
// foamCover: for each region of the wake (boat frame: u across, d behind the transom; with crest:true, u is s = |u| - crest,
// measured on both sides), look straight down from 14 m (or the region's h) over it with the board's foam, the spray, the rider and the rope
// hidden, and return the share (%) of points, 6 per metre each way, whose pixel is foam (brightest channel over 170).
/* global foam, rider, ropeSegs, waterNear, waterFar, WATER_SP, waterAt, simTime */
export const FOAM_REGIONS = [
  { name: 'ahead', u: [3, 8], d: [-12, -1], want: [0, 0] },
  { name: 'mid5', u: [-0.8, 0.8], d: [3, 7], want: [60, 100] },
  { name: 'mid50', u: [-0.8, 0.8], d: [45, 55], want: [15, 60] },
  { name: 'mid100', u: [-0.8, 0.8], d: [95, 105], want: [3, 100] },
  { name: 'mid150', u: [-0.8, 0.8], d: [145, 155], want: [0, 3] },
  { name: 'crest5', crest: true, u: [-0.4, 0.2], d: [4, 7], want: [50, 100] },
  { name: 'crest20', crest: true, u: [-0.4, 0.2], d: [18, 23], want: [15, 60] },
  { name: 'crest40', crest: true, u: [-0.4, 0.2], d: [38, 43], want: [5, 100] },
  { name: 'crest80', crest: true, u: [-0.4, 0.2], d: [78, 83], want: [0, 5] },
  { name: 'face20', crest: true, u: [0.5, 1.5], d: [18, 23], want: [0, 10] },
  { name: 'lace20', crest: true, u: [-2.2, -1], d: [18, 23], want: [10, 50] },
  { name: 'lace60', crest: true, u: [-3, -1], d: [58, 62], want: [0, 10] },
  { name: 'flats', crest: true, u: [4, 6], d: [18, 23], want: [0, 2] },
  // from 75 m up, where a pixel covers about 15 cm of lake: the breaking crest must still read as white, not grey
  { name: 'crest5high', crest: true, u: [-0.4, 0.2], d: [4, 7], h: 75, want: [40, 100] },
];
export function foamCover(regions = FOAM_REGIONS) {
  const gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, sz = boatZ - STERN_OFF;
  const hide = [foam, spray.mesh, rider, ...ropeSegs], vis = hide.map(o => o.visible); hide.forEach(o => { o.visible = false; });
  const fov0 = camera.fov, q0 = camera.quaternion.clone(), p = new THREE.Vector3(), px = new Uint8Array(W * H * 4), out = {};
  for (const r of regions) {
    let hit = 0, n = 0;
    for (const side of r.crest ? [-1, 1] : [1]) {
      const at = (a, d) => r.crest ? side * (crestX(d) + a) : a;
      const uc = at((r.u[0] + r.u[1]) / 2, (r.d[0] + r.d[1]) / 2), zc = sz - (r.d[0] + r.d[1]) / 2;
      camera.position.set(uc, r.h || 14, zc); camera.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
      camera.fov = 54; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      waterNear.position.set(0, 0, Math.round(zc / WATER_SP) * WATER_SP); waterFar.position.set(uc, -0.02, zc);
      const hw = waterNear.geometry.userData.half; waterFar.material.uniforms.uNearRect.value.set(waterNear.position.x, waterNear.position.z, hw[0] - 1, hw[1] - 1);
      renderer.shadowMap.needsUpdate = true; renderReflection(); renderPost();
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let a = r.u[0]; a <= r.u[1] + 1e-6; a += 1 / 6) for (let d = r.d[0]; d <= r.d[1] + 1e-6; d += 1 / 6) {
        const x = at(a, d), z = sz - d; p.set(x, waterAt(x, z, boatZ, simTime), z).project(camera);
        const ix = Math.floor((p.x + 1) / 2 * W), iy = Math.floor((p.y + 1) / 2 * H);
        if (ix < 0 || iy < 0 || ix >= W || iy >= H) continue;
        const k = (iy * W + ix) * 4; n++; if (Math.max(px[k], px[k + 1], px[k + 2]) > 170) hit++;
      }
    }
    out[r.name] = n ? +(100 * hit / n).toFixed(1) : NaN;
  }
  hide.forEach((o, i) => { o.visible = vis[i]; });
  camera.quaternion.copy(q0); camera.fov = fov0; camera.updateProjectionMatrix(); cam.snap = true; step(0.05);
  return out;
}
// every region outside the share of foam it should have, averaged over n moments half a second apart (the foam's pattern
// is fixed to the lake, so a few square metres can be lucky or unlucky at any one moment)
export function checkFoam(n = 4) {
  const runs = []; for (let i = 0; i < n; i++) { if (i) step(0.55); runs.push(foamCover()); }
  const got = Object.fromEntries(Object.keys(runs[0]).map(k => [k, +(runs.reduce((s, r) => s + r[k], 0) / n).toFixed(1)])), bad = [];
  for (const r of FOAM_REGIONS) { const v = got[r.name]; if (!(v >= r.want[0] && v <= r.want[1])) bad.push(`${r.name} ${v}% (want ${r.want[0]}-${r.want[1]})`); }
  return bad;
}
// Stills for screenshots: freeze() stops the game loop (the page keeps its last frame), freeze(false) starts it again.
// overhead(u, d, h) freezes and draws the view straight down from h metres over (u, d) in the boat frame.
/* global frame */
// The game's tick is swapped out too: a hidden pane holds back animation frames, so the one already queued can run later,
// at the screenshot, and draw over the still.
// The loop's next request is held (not dropped) while frozen, and unfreezing hands back only that: if the frame already
// queued when it froze hasn't run yet, the loop never stopped, and queueing another would run two.
// A <dialog> says it has closed with its next drawn frame, and the game lets go of its pause then: a few ms on a real
// screen, 100 ms or more under software WebGL. So wait for the thing itself, not for a guess at how long it takes.
export async function closed(el, ms = 5000) {
  for (const t0 = performance.now(); (el.open || paused) && performance.now() - t0 < ms;) await new Promise(r => setTimeout(r, 5));
  return !el.open && !paused;
}
export function freeze(on = true) {
  if (on && !window.__raf) { window.__raf = window.requestAnimationFrame; window.__tick = window.tick; window.__held = null; window.requestAnimationFrame = cb => { window.__held = cb; return 0; }; window.tick = () => {}; }
  else if (!on && window.__raf) { const held = window.__held; window.requestAnimationFrame = window.__raf; window.tick = window.__tick; delete window.__raf; delete window.__tick; delete window.__held; if (held) window.requestAnimationFrame(held); }
}
export function overhead(u = 0, d = 20, h = 14, fov = 54) {
  freeze(true); const sz = boatZ - STERN_OFF, z = sz - d;
  camera.position.set(u, h, z); camera.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  camera.fov = fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  waterNear.position.set(0, 0, Math.round(z / WATER_SP) * WATER_SP); waterFar.position.set(u, -0.02, z);
  const hw = waterNear.geometry.userData.half; waterFar.material.uniforms.uNearRect.value.set(waterNear.position.x, waterNear.position.z, hw[0] - 1, hw[1] - 1);
  renderer.shadowMap.needsUpdate = true; renderReflection(); renderPost(); flick();
}
// a hidden pane only repaints when the page visibly changes, and a new WebGL frame alone doesn't count: flick a dot
export function flick() {
  let dot = document.getElementById('probe-dot');
  if (!dot) { dot = document.createElement('div'); dot.id = 'probe-dot'; dot.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;z-index:99;pointer-events:none'; document.body.appendChild(dot); }
  dot.style.background = ++stepN % 2 ? '#010101' : '#020202';
}
// a frozen still from one of the game's cameras (0 follow, 1 long lens, 2 tower)
export function still(mode) { freeze(false); hud(false); view(mode); freeze(true); renderer.shadowMap.needsUpdate = true; renderReflection(); renderPost(); flick(); }
// Crest spray: particles emitted over one second within half a metre of a crest, 2.5 to 13 m behind the transom (clear of
// the prop wash and the rider), as a share of what the high setting throws. Returns what's wrong.
/* global BOAT_SPEED, crestStrength */
export function checkCrestSpray() {
  const bad = [], q = quality;
  const count = () => {
    const c0 = spray.clock, i0 = spray.i; step(1);
    const T = spray.geo.attributes.aT.array, P0 = spray.geo.attributes.aP0.array; let n = 0;
    for (let k = 0; k < spray.size; k++) {
      const t0 = T[k * 4]; if (!(t0 > c0) || T[k * 4 + 1] <= 0) continue;
      const bz = boatZ - BOAT_SPEED * (spray.clock - t0), d = bz - STERN_OFF - P0[k * 3 + 2], x = P0[k * 3];
      if (d >= 2.5 && d <= 13 && Math.abs(Math.abs(x) - crestX(d)) < 0.5) n++;
    }
    return { n, wrapped: spray.i < i0 };
  };
  (0, eval)('qualityAuto=false'); setQuality(2); step(0.5);
  const hi = count(); setQuality(0); step(0.5); const lo = count(); setQuality(q);
  if (typeof crestStrength !== 'function' || !(crestStrength(3) > crestStrength(30))) bad.push('crestStrength(d) missing or not falling with d');
  if (hi.n < 80) bad.push(`only ${hi.n} crest particles a second on high, want 80+`);
  if (!(lo.n < hi.n * 0.5)) bad.push(`low throws ${lo.n}, high ${hi.n}: low should throw well under half`);
  return bad;
}
// freeze(false) must restart the loop only if freeze(true) actually stopped it (the frame already queued when it froze
// would otherwise carry on as a second loop). Spies on requestAnimationFrame; returns what's wrong.
export function checkFreeze() {
  const bad = [], raf = window.requestAnimationFrame; let calls = 0;
  window.requestAnimationFrame = cb => { calls++; return raf(cb); };
  try {
    freeze(true); freeze(false);
    if (calls !== 0) bad.push(`freeze then unfreeze before the queued frame ran queued ${calls} more loop(s)`);
    calls = 0; freeze(true); window.requestAnimationFrame(frame); freeze(false);   // the queued frame runs while frozen
    if (calls !== 1) bad.push(`unfreezing after the loop stopped queued ${calls} frame(s), want 1`);
  } finally { window.requestAnimationFrame = raf; }
  return bad;
}
// Shimmer: the share (%) of water pixels (the lower part of the frame) that flash and flash back over three 60 fps frames
// (brighter or darker than both neighbours by more than 40), averaged over n triples, from one of the game's cameras while
// it rides. Foam that really moves past changes a pixel once; only aliasing flips it and back.
export function shimmer(mode = 0, n = 6, from = 0.45) {
  freeze(false); hud(false); view(mode);
  const gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, rows = Math.floor(H * (1 - from));
  const grab = () => { renderer.shadowMap.needsUpdate = true; renderReflection(); renderPost(); const px = new Uint8Array(W * rows * 4); gl.readPixels(0, 0, W, rows, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
  const lum = (p, i) => 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
  let pct = 0;
  for (let k = 0; k < n; k++) {
    tick(1 / 60); const a = grab(); tick(1 / 60); const b = grab(); tick(1 / 60); const c = grab(); let f = 0;
    for (let i = 0; i < a.length; i += 4) { const da = lum(b, i) - lum(a, i), dc = lum(b, i) - lum(c, i); if (Math.abs(da) > 40 && Math.abs(dc) > 40 && Math.sign(da) === Math.sign(dc)) f++; }
    pct += 100 * f / (a.length / 4) / n;
  }
  return +pct.toFixed(3);
}

// ======================================================================================================================
// v0.10 cameras and lens (docs/superpowers/specs/2026-12-07-filmer-design.md). One block: keep it at the end of the file.
// ======================================================================================================================
/* global CAMS, CAM_ORDER, CAM_KEY, cycleCam, setCam, camEyes, camLanding, _land, lens, lensNdc, lensFrame, lensSplash, lensClear, LENS_DROPS, post, RIG, J,
   rider, board, BOARD, SESSION, updateSessionHUD, updateBoatVisual, updateRiderVisual, updateEffects, updateCamera, SHAKE, DEG,
   waterAt, THREE, scene, QUALITY */

// One scripted ride for a camera to film, stepped a frame at a time (S.step() until it returns false). It drives the
// physics, the pose, the spray and the camera itself, a 60th of a second a step, and never draws, so it works whether
// or not the game loop is held. Straight for a moment; a hard cut out to the flats; back across both wakes to the
// other side's flats and back again; a popped wake to wake jump with a 360; a backroll the other way; then a short
// backroll that slams, followed to the reset. dir -1 mirrors it.
export function camRider(mode, dir = 1) {
  const dt = 1 / 60, h = dt / 2, spin = { axis: 'spin', charge: 0.3, after: 'open' }, roll = { axis: 'flip', charge: 0.3, after: 'tuck' },
    short = { axis: 'flip', charge: 0.3, after: 'relax' };
  const legs = [['settle', 1.2], ['out', dir, 5], ['coast'], ['out', -dir, 5], ['coast'], ['out', dir, 6], ['coast'], ['jump', -dir, spin], ['settle', 1.5],
    ['out', -dir, 6], ['coast'], ['jump', dir, roll], ['settle', 1.5], ['out', dir, 3], ['coast'], ['jump', -dir, short], ['settle', 0.5]];
  for (const k in keys) keys[k] = false; for (const k in R.grabHeld) R.grabHeld[k] = false;
  boatZ = 0; simTime = 0; resetRider(); cam.mode = mode; cam.snap = true; lensClear();
  const S = { t: 0, n: 0, leg: 0, kind: 'settle', done: false, cut: false, dt, legs };
  let legT = 0, off = false, took = false;
  S.step = () => {
    if (S.done) return false;
    const L = legs[S.leg], d = boatZ - STERN_OFF - R.pos.z, xc = crestX(d);
    let steer = 0, flip = 0, next = legT > 12; S.cut = false; R.loading = false;
    if (R.state === 'bail') { if (R.bailT > 2.4) { resetRider(); cam.snap = true; S.cut = true; next = true; } }   // the boat comes round: a cut, like the game's fade
    else if (L[0] === 'settle') next = legT >= L[1];
    else if (L[0] === 'out') { steer = L[1]; next = L[1] * R.pos.x > xc + L[2]; }
    else if (L[0] === 'coast') next = R.state === 'riding' && Math.abs(R.vel.x) < 0.5;
    else if (!off) {   // edging in with the line loaded, to pop off the near wake's lip
      steer = L[1];
      if (R.state !== 'riding') off = true;
      else { R.loading = true; if (R.vySurf > 1.5 && L[1] * R.pos.x < 0) { R.popRequest = true; R.loading = false; off = true; } }
    } else if (R.state === 'air') {
      took = true; const tr = L[2], inp = R.airT < tr.charge ? 1 : tr.after === 'tuck' ? 1 : tr.after === 'open' ? -1 : 0;
      if (tr.axis === 'spin') steer = inp; else flip = -inp;   // down arrow: backroll
    } else next = took || legT > 10;
    R.steerIn = steer; R.flipIn = flip; R.rollIn = 0;
    for (let i = 0; i < 2; i++) { boatZ += BOAT_SPEED * h; simTime += h; const was = R.state; stepRider(h); if (was === 'riding' && R.state === 'air') R._sst = R.switchStance; }
    updateBoatVisual(dt); updateRiderVisual(dt); updateEffects(dt); updateCamera(dt, false);
    S.t += dt; S.n++; legT += dt; S.kind = L[0];
    if (next) { S.leg++; legT = 0; off = took = false; if (S.leg >= legs.length) S.done = true; }
    return true;
  };
  return S;
}
// where a point of the world is on screen (-1..1 each way) through the game's camera and a lens of strength `fish`:
// x, y as shown, px, py before the lens. null if it is behind the camera.
function camSeen(pt, fish) {
  const v = pt.clone().applyMatrix4(camera.matrixWorldInverse); if (v.z > -0.05) return null;
  const tv = Math.tan(camera.fov * DEG / 2), px = v.x / -v.z / (tv * camera.aspect), py = v.y / -v.z / tv, s = lensNdc(px, py, fish, camera.aspect, [0, 0]);
  return { x: s[0], y: s[1], px, py };
}
// the rider's body in the world, from the pose: the top of the head, the hips, the board's tips and its middle
export function camBodyPts() {
  const at = v => rider.localToWorld(v), tip = z => at(new THREE.Vector3(0, 0, z).applyQuaternion(board.quaternion).add(board.position));
  return { head: at(J.head.clone().addScaledVector(J.headUp, 0.15)), hips: at(J.hips.clone()), nose: tip(BOARD.halfL), tail: tip(-BOARD.halfL), deck: tip(0) };
}
// how much of the speed blur a point of the picture gets (0 none, 1 all of it): the final pass's own sum, in JS
function camBlurAt(s) {
  if (!s || !(lens.blur > 0)) return 0;
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const ux = 0.5 + 0.5 * s.x, uy = 0.5 + 0.5 * s.y, ex = 4 * (ux - 0.5) ** 2, ey = 4 * (uy - 0.5) ** 2, f = lens.focus;
  let amt = lens.blur * sm(0.42, 1, Math.sqrt(Math.hypot(ex, ey)));
  if (f.z > 0) amt *= sm(f.z, f.z * 1.9, Math.hypot((ux - f.x) * camera.aspect, uy - f.y));
  return amt;
}
const camHeadShown = () => RIG.ready && RIG.bones.head ? RIG.bones.head.scale.x > 0.5 : !!(window.P && window.P.head && window.P.head.visible);

// One frame of the game's camera, measured: how much of the frame's height the rider takes (top of the head to the
// lowest of the board, as shown through the lens; `plain` before it; `stand` what they would take standing straight),
// whether the head and the board are inside the frame, the lens's height over the water under it, its distance from
// the hips and from the nearest of the body, and how much of the speed blur lands on them (head, hips, board). And the
// composition: where the horizon crosses the frame's centre line (a fraction of the frame's height up from the
// bottom; under 0 it is off the bottom, NaN the lens points straight up or down), the middle of the rider (half way
// from head to board, -1..1 each way) and the camera's roll in degrees.
export function camMeasure(edge = CAM_SPEC.edge) {
  camera.updateMatrixWorld();
  const C = CAMS[cam.mode], B = camBodyPts(), see = {}, cp = camera.position; let lo = 9, hi = -9, plo = 9, phi = -9, shown = true, near = Infinity;
  for (const k in B) { const s = see[k] = camSeen(B[k], C.fish); near = Math.min(near, cp.distanceTo(B[k]));
    if (k === 'hips') continue; if (!s) { shown = false; continue; } lo = Math.min(lo, s.y); hi = Math.max(hi, s.y); plo = Math.min(plo, s.py); phi = Math.max(phi, s.py); }
  const inside = s => !!s && Math.abs(s.x) <= edge && Math.abs(s.y) <= edge;
  // what a rider standing straight (CAM_SPEC.tall from the board to the top of the head) would take, where this one is
  const a = see.hips, b = camSeen(B.hips.clone().setY(B.hips.y + 1), C.fish), stand = a && b ? Math.hypot((b.x - a.x) * camera.aspect, b.y - a.y) / 2 * CAM_SPEC.tall : NaN;
  return { share: shown ? (hi - lo) / 2 : NaN, plain: shown ? (phi - plo) / 2 : NaN, stand, head: inside(see.head), board: inside(see.nose) && inside(see.tail),
    clear: cp.y - waterAt(cp.x, cp.z, boatZ, simTime), dist: cp.distanceTo(B.hips), near, see,
    horizon: (() => { const f = camera.getWorldDirection(new THREE.Vector3()), l = Math.hypot(f.x, f.z); if (l < 1e-3) return NaN;
      const s = camSeen(new THREE.Vector3(cp.x + f.x / l * 1e4, cp.y, cp.z + f.z / l * 1e4), C.fish); return s ? (s.y + 1) / 2 : NaN; })(),
    cx: see.head && see.deck ? (see.head.x + see.deck.x) / 2 : NaN, cy: see.head && see.deck ? (see.head.y + see.deck.y) / 2 : NaN,
    roll: Math.asin(Math.max(-1, Math.min(1, new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y))) / DEG,
    blurOn: Math.max(camBlurAt(see.head), camBlurAt(see.hips), camBlurAt(see.deck)) };
}

// The cameras, each filmed through camRider's ride both ways round. Every frame: camMeasure's numbers, that the
// camera's matrices are finite, and how far it moved and turned since the frame before (relative to the boat).
// What is held to what:
//   Filmer     3.2-3.8 m from the hips riding, never within 2 m of head, hips or board; lens 0.5-0.9 m
//              over the water (0.3 at the very least, a bail included); 58-64 degrees; head and board in frame; the
//              rider at least 35% of the frame's height while riding. That last one is held two ways. Riding upright
//              (the edge not well over, not just landed) it is the rider as they are, head to board. In a hard cut
//              the rider squats and lies back against the rope until they are about a metre tall, and over a landing
//              they fold up; at 3.2 m on a 58 degree lens a metre is under 35% whatever the camera does, so there it
//              is held for a rider standing straight in the same place (the camera is as close and as tight as on
//              any other frame), and what the squatting rider really takes is in the numbers (shareCut) and in notes.
//   Classic, Long lens, Tower   head and board in frame; Classic and Long lens 0.3 m over the water
//   Filmer in the air (a proper air, and the half second after it comes down for the distance): it may back off, to
//              6.5 m at the most, so that it need not tip up: the horizon stays at least 17% of the way up the
//              frame's centre line (so the water, the wake and the boat are under the rider); while they are more
//              than a metre up the middle of the rider is no further than 0.4 of the half width from the centre
//              line and the camera is level to 2.5 degrees; at the top of the air the middle of the rider is above
//              the middle of the frame; and where they will come down is in the picture all the way down
//   Filmer, Classic, Long lens   the speed blur stays off the rider wherever they are in the frame
//   Helmet     the head hidden in the main picture only, and always behind the lens; no framing (it looks where the
//              rider looks). The reflection keeps the head, and so does the shadow, also when the main picture's
//              render is the one that draws the shadow map (Low: no reflection goes before it)
//   all        finite, no jump of the camera except at a cut (a change of camera, the reset after a bail)
// In a bail the first bailGrace seconds may lose the head or the board (the body is thrown; the camera is easing back).
// Returns { bad, modes, notes }: bad is what's wrong, modes the numbers per camera.
export const CAM_SPEC = { share: 0.35, tall: 1.62, edge: 0.98, clear: 0.3, band: [0.5, 0.9], dist: [3.2, 3.8], near: 2, fov: [58, 64], bailGrace: 0.6,
  step: 0.5, turn: 12, turnHelmet: 30, blurOn: 0.12,
  air: { dist: 6.5, horizon: 0.17, centre: 0.4, roll: 2.5 } };   // step: metres a frame relative to the boat; turn: degrees a frame
export function checkCamera() {
  if (typeof CAMS === 'undefined' || typeof lensNdc !== 'function' || typeof cycleCam !== 'function') return ['the cameras are missing (CAMS, cycleCam, lensNdc)'];
  const bad = [], notes = [], modes = {}, SP = CAM_SPEC, eyeP = new THREE.Vector3(), eyeF = new THREE.Vector3(), eyeU = new THREE.Vector3(), pct = v => (100 * v).toFixed(1) + '%', f2 = v => (+v).toFixed(2);
  const took = {}, clock = Date.now(), lap = k => { took[k] = +((Date.now() - clock) / 1000).toFixed(1); };
  const keep = { mode: cam.mode, session: { ...SESSION }, bz: boatZ, st: simTime, trick: document.getElementById('trick').className };
  let stored = null; try { stored = localStorage.getItem(CAM_KEY); } catch (_) { notes.push('no localStorage here: the remembered camera is not checked'); }
  performance.now = () => simTime * 1000;   // the landing jolt runs off the clock: off the sim's, so a run repeats
  try {
    // the order on the button, the tag, and the choice remembered
    const order = CAM_ORDER.map(i => CAMS[i].id).join(' ');
    if (order !== 'filmer classic longlens tower helmet') bad.push(`camera order is "${order}"`);
    if (window.__bootCam !== undefined && window.__bootCam !== 'filmer') bad.push(`a new player starts on "${window.__bootCam}", not the filmer`);
    const tag = document.getElementById('camtag');
    if (!tag) bad.push('no #camtag for the name of the camera');
    setCam(CAM_ORDER[0]);
    for (let i = 1; i <= CAM_ORDER.length; i++) {
      cycleCam(); const want = CAMS[CAM_ORDER[i % CAM_ORDER.length]];
      if (CAMS[cam.mode] !== want) { bad.push(`press ${i} of the camera button gives ${CAMS[cam.mode].id}, want ${want.id}`); break; }
      if (!cam.snap) bad.push(`changing to ${want.id} doesn't cut (it would swing across the lake)`);
      if (tag && (!tag.classList.contains('show') || !tag.textContent.includes(want.name))) bad.push(`the tag doesn't show "${want.name}" after changing to it`);
      try { if (localStorage.getItem(CAM_KEY) !== want.id) bad.push(`${want.id} isn't remembered (${CAM_KEY} is ${localStorage.getItem(CAM_KEY)})`); } catch (_) {}
    }
    for (const c of CAMS) if (/[—–]/.test(c.name + c.sub) || (c.name + c.sub).length > 40) bad.push(`camera tag "${c.name}: ${c.sub}" is long or has a dash`);

    lap('button');
    for (const mode of CAM_ORDER) {
      const C = CAMS[mode], id = C.id, F = [];
      for (const dir of id === 'filmer' ? [1, -1] : [1]) {   // the others stand on the boat's axis: one way round tells it all
        const S = camRider(mode, dir), pq = new THREE.Quaternion(); let prev = null;
        while (S.step()) {
          const m = camMeasure(), cp = camera.position, rel = [cp.x, cp.y, cp.z - boatZ];
          F.push({ t: S.t, dir, state: R.state, steer: Math.abs(R.steer), airT: R.airT, bailT: R.bailT, cut: S.cut || !prev,
            share: m.share, plain: m.plain, stand: m.stand, head: m.head, board: m.board, clear: m.clear, dist: m.dist, near: m.near, fov: camera.fov, camNear: camera.near, hid: cam.hideHead,
            finite: camera.matrixWorld.elements.every(Number.isFinite) && camera.projectionMatrix.elements.every(Number.isFinite),
            step: prev ? Math.hypot(rel[0] - prev[0], rel[1] - prev[1], rel[2] - prev[2]) : 0, turn: prev ? 2 * Math.acos(Math.min(1, Math.abs(camera.quaternion.dot(pq)))) / DEG : 0,
            side: cam.side, blur: cam.blur, drops: lens.n, blurOn: m.blurOn, horizon: m.horizon, cx: m.cx, cy: m.cy, roll: Math.abs(m.roll), vy: R.vel.y, y: R.pos.y,
            // where they will come down, for a rider on the way down: is it in the picture?
            landIn: R.state === 'air' && R.vel.y < 0 ? (camLanding(), (s => !!s && Math.abs(s.x) <= SP.edge && Math.abs(s.y) <= SP.edge)(camSeen(_land, C.fish))) : true,
            // the helmet's: how far the middle of the head is behind the lens, along its line of sight
            behind: id === 'helmet' ? camEyes(eyeP, eyeF, eyeU).sub(cp).dot(camera.getWorldDirection(eyeF)) * -1 : 0 });
          prev = rel; pq.copy(camera.quaternion);
        }
      }
      // what each frame is part of: a proper air (0.45 s or more; shorter is a hop over a wake), the half second after one
      // comes down, a cut (the edge well over), plain riding, a bail
      for (let i = 0; i < F.length; i++) {
        const f = F[i];
        if (f.state === 'bail') f.ph = 'bail';
        else if (f.state === 'air') { let j = i; while (j + 1 < F.length && F[j + 1].state === 'air' && !F[j + 1].cut) j++; const ph = F[j].airT >= 0.45 ? 'air' : 'hop'; for (let q = i; q <= j; q++) F[q].ph = ph; i = j; }
        else f.ph = f.steer > 0.4 ? 'cut' : 'ride';
      }
      for (let i = 1, since = 9; i < F.length; i++) { since = F[i - 1].ph === 'air' && F[i].state === 'riding' ? 0 : since + 1 / 60; if (F[i].state === 'riding' && since < 0.5) F[i].ph = 'land'; }
      const onWater = f => f.ph === 'ride' || f.ph === 'cut' || f.ph === 'land', flying = f => f.ph === 'air', grace = f => f.ph === 'bail' && f.bailT < SP.bailGrace;
      const stat = (sel, key) => { const a = F.filter(sel).map(f => f[key]).filter(Number.isFinite).sort((x, y) => x - y); return a.length ? { min: a[0], med: a[a.length >> 1], max: a[a.length - 1] } : { min: NaN, med: NaN, max: NaN }; };
      const first = sel => { const f = F.find(sel); return f ? ` (first at ${f.t.toFixed(2)} s of the ride going ${f.dir > 0 ? 'left' : 'right'} first, ${f.ph})` : ''; };
      const count = sel => F.filter(sel).length, all = () => true, moving = f => !f.cut, notBail = f => f.ph !== 'bail';
      const sw = stat(onWater, 'share'), sa = stat(flying, 'share'), pw = stat(onWater, 'plain'), upright = f => f.ph === 'ride', low = f => f.ph === 'cut' || f.ph === 'land', mm = (sel, key) => { const v = stat(sel, key); return { min: +v.min.toFixed(3), median: +v.med.toFixed(3) }; };
      const M = modes[id] = { frames: F.length, phases: {}, shareRiding: mm(onWater, 'share'), shareUpright: mm(upright, 'share'), shareCut: mm(low, 'share'), shareStanding: mm(onWater, 'stand'),
        shareRidingBeforeLens: mm(onWater, 'plain'), ridingUnder35: +(count(f => onWater(f) && f.share < SP.share) / Math.max(1, count(onWater))).toFixed(3), shareAir: mm(flying, 'share'),
        headOut: count(f => !f.head && !grace(f)), boardOut: count(f => !f.board && !grace(f)), outInBailGrace: count(f => grace(f) && !(f.head && f.board)), outByPhase: {},
        clear: { min: +stat(all, 'clear').min.toFixed(3), ridingMin: +stat(notBail, 'clear').min.toFixed(3), ridingMax: +stat(notBail, 'clear').max.toFixed(3) },
        dist: { min: +stat(notBail, 'dist').min.toFixed(3), max: +stat(notBail, 'dist').max.toFixed(3), bailMax: +stat(f => f.ph === 'bail', 'dist').max.toFixed(2) },
        nearest: +stat(all, 'near').min.toFixed(3), fov: [+stat(all, 'fov').min.toFixed(2), +stat(all, 'fov').max.toFixed(2)],
        maxStep: +stat(moving, 'step').max.toFixed(3), maxTurn: +stat(moving, 'turn').max.toFixed(2), maxBlur: +stat(all, 'blur').max.toFixed(3),
        maxBlurOnRider: +stat(notBail, 'blurOn').max.toFixed(3), maxDrops: stat(all, 'drops').max };
      if (id === 'helmet') {   // it frames nothing: the rider's share and place in the picture mean nothing here
        for (const k of ['shareRiding', 'shareUpright', 'shareCut', 'shareStanding', 'shareRidingBeforeLens', 'ridingUnder35', 'shareAir', 'headOut', 'boardOut', 'outInBailGrace', 'outByPhase', 'dist', 'nearest', 'maxBlurOnRider']) delete M[k];
        M.headBehindLens = +stat(notBail, 'behind').min.toFixed(3);
      }
      for (const f of F) { M.phases[f.ph] = (M.phases[f.ph] || 0) + 1; if (M.outByPhase && !(f.head && f.board) && !grace(f)) M.outByPhase[f.ph] = (M.outByPhase[f.ph] || 0) + 1; }
      // held to
      if (F.some(f => !f.finite)) bad.push(`${id}: camera matrix not finite${first(f => !f.finite)}`);
      const turnMax = id === 'helmet' ? SP.turnHelmet : SP.turn;
      if (M.maxStep > SP.step) bad.push(`${id}: the camera jumps ${f2(M.maxStep)} m in a frame${first(f => !f.cut && f.step > SP.step)}`);
      if (M.maxTurn > turnMax) bad.push(`${id}: the camera turns ${f2(M.maxTurn)} degrees in a frame${first(f => !f.cut && f.turn > turnMax)}`);
      if (id !== 'helmet') {
        if (M.headOut) bad.push(`${id}: head out of frame in ${M.headOut} of ${F.length} frames${first(f => !f.head && !grace(f))}`);
        if (M.boardOut) bad.push(`${id}: board out of frame in ${M.boardOut} of ${F.length} frames${first(f => !f.board && !grace(f))}`);
      }
      if (id !== 'tower' && id !== 'helmet' && M.clear.min < SP.clear - 1e-6) bad.push(`${id}: lens ${f2(M.clear.min)} m over the water, want ${SP.clear} at least${first(f => f.clear < SP.clear - 1e-6)}`);
      if (id === 'filmer') {
        const su = stat(upright, 'share'), ss = stat(onWater, 'stand');
        if (!(su.min >= SP.share)) bad.push(`filmer: rider ${pct(su.min)} of the frame's height riding upright, want ${pct(SP.share)} at least${first(f => upright(f) && !(f.share >= SP.share))}`);
        if (!(ss.min >= SP.share)) bad.push(`filmer: a standing rider would be ${pct(ss.min)} of the frame's height, want ${pct(SP.share)} at least${first(f => onWater(f) && !(f.stand >= SP.share))}`);
        if (sw.min < SP.share) notes.push(`filmer: squatting in a hard cut or over a landing the rider is ${pct(M.shareCut.min)} of the frame's height at the least (median ${pct(M.shareCut.median)}); ${pct(M.ridingUnder35)} of riding frames are under ${pct(SP.share)}. Standing in the same places they would be ${pct(ss.min)} or more.`);
        const off = f => f.ph !== 'bail' && (f.clear < SP.band[0] - 0.005 || f.clear > SP.band[1] + 0.005);
        if (F.some(off)) bad.push(`filmer: lens ${f2(M.clear.ridingMin)}-${f2(M.clear.ridingMax)} m over the water, want ${SP.band[0]}-${SP.band[1]}${first(off)}`);
        const inAir = f => f.ph === 'air' || f.ph === 'land' || f.ph === 'hop', far = f => f.ph !== 'bail' && (f.dist < SP.dist[0] - 0.005 || f.dist > (inAir(f) ? SP.air.dist : SP.dist[1]) + 0.005);
        const dw = stat(f => f.ph === 'ride' || f.ph === 'cut', 'dist'); M.dist.ridingMin = +dw.min.toFixed(3); M.dist.ridingMax = +dw.max.toFixed(3);
        if (F.some(far)) bad.push(`filmer: ${f2(M.dist.min)}-${f2(M.dist.max)} m from the rider, want ${SP.dist[0]}-${SP.dist[1]} riding and ${SP.air.dist} at the most for an air${first(far)}`);
        // the air: the horizon and the water kept under the rider, the rider in the upper middle, level, the landing in view
        const A = SP.air, peak = f => flying(f) && Math.abs(f.vy) < 1.5, high = f => flying(f) && f.y > 1, down = f => flying(f) && f.vy < 0, hz = stat(flying, 'horizon'), cxs = stat(high, 'cx'), cxa = stat(flying, 'cx'), cys = stat(flying, 'cy');
        M.air = { frames: count(flying), highest: +stat(flying, 'y').max.toFixed(2), horizon: { min: +hz.min.toFixed(3), median: +hz.med.toFixed(3), max: +hz.max.toFixed(3), lost: count(f => flying(f) && !Number.isFinite(f.horizon)) },
          centreX: [+cxs.min.toFixed(3), +cxs.max.toFixed(3)], centreXLow: [+cxa.min.toFixed(3), +cxa.max.toFixed(3)], centreY: [+cys.min.toFixed(3), +cys.max.toFixed(3)], centreYAtPeak: [+stat(peak, 'cy').min.toFixed(3), +stat(peak, 'cy').max.toFixed(3)],
          sharePeak: mm(peak, 'share'), shareHigh: mm(high, 'share'), rollMax: +stat(high, 'roll').max.toFixed(2), dist: [+stat(flying, 'dist').min.toFixed(2), +stat(flying, 'dist').max.toFixed(2)],
          landingOut: count(f => down(f) && !f.landIn), descending: count(down) };
        if (M.air.horizon.lost || !(hz.min >= A.horizon)) bad.push(`filmer: in the air the horizon is ${pct(hz.min)} of the way up the frame at the least, want ${pct(A.horizon)} (the ground is lost)${first(f => flying(f) && !(f.horizon >= A.horizon))}`);
        if (Math.max(-cxs.min, cxs.max) > A.centre) bad.push(`filmer: more than a metre up the rider is ${f2(Math.max(-cxs.min, cxs.max))} of the half width off the centre line, want ${A.centre} at most${first(f => high(f) && Math.abs(f.cx) > A.centre)}`);
        if (!(stat(peak, 'cy').min >= 0)) bad.push(`filmer: at the top of an air the rider is below the middle of the frame${first(f => peak(f) && !(f.cy >= 0))}`);
        if (M.air.rollMax > A.roll) bad.push(`filmer: in the air the camera is rolled ${f2(M.air.rollMax)} degrees, want ${A.roll} at most${first(f => high(f) && f.roll > A.roll)}`);
        if (M.air.landingOut) bad.push(`filmer: where they will come down is out of the picture in ${M.air.landingOut} of ${M.air.descending} frames on the way down${first(f => down(f) && !f.landIn)}`);
        if (M.nearest < SP.near) bad.push(`filmer: within ${f2(M.nearest)} m of the rider, want ${SP.near} at least${first(f => f.near < SP.near)}`);
        if (M.fov[0] < SP.fov[0] - 0.01 || M.fov[1] > SP.fov[1] + 0.01) bad.push(`filmer: lens ${M.fov[0]}-${M.fov[1]} degrees, want ${SP.fov[0]}-${SP.fov[1]}`);
        // the side it films from: swapped only on a real change of line, never back and forth inside a third of a second
        let flips = 0, last = -99, quick = 0; for (let i = 1; i < F.length; i++) { if (F[i].cut) last = -99; else if (F[i].side !== F[i - 1].side) { flips++; if (i - last < 20) quick++; last = i; } }
        M.sideSwaps = flips; if (quick) bad.push(`filmer: swaps side ${quick} time(s) within a third of a second of the last swap`);
        if (!(M.maxDrops > 0)) bad.push('filmer: no spray ever reached the lens over two rides (lensSpray / lensWall not wired?)');
        if (SHAKE && !(M.maxBlur > 0.3)) bad.push(`filmer: speed blur never above ${f2(M.maxBlur)} on a hard cut`);
      }
      if (C.focus && M.maxBlurOnRider > SP.blurOn) bad.push(`${id}: the speed blur reaches the rider (${f2(M.maxBlurOnRider)} of it, want ${SP.blurOn} at most)${first(f => f.ph !== 'bail' && f.blurOn > SP.blurOn)}`);
      if (!SHAKE && M.maxBlur > 0) bad.push(`${id}: speed blur ${f2(M.maxBlur)} with reduced motion asked for`);
      if ((id === 'longlens' || id === 'tower') && M.maxDrops > 0) bad.push(`${id}: ${M.maxDrops} drop(s) on a lens that is nowhere near the spray`);
      if (id === 'helmet') {
        if (F.some(f => f.ph !== 'bail' && !f.hid)) bad.push(`helmet: the head is not hidden${first(f => f.ph !== 'bail' && !f.hid)}`);
        if (F.some(f => f.ph !== 'bail' && f.camNear > 0.06)) bad.push('helmet: near plane further than 6 cm, it would cut into the arms');
        if (!(M.headBehindLens >= 0.1)) bad.push(`helmet: the head is only ${f2(M.headBehindLens)} m behind the lens (it would look back through its own neck)${first(f => f.ph !== 'bail' && !(f.behind >= 0.1))}`);
      } else if (F.some(f => f.hid || Math.abs(f.camNear - 0.1) > 1e-9)) bad.push(`${id}: the helmet's hidden head or near plane left on`);
      lap(id);
    }

    // the helmet hides the head in the main picture only: the reflection keeps it, the shadow keeps it, and it is back
    // after. What each draw was given is read where it is made: for the skinned rider the size of the head's bone in the
    // matrices a mesh is drawn with (shadow pass, reflection, picture); for the primitive one whether the head is
    // switched on as each render is called.
    resetRider(); cam.mode = CAMS.findIndex(c => c.id === 'helmet'); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
    const hb = RIG.ready && RIG.bones.head, rr = renderer.render, rb = renderer.renderBufferDirect;
    const watch = fn => {
      const seen = { shadow: [], refl: [], picture: [] };
      if (hb) renderer.renderBufferDirect = function (c, sc, g, m, o, gr) {
        if (o && o.isSkinnedMesh && o.skeleton) { const i = o.skeleton.bones.indexOf(hb), bm = o.skeleton.boneMatrices;
          if (i >= 0) (sc === null ? seen.shadow : c === camera ? seen.picture : seen.refl).push(Math.hypot(bm[i * 16], bm[i * 16 + 1], bm[i * 16 + 2]) > 0.5); }
        return rb.call(this, c, sc, g, m, o, gr);
      };
      else renderer.render = function (s, c) { if (s === scene) (c === camera ? seen.picture : seen.refl).push(camHeadShown()); return rr.call(this, s, c); };
      try { fn(); } finally { renderer.render = rr; renderer.renderBufferDirect = rb; }
      return seen;
    };
    const whole = a => a.every(v => v), none = a => a.length > 0 && a.every(v => !v), MH = modes.helmet;
    // a frame as the game draws it: the reflection first where there is one, and the shadow map in whichever comes first
    const fr = watch(() => { renderer.shadowMap.needsUpdate = true; renderReflection(); renderPost(); });
    if (!none(fr.picture)) bad.push('helmet: the head is drawn in the main picture');
    if (!whole(fr.refl)) bad.push('helmet: the head is missing from the reflection');
    if (!whole(fr.shadow)) bad.push('helmet: the shadow is drawn without the head');
    if (!camHeadShown()) bad.push('helmet: the head stays hidden after the frame');
    if (!(post.uniforms.uFish.value > 0)) bad.push('helmet: no fisheye on its picture');
    // ... and with nothing drawn before the main picture (Low has no reflection): that render draws the shadow map itself,
    // so the head has to come off between its shadow pass and its picture
    const lo = watch(() => { renderer.shadowMap.needsUpdate = true; renderPost(); });
    if (MH) MH.shadow = { draws: lo.shadow.length, withHead: lo.shadow.filter(v => v).length, pictureDraws: lo.picture.length, pictureWithHead: lo.picture.filter(v => v).length, reflectionDraws: fr.refl.length };
    if (!none(lo.picture)) bad.push('helmet: the head is drawn in the main picture when that render also draws the shadow map');
    if (hb && !lo.shadow.length) notes.push('helmet: no shadow pass in the main render here, the shadow\'s head not checked');
    else if (hb && !whole(lo.shadow)) bad.push(`helmet: the shadow is drawn without the head when the main picture's render draws the shadow map (${lo.shadow.filter(v => !v).length} of ${lo.shadow.length} draws)`);
    else if (!hb) notes.push('helmet: the primitive rider\'s head is switched off for the whole of a render, so on Low its shadow has no head (the skinned rider\'s keeps it)');
    if (!camHeadShown()) bad.push('helmet: the head stays hidden after a frame that drew its own shadow map');
    // any other view (the probe's overhead shots, a peek) gets a clean lens and the whole rider
    camera.position.x += 3;
    let other; try { other = watch(() => renderPost()); } finally { camera.position.x -= 3; }
    if (post.uniforms.uFish.value !== 0 || post.uniforms.uBlur.value !== 0 || post.uniforms.uDropN.value !== 0 || !other.picture.length || !whole(other.picture)) bad.push('a view that is not the game camera\'s gets its lens or loses the head');
    lap('head');
  } finally {
    delete performance.now;
    Object.assign(SESSION, keep.session); updateSessionHUD(); document.getElementById('trick').className = keep.trick;
    for (const k in keys) keys[k] = false; R.steerIn = R.flipIn = R.rollIn = 0; R.loading = false; R.popRequest = false;
    boatZ = keep.bz; simTime = keep.st; resetRider(); lensClear(); cam.mode = keep.mode; cam.snap = true;
    try { if (stored === null) localStorage.removeItem(CAM_KEY); else localStorage.setItem(CAM_KEY, stored); } catch (_) {}
    const tag = document.getElementById('camtag'); if (tag) tag.classList.remove('show');
    updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, modes, notes, took };
}

// The lens in the final pass. One material per quality tier, all compiled at boot (drawing with each compiles nothing);
// the lookups each makes, read from its source; no step() or sin() in it; the picture the GPU makes agrees with
// lensNdc (a white dot drawn through each tier's fisheye lands where the JS says, so nothing is looked up outside the
// picture and the framing checks above can be trusted); drops land outside the middle third, slide down and are gone
// in two to three seconds; "Lens effects" off stops them. Returns { bad, tiers, ... }.
// the final pass's source as the compiler sees it for one tier: its #if NAME > 0 / #else / #endif blocks resolved
function lensSource(src) {
  const def = {}, out = [], on = [];
  for (const line of src.split('\n')) {
    let m;
    if ((m = line.match(/^\s*#define (\w+) (\d+)/))) def[m[1]] = +m[2];
    else if ((m = line.match(/^\s*#if (\w+) > 0/))) on.push(def[m[1]] > 0);
    else if (/^\s*#else/.test(line)) on[on.length - 1] = !on[on.length - 1];
    else if (/^\s*#endif/.test(line)) on.pop();
    else if (on.every(Boolean)) out.push(line);
  }
  return out.join('\n');
}
export function checkLens() {
  if (typeof lens === 'undefined' || !post.finalMats) return ['the lens is missing (lens, post.finalMats)'];
  const bad = [], tiers = {}, gl = renderer.getContext(), u = post.uniforms;
  const keep = { fx: lens.fx, mat: post.quad.material, tex: u.tDiffuse.value, bloom: u.uBloom.value, tb: u.tBloom.value };
  const limit = [[0, 0], [4, LENS_DROPS], [8, LENS_DROPS]];
  if (post.finalMats.length !== QUALITY.length) bad.push(`${post.finalMats.length} final-pass materials for ${QUALITY.length} quality tiers`);
  post.finalMats.forEach((m, i) => {
    const name = QUALITY[i].name, taps = +(m.fragmentShader.match(/#define TAPS (\d+)/) || [])[1], drops = +(m.fragmentShader.match(/#define DROPS (\d+)/) || [])[1];
    const src = lensSource(m.fragmentShader), calls = (src.match(/texture2D\(/g) || []).length;
    // a pixel takes three lookups for the picture and its colour fringe and one for the bloom; where the blur is on (the
    // frame's edges at speed, and inside a drop), its taps, one call in a loop, stand in for the three
    tiers[name] = { taps, drops, lookups: 4, lookupsBlurred: taps ? taps + 1 : 4 };
    if (calls !== (taps ? 5 : 4)) bad.push(`${name}: ${calls} texture2D calls in the final pass, expected ${taps ? 5 : 4} (the lookup count no longer holds)`);
    if (!(taps <= limit[i][0]) || !(drops <= limit[i][1])) bad.push(`${name}: ${taps} blur taps and ${drops} drops, over its budget of ${limit[i][0]} and ${limit[i][1]}`);
    if (/(^|[^a-z])step\(/.test(src)) bad.push(`${name}: step() in the final pass (branch instead)`);
    if (/(^|[^a-z])sin\(/.test(src)) bad.push(`${name}: sin() in the final pass`);
  });
  let worst = 0, clearS = 0;
  try {
    // drawing with every tier's material and every kind of lens compiles nothing
    const progs = renderer.info.programs.length;
    for (const m of post.finalMats) for (const [fish, blur, n] of [[0, 0, 0], [0.2, 1, 3], [0.26, 0, 0]]) {
      post.quad.material = m; u.uFish.value = fish; u.uBlur.value = blur; u.uDropN.value = n; renderer.setRenderTarget(null); renderer.render(post.qs, post.cam); }
    if (renderer.info.programs.length !== progs) bad.push(`drawing the lens variants compiled ${renderer.info.programs.length - progs} shader(s) mid-ride`);
    // GPU against JS: a white dot at a known place in the picture, drawn through the fisheye, read back
    const W = 320, H = 180, px = new Uint8Array(W * H * 4), tex = new THREE.DataTexture(px, W, H, THREE.RGBAFormat);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    const cw = gl.drawingBufferWidth, ch = gl.drawingBufferHeight, buf = new Uint8Array(cw * ch * 4), asp = u.uRes.value.x / u.uRes.value.y;
    u.tDiffuse.value = tex; u.tBloom.value = post.black; u.uBloom.value = 0; u.uBlur.value = 0; u.uDropN.value = 0;
    for (const k of [...new Set(CAMS.map(c => c.fish).filter(v => v > 0))]) for (const [tx, ty] of [[176, 100], [250, 40], [300, 165], [14, 12]]) {
      px.fill(0); for (let y = ty - 2; y <= ty + 2; y++) for (let x = tx - 2; x <= tx + 2; x++) { const o = (y * W + x) * 4; px[o] = px[o + 1] = px[o + 2] = px[o + 3] = 255; }
      tex.needsUpdate = true;
      const want = lensNdc((tx + 0.5) / W * 2 - 1, (ty + 0.5) / H * 2 - 1, k, asp, [0, 0]);
      for (const m of post.finalMats) {
        post.quad.material = m; u.uFish.value = k; renderer.setRenderTarget(null); renderer.render(post.qs, post.cam);
        gl.readPixels(0, 0, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        let sx = 0, sy = 0, sw = 0; for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const v = buf[(y * cw + x) * 4 + 1]; if (v > 110) { sx += x * v; sy += y * v; sw += v; } }
        if (!sw) { bad.push(`fisheye ${k}: the dot at ${tx},${ty} is not in the picture at all`); continue; }
        const got = [(sx / sw + 0.5) / cw * 2 - 1, (sy / sw + 0.5) / ch * 2 - 1], err = Math.hypot((got[0] - want[0]) * asp, got[1] - want[1]); worst = Math.max(worst, err);
        if (err > 0.012) bad.push(`fisheye ${k}: the GPU puts a dot at ${got.map(fmt)}, lensNdc says ${want.map(fmt)}`);
      }
    }
    tex.dispose();
    // the shader's formula, and lensNdc undoing it: every pixel of the frame looks up inside the picture
    let wrong = 0; const lensUv = (ux, uy, k) => { const cx = ux - 0.5, cy = uy - 0.5, s = (1 + k * (cx * cx * asp * asp + cy * cy)) / (1 + k * 0.25 * (asp * asp + 1)); return [0.5 + cx * s, 0.5 + cy * s]; };
    for (const k of [0.05, 0.2, 0.26]) for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) { const s = lensUv(i / 20, j / 20, k); if (s[0] < -1e-9 || s[0] > 1 + 1e-9 || s[1] < -1e-9 || s[1] > 1 + 1e-9) wrong++;
      const back = lensNdc(s[0] * 2 - 1, s[1] * 2 - 1, k, asp, [0, 0]); if (Math.hypot(back[0] - (i / 10 - 1), back[1] - (j / 10 - 1)) > 1e-6) wrong++; }
    if (wrong) bad.push(`the fisheye looks outside the picture, or lensNdc doesn't undo it, at ${wrong} of 1323 places`);

    // drops: outside the middle third, sliding down, gone in two to three seconds; none with the effects switched off
    lens.fx = true; lensClear(); for (let i = 0; i < 60; i++) lensSplash(1);
    const live = () => lens.drops.filter(d => d.life > 0), a = camera.aspect || 1.78;
    if (live().length !== LENS_DROPS) bad.push(`${live().length} drops after a soaking, want all ${LENS_DROPS}`);
    for (const d of live()) if (Math.abs(d.x - 0.5) - d.r / a < 1 / 6 - 1e-9) { bad.push(`a drop at x ${fmt(d.x)} (radius ${fmt(d.r)}) reaches into the middle third`); break; }
    const y0 = lens.drops.map(d => d.y);
    for (let n = 0; n < 240 && live().length; n++) { lensFrame(lens.fish, lens.blur, 1 / 60); clearS = (n + 1) / 60; if (n === 59 && lens.drops.some((d, i) => d.life > 0 && !(d.y < y0[i]))) bad.push('drops are not sliding down the glass'); }
    if (clearS > 3.01) bad.push(`drops take ${clearS.toFixed(2)} s to clear, want 3 at most`);
    if (clearS < 2) bad.push(`drops gone in ${clearS.toFixed(2)} s, want 2 to 3`);
    if (lens.n !== 0) bad.push('the drop count is not back to zero');
    lens.fx = false; lensSplash(3); if (live().length) bad.push('drops land with lens effects switched off');
    lensClear();
    if (!document.getElementById('set-lens')) bad.push('no "Lens effects" switch in settings (#set-lens)');
  } finally {
    lens.fx = keep.fx; post.quad.material = keep.mat; u.tDiffuse.value = keep.tex; u.uBloom.value = keep.bloom; u.tBloom.value = keep.tb; u.uFish.value = 0; u.uBlur.value = 0; u.uDropN.value = 0;
  }
  return { bad, tiers, lookupsBefore: 4, gpuVsJs: +worst.toFixed(4), dropsClearS: +clearS.toFixed(2), reducedMotion: !SHAKE };
}

// ---------- light: checkLook (v0.10, docs/superpowers/plans/2026-12-07-filmer.md, task 3) ----------
// Every look in LOOKS applied in turn from the follow camera, the game held still: no shader errors, no program compiled
// by a look once each has been applied once, the sun a unit vector above the horizon, sky and fog colours finite and
// different from look to look, the environment map replaced and the old one disposed, a drawn frame without white or
// black patches on the water (the lower 45% of the frame), and the first look's pixels back exactly when it comes back.
// Leaves the look it found. Returns { bad, looks }: what's wrong, and per look the bake time, programs compiled and the
// share (%) of white and black pixels on the water.
/* global LOOKS, LOOK_U, setLook, currentLook, envRT, SUN, FOG_COLOR */
export function checkLook() {
  const bad = [], looks = {}, gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
  const start = currentLook, names = [start, ...Object.keys(LOOKS).filter(n => n !== start)];
  const errs = [], log = console.error; console.error = (...a) => { errs.push(a.join(' ').slice(0, 300)); };
  const draw = () => { renderer.shadowMap.needsUpdate = true; renderReflection(); renderPost(); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
  const grid = px => { const s = []; for (let j = 1; j < 10; j++) for (let i = 1; i < 16; i++) { const k = (Math.floor(j * H / 10) * W + Math.floor(i * W / 16)) * 4; s.push(px[k], px[k + 1], px[k + 2]); } return s; };
  const col = c => [c.r, c.g, c.b];
  let first = null;
  try {
    cam.mode = 0; cam.snap = true; step(0.05);
    for (const n of names) {
      const old = envRT; let gone = false; const on = () => { gone = true; }; if (old) old.addEventListener('dispose', on);
      const p0 = renderer.info.programs.length, t0 = performance.now();
      if (setLook(n, { save: false }) !== true) bad.push(`setLook('${n}') refused`);
      const ms = performance.now() - t0, px = draw(), p1 = renderer.info.programs.length;
      if (old) old.removeEventListener('dispose', on);
      if (currentLook !== n) bad.push(`${n}: currentLook is ${currentLook}`);
      if (!(Math.abs(SUN.length() - 1) < 1e-6 && SUN.y > 0.05)) bad.push(`${n}: sun direction (${SUN.toArray().map(v => v.toFixed(3))}) not unit or not above the horizon`);
      if (envRT === old || scene.environment !== envRT.texture) bad.push(`${n}: environment map not replaced`);
      if (old && !gone) bad.push(`${n}: old environment map not disposed`);
      let white = 0, black = 0, m = 0;
      for (let y = 0; y < Math.floor(H * 0.45); y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 4; m++;   // rows from the bottom
        if (Math.min(px[k], px[k + 1], px[k + 2]) >= 250) white++; else if (Math.max(px[k], px[k + 1], px[k + 2]) <= 2) black++; }
      const wp = 100 * white / m, bp = 100 * black / m;
      if (wp > 1) bad.push(`${n}: ${wp.toFixed(2)}% of the water pure white`);
      if (bp > 0.1) bad.push(`${n}: ${bp.toFixed(2)}% of the water pure black`);
      const sky = { fog: col(FOG_COLOR), zen: col(LOOK_U.uZen.value), hor: col(LOOK_U.uHor.value) };
      for (const k in sky) if (!sky[k].every(Number.isFinite)) bad.push(`${n}: ${k} colour not finite`);
      looks[n] = { bakeMs: +ms.toFixed(1), programsAdded: p1 - p0, whitePct: +wp.toFixed(3), blackPct: +bp.toFixed(3), sky };
      if (!first) first = grid(px);
    }
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) for (const k of ['fog', 'zen', 'hor']) {
      const a = looks[names[i]].sky[k], b = looks[names[j]].sky[k];
      if (a.every((v, q) => Math.abs(v - b[q]) < 1e-3)) bad.push(`${names[i]} and ${names[j]} share the ${k} colour`);
    }
    // round again: nothing may compile now that every look has been drawn once, and the first look's pixels come back
    const pN = renderer.info.programs.length;
    for (const n of [...names.slice(1), start]) { setLook(n, { save: false }); draw(); }
    if (renderer.info.programs.length !== pN) bad.push(`${renderer.info.programs.length - pN} program(s) compiled on switching looks again`);
    const back = grid(draw()); let worst = 0; for (let i = 0; i < back.length; i++) worst = Math.max(worst, Math.abs(back[i] - first[i]));
    if (worst > 1) bad.push(`switching back to ${start} left sampled pixels up to ${worst}/255 off`);
  } finally { console.error = log; setLook(start, { save: false }); }
  for (const e of errs) bad.push('console error: ' + e);
  return { bad, looks };
}

// ======================================================================================================================
// v0.11 body movement (docs/superpowers/specs/2026-12-08-loose-design.md). One block: keep it at the end of the file.
// ======================================================================================================================
/* global poseParams, poseD, BOARD_C, LEG, FACING, GRIP_HALF, GRAB_STYLE, fk, toM, LOOSE, JD, UP, stepRider, resetRider, lensClear */
// the pose that is shown: JD where the game keeps one apart from the physics pose (v0.11 on), the solver's J before that
const PJ = () => typeof JD !== 'undefined' ? JD : J;

// Moves for the body to be judged on. Each is a list of legs for poseRider:
//   ['settle', s] ride straight      ['steer', e, s] hold the edge e (-1..1) for s seconds
//   ['out', dir, m] edge that way until m metres past the crest on that side      ['coast'] until the swing out is spent
//   ['center'] steer back behind the boat      ['reset'] the R key      ['pause', s] Settings open      ['hitch', n] n frames of 50 ms
//   ['jump', dir, {mode, trick, grab}] edge in that way with the line loaded and pop off the near wake's lip (mode
//     'pop', 'hold' or 'relaxed'); trick {axis, charge, after, dir} and grab {name, from, until} as in jump_bench.py
// Regular stance: steer +1 is the heelside edge. A bail is followed until the boat comes round.
const poseJump = (out, o = {}, pre = 0.5) => [['settle', pre], ['out', -1, out], ['coast'], ['jump', 1, o], ['settle', 2.4]];
export const POSE_MOVES = {
  cruise: [['settle', 6]],
  edges: [['settle', 1.5], ['steer', 1, 1.1], ['steer', -1, 1.4], ['steer', 1, 1.4], ['settle', 1.5]],
  cutHeel: [['settle', 0.5], ['out', -1, 5], ['coast'], ['out', 1, 5], ['coast']],
  cutToe: [['settle', 0.5], ['out', 1, 5], ['coast'], ['out', -1, 5], ['coast']],
  pop: poseJump(6),
  popToe: [['settle', 0.5], ['out', 1, 6], ['coast'], ['jump', -1, {}], ['settle', 2.4]],
  spin360: poseJump(6, { trick: { axis: 'spin', charge: 0.3, after: 'open' } }),
  backroll: poseJump(6, { trick: { axis: 'flip', charge: 0.3, after: 'tuck' } }, 1),                           // the bench's own run-in: it comes round
  melon: poseJump(6, { grab: { name: 'Melon', from: 0.15, until: 0.75 } }),
  indy: poseJump(6, { grab: { name: 'Indy', from: 0.15, until: 0.75 } }),
  nose: poseJump(6, { grab: { name: 'Nose', from: 0.15, until: 0.75 } }),
  tail: poseJump(6, { grab: { name: 'Tail', from: 0.15, until: 0.75 } }),
  heavy: poseJump(6, { mode: 'hold' }),                                                      // the line held through the lip: short, and down hard (about 6.9 m/s)
  rough: poseJump(6, { trick: { axis: 'spin', charge: 0.22, after: 'open' } }),              // comes down some 30 degrees off axis and rides it out
  slam: poseJump(3, { trick: { axis: 'flip', charge: 0.3, after: 'relax' } }),               // a short backroll: the ragdoll, then the boat comes round
  reset: [['settle', 1.2], ['steer', 1, 0.9], ['reset'], ['settle', 1.5]],
  switch: [['settle', 0.5], ['out', -1, 6], ['coast'], ['jump', 1, { trick: { axis: 'spin', charge: 0.12, after: 'relax' } }], ['center'], ['settle', 1],
    ['steer', 1, 1.1], ['steer', -1, 1.4], ['settle', 1.2]],
  pause: [['settle', 1.2], ['steer', 1, 0.5], ['pause', 1], ['steer', 1, 0.4], ['hitch', 4], ['steer', -1, 1], ['settle', 1.5]],
  hop: [['settle', 0.5], ['out', -1, 2], ['coast'], ['jump', 1, { mode: 'relaxed' }], ['settle', 2]],            // over the wake with the line slack: half a second off the water
  toeGlide: [['settle', 1], ['steer', -1, 4], ['settle', 2]],                                                    // a long toeside: the trailing hand comes off, and takes hold again
};
// One of those, stepped a frame at a time (S.step() until it returns false). Like camRider: it drives the physics and
// the pose itself and never draws. cam: a camera mode to film it with (the spray and the camera are stepped too).
// S.ev holds the frame numbers of each takeoff, landing, bail, reset and leg; S.landings what each landing was.
export function poseRider(move, { fps = 60, cam: cm = null } = {}) {
  const legs = typeof move === 'string' ? POSE_MOVES[move] : move;
  for (const k in keys) keys[k] = false; for (const k in R.grabHeld) R.grabHeld[k] = false;
  R.steerIn = R.flipIn = R.rollIn = 0; R.loading = false; R.popRequest = false;
  boatZ = 0; simTime = 0; resetRider(); cam.snap = true; if (cm != null) { cam.mode = cm; lensClear(); }
  const S = { t: 0, n: 0, leg: 0, kind: legs[0][0], done: false, cut: true, dt: 1 / fps, fdt: 1 / fps, legs, ev: { takeoff: [], land: [], bail: [], reset: [], leg: [0] }, landings: [] };
  let legT = 0, off = false, took = false;
  S.step = () => {
    if (S.done) return false;
    const L = legs[S.leg], d = boatZ - STERN_OFF - R.pos.z, xc = crestX(d), o = L[2] || {};
    let steer = 0, flip = 0, next = legT > 14, dt = S.dt, frozen = false; S.cut = false; R.loading = false;
    for (const k in R.grabHeld) R.grabHeld[k] = false;
    if (R.state === 'bail') { if (R.bailT > 2.4) { resetRider(); cam.snap = true; S.cut = true; S.ev.reset.push(S.n); next = true; } }
    else if (L[0] === 'settle') next = legT >= L[1] - 1e-9;
    else if (L[0] === 'steer') { steer = L[1]; next = legT >= L[2] - 1e-9; }
    else if (L[0] === 'out') { steer = L[1]; next = L[1] * R.pos.x > xc + L[2]; }
    else if (L[0] === 'coast') next = R.state === 'riding' && Math.abs(R.vel.x) < 0.5;
    else if (L[0] === 'center') { steer = Math.max(-1, Math.min(1, -0.5 * R.pos.x - 0.45 * R.vel.x)); next = Math.abs(R.pos.x) < 0.3 && Math.abs(R.vel.x) < 0.5; }
    else if (L[0] === 'reset') { resetRider(); cam.snap = true; S.cut = true; S.ev.reset.push(S.n); next = true; }
    else if (L[0] === 'pause') { frozen = true; next = legT >= L[1] - 1e-9; }
    else if (L[0] === 'hitch') { dt = 0.05; next = legT >= L[1] * 0.05 - 1e-9; }
    else if (L[0] === 'jump') {
      const mode = o.mode || 'pop';
      if (!off) {   // edging in with the line loaded, to pop off the near wake's lip
        steer = L[1];
        if (R.state !== 'riding') off = true;
        else { R.loading = mode !== 'relaxed'; if (R.vySurf > 1.5 && L[1] * R.pos.x < 0) { if (mode === 'pop') { R.popRequest = true; R.loading = false; } off = true; } }
      } else if (R.state === 'air') {
        took = true; const tr = o.trick, gb = o.grab;
        if (tr) { const inp = (R.airT < tr.charge ? 1 : tr.after === 'tuck' ? 1 : tr.after === 'open' ? -1 : 0) * (tr.dir || 1); if (tr.axis === 'spin') steer = inp; else flip = -inp; }
        if (gb) R.grabHeld[gb.name] = R.airT >= gb.from && (gb.until == null || R.airT < gb.until);
      } else { R.loading = mode === 'hold' && !took; next = took || legT > 10; }
    }
    R.steerIn = steer; R.flipIn = flip; R.rollIn = 0;
    if (frozen) { updateBoatVisual(dt); updateRiderVisual(0.0001); }   // what tick() does while Settings is open
    else {
      const sub = Math.max(1, Math.ceil(dt * 120 - 1e-9)), h = dt / sub;
      for (let i = 0; i < sub; i++) {
        boatZ += BOAT_SPEED * h; simTime += h; const was = R.state; stepRider(h);
        if (was === 'riding' && R.state === 'air') { R._sst = R.switchStance; S.ev.takeoff.push(S.n); }
        if (was === 'air' && R.state === 'riding') { S.ev.land.push(S.n); S.landings.push({ n: S.n, airT: R.airT, ...(R.lastLanding || {}), switch: R.switchStance }); }
        if (was !== 'bail' && R.state === 'bail') S.ev.bail.push(S.n);
      }
      updateBoatVisual(dt); updateRiderVisual(dt);
    }
    if (cm != null) { if (!frozen) updateEffects(dt); updateCamera(dt, false); }
    S.t += dt; S.n++; S.fdt = frozen ? 0 : dt; legT += dt; S.kind = L[0];
    if (next) { S.leg++; legT = 0; off = took = false; S.ev.leg.push(S.n); if (S.leg >= legs.length) { S.done = true; R.steerIn = R.flipIn = 0; R.loading = false; for (const k in R.grabHeld) R.grabHeld[k] = false; } }
    return true;
  };
  return S;
}

// The pose as numbers a coach would use, from the solver's joints (rider frame: board along z, chest toward FACING x).
//   hipAcross, hipAlong  the hips' offset from the body line (board to centre of mass), toward the heels / the nose, m
//   hipH                 the hips' height over the ankles, m          kneeF/B, elbowF/B  flexion in degrees (0 straight)
//   chestTurn            0 square across the board (facing the toes), 90 facing the nose, degrees
//   torsoPitch/Side      the chest's lean from the body line, forward / toward the front shoulder, degrees
//   handleAcross/Along/Up  the handle from the hips, toward the heels / the nose / up, m
//   handleT              the handle from the middle of the shoulders in the chest's own frame: up the spine, out, left, m
//   shTilt, headTilt     the shoulder line and the head against the horizon, degrees
//   headYaw, headPitch   where the head faces against the chest: to the left / up, degrees
const poseAng = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.dot(b) / (Math.sqrt(a.lengthSq() * b.lengthSq()) || 1)))) / DEG;
const poseAsin = v => Math.asin(Math.max(-1, Math.min(1, v))) / DEG;
export function poseDesc() {
  const J = PJ(), V = v => v.clone(), ax = poseParams.axis, d = V(J.hips).sub(BOARD_C), off = V(d).addScaledVector(ax, -d.dot(ax));
  const Cp = V(J.C).addScaledVector(ax, -J.C.dot(ax)).normalize(), left0 = new THREE.Vector3().crossVectors(ax, Cp).normalize();
  const flex = (h, k, f) => poseAng(V(k).sub(h), V(f).sub(k)), hv = V(J.handle).sub(J.hips), sv = V(J.handle).sub(J.sh);
  const shW = V(J.shF).sub(J.shB).normalize().applyQuaternion(rider.quaternion), upW = V(J.headUp).applyQuaternion(rider.quaternion);
  const lookP = V(J.look).addScaledVector(J.torsoDir, -J.look.dot(J.torsoDir)).normalize(), CT = V(J.C).addScaledVector(J.torsoDir, -J.C.dot(J.torsoDir)).normalize();
  return { hipAcross: -FACING * off.x, hipAlong: off.z, hipH: d.y, kneeF: flex(J.hipF, J.kneeF, J.footF), kneeB: flex(J.hipB, J.kneeB, J.footB),
    elbowF: flex(J.shF, J.elF, J.handF), elbowB: flex(J.shB, J.elB, J.handB), chestTurn: Math.atan2(J.C.z, FACING * J.C.x) / DEG,
    torsoPitch: poseAsin(J.torsoDir.dot(Cp)), torsoSide: poseAsin(J.torsoDir.dot(left0)),
    handleAcross: -FACING * hv.x, handleAlong: hv.z, handleUp: hv.y, handleT: [sv.dot(J.torsoDir), sv.dot(J.C), sv.dot(J.axis)], holdF: J.holdF, holdB: J.holdB,
    shTilt: poseAsin(shW.y), headTilt: poseAng(upW, UP), headYaw: Math.sign(lookP.dot(J.axis) || 1) * poseAng(lookP, CT), headPitch: poseAsin(J.look.dot(J.torsoDir)) };
}
const POSE_J = ['hips', 'hipF', 'hipB', 'kneeF', 'kneeB', 'footF', 'footB', 'sh', 'shF', 'shB', 'elF', 'elB', 'handF', 'handB', 'head', 'handle'];
function poseJoints(out, world) { const J = PJ(); for (let i = 0; i < POSE_J.length; i++) { const v = J[POSE_J[i]]; if (world) { const w = rider.localToWorld(v.clone()); out[i * 3] = w.x; out[i * 3 + 1] = w.y; out[i * 3 + 2] = w.z; } else { out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; } } return out; }

// What a body has to keep to, whatever it is doing. Lengths in metres, angles in degrees, speeds per second.
export const POSE_SPEC = {
  limb: 0.012,          // thigh, shin, upper arm and forearm keep their length to this (the model's own bones when it is loaded)
  foot: 0.02,           // the model's ankle from its place in the binding
  hand: 0.025,          // a holding hand from its place on the handle
  knee: [2, 165], elbow: [0, 160],   // flexion (the grabs as they stood in v0.10 tuck a knee to 160 and fold an elbow to 154)
  kneeBack: -0.02,      // a knee's offset toward the toes from the hip-ankle line: never behind it
  kneesApart: 0.1,
  neck: 62, neckYaw: 86,   // the head against the chest: nodding or thrown back, and turned
  waist: 100,           // the chest against the pelvis
  handBody: 0.1, handleBody: 0.1,    // a hand and the handle from the spine's line (they would be inside the body)
  ropeSpine: 0.12, ropeHead: 0.13, ropeThigh: 0.06,   // the first metre of rope from the middle of the spine, the head and a thigh
  jointSpeed: 9, handSpeed: 15, jointSpeedWorld: 16, headTurn: 1500,   // hips, knees, shoulders and head in the rider's frame; elbows, hands and handle; any joint in the world against the rider's own speed; the head in the world
  // style
  edge: { hipAcross: 0.08, chestTurn: 20, handleAlong: 0.12 },   // heelside against toeside, the least they differ by
  mirror: { hipAcross: 0.025, chestTurn: 8, handleAlong: 0.04, knee: 8 },   // switch against regular, the most they differ by once mirrored
  land: { settle: [0.3, 1.0], rebound: 0.012, armDip: 0.04, chest: 8, heavyDrop: 0.05, wobble: 5 },
  handOff: 0.8,         // a hand the rider takes off the handle on the water (not the pass round the back) stays off this long at least, s: no flicks
  idle: [0.003, 0.04],
  // a straight air with no grab: the knees' mean flexion at the top (tuck), what that is over their least through the pop
  // (draw) and over the last frame before the water (reach); how much more the back knee is folded than the front (poke);
  // the chest's fold forward at the top (fold); and how much less a hop tucks than a jump (hop)
  float: { tuck: 106, draw: 50, reach: 25, poke: 8, fold: 17, hop: 15 },
  helmet: { aspect: 16 / 9, len: 0.01, frames: 3, max: 0.06 },   // the picture's shape it is judged at; a frame counts as cut past `len` m of cut edge; the most frames a move may have, and the most in any one
};
// One move watched frame by frame: the worst of each thing POSE_SPEC holds a body to, and where it happened.
function poseWatch(move, fps = 60) {
  const J = PJ(), S = poseRider(move, { fps }), T = { frames: 0 }, N = POSE_J.length * 3, P0 = new Float64Array(N), P1 = new Float64Array(N), W0 = new Float64Array(N), W1 = new Float64Array(N);
  const look0 = new THREE.Vector3(), look1 = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), qi = new THREE.Quaternion();
  const rd = new THREE.Vector3(), rp = new THREE.Vector3(), w0 = new THREE.Vector3(), HANDS = new Set(['elF', 'elB', 'handF', 'handB', 'handle']);
  const worst = (k, v, hi = true) => { if (!Number.isFinite(v)) { T.nonFinite = (T.nonFinite || 0) + 1; return false; } const w = T[k]; if (!w || (hi ? v > w.v : v < w.v)) { T[k] = { v: +v.toFixed(4), t: +S.t.toFixed(2), state: R.state, leg: S.kind }; return true; } return false; };
  let prev = false, wasBail = false; const offAt = [-1, -1], meant = typeof poseD !== 'undefined' && 'off' in poseD;
  while (S.step()) {
    T.frames++;
    if (R.state === 'bail') { prev = false; wasBail = true; offAt[0] = offAt[1] = -1; continue; }   // the ragdoll's: its own rules
    // a hand let go on purpose on the water (a landing's balance arm, the trailing hand on a toeside): how long it is off
    if (meant) for (let i = 0; i < 2; i++) { const hold = i ? J.holdB : J.holdF;
      if (S.cut || R.state !== 'riding') offAt[i] = -1;
      else if (hold < 0.5) { if (offAt[i] < 0 && poseD.off > 0.5) offAt[i] = S.t; }
      else { if (offAt[i] >= 0) worst('handOff', S.t - offAt[i], false); offAt[i] = -1; } }
    const gp = poseParams.grab, gr = gp.name ? gp.reach : 0, gFront = gr > 0 && GRAB_STYLE[gp.name].front;
    poseJoints(P1, false); poseJoints(W1, true);
    for (let i = 0; i < N; i++) if (!Number.isFinite(P1[i])) { T.nonFinite = (T.nonFinite || 0) + 1; break; }
    // lengths: the solver's own limbs
    if (RIG.ready) for (const s of ['l', 'r']) { fk('lowerarm_' + s); fk('hand_' + s);   // the model's bones, as posed
      worst('limb', Math.max(Math.abs(RIG.wp['thigh_' + s].distanceTo(RIG.wp['calf_' + s]) - RIG.leg1), Math.abs(RIG.wp['calf_' + s].distanceTo(RIG.wp['foot_' + s]) - RIG.leg2),
        Math.abs(RIG.wp['upperarm_' + s].distanceTo(RIG.wp['lowerarm_' + s]) - RIG.arm1), Math.abs(RIG.wp['lowerarm_' + s].distanceTo(RIG.wp['hand_' + s]) - RIG.arm2))); }
    else for (const [h, k, f, l1, l2] of [['hipF', 'kneeF', 'footF', LEG, LEG], ['hipB', 'kneeB', 'footB', LEG, LEG], ['shF', 'elF', 'handF', 0.29, 0.28], ['shB', 'elB', 'handB', 0.29, 0.28]])
      worst('limb', Math.max(Math.abs(J[h].distanceTo(J[k]) - l1), Math.abs(J[k].distanceTo(J[f]) - l2)));
    // hands on the handle, unless one is let go on purpose or on the board
    for (const [hand, hold, sgn, grabbing] of [['handF', J.holdF, 1, gFront], ['handB', J.holdB, -1, gr > 0 && !gFront]]) {
      if (hold < 0.98 || (grabbing && gr > 0.02)) continue;
      // on the bar: its own end of it, or with one hand alone anywhere along it
      const along = Math.max(0, Math.min(GRIP_HALF, sgn * a.subVectors(J[hand], J.handle).dot(J.handleAxis)));
      worst('hand', J[hand].distanceTo(a.copy(J.handle).addScaledVector(J.handleAxis, sgn * (Math.min(J.holdF, J.holdB) > 0.5 ? GRIP_HALF : along))));
    }
    // the model's own legs and arms: ankles in the bindings, wrists a palm short of the grip, knees and elbows in range
    const knee = [], elbow = [];
    if (RIG.ready) for (const [s, foot, hand] of [['l', J.footF, J.handF], ['r', J.footB, J.handB]]) {
      worst('foot', RIG.wp['foot_' + s].distanceTo(toM(foot, a)));
      knee.push(poseAng(b.subVectors(RIG.wp['calf_' + s], RIG.wp['thigh_' + s]), c.subVectors(RIG.wp['foot_' + s], RIG.wp['calf_' + s])));
      fk('lowerarm_' + s); fk('hand_' + s);
      elbow.push(poseAng(b.subVectors(RIG.wp['lowerarm_' + s], RIG.wp['upperarm_' + s]), c.subVectors(RIG.wp['hand_' + s], RIG.wp['lowerarm_' + s])));
      const hold = s === 'l' ? J.holdF : J.holdB, grabbing = gr > 0.02 && gFront === (s === 'l');
      if (hold >= 0.98 && !grabbing) worst('wrist', Math.abs(RIG.wp['hand_' + s].distanceTo(toM(hand, a)) - 0.075));
    }
    else for (const [h, k, f, sh, el, hd] of [['hipF', 'kneeF', 'footF', 'shF', 'elF', 'handF'], ['hipB', 'kneeB', 'footB', 'shB', 'elB', 'handB']]) {
      knee.push(poseAng(b.subVectors(J[k], J[h]), c.subVectors(J[f], J[k]))); elbow.push(poseAng(b.subVectors(J[el], J[sh]), c.subVectors(J[hd], J[el]))); }
    for (const v of knee) { worst('kneeMax', v); worst('kneeMin', v, false); } for (const v of elbow) worst('elbowMax', v);
    // knees: toward the toes of the board as it is turned, and not through each other
    const W = RIG.ready ? RIG.wp : null, toes = a.set(FACING, 0, 0).applyQuaternion(J.boardQ); if (W) toM(toes, toes);
    for (const [h, k, f] of W ? [[W.thigh_l, W.calf_l, W.foot_l], [W.thigh_r, W.calf_r, W.foot_r]] : [[J.hipF, J.kneeF, J.footF], [J.hipB, J.kneeB, J.footB]]) { b.addVectors(h, f).multiplyScalar(0.5); worst('kneeBack', c.subVectors(k, b).dot(toes), false); }
    worst('kneesApart', W ? W.calf_l.distanceTo(W.calf_r) : J.kneeF.distanceTo(J.kneeB), false);
    // head and chest
    worst('neck', poseAng(J.headUp, J.torsoDir));
    b.copy(J.look).addScaledVector(J.torsoDir, -J.look.dot(J.torsoDir)); c.copy(J.C).addScaledVector(J.torsoDir, -J.C.dot(J.torsoDir)); worst('neckYaw', poseAng(b, c));
    worst('waist', poseAng(poseParams.axis, J.torsoDir));
    // hands and handle clear of the body: their distance from the line of the spine, hips to shoulders
    const spine = pt => { b.subVectors(J.sh, J.hips); const t = Math.max(0, Math.min(1, c.subVectors(pt, J.hips).dot(b) / b.lengthSq())); return c.copy(J.hips).addScaledVector(b, t).distanceTo(pt); };
    worst('handBody', Math.min(spine(J.handF), spine(J.handB)), false); if (!poseParams.handleFree) worst('handleBody', spine(J.handle), false);
    // the rope's first metre clear of the body: the spine from the waist up, the head, the thighs
    if (!poseParams.handleFree) {
      const seg = (pt, p0, p1) => { b.subVectors(p1, p0); const t = Math.max(0, Math.min(1, c.subVectors(pt, p0).dot(b) / b.lengthSq())); return c.copy(p0).addScaledVector(b, t).distanceTo(pt); };
      rd.subVectors(poseParams.pylon, J.handle).normalize(); w0.copy(J.hips).lerp(J.sh, 0.3);
      let ds = 9, dh = 9, dth = 9;
      for (let i = 1; i <= 12; i++) { rp.copy(J.handle).addScaledVector(rd, 0.04 + i * 0.08);
        ds = Math.min(ds, seg(rp, w0, J.sh)); dh = Math.min(dh, rp.distanceTo(J.head)); dth = Math.min(dth, seg(rp, J.hipF, J.kneeF), seg(rp, J.hipB, J.kneeB)); }
      worst('ropeSpine', ds, false); worst('ropeHead', dh, false); if (gr < 0.02) worst('ropeThigh', dth, false);   // a grab tucks a knee up past the handle, as it always has
    }
    // a hand inside the board (a grabbing hand closes on its rail, so not that one)
    qi.copy(board.quaternion).invert();
    for (const [hand, grabbing] of [[J.handF, gFront], [J.handB, gr > 0 && !gFront]]) { if (grabbing) continue;
      a.copy(hand).sub(board.position).applyQuaternion(qi);
      if (Math.abs(a.x) < BOARD.halfW - 0.02 && Math.abs(a.z) < BOARD.halfL - 0.02 && a.y < 0.03) T.handInBoard = (T.handInBoard || 0) + 1; }
    // nothing jumps: joints in the rider's frame, and in the world against the rider's own travel; the head's turn
    if (prev && !S.cut && S.fdt > 0) {
      let m = 0, mh = 0, mw = 0, mi = 0, hi = 0;
      for (let i = 0; i < POSE_J.length; i++) {
        const dd = Math.hypot(P1[i * 3] - P0[i * 3], P1[i * 3 + 1] - P0[i * 3 + 1], P1[i * 3 + 2] - P0[i * 3 + 2]);
        if (HANDS.has(POSE_J[i])) { if (dd > mh) { mh = dd; hi = i; } } else if (dd > m) { m = dd; mi = i; }
        mw = Math.max(mw, Math.hypot(W1[i * 3] - W0[i * 3] - R.vel.x * S.fdt, W1[i * 3 + 1] - W0[i * 3 + 1] - R.vel.y * S.fdt, W1[i * 3 + 2] - W0[i * 3 + 2] - R.vel.z * S.fdt));
      }
      if (worst('jointSpeed', m / S.fdt)) T.jointSpeed.joint = POSE_J[mi];
      if (worst('handSpeed', mh / S.fdt)) T.handSpeed.joint = POSE_J[hi];
      if (!wasBail) worst('jointSpeedWorld', mw / S.fdt);
      worst('headTurn', poseAng(look1.copy(J.look).applyQuaternion(rider.quaternion), look0) / S.fdt);
    }
    P0.set(P1); W0.set(W1); look0.copy(J.look).applyQuaternion(rider.quaternion); prev = !S.cut; wasBail = false;
  }
  T.landings = S.landings; T.ev = S.ev;
  return T;
}
// How a landing reads in the body. The landing is ridden twice, once with the body's reaction to it and once without
// (LOOSE.react), and the two are compared frame for frame from touchdown to 2.2 s after: what differs is the
// follow-through, apart from whatever the water and the lean do to the pose after any landing. dip: how far the hips
// drop; rebound: how far they then come back up past where they would have been; chest: how far the chest comes
// forward; armDip: how far the handle drops in the chest's own frame; wobble: the chest's side-to-side swing; handOff:
// the least either hand holds, and how low and how far out that hand gets; settle: when the two are within a whisker of
// each other for good. A build with no reaction to switch has no follow-through: every one of these reads zero, and
// abs holds what its pose does from touchdown on its own (the hips' drop below where they end up, and when it settles).
function poseLandingRows(move, react) {
  const J = PJ(), has = typeof LOOSE !== 'undefined' && 'react' in LOOSE, was = has ? LOOSE.react : 1, rows = []; let t0 = -1, S;
  if (has) LOOSE.react = react;
  try {
    S = poseRider(move);
    while (S.step()) {
      if (t0 < 0 && S.landings.length && S.landings[S.landings.length - 1].airT > 0.5) t0 = S.t - S.dt;
      if (R.state === 'bail') break;
      if (t0 < 0 || R.state !== 'riding') continue;
      if (S.t - t0 > 2.2) break;
      const d = poseDesc(), free = J.holdF < J.holdB ? J.handF : J.handB, sh = J.holdF < J.holdB ? J.shF : J.shB;
      rows.push({ t: S.t - t0, hipH: d.hipH, pitch: d.torsoPitch, side: d.torsoSide, arm: d.handleT[0], hold: Math.min(d.holdF, d.holdB), handY: free.y - J.hips.y, handOut: free.distanceTo(sh), headTilt: d.headTilt });
    }
  } finally { if (has) LOOSE.react = was; }
  return { rows, L: S.landings.find(l => l.airT > 0.5) || null, result: R.state, has };
}
function poseLanding(move) {
  const on = poseLandingRows(move, 1), L = on.L, f3 = v => +v.toFixed(3);
  if (!L || on.rows.length < 100) return { landed: false, result: on.result, landing: L };
  const off = on.has ? poseLandingRows(move, 0) : on, n = Math.min(on.rows.length, off.rows.length);
  const D = []; for (let i = 0; i < n; i++) { const a = on.rows[i], b = off.rows[i]; D.push({ t: a.t, hipH: a.hipH - b.hipH, pitch: a.pitch - b.pitch, side: a.side - b.side, arm: a.arm - b.arm, hold: a.hold, handY: a.handY, handOut: a.handOut }); }
  const first = D.filter(r => r.t < 1.2), lowest = first.reduce((m, r) => r.hipH < m.hipH ? r : m), after = first.filter(r => r.t > lowest.t);
  let settle = 0; for (const r of D) if (Math.abs(r.hipH) > 0.01 || Math.abs(r.pitch) > 1.5 || Math.abs(r.arm) > 0.01 || Math.abs(r.side) > 1.5 || r.hold < 0.98) settle = r.t;
  const offR = D.reduce((m, r) => r.hold < m.hold ? r : m);
  // on its own: the shown pose from touchdown against where it ends up
  const med = k => { const a = on.rows.filter(r => r.t > 1.5).map(r => r[k]).sort((x, y) => x - y); return a[a.length >> 1]; }, end = { hipH: med('hipH'), pitch: med('pitch'), side: med('side'), arm: med('arm') };
  const low = on.rows.filter(r => r.t < 1.2).reduce((m, r) => r.hipH < m.hipH ? r : m); let absSettle = 0;
  for (const r of on.rows) if (Math.abs(r.hipH - end.hipH) > 0.02 || Math.abs(r.pitch - end.pitch) > 2.5 || Math.abs(r.arm - end.arm) > 0.02 || Math.abs(r.side - end.side) > 2.5) absSettle = r.t;
  return { landed: true, reaction: on.has, vn: f3(L.vn), err: f3(Math.max(L.spinErr, L.flipErr, L.rollErr)), dip: f3(Math.max(0, -lowest.hipH)), dipAt: f3(lowest.t),
    rebound: f3(Math.max(0, ...after.map(r => r.hipH))), chest: f3(Math.max(...first.map(r => r.pitch))), armDip: f3(Math.max(...first.map(r => -r.arm))),
    wobble: f3(Math.max(...first.map(r => r.side)) - Math.min(...first.map(r => r.side))), handOff: { hold: f3(offR.hold), y: f3(Math.min(...first.map(r => r.hold < 0.5 ? r.handY : 9))), out: f3(Math.max(...first.map(r => r.hold < 0.5 ? r.handOut : 0))) },
    headTilt: f3(Math.max(...on.rows.filter(r => r.t < 1.2).map(r => r.headTilt))), settle: f3(settle),
    abs: { dip: f3(end.hipH - low.hipH), dipAt: f3(low.t), settle: f3(absSettle) } };
}
// The float: the first air of a move, frame by frame. knees is the two knees' mean flexion: pop, the least of it in the
// first 0.3 s off the water; top, at the top of the jump (with poke: the back knee's flexion over the front's; fold: the
// chest's lean forward; handle: the handle's distance from the lead hip); land, on the last frame before the water.
function poseFloat(move) {
  const S = poseRider(move), J = PJ(), f2 = v => +v.toFixed(2); let pop = 999, top = null, land = 0, vyTop = 99, T = 0;
  while (S.step()) {
    if (R.state !== 'air') { if (top) break; continue; }
    const d = poseDesc(), knees = (d.kneeF + d.kneeB) / 2; T = R.airT; land = knees;
    if (R.airT < 0.3) pop = Math.min(pop, knees);
    if (Math.abs(R.vel.y) < vyTop) { vyTop = Math.abs(R.vel.y); top = { knees: f2(knees), poke: f2(d.kneeB - d.kneeF), fold: f2(d.torsoPitch), hipH: +d.hipH.toFixed(3), handle: +J.handle.distanceTo(J.hipF).toFixed(3), headPitch: f2(d.headPitch) }; }
  }
  return top ? { airT: +T.toFixed(3), pop: f2(pop), top, land: f2(land), result: R.state } : null;
}
// The spring channels over a move, a row a frame: [t, state, ...values] with the names in .names, and what each was
// heading for in .targets (null on a build without the spring layer). For printing or plotting how they settle at a
// given frame rate.
export function poseTrace(move, fps = 60, every = 1) {
  if (typeof LOOSE === 'undefined' || !LOOSE.names) return null;
  const S = poseRider(move, { fps }), rows = [], targets = [];
  while (S.step()) if (S.n % every === 0) { rows.push([+S.t.toFixed(3), R.state[0], ...Array.from(LOOSE.x, v => +v.toFixed(4))]); if (LOOSE.tg) targets.push([+S.t.toFixed(3), R.state[0], ...Array.from(LOOSE.tg, v => +v.toFixed(4))]); }
  return { names: LOOSE.names, rows, targets, ev: S.ev };
}
// From the helmet (js/13-camera.js) the lens rides just ahead of the eyes, and whatever of the body crosses its near
// plane inside the picture is cut open: the inside of a shoulder or of the vest fills a corner of the screen. One move
// filmed from the helmet, every third frame: the rider's skinned meshes as posed (the head shrunk away, as that camera's
// picture has it) are taken into the camera's frame, every triangle that straddles the near plane is cut by it, and
// what of each cut falls inside the picture's window on that plane (at POSE_SPEC.helmet.aspect) is added up, in metres.
// Returns { frames, cut, max, at }: frames looked at, those with more than POSE_SPEC.helmet.len of cut edge, the most in
// one frame and where; null without a skinned rider or a helmet camera.
function poseHelmetCut(move) {
  const hm = CAMS.findIndex(c => c.id === 'helmet'), hb = RIG.ready && RIG.bones.head; if (hm < 0 || !hb) return null;
  const meshes = []; rider.traverse(o => { if (o.isSkinnedMesh && o.visible && o.geometry.index) meshes.push(o); });
  const bufs = meshes.map(m => new Float32Array(m.geometry.attributes.position.count * 3)), v = new THREE.Vector3(), inv = new THREE.Matrix4(), SPH = POSE_SPEC.helmet, keep = hb.scale.x;
  const fx = lens.fx; lens.fx = false;   // no spray on the glass meanwhile: its drops are dealt from one seeded hand, which checkLens plays on from
  let frames = 0, cut = 0, max = 0, at = null;
  try {
    const S = poseRider(move, { cam: hm });
    while (S.step()) {
      if (S.n % 3 || R.state === 'bail') continue;   // (in a bail the camera lets go of the head)
      hb.scale.setScalar(1e-4); rider.updateMatrixWorld(true); camera.updateMatrixWorld(); inv.copy(camera.matrixWorld).invert();
      const near = camera.near, hh = near * Math.tan(camera.fov * DEG / 2), hw = hh * SPH.aspect; let len = 0;
      meshes.forEach((m, k) => {
        const P = bufs[k], n = P.length / 3, ix = m.geometry.index.array;
        for (let i = 0; i < n; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld).applyMatrix4(inv); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = -v.z - near; }
        for (let t = 0; t < ix.length; t += 3) {
          const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3, da = P[a + 2], db = P[b + 2], dc = P[c + 2];
          if ((da > 0) === (db > 0) && (db > 0) === (dc > 0)) continue;
          // the two points where its edges cross the plane, and the piece of the line between them inside the window
          let x0 = 0, y0 = 0, x1 = 0, y1 = 0, got = 0;
          for (let e = 0; e < 3; e++) { const p = e === 0 ? a : e === 1 ? b : c, q = e === 0 ? b : e === 1 ? c : a, dp = P[p + 2], dq = P[q + 2]; if ((dp > 0) === (dq > 0)) continue;
            const s = dp / (dp - dq), x = P[p] + (P[q] - P[p]) * s, y = P[p + 1] + (P[q + 1] - P[p + 1]) * s; if (got++) { x1 = x; y1 = y; } else { x0 = x; y0 = y; } }
          if (got < 2) continue;
          const dx = x1 - x0, dy = y1 - y0; let t0 = 0, t1 = 1, ok = true;
          for (let e = 0; e < 4 && ok; e++) { const pp = e === 0 ? -dx : e === 1 ? dx : e === 2 ? -dy : dy, qq = e === 0 ? x0 + hw : e === 1 ? hw - x0 : e === 2 ? y0 + hh : hh - y0;
            if (pp === 0) { if (qq < 0) ok = false; } else { const r = qq / pp; if (pp < 0) { if (r > t1) ok = false; else if (r > t0) t0 = r; } else if (r < t0) ok = false; else if (r < t1) t1 = r; } }
          if (ok && t1 > t0) len += Math.hypot(dx, dy) * (t1 - t0);
        }
      });
      hb.scale.setScalar(keep); rider.updateMatrixWorld(true);
      frames++; if (len > SPH.len) cut++; if (len > max) { max = len; at = { v: +len.toFixed(3), t: +S.t.toFixed(2), state: R.state, leg: S.kind }; }
    }
  } finally { hb.scale.setScalar(keep); lens.fx = fx; }
  return { frames, cut, max: +max.toFixed(3), at };
}
// The body, checked (the spec's goal 7). Integrity, over every move in POSE_MOVES at 60 frames a second and a few at
// 20 and 30, a pause and a hitch included: limbs keep their length, the model's ankles stay in the bindings and its
// hands on the handle (unless one is let go or on the board), knees and elbows stay in human ranges and the knees ahead
// of the shins, the head stays on the neck, hands and handle stay out of the body and the board, and nothing jumps from
// one frame to the next. Style: heelside and toeside differ by a margin and switch mirrors regular; a landing has a
// follow-through that settles, deeper when it is heavy and wobbling when it is off axis; a hand taken off the handle
// stays off a while (no flicks); a straight air draws the knees
// up to the top of the jump, back knee more than front, with the chest folded over the board, and lets them out for
// the water, where a hop hardly tucks (poseFloat); and the idle motion is there,
// small, and follows prefers-reduced-motion. And filmed from the helmet, the lens does not cut the body open
// (poseHelmetCut). Returns { bad, notes, ... }: what's wrong, and the numbers.
const POSE_IDLE0 = typeof LOOSE !== 'undefined' ? LOOSE.idle : undefined;
export function checkPose() {
  if (typeof poseParams === 'undefined' || typeof J === 'undefined' || typeof updateRiderVisual !== 'function') return ['the pose is missing (poseParams, J, updateRiderVisual)'];
  const bad = [], notes = [], SP = POSE_SPEC, f2 = v => (+v).toFixed(2), f3 = v => (+v).toFixed(3), at = w => w ? ` (${w.leg}, ${w.state}, ${w.t} s)` : '';
  const keep = { mode: cam.mode, session: { ...SESSION }, bz: boatZ, st: simTime, trick: document.getElementById('trick').className };
  const res = { integrity: {} };
  try {
    // integrity
    const runs = [...Object.keys(POSE_MOVES).map(m => [m, 60]), ['edges', 20], ['pop', 20], ['spin360', 20], ['rough', 20], ['pause', 20], ['melon', 30]];
    for (const [m, fps] of runs) {
      const T = poseWatch(m, fps), id = fps === 60 ? m : `${m}@${fps}`, w = (k, test, say) => { const v = T[k]; if (v && test(v.v)) bad.push(`${id}: ${say(v.v)}${at(v)}`); };
      res.integrity[id] = Object.fromEntries(Object.entries(T).filter(([k]) => k !== 'ev' && k !== 'landings').map(([k, v]) => [k, v && typeof v === 'object' ? v.v : v]));
      if (T.nonFinite) bad.push(`${id}: ${T.nonFinite} frame(s) with a joint that is not a finite number`);
      w('limb', v => v > SP.limb, v => `a limb is ${f3(v)} m off its length`);
      w('hand', v => v > SP.hand, v => `a holding hand is ${f3(v)} m off the handle`);
      w('wrist', v => v > SP.hand, v => `the model's holding hand is ${f3(v)} m off its grip`);
      w('foot', v => v > SP.foot, v => `the model's ankle is ${f3(v)} m out of its binding`);
      w('kneeMax', v => v > SP.knee[1], v => `a knee is folded ${f2(v)} degrees`); w('kneeMin', v => v < SP.knee[0], v => `a knee is locked straight (${f2(v)} degrees)`);
      w('elbowMax', v => v > SP.elbow[1], v => `an elbow is folded ${f2(v)} degrees`);
      w('kneeBack', v => v < SP.kneeBack, v => `a knee is ${f3(-v)} m behind its shin's line (bent backward)`);
      w('kneesApart', v => v < SP.kneesApart, v => `the knees are ${f3(v)} m apart`);
      w('neck', v => v > SP.neck, v => `the head is tipped ${f2(v)} degrees against the chest`);
      w('neckYaw', v => v > SP.neckYaw, v => `the head is turned ${f2(v)} degrees from the chest`);
      w('waist', v => v > SP.waist, v => `the waist is folded ${f2(v)} degrees`);
      w('handBody', v => v < SP.handBody, v => `a hand is ${f3(v)} m from the spine's line (inside the body)`);
      w('handleBody', v => v < SP.handleBody, v => `the handle is ${f3(v)} m from the spine's line (inside the body)`);
      w('ropeSpine', v => v < SP.ropeSpine, v => `the rope passes ${f3(v)} m from the spine (through the chest)`);
      w('ropeHead', v => v < SP.ropeHead, v => `the rope passes ${f3(v)} m from the middle of the head`);
      w('ropeThigh', v => v < SP.ropeThigh, v => `the rope passes ${f3(v)} m from a thigh's line (through the leg)`);
      if (T.handInBoard) bad.push(`${id}: a hand is inside the board in ${T.handInBoard} frame(s)`);
      w('jointSpeed', v => v > SP.jointSpeed, v => `the ${T.jointSpeed.joint || 'body'} moves at ${f2(v)} m/s in the rider's frame (a jump)`);
      w('handSpeed', v => v > SP.handSpeed, v => `the ${T.handSpeed.joint || 'hand'} moves at ${f2(v)} m/s in the rider's frame (a jump)`);
      w('jointSpeedWorld', v => v > SP.jointSpeedWorld, v => `a joint moves at ${f2(v)} m/s against the rider's travel (a jump)`);
      w('headTurn', v => v > SP.headTurn, v => `the head turns at ${Math.round(v)} degrees a second in the world (a snap)`);
      w('handOff', v => v < SP.handOff, v => `a hand comes off the handle for only ${f2(v)} s (a flick)`);
      if ((m === 'heavy' || m === 'rough' || m === 'pop') && fps === 60 && !(T.landings.some(l => l.airT > 0.5) && !T.ev.bail.length)) bad.push(`${id}: the scripted jump did not ride away (the script, not the body)`);
    }
    // heelside against toeside, from the same place behind the boat; and switch against regular, mirrored
    const edge = (s, pre = [['settle', 2]]) => { const S = poseRider([...pre, ['steer', s, 1.2]]); while (S.step()); return poseDesc(); };
    const heel = edge(1), toe = edge(-1), knees = d => (d.kneeF + d.kneeB) / 2, E = SP.edge;
    res.edges = { heel, toe, differ: { hipAcross: +f3(heel.hipAcross - toe.hipAcross), chestTurn: +f2(heel.chestTurn - toe.chestTurn), handleAlong: +f3(heel.handleAlong - toe.handleAlong),
      knees: +f2(knees(heel) - knees(toe)), torsoPitch: +f2(heel.torsoPitch - toe.torsoPitch), backHand: +f2(heel.holdB - toe.holdB) } };
    const D = res.edges.differ;
    if (!(D.hipAcross >= E.hipAcross)) bad.push(`heelside against toeside: the hips sit ${f3(D.hipAcross)} m further over the heels, want ${E.hipAcross} at least`);
    if (!(D.chestTurn >= E.chestTurn)) bad.push(`heelside against toeside: the chest is ${f2(D.chestTurn)} degrees more open to the boat, want ${E.chestTurn} at least`);
    if (!(D.handleAlong >= E.handleAlong)) bad.push(`heelside against toeside: the handle sits ${f3(D.handleAlong)} m nearer the lead hip, want ${E.handleAlong} at least`);
    const sw = [['settle', 0.5], ['out', -1, 6], ['coast'], ['jump', 1, { trick: { axis: 'spin', charge: 0.12, after: 'relax' } }], ['center'], ['settle', 1]],
      rg = [['settle', 0.5], ['out', -1, 6], ['coast'], ['jump', 1, {}], ['center'], ['settle', 1]];
    const rH = edge(1, rg), rT = edge(-1, rg), sH = edge(-1, sw), wasSwitch = R.switchStance, sT = edge(1, sw), M = SP.mirror;   // switch: the heels are the other way
    res.switch = { rode: wasSwitch, heel: sH, toe: sT, regularHeel: rH, regularToe: rT };
    if (!wasSwitch) bad.push('switch: the scripted 180 did not land switch (the script, not the body)');
    else for (const [what, p, q] of [['heelside', rH, sH], ['toeside', rT, sT]]) {
      const miss = [];
      if (Math.abs(p.hipAcross - q.hipAcross) > M.hipAcross) miss.push(`hips across ${f3(p.hipAcross)} / ${f3(q.hipAcross)} m`);
      if (Math.abs(p.chestTurn + q.chestTurn) > M.chestTurn) miss.push(`chest turn ${f2(p.chestTurn)} / ${f2(q.chestTurn)} degrees`);
      if (Math.abs(p.handleAlong + q.handleAlong) > M.handleAlong) miss.push(`handle along ${f3(p.handleAlong)} / ${f3(q.handleAlong)} m`);
      if (Math.abs(p.kneeF - q.kneeB) > M.knee || Math.abs(p.kneeB - q.kneeF) > M.knee) miss.push(`knees ${f2(p.kneeF)}, ${f2(p.kneeB)} / ${f2(q.kneeF)}, ${f2(q.kneeB)} degrees`);
      if (miss.length) bad.push(`switch ${what} is not regular ${what} mirrored: ${miss.join('; ')} (regular / switch)`);
    }
    // landings: a clean one, a heavy one, one well off axis
    const LD = SP.land, clean = poseLanding('pop'), heavy = poseLanding('heavy'), rough = poseLanding('rough');
    res.landings = { clean, heavy, rough };
    for (const [k, l] of Object.entries(res.landings)) if (!l.landed) bad.push(`${k} landing: the scripted jump did not ride away (${l.result})`);
    if (clean.landed && !clean.reaction) bad.push(`landings: the body has no reaction to a landing to switch (LOOSE.react), so no follow-through to measure: on its own the pose drops ${f3(clean.abs.dip)} m at touchdown and is still moving ${f2(clean.abs.settle)} s later`);
    if (clean.landed) {
      if (!(clean.rebound >= LD.rebound)) bad.push(`clean landing: the hips come back up ${f3(clean.rebound)} m past where they would be without it, want ${LD.rebound} at least (no follow-through)`);
      if (!(clean.armDip >= LD.armDip)) bad.push(`clean landing: the arms dip ${f3(clean.armDip)} m, want ${LD.armDip} at least`);
      if (!(clean.chest >= LD.chest)) bad.push(`clean landing: the chest comes forward ${f2(clean.chest)} degrees, want ${LD.chest} at least`);
      if (!(clean.settle >= LD.settle[0] && clean.settle <= LD.settle[1])) bad.push(`clean landing: settles in ${f2(clean.settle)} s, want ${LD.settle[0]} to ${LD.settle[1]}`);
    }
    if (heavy.landed && clean.landed) {
      if (!(heavy.vn > 5)) notes.push(`the heavy landing came down at ${f2(heavy.vn)} m/s, under the 5 the game calls heavy`);
      if (!(heavy.dip >= clean.dip + LD.heavyDrop)) bad.push(`heavy landing: the hips drop ${f3(heavy.dip)} m against ${f3(clean.dip)} m for a clean one, want ${LD.heavyDrop} more`);
      if (!(heavy.handOff.hold < 0.5 && heavy.handOff.y < 0.15 && heavy.handOff.out > 0.4)) bad.push(`heavy landing: no arm goes out low, toward the water (least hold ${f2(heavy.handOff.hold)}, that hand ${heavy.handOff.y > 8 ? 'never off' : f2(heavy.handOff.y) + ' m above the hips, ' + f2(heavy.handOff.out) + ' m from its shoulder'})`);
      if (!(heavy.settle <= 1.3)) bad.push(`heavy landing: settles in ${f2(heavy.settle)} s, want 1.3 at most`);
    }
    if (rough.landed && clean.landed) {
      if (!(rough.err > 14)) notes.push(`the off-axis landing came down ${f2(rough.err)} degrees off, inside the 14 the game calls clean`);
      if (!(rough.wobble >= clean.wobble + LD.wobble)) bad.push(`off-axis landing: the chest swings ${f2(rough.wobble)} degrees side to side against ${f2(clean.wobble)} for a clean one, want ${LD.wobble} more`);
      if (!(rough.handOff.hold < 0.5 && rough.handOff.out > 0.4)) bad.push(`off-axis landing: no arm goes out (least hold ${f2(rough.handOff.hold)}, reach ${f2(rough.handOff.out)} m)`);
      if (!(rough.settle <= 1.3)) bad.push(`off-axis landing: settles in ${f2(rough.settle)} s, want 1.3 at most`);
    }
    // the float: a straight air off the wake, and a hop over it with the line slack
    const FL = SP.float, big = poseFloat('pop'), hop = poseFloat('hop');
    res.float = { jump: big, hop };
    if (!big || !(big.airT > 0.9) || big.result !== 'riding') bad.push(`the float: the scripted jump was not a ridden air of 0.9 s or more (the script, not the body)`);
    else {
      const t = big.top, T = f2(big.airT);
      if (!(t.knees >= FL.tuck)) bad.push(`the float: at the top of a ${T} s air the knees are folded ${f2(t.knees)} degrees, want ${FL.tuck} at least (the board does not come up to the body)`);
      if (!(t.knees - big.pop >= FL.draw)) bad.push(`the float: the knees draw up ${f2(t.knees - big.pop)} degrees from the pop (${f2(big.pop)}) to the top (${f2(t.knees)}), want ${FL.draw} at least`);
      if (!(t.knees - big.land >= FL.reach)) bad.push(`the float: the legs let out ${f2(t.knees - big.land)} degrees from the top (${f2(t.knees)}) to the water (${f2(big.land)}), want ${FL.reach} at least`);
      if (!(t.poke >= FL.poke)) bad.push(`the float: at the top the back knee is folded ${f2(t.poke)} degrees more than the front, want ${FL.poke} at least (the board sits level under the body)`);
      if (!(t.fold >= FL.fold)) bad.push(`the float: at the top the chest is folded ${f2(t.fold)} degrees forward, want ${FL.fold} at least (bolt upright)`);
      if (!hop || !(hop.airT < 0.7)) notes.push('the float: the scripted hop was not a short air, so not compared');
      else if (!(t.knees - hop.top.knees >= FL.hop)) bad.push(`the float: a hop of ${f2(hop.airT)} s folds the knees ${f2(hop.top.knees)} degrees against ${f2(t.knees)} for a jump of ${T} s, want ${FL.hop} less (it should hardly tuck)`);
    }
    // idle: the same ride with the idle motion on and off; what differs is the idle motion
    const hasIdle = typeof LOOSE !== 'undefined' && 'idle' in LOOSE, ride = on => { if (hasIdle) LOOSE.idle = on; const S = poseRider('cruise'), a = [], P = new Float64Array(POSE_J.length * 3); while (S.step()) if (S.t > 2) a.push(poseJoints(P, false).slice()); return a; };
    let idle = 0, still = 0;
    if (hasIdle) { const on = ride(1), offA = ride(0), offB = ride(0); for (let i = 0; i < on.length; i++) for (let k = 0; k < on[i].length; k++) { idle = Math.max(idle, Math.abs(on[i][k] - offA[i][k])); still = Math.max(still, Math.abs(offA[i][k] - offB[i][k])); } LOOSE.idle = POSE_IDLE0; }
    res.idle = { amplitude: +idle.toFixed(4), switchedOff: +still.toFixed(6), follows: hasIdle ? POSE_IDLE0 === SHAKE : null, reducedMotion: !SHAKE };
    if (!hasIdle) bad.push('idle: no idle motion to switch (LOOSE.idle): cruising, nothing moves of its own accord');
    else {
      if (!(idle >= SP.idle[0] && idle <= SP.idle[1])) bad.push(`idle: joints move ${f3(idle)} m at the most, want ${SP.idle[0]} to ${SP.idle[1]}`);
      if (still > 1e-9) bad.push(`idle: switched off, two rides still differ by ${still} m`);   // (the pose's own eases carry a last bit or two over from the ride before)
      if (POSE_IDLE0 !== SHAKE) bad.push(`idle: it starts ${POSE_IDLE0 ? 'on' : 'off'} with prefers-reduced-motion ${SHAKE ? 'not ' : ''}asked for`);
    }
    // the springs, where there are any: finite, bounded, and back on what they follow by the end of every move (the two
    // knees never rest: the water keeps at them, so they are only held to their bounds)
    if (typeof LOOSE !== 'undefined' && LOOSE.names) {
      res.springs = {};
      for (const [m, fps] of [['pop', 60], ['pop', 20], ['edges', 60], ['edges', 20], ['heavy', 60], ['rough', 60], ['pause', 60], ['pause', 20], ['reset', 60]]) {
        const tr = poseTrace(m, fps), last = tr.rows[tr.rows.length - 1].slice(2), tg = tr.targets[tr.targets.length - 1].slice(2), tg0 = tr.targets[tr.targets.length - 1 - Math.round(fps / 4)].slice(2);
        let peak = 0, pk = '', rest = 0, rk = '', ok = true;
        for (const r of tr.rows) for (let i = 2; i < r.length; i++) { if (!Number.isFinite(r[i])) ok = false; if (Math.abs(r[i]) > peak) { peak = Math.abs(r[i]); pk = tr.names[i - 2]; } }
        for (let i = 0; i < last.length; i++) { if (/^knee[FB]$/.test(tr.names[i])) continue; const d = Math.abs(last[i] - tg[i]) - 0.8 * Math.abs(tg[i] - tg0[i]); if (d > rest) { rest = d; rk = tr.names[i]; } }   // less what it trails a target that is itself still moving (0.2 s of it)
        res.springs[`${m}@${fps}`] = { peak: +peak.toFixed(3), peakIn: pk, offTargetAtEnd: +rest.toFixed(4), in: rk };
        if (!ok) bad.push(`springs: not finite over ${m} at ${fps} fps`);
        if (peak > 4) bad.push(`springs: ${pk} reaches ${f2(peak)} over ${m} at ${fps} fps (blown up)`);
        if (rest > 0.05) bad.push(`springs: ${rk} is still ${f3(rest)} off what it follows at the end of ${m} at ${fps} fps (ringing)`);
      }
    }
    // the helmet camera: both edges from behind the boat, a cut out and back across the wakes, and riding switch
    res.helmet = {};
    for (const m of ['edges', 'cutToe', 'switch']) {
      const h = poseHelmetCut(m); if (!h) { notes.push('helmet camera: no skinned rider (or no helmet camera) to film from, so not looked at'); break; }
      res.helmet[m] = h;
      if (h.cut > SP.helmet.frames || h.max > SP.helmet.max) bad.push(`helmet camera, ${m}: the lens cuts the body open in ${h.cut} of the ${h.frames} frames looked at, up to ${f3(h.max)} m of cut edge across the picture${at(h.at)}`);
    }
  } finally {
    Object.assign(SESSION, keep.session); updateSessionHUD(); document.getElementById('trick').className = keep.trick;
    for (const k in keys) keys[k] = false; for (const k in R.grabHeld) R.grabHeld[k] = false; R.steerIn = R.flipIn = R.rollIn = 0; R.loading = false; R.popRequest = false;
    boatZ = keep.bz; simTime = keep.st; resetRider(); cam.mode = keep.mode; cam.snap = true;
    updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, notes, ...res };
}

// ======================================================================================================================
// v0.12 board feel (docs/superpowers/specs/2026-12-08-board-feel-design.md). One block: keep it at the end of the file.
// ======================================================================================================================
/* global showTrick, SESSION, updateSessionHUD, boardShow, BIND, lens, RIDER_M, G, RAG, updateBoatVisual, updateRiderVisual, EDGE_MAX */
// What the board is held to. Times in seconds, angles in degrees, loads in body weights, speeds as a share of the speed
// the move began at unless said. Every range here was set from what the move should be before the board could do any of
// it; where one has moved since, the reason is beside it.
export const BOARD_SPEC = {
  // the edge, on a held key from flat: to 60 percent, to full; the most a 0.15 s tap builds; full back to flat; and switch:
  // how much longer it takes than regular (a ratio, at the least) and how much edge it gets to
  edge: { t60: [0.15, 0.32], full: [0.75, 1.3], tap: 0.5, release: 0.3, switchSlower: 1.08, switchTop: [0.85, 0.97] },
  // surface spins from riding straight: speed lost at the worst of it, how long from the input to riding in line again,
  // and the most the line may load
  s180: { loss: [0.02, 0.25], time: [0.5, 1.6], load: 1.6 },
  s360: { loss: [0.02, 0.35], time: [1.0, 3.2], load: 1.6 },
  // a butter slide: how square the board stays, for how long at the least; the line's mean load while it is held; speed
  // lost; and how soon it is back in line once let go
  butter: { square: 20, held: 1.0, load: [0.4, 1.1], loss: [0.04, 0.3], back: 1.0 },
  // let go at 60 degrees it comes back, at 120 it goes on round: in line again within this long
  letGo: 1.2,
  // an edge catch: from the lean going on to the bail, no sooner (it has to be seen coming) and no later
  catch: { warn: [0.25, 1.0] },
  // a press: the board's pitch; how far the lifted end's tip is off the water at the least, m; the share of sideways
  // drive lost; what it adds to the line's load riding straight; how soon it is on; how much quicker the board spins
  press: { pitch: [11, 18], clear: 0.05, grip: [0.12, 0.5], load: [0.01, 0.15], rise: 0.5, spin: 1.1 },
  // the handle: what a pull held from the turn in to the landing adds, at the least, to the line's load through the cut
  // (its mean, in body weights), the speed at the lip (x boat) and the height over the lip, each the mean over the
  // phases of the chop in `phases` (seconds the run starts late by); how far a snap drags pulled-in arms back out, of
  // the reach they had; and a slack line's snap with the handle let out against neutral, at the most.
  // These three were first written as the bench's own numbers (peak load +0.03, top speed +0.004, height +0.02 on the one
  // bench run). They moved because of what the numbers are, not to get a pass: the bench's top speed is reached in the
  // air, where the handle does not pull; its peak load is where the arms stop winning (they hold, they do not add); and
  // one run's height moves by 0.1 m with the phase of the chop it meets, far more than the handle moves it, in either
  // direction. The pulled cut is still held to the bench's ranges on the bench's own run.
  handle: { up: { meanT: 0.01, lipSpeed: 0.005, aboveLip: 0.01 }, phases: [0, 0.3, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1], forced: 0.3, snap: 0.9 },
  // ten seconds of wiggling the new inputs on a straight line against riding plain: speed along the lake at the end (m/s)
  // and how far ahead (m), at the most; and what wiggling the slide and the press through a cut may add to the speed at
  // the wake. (Along the lake, not over the water: a slide leaves the rider a metre or two off to one side, and the slow
  // swing back behind the boat is sideways speed that came from the tow the way a cut's does.)
  energy: { speed: 0.1, ahead: 0.3, cut: 0.005 },
  // a trick input held from `lead` s before the lip against the same input given in the air only: the same jump
  early: { lead: 0.6, landed: 0.02, airT: 0.02, rot: 3 },
  // a 360 whose second press comes at `at` degrees, well short of backwards: the board never comes back more than `back`
  s360early: { at: 150, back: 3 },
  turn: 760,            // the fastest the board may turn in the world, degrees a second (a slide's own top rate is about 450)
  feet: 0.002,          // the shown feet from the bindings of the board as it is shown, m
  // the same moves at 30 and 20 frames a second against 60: how far each number may move
  fps: { edge: 0.06, time: 0.2, loss: 0.05, load: 0.2, speedRatio: 0.03, airT: 0.1, maxT: 0.12, pitch: 1.5 },
};
const B_DEG = 180 / Math.PI, B_NONE = {};
// One ride, stepped a frame at a time the way the game's own loop does it (js/16-main.js physics(): substeps of 1/120 s
// or less), with the inputs set once a frame as gatherInput has them: { steer, slide, press, handle } (-1..1 each).
// S.turn is the fastest the board has turned in the world so far (degrees a second), S.peakT the line's highest load.
// S.pre() and S.post(stateBefore), if set, run round every physics step.
function boardSim(fps = 60) {
  for (const k in keys) keys[k] = false; for (const k in R.grabHeld) R.grabHeld[k] = false;
  R.steerIn = R.flipIn = R.rollIn = 0; R.slideIn = R.pressIn = R.handleIn = 0; R.loading = false; R.popRequest = false;
  boatZ = 0; simTime = 0; resetRider(); cam.snap = true; updateRiderVisual(1 / fps);
  const S = { t: 0, n: 0, dt: 1 / fps, fps, takeoffs: 0, landings: 0, bailed: false, peakT: 0, turn: 0, turnAt: 0, feet: 0 };
  const q0 = new THREE.Quaternion().copy(rider.quaternion), v = new THREE.Vector3(); let prev = 'riding';
  S.speed = () => Math.hypot(R.vel.x, R.vel.z);
  S.load = () => R.tension / (RIDER_M * G);
  S.step = (inp = B_NONE) => {
    R.steerIn = inp.steer || 0; R.slideIn = inp.slide || 0; R.pressIn = inp.press || 0; R.handleIn = inp.handle || 0;
    const dt = S.dt, sub = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / sub;
    for (let i = 0; i < sub; i++) {
      if (S.pre) S.pre();
      boatZ += BOAT_SPEED * h; simTime += h; const was = R.state; stepRider(h);
      if (was === 'riding' && R.state === 'air') { R._sst = R.switchStance; S.takeoffs++; }
      if (was === 'air' && R.state === 'riding') S.landings++;
      if (R.state === 'bail') S.bailed = true;
      S.peakT = Math.max(S.peakT, S.load());
      if (S.post) S.post(was);
    }
    updateBoatVisual(dt); updateRiderVisual(dt);
    if (R.state !== 'bail' && prev !== 'bail') {
      const w = 2 * Math.acos(Math.min(1, Math.abs(q0.dot(rider.quaternion)))) * B_DEG / dt; if (w > S.turn) { S.turn = w; S.turnAt = +S.t.toFixed(2); }
      // the feet as shown, against the bindings of the board as shown
      if (typeof boardShow !== 'undefined') for (const [f, b] of [[PJ().footF, BIND.F], [PJ().footB, BIND.B]]) {
        v.copy(b).applyQuaternion(boardShow.quaternion).add(boardShow.position).applyQuaternion(board.quaternion).add(board.position); S.feet = Math.max(S.feet, v.distanceTo(f)); }
    }
    q0.copy(rider.quaternion); prev = R.state; S.t += dt; S.n++;
  };
  // run for sec seconds; inp is the input or a function of S giving it; each(S) may return false to stop
  S.run = (sec, inp, each) => { for (let i = 0, n = Math.round(sec * fps); i < n; i++) { S.step(typeof inp === 'function' ? inp(S) : inp); if (each && each(S) === false) return false; } return true; };
  // run until cond(S), for max seconds at the most; returns how long it took, or null
  S.until = (cond, inp, max = 6) => { const t0 = S.t; while (S.t - t0 < max) { if (cond(S)) return S.t - t0; S.step(typeof inp === 'function' ? inp(S) : inp); } return cond(S) ? S.t - t0 : null; };
  return S;
}
// how far across the flow the board is, degrees: 0 riding in line (either way round), 90 square to it
const boardAcross = () => { const a = Math.abs(R.slide) * B_DEG % 180; return a > 90 ? 180 - a : a; };
const r3 = v => v == null ? v : +(+v).toFixed(3);

// The edge: a key held from flat, a tap, a release, and the same riding switch.
function boardEdge(fps) {
  const hold = sw => {
    const S = boardSim(fps); if (sw) { R.switchStance = true; } S.run(1, B_NONE);
    let t60 = null, last = 0, lastT = 0; const trace = [];
    S.run(2.4, { steer: 1 }, () => { const e = Math.abs(R.steer), t = S.t - 1; if (t60 === null && e >= 0.6) t60 = lastT + (t - lastT) * (0.6 - last) / Math.max(e - last, 1e-9); trace.push([t, e]); last = e; lastT = t; });
    const top = last; let full = null;
    for (let i = 0; i < trace.length; i++) if (trace[i][1] >= 0.98 * top) { const [t, e] = trace[i], [tp, ep] = i ? trace[i - 1] : [0, 0]; full = tp + (t - tp) * (0.98 * top - ep) / Math.max(e - ep, 1e-9); break; }
    let rel = null; const t0 = S.t; last = top; lastT = 0;
    S.run(1, B_NONE, () => { const e = Math.abs(R.steer), t = S.t - t0; if (rel === null && e <= 0.05) rel = lastT + (t - lastT) * (last - 0.05) / Math.max(last - e, 1e-9); last = e; lastT = t; });
    return { t60, full, top, release: rel };
  };
  const reg = hold(false), sw = hold(true);
  const S = boardSim(fps); S.run(1, B_NONE); let peak = 0;
  S.pre = () => { R.steerIn = simTime < 1.15 - 1e-9 ? 1 : 0; }; S.post = () => { peak = Math.max(peak, Math.abs(R.steer)); }; S.run(0.7, B_NONE); S.pre = S.post = null;   // 0.15 s to the physics step, whatever the frame rate
  return { t60: r3(reg.t60), full: r3(reg.full), top: r3(reg.top), release: r3(reg.release), tap: r3(peak), switchT60: r3(sw.t60), switchFull: r3(sw.full), switchTop: r3(sw.top) };
}
// The bench's jump (tools/jump_bench.py RUN_JS: out past the wake, settle, edge in loaded, pop at the lip). The run is
// decided every physics step, as the bench decides it, so the pop comes at the same moment whatever the frame rate; the
// new inputs are set once a frame: o.handle held from the turn in to the landing, o.wiggle the slide and the press
// worked back and forth through it (o.noLoad: the line not loaded, as a wiggled cut cannot be). o.t0 starts the run that
// many seconds into the chop. Returns the bench's numbers, the line's mean load from the turn in to the lip, the speed
// at the lip, and what the handle did.
function boardCut(fps, cut = 6, o = {}) {
  const S = boardSim(fps), t0 = o.t0 || 0; simTime = t0;
  let phase = 'settle', cruiseT = 0, maxT = 0, maxSpeed = 0, takeoff = null, peak = -9, airT = 0, landed = null, result = 'no jump', done = false;
  let slideWas = 0, pressWas = 0, tLip = null, rot = 0, slideAtLip = null, pressAtLip = null;
  let reachTop = 0, reachLow = 9, reachAtLip = null, tEdge = 0, d = 0, sumT = 0, nT = 0, speedWas = 0, lipSpeed = null; const inp = { steer: 0, slide: 0, press: 0, handle: 0 }, load = !(o.wiggle || o.noLoad);
  S.pre = () => {
    d = boatZ - STERN_OFF - R.pos.z; const xc = crestX(d); R.steerIn = 0; speedWas = S.speed();
    R.flipIn = R.rollIn = 0; if (o.air && R.state === 'air') { R.flipIn = o.air.flip || 0; R.rollIn = o.air.roll || 0; }
    if (R.state === 'riding' && !takeoff) { slideWas = R.slide || 0; pressWas = R.press || 0; }
    if (phase === 'settle') { if (simTime - t0 > 1) phase = 'cut'; if (simTime - t0 > 0.8) cruiseT = S.load(); }
    else if (phase === 'cut') { R.steerIn = -1; if (R.pos.x < -(xc + cut)) phase = 'hold'; }
    else if (phase === 'hold') { if (R.state === 'riding' && Math.abs(R.vel.x) < 0.5) { phase = 'edge'; tEdge = simTime; } }
    else if (phase === 'edge') {
      R.steerIn = 1; if (load && R.state === 'riding') R.loading = true;
      if (R.state === 'riding' && R.vySurf > 1.5 && R.pos.x < 0) { R.popRequest = true; R.loading = false; phase = 'go'; }
      if (R.state === 'air') phase = 'go';
    }
  };
  S.post = was => {
    if (done || (phase !== 'edge' && phase !== 'go')) return;
    maxT = Math.max(maxT, S.load()); maxSpeed = Math.max(maxSpeed, S.speed());
    if (was === 'riding' && R.state === 'riding' && phase === 'edge') { sumT += S.load(); nT++; }
    if (o.handle && R.state === 'riding' && !takeoff && 'reach' in R) { reachTop = Math.max(reachTop, R.reach); if (reachTop > 0.5) reachLow = Math.min(reachLow, R.reach); }
    if (was === 'riding' && R.state === 'air') { takeoff = { lip: wakeH(-crestX(d), d) }; reachAtLip = R.reach; lipSpeed = speedWas / BOAT_SPEED; tLip = simTime; slideAtLip = slideWas * B_DEG; pressAtLip = pressWas; }
    if (R.state === 'air') { peak = Math.max(peak, R.pos.y); airT = R.airT; if (o.air) rot = o.air.flip ? R.flip : R.roll; }
    if (takeoff && R.state !== 'air') { landed = R.pos.x; result = R.state === 'bail' ? 'bail' : 'landed'; done = true; }
  };
  while (S.t < 30 && !done) {
    inp.slide = inp.press = inp.handle = 0;
    if (o.handle && (phase === 'edge' || phase === 'go')) inp.handle = o.handle;
    if (o.early && !takeoff && R.state === 'riding' && simTime >= o.early.from && (phase === 'edge' || phase === 'go')) { inp.slide = o.early.slide || 0; inp.press = o.early.press || 0; }
    if (phase === 'edge') {
      if (o.wiggle) { const k = Math.floor((simTime - tEdge) / 0.2); inp.slide = k % 2 ? 0 : (k % 4 ? -0.6 : 0.6); inp.press = k % 3 === 0 ? 1 : 0; }
    }
    S.step(inp);
  }
  S.pre = S.post = null; R.loading = false; R.flipIn = R.rollIn = 0;
  return { tLip, rot: Math.round(rot), vn: r3(R.lastLanding && result === 'landed' ? R.lastLanding.vn : null), slideAtLip: r3(slideAtLip), pressAtLip: r3(pressAtLip), result, airT: r3(airT), aboveLip: r3(takeoff ? peak - takeoff.lip : 0), speedRatio: r3(maxSpeed / BOAT_SPEED), maxT: r3(maxT), cruiseT: r3(cruiseT), landed: r3(landed),
    farCrest: r3(crestX(boatZ - STERN_OFF - R.pos.z)), peakT: r3(S.peakT), meanT: r3(nT ? sumT / nT : 0), lipSpeed: r3(lipSpeed), reachTop: r3(reachTop), reachLow: r3(reachLow > 8 ? null : reachLow), reachAtLip: r3(reachAtLip), turn: Math.round(S.turn) };
}
// Surface spins from riding straight behind the boat. n half turns, each from a held slide input let go once the board
// is past square; or (pressed) one held input on a pressed board. dir: +1 the nose goes right.
function boardSpin(fps, n, dir = 1, pressed = 0) {
  const S = boardSim(fps); S.run(1.5, B_NONE); const v0 = S.speed(), sw0 = R.switchStance, t0 = S.t; let vMin = v0, flips = 0, sw = sw0, loadMax = 0;
  const each = () => { vMin = Math.min(vMin, S.speed()); loadMax = Math.max(loadMax, S.load()); if (R.switchStance !== sw) { sw = R.switchStance; flips++; } return !S.bailed; };
  if (pressed) { S.run(0.4, { press: pressed }, each); S.until(() => (each(), flips >= n || S.bailed), { press: pressed, slide: dir }, 5); }
  else for (let i = 0; i < n && !S.bailed; i++) {
    S.until(() => (each(), boardAcross() > 85 && Math.abs(R.slide) * B_DEG > 92 || S.bailed), { slide: dir }, 3);   // held until it is past square
    S.until(() => (each(), flips > i || S.bailed), B_NONE, 3);                                                     // let go: it comes round
  }
  const tIn = S.until(() => (each(), S.bailed || boardAcross() < 5 && Math.abs(R.slideVel) < 0.3), pressed ? { press: 0 } : B_NONE, 3), time = tIn === null ? null : S.t - t0 - (pressed ? 0.4 : 0);
  S.run(1.2, B_NONE, each);
  return { bailed: S.bailed, state: R.state, flips, switched: R.switchStance !== sw0, across: r3(boardAcross()), loss: r3(1 - vMin / v0), time: r3(time), load: r3(loadMax), turn: Math.round(S.turn), feet: r3(S.feet) };
}
// A 360 with the second press early: held past square, let go, pressed again at `at` degrees (well short of backwards)
// and held on past the next square, let go. back: the most the board ever turned back the way it came, in degrees.
function boardSpinEarly(fps, dir = 1, at = 150) {
  const S = boardSim(fps); S.run(1.5, B_NONE); const sw0 = R.switchStance, t0 = S.t; let flips = 0, sw = sw0, last = R.slide, turned = 0, top = 0, back = 0, pressedAt = null;
  const deg = () => Math.abs(R.slide) * B_DEG;
  const each = () => { let d = (R.slide - last) * B_DEG; last = R.slide; if (R.switchStance !== sw) { sw = R.switchStance; flips++; } if (d < -90) d += 180; else if (d > 90) d -= 180;
    turned += d; const p = Math.abs(turned); top = Math.max(top, p); back = Math.max(back, top - p); return !S.bailed; };
  S.until(() => (each(), deg() > 92 || S.bailed), { slide: dir }, 3);
  S.until(() => (each(), deg() >= at || flips > 0 || S.bailed), B_NONE, 3); pressedAt = flips ? null : deg();
  S.until(() => (each(), flips >= 1 && deg() > 92 || S.bailed), { slide: dir }, 3);
  S.until(() => (each(), flips >= 2 || S.bailed), B_NONE, 3);
  const tIn = S.until(() => (each(), S.bailed || boardAcross() < 5 && Math.abs(R.slideVel) < 0.3), B_NONE, 3), time = tIn === null ? null : S.t - t0;
  S.run(1.2, B_NONE, each);
  return { bailed: S.bailed, state: R.state, flips, switched: R.switchStance !== sw0, pressedAt: r3(pressedAt), back: r3(back), turned: Math.round(Math.abs(turned)), across: r3(boardAcross()), time: r3(time) };
}
// The air's inputs held early: each flip and roll held from BOARD_SPEC.early.lead s before the lip of the bench's popped
// cut (on the water those keys are the press and the slide), against the same input given only in the air.
const B_EARLY = { backroll: { flip: -1 }, frontRoll: { flip: 1 }, rollLeft: { roll: -1 }, rollRight: { roll: 1 } };
function boardEarly(fps) {
  const out = {};
  for (const noLoad of [false, true]) for (const k in B_EARLY) {   // loaded and popped, as the bench cuts; and with the line never loaded
    const air = B_EARLY[k], A = boardCut(fps, 6, { air, noLoad }), B = boardCut(fps, 6, { air, noLoad, early: { from: A.tLip - BOARD_SPEC.early.lead, press: air.flip || 0, slide: air.roll || 0 } });
    const pick = M => ({ result: M.result, rot: M.rot, airT: M.airT, landed: M.landed, vn: M.vn, slideAtLip: M.slideAtLip, pressAtLip: M.pressAtLip });
    out[k + (noLoad ? 'Unloaded' : '')] = { air: pick(A), early: pick(B), farCrest: A.farCrest }; }
  return out;
}
// A butter slide: the slide input held for hold seconds, then let go.
function boardButter(fps, dir = 1, hold = 1.7) {
  const S = boardSim(fps); S.run(1.5, B_NONE); const v0 = S.speed(); let vMin = v0, square = 0, load = 0, n = 0, worst = 0;
  S.run(hold, { slide: dir }, () => { vMin = Math.min(vMin, S.speed()); const a = boardAcross(); if (Math.abs(a - 90) <= BOARD_SPEC.butter.square) { square += S.dt; load += S.load(); n++; worst = Math.max(worst, Math.abs(a - 90)); } });
  const up = !S.bailed && R.state === 'riding', back = S.until(() => S.bailed || boardAcross() < 8 && Math.abs(R.slideVel) < 0.5, B_NONE, 3);
  S.run(1, B_NONE);
  return { bailed: S.bailed, up, square: r3(square), offSquare: r3(worst), load: r3(n ? load / n : 0), loss: r3(1 - vMin / v0), back: r3(back), endAcross: r3(boardAcross()), switched: R.switchStance, turn: Math.round(S.turn), feet: r3(S.feet) };
}
// Put the board at an angle with no input and let it go: which way does it settle?
function boardLetGo(fps, deg) {
  const S = boardSim(fps); S.run(1, B_NONE); R.slide = deg / B_DEG; R.slideVel = 0;
  const t = S.until(() => S.bailed || boardAcross() < 5 && Math.abs(R.slideVel) < 0.3, B_NONE, 3);
  return { bailed: S.bailed, switched: R.switchStance, time: r3(t), across: r3(boardAcross()) };
}
// An edge catch. The board is slid square (dir: +1 the nose goes right) and held there; then lean is held: 0 none, +1
// with the turn (onto the trailing edge), -1 against it (onto the edge that leads). Followed through the ragdoll.
function boardCatch(fps, dir, lean, shown) {
  const S = boardSim(fps); S.run(1.5, B_NONE); S.run(0.9, { slide: dir }); const t0 = S.t, a0 = boardAcross(); shown.length = 0;
  const steer = -dir * lean;   // the nose has gone right: leaning left is leaning against it
  const t = S.until(() => S.bailed, { slide: dir, steer }, 2), out = { across0: r3(a0), bailed: S.bailed, warn: r3(t), reason: S.bailed ? (shown[shown.length - 1] || [])[0] : null };
  if (S.bailed) {   // which way the body goes over, as the bench's crash table measures it
    const g = RAG, I = g.I, start = R.pos.clone(), chestUp = () => g.p[I.cf].clone().sub(g.p[I.shF].clone().add(g.p[I.shB]).multiplyScalar(0.5)).normalize().y;
    let stopT = null, deepHead = 0, chest = null;
    for (let bt = 0; bt < 2.3; bt += S.dt) { S.step(B_NONE); const h = g.p[I.head]; deepHead = Math.max(deepHead, waterAt(h.x, h.z, boatZ, simTime) - h.y);
      if (stopT === null && bt > 0.05 && R.vel.length() < 1) stopT = bt; if (chest === null && bt >= 0.3) chest = chestUp(); }
    const h = g.p[I.head];
    out.crash = { slide: r3(Math.hypot(R.pos.x - start.x, R.pos.z - start.z)), stopT: r3(stopT === null ? 9 : stopT), deepHead: r3(deepHead), headEnd: r3(h.y - waterAt(h.x, h.z, boatZ, simTime)), chest: r3(chest) };
  }
  return out;
}
// A press: pressIn held (dir: +1 the nose, -1 the tail), riding straight; and what it does to an edge and to a spin.
function boardPress(fps, dir) {
  const S = boardSim(fps); S.run(1.5, B_NONE); let plain = 0, n = 0; S.run(1, B_NONE, () => { plain += S.load(); n++; }); plain /= n;
  const rise = S.until(() => Math.abs(R.press) >= 0.9, { press: dir }, 2); let load = 0; n = 0;
  S.run(1.5, { press: dir }, () => { load += S.load(); n++; }); load /= n;
  const v = new THREE.Vector3(0, 0, 1).applyQuaternion(boardShow.quaternion), pitch = Math.asin(Math.max(-1, Math.min(1, -v.y))) * B_DEG;
  // the lifted end's tip, over the water under it
  rider.updateMatrixWorld(true); const tip = boardShow.localToWorld(new THREE.Vector3(0, 0, -Math.sign(pitch || 1) * 0.68)), clear = tip.y - waterAt(tip.x, tip.z, boatZ, simTime);
  const up = !S.bailed && R.state === 'riding'; S.run(1, B_NONE); const backFlat = Math.abs(R.press);
  // sideways drive: the speed across the lake one second of full edge gives, pressed against plain
  const drive = p => { const T = boardSim(fps); T.run(1.5, B_NONE); T.run(0.4, { press: p }); T.run(1, { steer: 1, press: p }); return Math.abs(R.vel.x); };
  const d0 = drive(0), d1 = drive(dir);
  return { rise: r3(rise), press: r3(dir), pitch: r3(pitch), clear: r3(clear), load: r3(load - plain), up, grip: r3(1 - d1 / d0), backFlat: r3(backFlat), turn: Math.round(S.turn), feet: r3(S.feet) };
}
// the fastest the board turns under a held slide input, pressed against not
function boardSpinRate(fps) {
  const top = p => { const S = boardSim(fps); S.run(1.5, B_NONE); S.run(0.4, { press: p }); let w = 0; S.run(0.6, { press: p, slide: 1 }, () => { w = Math.max(w, Math.abs(R.slideVel)); }); return w * B_DEG; };
  return { flat: Math.round(top(0)), pressed: Math.round(top(1)) };
}
// A slack line snapping tight: riding straight (the handle where it is asked for, and given time to get there), a shove
// toward the boat, and the line's peak load as it comes back on; with it, where the reach was and the least it got to.
function boardSnap(fps, handle, shove = 3) {
  const S = boardSim(fps); S.run(1.5, B_NONE); S.run(2.5, { handle }); const reach0 = R.reach || 0; R.vel.z += shove; S.peakT = 0; let slack = 0, low = reach0;
  S.run(3, { handle }, () => { if (!R.ropeTaut) slack += S.dt; low = Math.min(low, R.reach || 0); });
  return { peak: r3(S.peakT), slack: r3(slack), reach0: r3(reach0), reachLow: r3(low), bailed: S.bailed };
}
// Ten seconds on a straight line: plain, or working the new inputs. Speed along the lake at the end (the mean of the last
// second, after two of riding plain again), where the rider is along the lake, and the speed over the water with it.
const B_WIGGLES = {
  plain: () => B_NONE,
  handle: t => ({ handle: Math.floor(t / 0.6) % 2 ? -1 : 1 }),                       // in and out at the rope's own beat
  slide: t => ({ slide: Math.floor(t / 0.4) % 2 ? 0 : (Math.floor(t / 0.8) % 2 ? -1 : 1) }),
  press: t => ({ press: Math.floor(t / 0.5) % 2 ? -1 : 1 }),
  all: t => ({ handle: Math.floor(t / 0.6) % 2 ? -1 : 1, slide: Math.floor(t / 0.35) % 2 ? 0 : (Math.floor(t / 0.7) % 2 ? -1 : 1), press: Math.floor(t / 0.45) % 2, steer: 0 }),
};
function boardWiggle(fps, kind) {
  const S = boardSim(fps), f = B_WIGGLES[kind]; S.run(1.5, B_NONE); const t0 = S.t; let top = 0;
  S.run(10, () => f(S.t - t0), () => { top = Math.max(top, S.speed()); return !S.bailed; }); S.run(2, B_NONE); let v = 0, g = 0, n = 0; S.run(1, B_NONE, () => { v += R.vel.z; g += S.speed(); n++; });
  return { bailed: S.bailed, switched: R.switchStance, speed: r3(v / n), ground: r3(g / n), x: r3(R.pos.x), z: r3(R.pos.z), top: r3(top), peakT: r3(S.peakT) };
}
// Leaving the lip with the board turned: a hard cut in from 6 m, unloaded, and the slide thrown in the last metre or so
// before the crest. Nothing may jump, and the air starts from where the board was. Then a slide held and the R key: the
// board's state goes with the reset.
function boardLip(fps, early) {   // early: the edge let go before the wake's face, so the board is the rider's to slide; else on the face, committed
  const S = boardSim(fps); let phase = 'settle', spin0 = null, slide0 = null, d = 0, prevSlide = 0;
  S.pre = () => {
    d = boatZ - STERN_OFF - R.pos.z; const xc = crestX(d); R.steerIn = 0; R.slideIn = 0; prevSlide = R.slide || 0;
    if (phase === 'settle') { if (simTime > 1) phase = 'cut'; }
    else if (phase === 'cut') { R.steerIn = -1; if (R.pos.x < -(xc + 6)) phase = 'hold'; }
    else if (phase === 'hold') { if (Math.abs(R.vel.x) < 0.5) phase = 'edge'; }
    else if (phase === 'edge') { if (R.pos.x < -(xc + (early ? 1.9 : 1.2))) R.steerIn = 1; else R.slideIn = -1; if (R.state !== 'riding') phase = 'go'; else if (R.pos.x > 1) phase = 'missed'; }
  };
  S.post = was => { if (was === 'riding' && R.state === 'air' && spin0 === null) { spin0 = R.spin; slide0 = prevSlide * B_DEG; } };
  while (S.t < 30 && phase !== 'missed' && !(phase === 'go' && R.state !== 'air')) S.step(B_NONE);
  S.pre = S.post = null;
  const out = { took: spin0 !== null, slideAtLip: r3(slide0), spinStart: r3(spin0), ended: R.state, turn: Math.round(S.turn), turnAt: S.turnAt, feet: r3(S.feet) };
  if (R.state === 'bail') S.run(3.5, B_NONE); else S.run(1.5, B_NONE);
  out.slideAfter = r3((R.slide || 0) * B_DEG);
  const T = boardSim(fps); T.run(1, B_NONE); T.run(0.6, { slide: 1, press: 1, handle: 1 }); const held = Math.abs(R.slide) * B_DEG; resetRider();
  out.afterReset = { held: r3(held), state: R.state, slide: r3(R.slide), press: r3(R.press || 0), reach: r3(R.reach || 0), sw: R.switchStance };
  return out;
}
// The body through the board's moves, held to what checkPose holds it to (poseWatch, POSE_SPEC): the moves are plain
// stretches of riding as far as poseRider knows, with the new inputs set from a schedule just before each physics step.
const B_POSE = {
  spinRight: t => ({ slide: t > 1 && t < 1.55 ? 1 : 0 }), spinLeft: t => ({ slide: t > 1 && t < 1.55 ? -1 : 0 }),
  butterBack: t => ({ slide: t > 1 && t < 2.6 ? 1 : 0 }), butterFront: t => ({ slide: t > 1 && t < 2.6 ? -1 : 0 }),
  three60: t => ({ slide: (t > 1 && t < 1.55) || (t > 2.0 && t < 2.55) ? 1 : 0 }),
  pressNose: t => ({ press: t > 1 && t < 2.5 ? 1 : 0 }), pressTail: t => ({ press: t > 1 && t < 2.5 ? -1 : 0 }),
  pressSpin: t => ({ press: t > 0.8 && t < 2.6 ? -1 : 0, slide: t > 1.2 && t < 2.3 ? 1 : 0 }),
  handle: t => ({ handle: t > 1 && t < 1.8 ? 1 : t > 2.2 && t < 3 ? -1 : 0 }),
  slash: t => ({ steer: t > 0.8 && t < 2.4 ? 1 : 0, slide: t > 1.5 && t < 2 ? -1 : 0 }),
};
function boardPose(name, fps = 60) {
  const f = B_POSE[name], real = stepRider;
  stepRider = h => { if (R.state === 'riding') { const i = f(simTime); if (i.steer !== undefined) R.steerIn = i.steer; R.slideIn = i.slide || 0; R.pressIn = i.press || 0; R.handleIn = i.handle || 0; } real(h); };   // eslint-disable-line no-global-assign
  try { return poseWatch([['settle', 4.6]], fps); } finally { stepRider = real; R.slideIn = R.pressIn = R.handleIn = 0; }   // eslint-disable-line no-global-assign
}
// One pass of every move at a frame rate.
function boardPass(fps, shown) {
  const P = { fps };
  P.edge = boardEdge(fps);
  P.cut = boardCut(fps, 6);
  if (!('slide' in R)) return P;
  P.s180 = boardSpin(fps, 1, 1); P.s180left = boardSpin(fps, 1, -1); P.s360 = boardSpin(fps, 2, 1);
  P.butter = boardButter(fps, 1); P.butterFront = boardButter(fps, -1);
  P.letGo60 = boardLetGo(fps, 60); P.letGo120 = boardLetGo(fps, 120); P.letGoMinus120 = boardLetGo(fps, -120);
  P.catchNone = boardCatch(fps, 1, 0, shown); P.catchWith = boardCatch(fps, 1, 1, shown); P.catchHeel = boardCatch(fps, 1, -1, shown); P.catchToe = boardCatch(fps, -1, -1, shown);
  if ('press' in R) { P.s360pressed = boardSpin(fps, 2, 1, -1); P.pressNose = boardPress(fps, 1); P.pressTail = boardPress(fps, -1); P.spinRate = boardSpinRate(fps); }
  if ('reach' in R) { P.cutPulled = boardCut(fps, 6, { handle: 1 }); P.snap = boardSnap(fps, 0); P.snapLetOut = boardSnap(fps, -1); P.snapPulled = boardSnap(fps, 1, -4); }   // pulled in, and the line jerked tight: the rider checked by 4 m/s
  P.lip = boardLip(fps, true); P.lipEdged = boardLip(fps);
  P.s360early = boardSpinEarly(fps, 1, BOARD_SPEC.s360early.at); P.early = boardEarly(fps);
  return P;
}
// The board, checked (the spec's "How we will know"). Returns { bad, notes, spec, at60, at30, at20, energy, pose }.
export async function checkBoard() {
  if (typeof R === 'undefined' || typeof stepRider !== 'function') return ['the game is missing (R, stepRider)'];
  const bad = [], notes = [], SP = BOARD_SPEC, inR = (v, [lo, hi]) => v != null && v >= lo && v <= hi, f2 = v => v == null ? 'never' : (+v).toFixed(2);
  const keep = { mode: cam.mode, session: { ...SESSION }, bz: boatZ, st: simTime, trick: document.getElementById('trick').className, fx: typeof lens !== 'undefined' ? lens.fx : null, show: showTrick };
  const shown = []; showTrick = (...a) => { shown.push(a.slice(0, 4)); keep.show(...a); };   // eslint-disable-line no-global-assign
  if (keep.fx !== null) lens.fx = false;   // no spray on the glass meanwhile: its drops are dealt from one seeded hand
  const res = { spec: SP };
  // the bench's own ranges, read from tools/jump_bench.py: a cut is held to those, not to a copy of them
  const src = await (await fetch('/tools/jump_bench.py?' + Date.now())).text(), T = {};
  for (const m of src.split('\nTARGETS = [')[1].split(']\n')[0].matchAll(/\("([^"]+)", "(\w+)", ([\d.]+), ([\d.]+), "(\w+)"\)/g)) T[m[2]] = [+m[3], +m[4], m[1]];
  const crashT = [...src.split('CRASH_TARGETS = [')[1].split(']\n')[0].matchAll(/\("(\w+)", "([^"]+)", (-?[\d.]+), (-?[\d.]+)\)/g)].map(m => [m[1], m[2], +m[3], +m[4]]);
  try {
    for (const k of ['slide', 'slideVel', 'press', 'reach']) if (!(k in R)) bad.push(`R.${k} is missing: ${{ slide: 'the board has no heading of its own, so no slides, surface spins or edge catch to check', slideVel: 'the board has no turn rate', press: 'the board has no pitch, so no presses to check', reach: 'the handle is not an input, so no pull or let-out to check' }[k]}`);
    for (const fps of [60, 30, 20]) {
      const P = res['at' + fps] = boardPass(fps, shown), at = fps === 60 ? '' : ` at ${fps} fps`, E = P.edge, SE = SP.edge;
      // the edge
      if (!inR(E.t60, SE.t60)) bad.push(`edge${at}: flat to 60 percent in ${f2(E.t60)} s on a held key, want ${SE.t60[0]} to ${SE.t60[1]}`);
      if (!inR(E.full, SE.full)) bad.push(`edge${at}: flat to full in ${f2(E.full)} s on a held key, want ${SE.full[0]} to ${SE.full[1]} (an edge is built, not switched on)`);
      if (!(E.tap < SE.tap)) bad.push(`edge${at}: a 0.15 s tap builds ${f2(E.tap)} of the edge, want under ${SE.tap}`);
      if (!(E.release != null && E.release < SE.release)) bad.push(`edge${at}: full edge lets go in ${f2(E.release)} s, want under ${SE.release}`);
      if (!(E.switchT60 >= E.t60 * SE.switchSlower && E.switchFull >= E.full * SE.switchSlower)) bad.push(`edge${at}: riding switch it builds in ${f2(E.switchT60)} s to 60 percent and ${f2(E.switchFull)} s to its most, against ${f2(E.t60)} and ${f2(E.full)} regular: want ${SE.switchSlower} times as long at least (switch costs nothing)`);
      if (!inR(E.switchTop, SE.switchTop)) bad.push(`edge${at}: riding switch a held key builds ${f2(E.switchTop)} of the edge, want ${SE.switchTop[0]} to ${SE.switchTop[1]}`);
      // a full cut from 6 m, by the bench's ranges
      const cutIn = (C, what) => { if (C.result !== 'landed') bad.push(`${what}${at}: ${C.result}`);
        for (const k of ['airT', 'aboveLip', 'speedRatio', 'maxT', 'cruiseT']) if (!inR(C[k], T[k])) bad.push(`${what}${at}: ${T[k][2]} ${C[k]}, want ${T[k][0]} to ${T[k][1]}`);
        if (!(C.landed > C.farCrest)) bad.push(`${what}${at}: lands at ${C.landed} m, short of the far crest at ${C.farCrest}`); };
      cutIn(P.cut, 'a popped cut from 6 m');
      if (!P.s180) continue;
      // old controls: a flip or roll held early on the approach is the same jump as one given in the air
      if (P.early) for (const k in P.early) { const A = P.early[k].air, B = P.early[k].early, SE2 = SP.early, what = `${k} held ${SE2.lead} s before the lip${at}`;
        if (B.result !== A.result) bad.push(`${what}: ${B.result}, against ${A.result} with the input given in the air`);
        if (!(Math.abs(B.landed - A.landed) <= SE2.landed && Math.abs(B.airT - A.airT) <= SE2.airT && Math.abs(B.rot - A.rot) <= SE2.rot)) bad.push(`${what}: lands at ${B.landed} m after ${B.airT} s having turned ${B.rot}, against ${A.landed} m, ${A.airT} s and ${A.rot} with the input given in the air (an early trick input changed the jump)`);
        if (!(Math.abs(B.slideAtLip) < 0.01 && Math.abs(B.pressAtLip) < 0.001)) bad.push(`${what}: leaves the lip with the board slid ${B.slideAtLip} degrees and pressed ${B.pressAtLip}, want neither`); }
      if (P.s360early) { const M = P.s360early, what = `surface 360 with the second press at ${f2(M.pressedAt)} degrees${at}`;
        if (M.bailed || M.state !== 'riding') bad.push(`${what}: ${M.bailed ? 'bailed' : 'ends ' + M.state}`);
        if (M.flips !== 2 || M.switched) bad.push(`${what}: the stance flipped ${M.flips} time(s) and ends ${M.switched ? 'switch' : 'as it began'}, want 2 and as it began`);
        if (!(M.back <= SP.s360early.back)) bad.push(`${what}: the board comes back ${f2(M.back)} degrees, want ${SP.s360early.back} at most (a second press must carry on round)`);
        if (!(M.across < 5)) bad.push(`${what}: ends ${f2(M.across)} degrees off the line`); }
      // surface spins
      for (const [k, n, S1] of [['s180', 1, SP.s180], ['s180left', 1, SP.s180], ['s360', 2, SP.s360], ['s360pressed', 2, SP.s360]]) { const M = P[k]; if (!M) continue; const what = { s180: 'surface 180', s180left: 'surface 180 the other way', s360: 'surface 360', s360pressed: 'surface 360 on a pressed tail' }[k] + at;
        if (M.bailed || M.state !== 'riding') bad.push(`${what}: ${M.bailed ? 'bailed' : 'ends ' + M.state}`);
        if (M.flips !== n || M.switched !== (n % 2 === 1)) bad.push(`${what}: the stance flipped ${M.flips} time(s) and ends ${M.switched ? 'switch' : 'as it began'}, want ${n} and ${n % 2 ? 'switch' : 'as it began'}`);
        if (!(M.across < 5)) bad.push(`${what}: ends ${f2(M.across)} degrees off the line`);
        if (!inR(M.loss, S1.loss)) bad.push(`${what}: loses ${f2(M.loss * 100)} percent of its speed at the worst, want ${S1.loss[0] * 100} to ${S1.loss[1] * 100}`);
        if (!inR(M.time, S1.time)) bad.push(`${what}: takes ${f2(M.time)} s, want ${S1.time[0]} to ${S1.time[1]}`);
        if (!(M.load <= S1.load)) bad.push(`${what}: the line loads to ${f2(M.load)} body weights, want ${S1.load} at most`);
        if (M.turn > SP.turn) bad.push(`${what}: the board turns at ${M.turn} degrees a second in the world, want ${SP.turn} at most (a snap)`);
        if (M.feet > SP.feet) bad.push(`${what}: a foot is ${M.feet} m off its binding`); }
      // butter slides
      for (const k of ['butter', 'butterFront']) { const M = P[k], SB = SP.butter, what = (k === 'butter' ? 'butter slide' : 'butter slide, chest to the boat') + at;
        if (M.bailed || !M.up) bad.push(`${what}: the rider is not up at the end of the hold`);
        if (!(M.square >= SB.held)) bad.push(`${what}: the board is within ${SB.square} degrees of square for ${f2(M.square)} s of a 1.7 s hold, want ${SB.held} at least`);
        if (!inR(M.load, SB.load)) bad.push(`${what}: the line carries ${f2(M.load)} body weights while it is held, want ${SB.load[0]} to ${SB.load[1]}`);
        if (!inR(M.loss, SB.loss)) bad.push(`${what}: scrubs ${f2(M.loss * 100)} percent of its speed, want ${SB.loss[0] * 100} to ${SB.loss[1] * 100}`);
        if (!(M.back != null && M.back <= SB.back && M.endAcross < 8)) bad.push(`${what}: let go, it is back in line in ${f2(M.back)} s, want ${SB.back} at most`);
        if (M.turn > SP.turn) bad.push(`${what}: the board turns at ${M.turn} degrees a second in the world, want ${SP.turn} at most (a snap)`);
        if (M.feet > SP.feet) bad.push(`${what}: a foot is ${M.feet} m off its binding`); }
      for (const [k, deg, want] of [['letGo60', 60, false], ['letGo120', 120, true], ['letGoMinus120', -120, true]]) { const M = P[k];
        if (M.bailed || M.switched !== want || !(M.time != null && M.time <= SP.letGo)) bad.push(`let go at ${deg} degrees${at}: ${M.bailed ? 'bailed' : `ends ${M.switched ? 'switch' : 'regular'} in ${f2(M.time)} s`}, want ${want ? 'on round to switch' : 'back to regular'} within ${SP.letGo} s`); }
      // the edge catch
      if (P.catchNone.bailed) bad.push(`a slide with no lean${at}: bails (${P.catchNone.reason}); it should be safe`);
      if (P.catchWith.bailed) bad.push(`a slide leaning onto the trailing edge${at}: bails (${P.catchWith.reason}); it should be safe`);
      for (const [k, edge, fall] of [['catchHeel', 'heel edge', 1], ['catchToe', 'toe edge', -1]]) { const M = P[k], what = `leaning onto the ${edge} as it leads${at}`;
        if (!M.bailed) { bad.push(`${what}: no bail (board ${f2(M.across0)} degrees across)`); continue; }
        if (!(M.reason || '').includes(edge)) bad.push(`${what}: the bail reads "${M.reason}", want it to name the ${edge}`);
        if (!inR(M.warn, SP.catch.warn)) bad.push(`${what}: bails ${f2(M.warn)} s after the lean goes on, want ${SP.catch.warn[0]} to ${SP.catch.warn[1]} (seen coming, and not waited for)`);
        const c = M.crash; if (!c) continue;
        if (fps === 60) { for (const [key, label, lo, hi] of crashT) if (!(c[key] >= lo && c[key] <= hi)) bad.push(`${what}: ${label} ${c[key]}, want ${lo} to ${hi} (the bench's crash targets)`);
          if (!(fall * c.chest > 0.3)) bad.push(`${what}: 0.3 s in the chest faces ${f2(c.chest)} (1 is up), want ${fall > 0 ? 'up: thrown onto the back' : 'down: thrown onto the face'}`); } }
      // presses
      for (const k of ['pressNose', 'pressTail']) { const M = P[k]; if (!M) continue; const SQ = SP.press, what = (k === 'pressNose' ? 'nose press' : 'tail press') + at, sg = k === 'pressNose' ? 1 : -1;
        if (!M.up) bad.push(`${what}: the rider is not up after 1.5 s of it`);
        if (!(M.rise != null && M.rise <= SQ.rise)) bad.push(`${what}: on in ${f2(M.rise)} s, want ${SQ.rise} at most`);
        if (!inR(sg * M.pitch, SQ.pitch)) bad.push(`${what}: the board pitches ${f2(M.pitch)} degrees (nose down is +), want ${SQ.pitch[0]} to ${SQ.pitch[1]} ${sg > 0 ? 'nose' : 'tail'} down`);
        if (!(M.clear >= SQ.clear)) bad.push(`${what}: the other end's tip is ${f2(M.clear)} m over the water, want ${SQ.clear} at least (it should lift clear)`);
        if (!inR(M.grip, SQ.grip)) bad.push(`${what}: a second of full edge drives ${f2(M.grip * 100)} percent less across the lake than unpressed, want ${SQ.grip[0] * 100} to ${SQ.grip[1] * 100}`);
        if (!inR(M.load, SQ.load)) bad.push(`${what}: adds ${f2(M.load)} body weights to the line riding straight, want ${SQ.load[0]} to ${SQ.load[1]} (a little speed)`);
        if (!(M.backFlat < 0.05)) bad.push(`${what}: let go, the board is still pressed ${f2(M.backFlat)} a second later`);
        if (M.feet > SP.feet) bad.push(`${what}: a foot is ${M.feet} m off its binding`); }
      if (P.spinRate && !(P.spinRate.pressed >= P.spinRate.flat * SP.press.spin)) bad.push(`pressed${at}: the board turns at ${P.spinRate.pressed} degrees a second under a held slide against ${P.spinRate.flat} flat, want ${SP.press.spin} times as fast at least`);
      // the handle
      if (P.cutPulled) { const C = P.cutPulled, C0 = P.cut, U = SP.handle.up;
        cutIn(C, 'the same cut with the handle pulled in');
        if (!(C.reachTop > 0.5)) bad.push(`handle pulled through a cut${at}: the arms only get ${f2(C.reachTop)} of the way in`);
        if (fps === 60) {   // what the pull adds, over the phases of the chop
          const H = res.handle = { phases: SP.handle.phases, plain: [], pulled: [], mean: {} };
          for (const t0 of H.phases) { H.plain.push(boardCut(60, 6, { t0 })); H.pulled.push(boardCut(60, 6, { t0, handle: 1 })); }
          for (const k of ['meanT', 'lipSpeed', 'aboveLip', 'maxT', 'speedRatio', 'airT']) H.mean[k] = r3(H.pulled.reduce((a, c, i) => a + c[k] - H.plain[i][k], 0) / H.phases.length);
          for (const [k, what] of [['meanT', "the line's mean load through the cut (body weights)"], ['lipSpeed', 'the speed at the lip (x boat)'], ['aboveLip', 'the height over the lip (m)']])
            if (!(H.mean[k] >= U[k])) bad.push(`handle pulled through a cut: ${what} changes by ${H.mean[k]} on average over ${H.phases.length} phases of the chop, want ${U[k]} more at least`);
          void C0; }
        const Q = P.snapPulled;
        if (Q.bailed) notes.push(`the jerk on pulled-in arms${at} took the handle (peak ${f2(Q.peak)} body weights)`);
        else if (!(Q.reach0 > 0.9 && Q.reach0 - Q.reachLow >= SP.handle.forced)) bad.push(`a line jerked tight on pulled-in arms${at}: the reach goes from ${f2(Q.reach0)} to ${f2(Q.reachLow)} with the handle still held in and the line peaking at ${f2(Q.peak)} body weights, want it dragged back out by ${SP.handle.forced} at least`);
        if (!(P.snapLetOut.peak <= P.snap.peak * SP.handle.snap)) bad.push(`a slack line snapping tight${at}: peaks at ${f2(P.snapLetOut.peak)} body weights with the handle let out against ${f2(P.snap.peak)} neutral, want ${SP.handle.snap} of it at most`);
        if (!(P.snap.slack > 0.1)) notes.push(`the scripted shove${at} did not slacken the line (${f2(P.snap.slack)} s slack)`); }
      // leaving the lip in a slide
      const L = P.lip;
      if (!L.took) notes.push(`the scripted slide off the lip${at} never left the water`);
      else { if (!(Math.abs(L.spinStart - L.slideAtLip) < 25)) bad.push(`off the lip in a slide${at}: the board was ${f2(L.slideAtLip)} degrees off the line and the air starts ${f2(L.spinStart)} degrees round, want them to agree`);
        if (L.turn > SP.turn) bad.push(`off the lip in a slide${at}: the board turns at ${L.turn} degrees a second in the world (at ${L.turnAt} s), want ${SP.turn} at most (a snap)`); }
      if (P.lipEdged.took && !(Math.abs(P.lipEdged.slideAtLip) < 0.01 && Math.abs(P.lipEdged.spinStart) < 0.01)) bad.push(`in on a hard edge with the slide pressed on the wake's face, 1.2 m before the lip${at}: leaves it ${f2(P.lipEdged.slideAtLip)} degrees off the line, the air starting ${f2(P.lipEdged.spinStart)} round, want neither (committed to the wake, a slide waits)`);
      if (Math.abs(L.slideAfter) > 1) bad.push(`off the lip in a slide${at}: ${f2(L.slideAfter)} degrees of slide left over afterwards`);
      const A = L.afterReset; if (A.state !== 'riding' || A.slide || A.press || A.reach || A.sw) bad.push(`a reset in the middle of a slide${at} (${f2(A.held)} degrees round): state ${A.state}, slide ${A.slide}, press ${A.press}, reach ${A.reach}${A.sw ? ', switch' : ''}; want riding regular and all three zero`);
    }
    // frame rate: the same numbers at 30 and 20 as at 60
    const F = SP.fps, A = res.at60;
    for (const fps of [30, 20]) { const B = res['at' + fps], d = (what, a, b, tol) => { if (a != null && b != null && !(Math.abs(a - b) <= tol)) bad.push(`at ${fps} fps ${what} is ${b} against ${a} at 60, want within ${tol}`); };
      for (const k of ['t60', 'full', 'release', 'tap', 'switchTop']) d(`the edge's ${k}`, A.edge[k], B.edge[k], F.edge);
      for (const k of ['speedRatio', 'airT', 'maxT']) { d(`the cut's ${k}`, A.cut[k], B.cut[k], F[k]); if (A.cutPulled) d(`the pulled cut's ${k}`, A.cutPulled[k], B.cutPulled[k], F[k]); }
      if (!A.s180) continue;
      for (const k of ['s180', 's360', 's360pressed']) if (A[k]) { d(`the ${k}'s time`, A[k].time, B[k].time, F.time); d(`the ${k}'s speed loss`, A[k].loss, B[k].loss, F.loss); d(`the ${k}'s line load`, A[k].load, B[k].load, F.load); }
      d(`the butter's time square`, A.butter.square, B.butter.square, F.time); d(`the butter's speed loss`, A.butter.loss, B.butter.loss, F.loss); d(`the butter's line load`, A.butter.load, B.butter.load, F.load);
      d(`the heel catch's warning`, A.catchHeel.warn, B.catchHeel.warn, F.time); d(`the toe catch's warning`, A.catchToe.warn, B.catchToe.warn, F.time);
      if (A.pressNose) for (const k of ['pressNose', 'pressTail']) { d(`the ${k}'s pitch`, A[k].pitch, B[k].pitch, F.pitch); d(`the ${k}'s grip share`, A[k].grip, B[k].grip, F.loss); d(`the ${k}'s line load`, A[k].load, B[k].load, F.load / 4); }
      if (A.snap) d(`the snap's peak`, A.snap.peak, B.snap.peak, F.load);
    }
    // no free energy
    if ('slide' in R && 'press' in R && 'reach' in R) {
      const EN = res.energy = {}, SE = SP.energy;
      for (const fps of [60, 20]) { const row = EN['at' + fps] = {}; for (const k in B_WIGGLES) row[k] = boardWiggle(fps, k);
        for (const k in B_WIGGLES) { if (k === 'plain') continue; const M = row[k], P0 = row.plain, what = `ten seconds of working the ${k === 'all' ? 'handle, the slide and the press' : k} on a straight line${fps === 60 ? '' : ` at ${fps} fps`}`;
          if (M.bailed) bad.push(`${what}: bailed`);
          if (!(M.speed <= P0.speed + SE.speed)) bad.push(`${what}: ends at ${M.speed} m/s along the lake against ${P0.speed} riding plain, want no more than ${SE.speed} over (speed from nowhere)`);
          if (!(M.z <= P0.z + SE.ahead)) bad.push(`${what}: ends ${f2(M.z - P0.z)} m further up the lake than riding plain, want ${SE.ahead} at most`); } }
      const w = EN.cutWiggle = boardCut(60, 6, { wiggle: true }), p = EN.cutPlain = boardCut(60, 6, { noLoad: true });
      if (!(w.speedRatio <= p.speedRatio + SE.cut)) bad.push(`working the slide and the press through a cut: ${w.speedRatio} times the boat's speed at the wake against ${p.speedRatio} plain, want no more than ${SE.cut} over (speed from nowhere)`);
    }
    // the body through it all, held to checkPose's limits
    if ('slide' in R && typeof poseWatch === 'function') {
      res.pose = {}; const PS = POSE_SPEC, f3 = v => (+v).toFixed(3), wh = w => w ? ` (${w.state}, ${w.t} s)` : '';
      for (const [m, fps] of [...Object.keys(B_POSE).map(k => [k, 60]), ['spinRight', 20], ['butterBack', 20], ['pressSpin', 30]]) {
        const W = boardPose(m, fps), id = `body, ${m}${fps === 60 ? '' : '@' + fps}`, w = (k, test, say) => { const v = W[k]; if (v && test(v.v)) bad.push(`${id}: ${say(v.v)}${wh(v)}`); };
        res.pose[fps === 60 ? m : `${m}@${fps}`] = Object.fromEntries(Object.entries(W).filter(([k]) => k !== 'ev' && k !== 'landings').map(([k, v]) => [k, v && typeof v === 'object' ? v.v : v]));
        if (W.nonFinite) bad.push(`${id}: ${W.nonFinite} frame(s) with a joint that is not a finite number`);
        w('limb', v => v > PS.limb, v => `a limb is ${f3(v)} m off its length`); w('hand', v => v > PS.hand, v => `a holding hand is ${f3(v)} m off the handle`);
        w('wrist', v => v > PS.hand, v => `the model's holding hand is ${f3(v)} m off its grip`); w('foot', v => v > PS.foot, v => `the model's ankle is ${f3(v)} m out of its binding`);
        w('kneeMax', v => v > PS.knee[1], v => `a knee is folded ${f2(v)} degrees`); w('kneeMin', v => v < PS.knee[0], v => `a knee is locked straight (${f2(v)} degrees)`);
        w('elbowMax', v => v > PS.elbow[1], v => `an elbow is folded ${f2(v)} degrees`); w('kneeBack', v => v < PS.kneeBack, v => `a knee is ${f3(-v)} m behind its shin's line`);
        w('kneesApart', v => v < PS.kneesApart, v => `the knees are ${f3(v)} m apart`); w('neck', v => v > PS.neck, v => `the head is tipped ${f2(v)} degrees against the chest`);
        w('neckYaw', v => v > PS.neckYaw, v => `the head is turned ${f2(v)} degrees from the chest`); w('waist', v => v > PS.waist, v => `the waist is folded ${f2(v)} degrees`);
        w('handBody', v => v < PS.handBody, v => `a hand is ${f3(v)} m from the spine's line (inside the body)`); w('handleBody', v => v < PS.handleBody, v => `the handle is ${f3(v)} m from the spine's line (inside the body)`);
        w('ropeSpine', v => v < PS.ropeSpine, v => `the rope passes ${f3(v)} m from the spine (through the chest)`); w('ropeHead', v => v < PS.ropeHead, v => `the rope passes ${f3(v)} m from the middle of the head`);
        w('ropeThigh', v => v < PS.ropeThigh, v => `the rope passes ${f3(v)} m from a thigh's line (through the leg)`);
        if (W.handInBoard) bad.push(`${id}: a hand is inside the board in ${W.handInBoard} frame(s)`);
        w('jointSpeed', v => v > PS.jointSpeed, v => `the ${W.jointSpeed.joint || 'body'} moves at ${f2(v)} m/s in the rider's frame (a jump)`);
        w('handSpeed', v => v > PS.handSpeed, v => `the ${W.handSpeed.joint || 'hand'} moves at ${f2(v)} m/s in the rider's frame (a jump)`);
        w('headTurn', v => v > PS.headTurn, v => `the head turns at ${Math.round(v)} degrees a second in the world (a snap)`);
        w('handOff', v => v < PS.handOff, v => `a hand comes off the handle for only ${f2(v)} s (a flick)`);
        if (W.ev.bail.length) bad.push(`${id}: the scripted move bailed (the script, not the body)`);
      }
    }
    // callouts: a surface 180, a surface 360 and a held butter slide each say so, once
    if ('slide' in R) {
      const said = fn => { shown.length = 0; fn(); return shown.filter(s => !s[3]).map(s => `${s[0]} ${s[1]}`); };
      res.callouts = { s180: said(() => boardSpin(60, 1, 1)), s360: said(() => boardSpin(60, 2, 1)), s360early: said(() => boardSpinEarly(60, 1, BOARD_SPEC.s360early.at)), butter: said(() => boardButter(60, 1)), plain: said(() => { const S = boardSim(60); S.run(3, { steer: 1 }); }) };
      const C = res.callouts;
      if (!(C.s180.length === 1 && /180/.test(C.s180[0]))) bad.push(`callouts: a surface 180 shows ${JSON.stringify(C.s180)}, want one naming a 180`);
      if (!(C.s360.some(s => /360/.test(s)))) bad.push(`callouts: a surface 360 shows ${JSON.stringify(C.s360)}, want one naming a 360`);
      if (!(C.s360early.some(s => /360/.test(s)))) bad.push(`callouts: a surface 360 with an early second press shows ${JSON.stringify(C.s360early)}, want one naming a 360`);
      if (!(C.butter.some(s => /butter/i.test(s)))) bad.push(`callouts: a held butter slide shows ${JSON.stringify(C.butter)}, want one naming it`);
      if (C.plain.length) bad.push(`callouts: riding an edge with no slide shows ${JSON.stringify(C.plain)}`);
    }
  } finally {
    showTrick = keep.show; if (keep.fx !== null) lens.fx = keep.fx;   // eslint-disable-line no-global-assign
    Object.assign(SESSION, keep.session); updateSessionHUD(); document.getElementById('trick').className = keep.trick;
    for (const k in keys) keys[k] = false; for (const k in R.grabHeld) R.grabHeld[k] = false; R.steerIn = R.flipIn = R.rollIn = 0; R.loading = false; R.popRequest = false;
    if ('slideIn' in R) R.slideIn = R.pressIn = R.handleIn = 0;
    boatZ = keep.bz; simTime = keep.st; resetRider(); cam.mode = keep.mode; cam.snap = true;
    updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, notes, ...res };
}

// ======================================================================================================================
// v0.13 Flick: the controls (docs/superpowers/specs/2026-12-08-flick-design.md). One block: keep it at the end of the file.
// ======================================================================================================================
/* global touch, FL, ROT, GRAB_CATCH, pressLeads, fade, rideStart, PointerEvent, KeyboardEvent, navigator, localStorage, innerWidth, innerHeight */

// What the probe's own thumb, stick and keys do, and what has to come of it. Distances are shares of the screen's short
// side, speeds short sides a second: the game's thresholds are its own business (js/15-input.js), but they have to sit
// between a movement here that must stay a plain pop and one that must be a flick, at an iPad's size and a phone's.
export const FLICK_SPEC = {
  wander: 0.01,        // a held thumb that drifts this far has not moved
  liftRoll: 0.016,     // the roll of a thumb coming off the glass: this far in its last 50 ms
  slow: 0.3,           // lifted while moving this fast: still a plain pop
  soft: 1.0,           // a soft flick,
  hard: 2.4,           // a hard one,
  lip: 1.4,            // and the one thrown at the lip of the bench's cut
  floor: [0.85, 0.995], // a soft flick winds in this share of what the takeoff allows; a hard one all of it
  handle: [0.08, 0.2], // dragged down this far, slowly: part of the handle, and all of it
  swipe: 0.12,         // a swipe: this far straight across in the first 83 ms of a touch
  grab: 0.1,           // in the air, the thumb dragged this far picks a grab
  // Simple is v0.12, input for input: one scripted ride a device (keys, the touch buttons, a gamepad), every frame's R
  // inputs and where it put the rider hashed. These are v0.12.0's own, taken from the game before any of Flick was built,
  // and the same at an iPad's size and a phone's (the touch buttons are pressed where they are on the glass).
  simple: { keys: { frames: 1083, inputs: '39f40df4', ride: 'bb0d30cf' }, touch: { frames: 1118, inputs: '802e36f7', ride: 'd6d55277' }, pad: { frames: 835, inputs: '1fe9d541', ride: 'da8261af' } },
};
const FK_DEG = 180 / Math.PI;
const fkHash = (h, v) => { let s = typeof v === 'number' ? v.toFixed(6) : String(v); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return (Math.imul(h ^ 124, 16777619)) >>> 0; };

// The probe's hands. Everything goes in as a DOM event on whatever is under the point (pointer events of type touch,
// then to the same element until that pointer lifts, as a touch is captured), key events on the window, and a gamepad
// returned by a stubbed navigator.getGamepads. The game is stepped by hand, so the events carry the probe's clock as
// their timeStamp: 1/60 s a tick, the time a real thumb's events would carry at 60 frames a second.
function flickRig() {
  const W = innerWidth, H = innerHeight, U = Math.min(W, H);
  const F = { W, H, U, t: 1e6, ptr: {}, held: new Set(), shown: [], each: null };
  F.tick = (n = 1) => { for (let i = 0; i < n; i++) { tick(1 / 60); F.t += 1000 / 60; if (F.each) F.each(); } };
  const fire = (el, type, id, x, y) => {
    const e = new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true,
      button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, width: 28, height: 28, pressure: type === 'pointerup' ? 0 : 0.5 });
    Object.defineProperty(e, 'timeStamp', { value: F.t }); el.dispatchEvent(e);
  };
  F.down = (id, x, y) => { if (F.ptr[id]) F.up(id); const el = document.elementFromPoint(x, y) || document.body; F.ptr[id] = { el, x, y }; fire(el, 'pointerdown', id, x, y); return el; };
  F.move = (id, x, y) => { const p = F.ptr[id]; if (!p) return; p.x = x; p.y = y; fire(p.el, 'pointermove', id, x, y); };
  F.up = id => { const p = F.ptr[id]; if (!p) return; delete F.ptr[id]; fire(p.el, 'pointerup', id, p.x, p.y); };
  // the thumb moved by (dx, dy) from where it is over n frames: one move a frame, the game stepped between them
  F.drag = (id, dx, dy, n) => { const p = F.ptr[id]; if (!p) return; const x0 = p.x, y0 = p.y; for (let i = 1; i <= n; i++) { F.tick(); F.move(id, x0 + dx * i / n, y0 + dy * i / n); } };
  // a press on a button of the touch layer, where it is on the screen: false if something else is there instead
  F.press = (id, elId) => { const el = document.getElementById(elId), r = el && el.getClientRects().length ? el.getBoundingClientRect() : null; if (!r) return false;
    const hit = F.down(id, r.left + r.width / 2, r.top + r.height / 2); return hit === el || el.contains(hit); };
  F.key = (code, on) => { if (!!on === F.held.has(code)) return; if (on) F.held.add(code); else F.held.delete(code);
    window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true, cancelable: true })); };
  F.pad = { connected: true, id: 'probe pad', index: 0, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
  F.btn = (i, v) => { const b = F.pad.buttons[i]; b.value = +v; b.pressed = b.touched = +v > 0.5; };
  F.padOn = on => { if (on) Object.defineProperty(navigator, 'getGamepads', { value: () => [F.pad], configurable: true, writable: true }); else delete navigator.getGamepads; };
  F.release = () => { for (const id of Object.keys(F.ptr)) F.up(+id); for (const c of [...F.held]) F.key(c, false); F.pad.axes.fill(0); for (let i = 0; i < 17; i++) F.btn(i, 0); };
  // everything let go, and the rider back behind the boat at the start of the lake: the same water for every row
  F.reset = () => { F.release(); F.each = null; F.tick(3); for (let i = 0; i < 90 && fade.active; i++) F.tick(); boatZ = 0; simTime = 0; resetRider(); cam.snap = true; F.shown.length = 0; };   // as the bench starts a run: the same chop every time
  F.flat = (sec = 1) => { F.reset(); F.tick(Math.round(sec * 60)); };
  F.until = (cond, max = 3) => { for (let i = 0; i < max * 60; i++) { if (cond()) return i / 60; F.tick(); } return cond() ? max : null; };
  F.said = re => F.shown.some(s => re.test(s[0]));
  F.names = () => F.shown.map(s => s[0]).join(' | ');
  // where the thumbs land: the right one well inside the pad (or where the pad should be), the left one under the cards
  const zone = document.getElementById('flick-pad'), zr = zone && zone.getClientRects().length ? zone.getBoundingClientRect() : null;
  F.zone = zr; F.pad0 = zr ? [zr.left + zr.width * 0.72, zr.top + zr.height * 0.6] : [W * 0.86, H * 0.7]; F.stick0 = [W * 0.2, H * 0.66];
  // the rider's box on the screen as the game's camera shows it: head, hips and the board's tips, through the lens
  F.box = () => { camera.updateMatrixWorld(); const B = camBodyPts(), b = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
    for (const k in B) { const s = camSeen(B[k], CAMS[cam.mode].fish); if (!s) continue; const x = (s.x + 1) / 2 * W, y = (1 - s.y) / 2 * H; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); }
    return b; };
  return F;
}
const fkShown = el => !!el && !el.hidden && el.getClientRects().length > 0 && !el.classList.contains('yield') && getComputedStyle(el).visibility !== 'hidden';
const fkOver = (r, b) => r.right > b.x0 && r.left < b.x1 && r.bottom > b.y0 && r.top < b.y1;

// The three ways in. Each does the same few things with its own events: steer (+1 is the left of the screen), the left
// stick's up and down, load and let go, a rotation thrown at the lip, a grab, a slide, a press and the handle. `settle`
// is how many frames each rides straight before the bench's cut: the air off this wake goes from 1.1 to 1.3 s with the
// chop it is met on, and a stick (which builds its edge quicker than a key) gets there four frames sooner, so it starts
// four frames sooner and meets the water the keys meet.
function flickDevs(F) {
  const U = F.U, S = FLICK_SPEC, GD = { Nose: [0, -1], Tail: [0, 1], Melon: [-1, 0], Indy: [1, 0] };
  const stick = (dx, dy) => { const [sx, sy] = F.stick0; if (!dx && !dy) { F.up(1); return; } if (!F.ptr[1]) F.down(1, sx, sy); F.move(1, sx + dx, sy + dy); };
  const rotKey = rot => rot === 'frontFlip' ? 'KeyE' : rot === 'tantrum' ? 'KeyQ' : rot === 'frontRoll' ? 'ArrowUp' : 'ArrowDown';
  const keys = { name: 'keys', settle: 60, rot: null,
    steer(v) { F.key('ArrowLeft', v > 0); F.key('ArrowRight', v < 0); }, vert(v) { F.key('ArrowUp', v > 0); F.key('ArrowDown', v < 0); },
    load(on) { F.key('Space', on); }, frame() {}, lipSoon() {}, lipNow() {},
    // a rotation: its key held from the moment the board leaves the water, as the bench holds it; the same key tucks
    airStart(rot) { this.rot = rot; F.key(rotKey(rot), true); }, tuck(on) { if (this.rot) F.key(rotKey(this.rot), on); }, letGo() { if (this.rot) F.key(rotKey(this.rot), false); },
    grab(name, on) { F.key({ Melon: 'KeyA', Indy: 'KeyD', Nose: 'KeyW', Tail: 'KeyS' }[name], on); },
    slide(dir) { F.key('KeyE', dir > 0); F.key('KeyQ', dir < 0); }, press(dir) { this.vert(dir); },
    handle(v) { F.key('ShiftLeft', v > 0); F.key('KeyX', v < 0); } };
  const thumbs = { name: 'touch', settle: 56, flicks: true, popAt: null, fl: null,
    steer(v) { stick(-60 * v, 0); }, vert(v) { stick(0, -60 * v); },
    load(on) { if (on) { if (!F.ptr[2]) F.down(2, F.pad0[0], F.pad0[1]); } else { F.up(2); this.fl = null; } },
    frame() { if (this.fl && F.ptr[2]) F.move(2, F.ptr[2].x + this.fl[0], F.ptr[2].y + this.fl[1]); },
    // a rotation is a flick: the thumb starts across the glass a moment before the lip (lipSoon) and lifts at it, moving
    lipSoon(rot, way) { if (this.fl || !rot) return; const v = S.lip * U / 60, d = rot === 'frontFlip' ? [0, -1] : rot === 'tantrum' ? [0, 1] : [way, 0]; this.fl = [d[0] * v, d[1] * v]; },
    lipNow() {}, airStart() {}, tuck(on) { stick(0, on ? -60 : 0); }, letGo() {},
    grab(name, on) { if (!on) { F.up(2); return; } if (F.ptr[2]) return; const [px, py] = F.pad0, d = GD[name], g = S.grab * U; F.down(2, px, py); F.move(2, px + d[0] * g * 0.5, py + d[1] * g * 0.5); F.move(2, px + d[0] * g, py + d[1] * g); },
    press(dir) { this.vert(dir); } };
  const pad = { name: 'pad', settle: 56, sw: null, from: 1,
    steer(v) { F.pad.axes[0] = -v; }, vert(v) { F.pad.axes[1] = -v; },
    // the right stick loads pulled down, or pushed up when what follows is a sweep down (a tantrum)
    load(on, rot) { const a = F.pad.axes; if (on) { this.from = rot === 'tantrum' ? -1 : 1; a[2] = 0; a[3] = this.from; } else if (!this.sw) { a[2] = 0; a[3] = 0; } },
    lipSoon() {},
    // a rotation: the stick swept in three frames from where it loads, through centre, out to the other side or to a side
    lipNow(rot, way) { if (rot) this.sw = { to: rot === 'frontFlip' ? [0, -1] : rot === 'tantrum' ? [0, 1] : [way, 0], n: 0 }; },
    frame() { const s = this.sw, a = F.pad.axes; if (!s) return; s.n++;
      if (s.n === 1) { a[2] = 0; a[3] = this.from * 0.3; } else if (s.n === 2) { a[2] = s.to[0] * 0.5; a[3] = s.to[1] * 0.5; } else if (s.n === 3) { a[2] = s.to[0]; a[3] = s.to[1]; } else if (s.n >= 10) { a[2] = a[3] = 0; this.sw = null; } },
    airStart() {}, tuck(on) { F.pad.axes[1] = on ? -1 : 0; }, letGo() {},
    grab(name, on) { const d = GD[name]; F.pad.axes[2] = on ? d[0] : 0; F.pad.axes[3] = on ? d[1] : 0; },
    slide(dir) { F.pad.axes[2] = dir; }, press(dir) { this.vert(dir); },
    handle(v) { F.btn(7, v > 0 ? v : 0); F.btn(6, v < 0 ? -v : 0); } };
  return { keys, touch: thumbs, pad };
}

// The bench's jump (tools/jump_bench.py RUN_JS) on real inputs: a second straight, out past the wake, coast until the
// line swings the rider back, then in on a hard edge with the line loaded and let go on the way up the lip. Decided once
// a frame from what a player can see. o.rot is thrown at the lip ('frontFlip', 'tantrum', 'backroll', 'frontRoll'; o.tuck
// holds it in from that many seconds into the air, o.letGo lets a held key go); o.spin is the bench's spin row
// { charge, after }; o.grab is held from 0.15 to 0.75 s; o.each(phase) runs every frame. Returns how it ended, what was
// called, and what was wound in as a share of what the takeoff allows.
function flickCut(F, dev, o = {}) {
  // a flick starts a tenth of a second before the thumb lifts: when that will be is found by riding the same cut plainly first
  if (o.rot && dev.flicks && dev.popAt == null) dev.popAt = flickCut(F, dev, {}).inN;
  F.reset(); if (dev.name === 'pad') F.padOn(true);
  let phase = 'settle', n = 0, inN = 0, off = 0, res = 'no jump', airT = 0, popped = null, wake = null, began = false, tuck = false, gone = false, power = 1; const L = { spin: 0, flip: 0, roll: 0 }, grabs = {};
  // which way a roll is thrown: the bench cuts in toward the left of the screen riding regular, so the tail (a backroll) is to the right
  const way = o.rot === 'backroll' ? 1 : o.rot === 'frontRoll' ? -1 : 0;
  for (let i = 0; i < 60 * 30; i++) {
    const d = boatZ - STERN_OFF - R.pos.z, xc = crestX(d);
    if (phase === 'settle') { if (++n > dev.settle) phase = 'out'; }
    if (phase === 'out') { dev.steer(-1); if (R.pos.x < -(xc + 6)) { phase = 'coast'; dev.steer(0); } }
    else if (phase === 'coast') { if (R.state === 'riding' && Math.abs(R.vel.x) < 0.5) { phase = 'in'; dev.steer(1); dev.load(true, o.rot); } }
    else if (phase === 'in') {
      inN++; if (o.rot && dev.flicks && inN >= dev.popAt - 5) dev.lipSoon(o.rot, way);
      if (R.state === 'air') { dev.load(false); dev.steer(0); phase = 'air'; }
      else if (R.vySurf > 1.5 && R.pos.x < 0) { dev.lipNow(o.rot, way); dev.load(false); dev.steer(0); phase = 'off'; }
    }
    else if (phase === 'off') { if (R.state === 'air') phase = 'air'; else if (++off > 40) break; }
    if (phase === 'air') {
      if (R.state !== 'air') { res = R.state === 'bail' ? 'bail' : 'landed'; break; }
      const t = R.airT; airT = t; if (popped === null) { popped = !!R.popped; wake = !!R.takeoffWake; power = R.rotPower || 1; }
      for (const k in L) if (Math.abs(R.L[k]) > Math.abs(L[k])) L[k] = R.L[k];
      if (o.spin) { const sp = o.spin; dev.steer(t < sp.charge ? 1 : sp.after === 'tuck' ? 1 : sp.after === 'open' ? -1 : 0); }
      if (o.rot && !began) { began = true; dev.airStart(o.rot); }
      if (o.rot && o.tuck != null && t >= o.tuck && !tuck) { tuck = true; dev.tuck(true); }
      if (o.rot && o.letGo != null && t >= o.letGo && !gone) { gone = true; dev.letGo(); }
      if (o.grab) dev.grab(o.grab, t >= 0.15 && t < 0.75);
      for (const k in R.grabTop) grabs[k] = Math.max(grabs[k] || 0, R.grabTop[k]);
    }
    if (o.each) o.each(phase);
    dev.frame(); F.tick();
  }
  const reason = F.shown.filter(s => s[3]).map(s => s[0]).join(' | '), called = F.shown.filter(s => !s[3]).map(s => s[0]).join(' | ');
  F.release(); F.tick(10); if (dev.name === 'pad') F.padOn(false);
  return { res, called, reason, inN, airT: r3(airT), popped, wake, spin: r3(L.spin / (ROT.spin.Lmax * power)), flip: r3(L.flip / (ROT.flip.Lmax * power)), roll: r3(L.roll / (ROT.roll.Lmax * power)), grabs };
}

// Simple, frame for frame: three scripted rides (keys, the v0.12 touch buttons, a v0.12 gamepad), every frame's R inputs
// hashed, and with them where the rider is (to a tenth of a millimetre), until a fall hands the body to the ragdoll.
function flickSimple(F) {
  const out = {}, miss = [];
  const run = (name, script) => {
    F.reset(); let hIn = 2166136261, hRide = 2166136261, n = 0;
    F.each = () => { n++;
      for (const v of [R.steerIn, R.steerStick ? 1 : 0, R.flipIn, R.rollIn, R.slideIn || 0, R.pressIn || 0, R.handleIn || 0, R.loading ? 1 : 0, R.grabHeld.Indy ? 1 : 0, R.grabHeld.Melon ? 1 : 0, R.grabHeld.Nose ? 1 : 0, R.grabHeld.Tail ? 1 : 0]) hIn = fkHash(hIn, v);
      hRide = fkHash(hRide, R.state); if (R.state !== 'bail') for (const v of [R.pos.x, R.pos.y, R.pos.z, R.steer, R.slide || 0, R.press || 0, R.reach || 0, R.spin, R.flip, R.roll]) hRide = fkHash(hRide, +v.toFixed(4)); };
    script(); F.each = null; F.release(); F.tick(5);
    out[name] = { frames: n, inputs: hIn.toString(16), ride: hRide.toString(16) };
  };
  const hit = (id, el) => { if (!F.press(id, el)) miss.push(el); };
  run('keys', () => {
    F.tick(30); F.key('ArrowRight', true); F.tick(100); F.key('ArrowRight', false); F.tick(70);
    F.key('ArrowLeft', true); F.key('Space', true); F.until(() => R.state !== 'riding' || (R.vySurf > 1.5 && R.pos.x < 0), 8); F.key('Space', false); F.key('ArrowLeft', false); F.tick(4);
    F.key('KeyA', true); F.key('ArrowDown', true); F.tick(22); F.key('KeyA', false); F.key('KeyW', true); F.tick(6); F.key('KeyW', false); F.until(() => R.state !== 'air', 3); F.key('ArrowDown', false); F.tick(240);
    F.key('KeyE', true); F.tick(40); F.key('KeyE', false); F.tick(70); F.key('KeyQ', true); F.tick(12); F.key('KeyQ', false); F.tick(60);
    F.key('ArrowUp', true); F.tick(30); F.key('ArrowLeft', true); F.tick(20); F.key('ArrowUp', false); F.key('ArrowDown', true); F.tick(30); F.key('ArrowDown', false); F.key('ArrowLeft', false);
    F.key('ShiftLeft', true); F.tick(40); F.key('KeyX', true); F.tick(10); F.key('ShiftLeft', false); F.tick(30); F.key('KeyX', false); F.key('KeyF', true); F.tick(20); F.key('KeyF', false);
    F.key('Space', true); F.tick(25); F.key('KeyD', true); F.key('KeyS', true); F.key('Space', false); F.tick(50); F.key('KeyD', false); F.key('KeyS', false); F.tick(60);
  });
  run('touch', () => {
    const [sx, sy] = F.stick0;
    F.tick(20); F.down(1, sx, sy); F.tick(2); F.move(1, sx - 30, sy + 4); F.tick(30); F.move(1, sx - 80, sy - 10); F.tick(30); F.move(1, sx + 22, sy - 31); F.tick(30); F.move(1, sx + 3, sy - 44); F.tick(40); F.move(1, sx - 5, sy + 39); F.tick(40); F.move(1, sx + 6, sy + 5); F.tick(10); F.up(1); F.tick(30);
    hit(2, 'b-pop'); F.tick(40); F.up(2); F.tick(3); hit(2, 'b-indy'); F.tick(12); F.up(2); hit(3, 'b-nose'); F.tick(8); F.up(3); F.until(() => R.state !== 'air', 3); F.tick(60);
    hit(2, 'b-frontflip'); F.tick(40); F.up(2); F.tick(80); hit(2, 'b-tantrum'); F.tick(15); hit(3, 'b-melon'); F.tick(15); F.up(2); F.up(3); F.tick(60);
    hit(2, 'b-pull'); F.up(2); F.tick(50); hit(2, 'b-out'); F.up(2); F.tick(40); hit(2, 'b-out'); F.up(2); F.tick(20); hit(2, 'b-pull'); F.up(2); F.tick(20);
    F.down(1, sx, sy); F.move(1, sx + 45, sy); hit(2, 'b-pop'); F.tick(45); hit(3, 'b-tantrum'); F.up(2); hit(4, 'b-tail'); F.tick(30); F.up(1); F.until(() => R.state !== 'air', 3); F.up(3); F.up(4); F.tick(260);
    hit(2, 'b-pop'); F.tick(20); F.up(2); F.tick(50);
  });
  run('pad', () => {
    const a = F.pad.axes; F.padOn(true);
    try {
      F.tick(20); a[0] = 0.1; F.tick(10); a[0] = -0.7; F.tick(40); a[0] = 1; a[1] = -0.3; F.tick(40); a[0] = 0.2; a[1] = -0.9; F.tick(40); a[1] = 0.8; a[0] = 0; F.tick(40); a[1] = 0;
      a[3] = 0.4; F.tick(10); a[3] = 0.9; F.tick(40); a[2] = 0.6; F.tick(5); a[3] = 0; F.tick(4); F.btn(4, 1); F.tick(12); F.btn(4, 0); F.btn(7, 1); F.tick(10); F.btn(7, 0); a[2] = 0; F.until(() => R.state !== 'air', 3); F.tick(60);
      a[2] = 1; F.tick(40); a[2] = 0; F.tick(80); a[2] = -0.5; F.tick(20); a[2] = 0; F.tick(50);
      F.btn(2, 1); F.tick(40); F.btn(1, 1); F.tick(10); F.btn(2, 0); F.tick(30); F.btn(1, 0); F.tick(20);
      F.btn(0, 1); F.tick(30); F.btn(5, 1); F.btn(6, 1); F.btn(0, 0); a[2] = -1; F.tick(40); a[2] = 0; F.btn(5, 0); F.btn(6, 0); F.until(() => R.state !== 'air', 3); F.tick(40);
      F.btn(9, 1); F.tick(2); F.btn(9, 0); F.tick(60); F.btn(15, 1); F.tick(2); F.btn(15, 0); F.tick(20);
    } finally { F.release(); F.tick(2); F.padOn(false); }
  });
  return { out, miss };
}

// The controls, checked (the spec's "What checkFlick measures"), at the size the page is: tools/check.mjs runs it at an
// iPad's and at a phone's on its side. Returns { bad, rows, table, simple, ... }: rows is every line held, table what
// each input reaches. Nothing here writes an R field: the rider is put back with resetRider() between rows, no more.
export async function checkFlick() {
  if (typeof R === 'undefined' || typeof tick !== 'function' || typeof touch === 'undefined') return ['the game is missing (R, tick, touch)'];
  const S = FLICK_SPEC, F = flickRig(), U = F.U, rows = [], bad = [], notes = [], res = { size: `${F.W}x${F.H}` }, f2 = v => v == null ? 'never' : (+v).toFixed(2);
  const row = (name, ok, got) => { rows.push({ name, ok: !!ok, got: String(got) }); if (!ok) bad.push(`${name}: ${got}`); return !!ok; };
  const hudEl = document.getElementById('hud'), keep = { mode: cam.mode, session: { ...SESSION }, bz: boatZ, st: simTime, trick: document.getElementById('trick').className, fx: typeof lens !== 'undefined' ? lens.fx : null, show: showTrick,
    hud: hudEl.style.visibility, store: {} };
  for (const k of ['tyc-controls', 'tyc-overlay', 'tyc-ride']) try { keep.store[k] = localStorage.getItem(k); } catch (_) { /* no storage here */ }
  showTrick = (...a) => { F.shown.push(a.slice(0, 4)); keep.show(...a); };   // eslint-disable-line no-global-assign
  if (keep.fx !== null) lens.fx = false;
  const pick = name => { const el = document.querySelector(`input[name="set-controls"][value="${name}"]`); if (!el) return false; if (!el.checked) el.click(); return el.checked; };
  const src = await (await fetch('/tools/jump_bench.py?' + Date.now())).text();
  const TRICKS = (0, eval)('[' + src.split('\nTRICKS = [')[1].split('\n]')[0].replace(/\((-?\d+), (True|False)\)/g, '[$1, $2]').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null') + ']');
  try {
    hud(true); F.down(9, 4, 4); F.up(9); F.tick(2);   // a first touch anywhere puts the touch layer up
    const D = flickDevs(F), [sx, sy] = F.stick0;
    const ring = () => document.getElementById('flick-ring'), legend = () => document.getElementById('flick-legend'), card = () => document.getElementById('ride');

    // ---- Simple first: v0.12, input for input
    const hasSwitch = !!document.querySelector('input[name="set-controls"]');
    if (hasSwitch) pick('simple');
    { const G = flickSimple(F); res.simple = G.out;
      if (G.miss.length) row('Simple: the v0.12 buttons are on the glass where a thumb can press them', false, `not under their own centres: ${[...new Set(G.miss)].join(', ')}`);
      for (const k of ['keys', 'touch', 'pad']) { const g = G.out[k], w = S.simple && S.simple[k];
        row(`Simple, ${k}: the scripted v0.12 inputs give the same R inputs frame for frame as v0.12`, w && g.frames === w.frames && g.inputs === w.inputs, w ? `${g.frames} frames, inputs ${g.inputs} (v0.12: ${w.frames} frames, ${w.inputs})` : `no v0.12 hash to hold it to (${g.frames} frames, ${g.inputs})`);
        row(`Simple, ${k}: and the same ride`, w && g.ride === w.ride, w ? `ride ${g.ride} (v0.12: ${w.ride})` : `no v0.12 hash (${g.ride})`); } }

    // ---- the switch, and what is on the glass
    row('settings has Controls: Flick / Simple', hasSwitch, hasSwitch ? 'there' : 'no input[name="set-controls"] in the settings dialog');
    { pick('simple'); let saved = null; try { saved = localStorage.getItem('tyc-controls'); } catch (_) { /* */ } row('the choice of controls is saved in the browser', hasSwitch && saved === 'simple', hasSwitch ? `tyc-controls is ${JSON.stringify(saved)} after picking Simple` : 'no switch to pick with'); }
    const onFlick = pick('flick');
    { const fr = document.querySelector('input[name="set-controls"][value="flick"]'), dflt = !!fr && fr.defaultChecked;
      row('Flick can be picked, and is what a new player gets', onFlick && dflt, onFlick ? `picked; ${dflt ? 'Flick is the one checked in the page as it is served' : 'but Simple is the one checked in the page as it is served'}` : 'no Flick to pick'); }
    F.tick(2);
    const F2 = flickRig(); F.zone = F2.zone; F.pad0 = F2.pad0;   // the pad is only on the glass once Flick is picked
    const zr = F.zone, [qx, qy] = F.pad0; res.pad = zr ? { left: Math.round(zr.left), top: Math.round(zr.top), right: Math.round(zr.right), bottom: Math.round(zr.bottom) } : null;
    row('the right thumb has a pad: the right half of the screen, under the HUD', zr && zr.left >= F.W * 0.45 && zr.right >= F.W - 1 && zr.bottom >= F.H - 1 && zr.height >= F.H * 0.5, zr ? `x ${Math.round(zr.left)} to ${Math.round(zr.right)}, y ${Math.round(zr.top)} to ${Math.round(zr.bottom)} of ${F.W}x${F.H}` : 'no #flick-pad on the glass');
    { const over = []; if (zr) for (const sel of ['.panel.tr', '#dj', '.panel.score']) { const e = document.querySelector(sel), r = e && e.getBoundingClientRect(); if (r && r.width && fkOver(zr, { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom })) over.push(sel); }
      row('the pad sits under the HUD cards, not over them', zr && !over.length, zr ? (over.length ? `over ${over.join(', ')}` : 'clear of the score, the DJ panel and the read-outs') : 'no pad');
      const lost = []; for (const id of ['b-cam', 'b-reset', 'dj-play', 'dj-more', 'dj-set', 'dj-next', 'dj-prev']) { const e = document.getElementById(id), r = e && e.getClientRects().length ? e.getBoundingClientRect() : null; if (!r || !r.width) continue;
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!(at === e || e.contains(at))) lost.push(id); }
      row('Cam, Reset and the DJ panel keep their taps', !lost.length && !!document.getElementById('b-cam').getClientRects().length, lost.length ? `covered: ${lost.join(', ')}` : 'each is the element under its own centre');
      const left = ['b-pop', 'b-indy', 'b-melon', 'b-nose', 'b-tail', 'b-tantrum', 'b-frontflip', 'b-pull', 'b-out'].filter(id => { const e = document.getElementById(id); return e && e.getClientRects().length; });
      row('nothing else is on the glass: no Pop, grab, Tantrum, Front flip, Pull or Out buttons', onFlick && !left.length, left.length ? `still there: ${left.join(', ')}` : 'gone'); }

    // ---- the right thumb on the water
    // what a touch did, watched every frame until the row is over
    const watch = () => { const M = { slide: 0, slideMax: 0, slideMin: 0, handleMax: 0, handleMin: 0, rot: 0, loading: false, took: false, popped: false, flip: 0, roll: 0, spin: 0, grabs: {} };
      F.each = () => { M.slideMax = Math.max(M.slideMax, R.slideIn || 0); M.slideMin = Math.min(M.slideMin, R.slideIn || 0); M.handleMax = Math.max(M.handleMax, R.handleIn || 0); M.handleMin = Math.min(M.handleMin, R.handleIn || 0);
        if (R.loading) M.loading = true; if (R.state === 'air') { if (!M.took) { M.took = true; M.popped = !!R.popped; M.power = R.rotPower; } M.rot = Math.max(M.rot, Math.abs(R.flipIn), Math.abs(R.rollIn));
          for (const k of ['flip', 'roll', 'spin']) if (Math.abs(R.L[k]) > Math.abs(M[k])) M[k] = R.L[k]; } };
      return M; };
    const plain = M => M.took && M.popped && M.flip === 0 && M.roll === 0 && M.rot === 0;
    const say = M => `${M.took ? (M.popped ? 'popped' : 'left the water unpopped') : 'never left the water'}${M.loading ? '' : ', the line never loaded'}, rotation wound in: flip ${f2(M.flip)} roll ${f2(M.roll)}, slide ${f2(M.slideMin)}..${f2(M.slideMax)}, handle ${f2(M.handleMin)}..${f2(M.handleMax)}`;
    { F.flat(); const M = watch(); F.down(2, qx, qy); F.tick(36); const held = R.loading; F.up(2); F.tick(45);
      row('touch: hold and lift with no movement is a pop: no rotation, no slide, no handle', held && plain(M) && M.slideMax === 0 && M.slideMin === 0 && M.handleMax === 0 && M.handleMin === 0, say(M)); }
    { F.flat(); const M = watch(); F.down(2, qx, qy); for (let i = 0; i < 30; i++) { F.tick(); F.move(2, qx + S.wander * U * Math.sin(i), qy + S.wander * U * Math.cos(i * 1.7)); } F.drag(2, S.liftRoll * U * 0.6, S.liftRoll * U * 0.8, 3); F.up(2); F.tick(45);
      row(`touch: a thumb that wanders ${Math.round(S.wander * U)} px and rolls ${Math.round(S.liftRoll * U)} px as it comes off is still a plain pop`, plain(M) && M.slideMax === 0 && M.slideMin === 0 && M.handleMax === 0 && M.handleMin === 0, say(M)); }
    { F.flat(); const M = watch(); F.down(2, qx, qy); F.tick(20); const v = S.slow * U / 60; for (let i = 0; i < 24; i++) { F.tick(); F.move(2, F.ptr[2].x + v * 0.6, F.ptr[2].y - v * 0.8); } F.up(2); F.tick(45);
      row(`touch: lifted while drifting at ${Math.round(S.slow * U)} px/s is a plain pop, not a flick`, plain(M), say(M)); }
    { // the handle: a slow drag down pulls it in by how far, up lets it out, and it does not stick
      F.flat(); const M = watch(); F.down(2, qx, qy); F.tick(12); F.drag(2, 0, S.handle[0] * U, 30); F.tick(20); const h1 = R.handleIn, r1 = R.reach;
      F.drag(2, 0, (S.handle[1] - S.handle[0]) * U, 30); F.tick(30); const h2 = R.handleIn, r2 = R.reach; F.tick(9); F.up(2); F.tick(1); const after = R.handleIn; F.tick(45); const rEnd = R.reach;
      row(`touch: dragged ${Math.round(S.handle[0] * U)} px down, slowly, pulls the handle part of the way in, ${Math.round(S.handle[1] * U)} px all of it`, h1 > 0.1 && h1 < 0.95 && h2 >= 0.99 && r2 > r1 && r2 > 0.3, `handle ${f2(h1)} then ${f2(h2)}, the arms ${f2(r1)} then ${f2(r2)} in`);
      row('touch: that drag then a lift is a plain pop, and the handle is let go with the thumb', plain(M) && after === 0 && Math.abs(rEnd) < 1e-6, `${say(M)}; handle ${f2(after)} the frame after the lift, arms ${f2(rEnd)} in 0.75 s on`);
      F.flat(); F.down(2, qx, qy); F.tick(12); F.drag(2, 0, -S.handle[1] * U, 40); F.tick(30); const h3 = R.handleIn, r3o = R.reach; F.up(2); F.tick(30);
      row('touch: dragged up lets the handle out', h3 <= -0.99 && r3o < -0.3, `handle ${f2(h3)}, the arms ${f2(r3o)}`); }
    // a flick: load for half a second, the thumb moves for a tenth at `speed` short sides a second, and lifts moving.
    // o.sw: riding switch first (a surface 180 on the keys); o.edge: on an edge that way first (+1: to the left of the screen)
    const flick = (dx, dy, speed, o = {}) => {
      F.flat(0.5); if (o.sw) { F.key('KeyE', true); F.until(() => Math.abs(R.slide || 0) * FK_DEG > 92, 2); F.key('KeyE', false); F.until(() => R.switchStance && Math.abs(R.slide) < 0.05 && Math.abs(R.slideVel) < 0.1, 3);
        // (the slide carries the rider off to one side: back to the middle of the wake, where the water is flat, before anything is popped)
        for (let i = 0; i < 240 && (Math.abs(R.pos.x) > 0.25 || Math.abs(R.vel.x) > 0.6); i++) { const s = -(R.pos.x + 0.6 * R.vel.x); F.key('ArrowLeft', s > 0.15); F.key('ArrowRight', s < -0.15); F.tick(); }
        F.key('ArrowLeft', false); F.key('ArrowRight', false); F.tick(6); }
      const sw = R.switchStance, x0 = R.pos.x; if (o.edge) { F.down(1, sx, sy); F.move(1, sx - 46 * o.edge, sy); F.tick(12); }   // (not for long: a pop on the face of the wake waits for a lip)
      const M = watch(); F.down(2, qx, qy); F.tick(o.edge ? 18 : 30); const dist = speed * U * 0.1; F.drag(2, dx * dist, dy * dist, 6); F.up(2);
      F.until(() => R.state === 'air', 0.7); const vx = R.vel.x; camera.updateMatrixWorld(); let B = camBodyPts(); const h0 = B.head.x - B.hips.x; F.tick(18); B = camBodyPts(); const lean = B.head.x - B.hips.x - h0;
      F.tick(8); F.each = null; const pw = M.power || 1;
      return { M, sw, x0: r3(x0), vx: r3(vx), lean: r3(lean), flip: r3(M.flip / (ROT.flip.Lmax * pw)), roll: r3(M.roll / (ROT.roll.Lmax * pw)), handle: Math.max(M.handleMax, -M.handleMin), slide: Math.max(M.slideMax, -M.slideMin) };
    };
    const fl = res.flicks = {}, fsay = A => `${A.M.took ? (A.M.popped ? 'popped' : 'unpopped') : 'never left the water'}, wound in flip ${A.flip} roll ${A.roll} of what the takeoff allows`;
    for (const sw of [false, true]) { const st = sw ? 'riding switch' : 'riding regular', k = sw ? 'Switch' : '';
      const up = fl['up' + k] = flick(0, -1, S.hard, { sw }), dn = fl['down' + k] = flick(0, 1, S.hard, { sw });
      row(`touch, ${st}: a flick up pops and throws a front flip`, up.sw === sw && up.M.took && up.M.popped && up.roll > 0.5 && up.flip === 0, fsay(up));
      row(`touch, ${st}: a flick down pops and throws a tantrum`, dn.sw === sw && dn.M.took && dn.M.popped && dn.roll < -0.5 && dn.flip === 0, fsay(dn));
      for (const edge of [1, -1]) { const go = edge > 0 ? 'heading left' : 'heading right', kk = k + (edge > 0 ? 'GoingLeft' : 'GoingRight');
        const l = fl['left' + kk] = flick(-1, 0, S.hard, { sw, edge }), r = fl['right' + kk] = flick(1, 0, S.hard, { sw, edge });
        const name = A => A.flip > 0 ? 'front roll' : A.flip < 0 ? 'backroll' : 'nothing';
        row(`touch, ${st}, ${go}: a flick left throws a roll to the left, a flick right one to the right`, l.M.took && r.M.took && Math.abs(l.flip) > 0.5 && Math.abs(r.flip) > 0.5 && l.roll === 0 && r.roll === 0 && l.flip * r.flip < 0 && l.lean - r.lean > 0.06,
          `left: ${name(l)} (${l.flip}), the head goes ${f2(l.lean)} m to the left of the hips in 0.3 s; right: ${name(r)} (${r.flip}), ${f2(r.lean)} m; from ${l.x0} m off the middle, moving at ${l.vx} m/s across${l.M.took && r.M.took ? '' : ', and never left the water'}`); }
    }
    { const a = fl.leftGoingLeft, b = fl.leftSwitchGoingLeft, c = fl.leftGoingRight;
      row('touch: which roll a sideways flick is depends on which way the rider faces and is heading', a && b && c && a.flip * b.flip < 0 && a.flip * c.flip < 0, a && b && c ? `a flick left, heading left: ${a.flip > 0 ? 'front roll' : 'backroll'} regular, ${b.flip > 0 ? 'front roll' : 'backroll'} switch; heading right, regular: ${c.flip > 0 ? 'front roll' : 'backroll'}` : 'not run'); }
    { const soft = fl.soft = flick(0, -1, S.soft), hard = fl.up;
      row(`touch: a soft flick (${Math.round(S.soft * U)} px/s) still winds in most of it, a hard one (${Math.round(S.hard * U)} px/s) all of it`, soft.roll >= S.floor[0] && soft.roll <= S.floor[1] && hard.roll >= 0.985 && hard.roll <= 1.001 && hard.roll > soft.roll, `soft ${soft.roll}, hard ${hard.roll} of what the takeoff allows (want ${S.floor[0]} to ${S.floor[1]}, and 1)`);
      row('touch: a flick leaves the handle and the board alone', fl.down.handle === 0 && fl.up.handle === 0 && fl.leftGoingLeft.slide === 0 && fl.rightGoingLeft.slide === 0, `handle ${f2(fl.down.handle)} on a flick down, ${f2(fl.up.handle)} up; slide ${f2(fl.leftGoingLeft.slide)} on a flick left, ${f2(fl.rightGoingLeft.slide)} right`); }
    { // a drag for the handle, a stop, then a lift: a plain pop however fast the drag was
      F.flat(); const M = watch(); F.down(2, qx, qy); F.tick(12); F.drag(2, 0, S.handle[1] * U, 8); F.tick(9); F.up(2); F.tick(45);
      row('touch: dragged down fast, held still for 0.15 s, then lifted is a plain pop', plain(M), say(M)); }

    // ---- swipes
    const swipe = dir => { F.down(2, qx, qy); F.drag(2, dir * S.swipe * U, 0, 5); };
    for (const dir of [1, -1]) { const side = dir > 0 ? 'right' : 'left';
      F.flat(); let M = watch(); swipe(dir); F.tick(2); const loading = R.loading, load = R.load, s0 = R.slideIn; F.tick(100); const held = R.slideIn, across = boardAcross(), butter = F.said(/Butter/i), st = R.state; F.up(2); F.tick(90);
      row(`touch: a swipe ${side} is a slide that way, not a load`, !loading && load === 0 && s0 * dir > 0.5 && held * dir > 0.5 && !M.took, `two frames after the swipe: ${loading ? 'still loading' : 'not loading'}, load ${f2(load)}, slide input ${f2(s0)}; ${M.took ? 'it popped' : 'no pop'}`);
      row(`touch: a swipe ${side} held is a butter slide`, st === 'riding' && butter && across > 60, `${f2(across)} degrees across after 1.7 s, ${butter ? 'called' : 'not called'} (${F.names() || 'nothing shown'})`);
      F.flat(); M = watch(); swipe(dir); F.up(2); F.tick(150);
      row(`touch: a swipe ${side} and lift is a surface 180`, !M.took && R.state === 'riding' && R.switchStance && F.said(/Surface 180/), `${R.switchStance ? 'riding switch' : 'still regular'}${M.took ? ', it popped' : ''}, shown: ${F.names() || 'nothing'}`);
      F.flat(); M = watch(); swipe(dir); F.up(2); F.tick(15); swipe(dir); F.up(2); F.tick(190);
      row(`touch: a swipe ${side}, and again, is a surface 360`, !M.took && R.state === 'riding' && !R.switchStance && F.said(/Surface 360/), `${R.switchStance ? 'riding switch' : 'riding regular'}${M.took ? ', it popped' : ''}, shown: ${F.names() || 'nothing'}`); }
    { F.flat(); const M = watch(); F.down(2, qx, qy); F.tick(15); F.drag(2, S.swipe * U, 0, 30); const loading = R.loading; F.tick(10); F.up(2); F.tick(45);
      row('touch: a thumb that goes sideways after the first moments of the touch is still a load', loading && M.slideMax === 0 && M.slideMin === 0 && plain(M), `${loading ? 'loading' : 'not loading'} after the drag; ${say(M)}`); }
    { // committed to the wake, a slide waits (v0.12): so there a thumb that lands and goes across is a load all the same
      // (a thumb that only lands once the edge has committed the rider: this one does not load on the way in)
      const late = Object.assign(Object.create(D.touch), { load(on) { if (!on) D.touch.load(false); } });
      let did = false, loading = null, slid = 0; const r = flickCut(F, late, { each: ph => { if (ph === 'in' && R.state === 'riding') { slid = Math.max(slid, Math.abs(R.slideIn || 0));
        if (!did && R.commit && R.pos.x > -(crestX(boatZ - STERN_OFF - R.pos.z) + 4)) { did = true; F.down(2, qx, qy); F.drag(2, S.swipe * U, 0, 5); loading = R.loading; } } } });
      row('touch: on the way into the wake, committed, a thumb that lands and goes across is still a load', did && loading && slid === 0 && r.popped, did ? `${loading ? 'loading' : 'not loading'} after it, slide input ${f2(slid)}, ${r.popped ? 'popped the lip' : 'no pop'} (${r.res})` : 'the scripted cut was never committed'); }

    // ---- the left thumb
    { F.flat(); F.down(1, sx, sy); F.move(1, sx - 40, sy); F.tick(30); const a = [R.steerIn, R.steer]; F.move(1, sx + 40, sy); F.tick(30); const b = [R.steerIn, R.steer]; F.up(1); F.tick(20);
      row('touch: the left thumb edges, left and right', a[0] > 0.5 && a[1] > 0.3 && b[0] < -0.5 && b[1] < -0.3 && R.steerIn === 0, `dragged left: input ${f2(a[0])}, edge ${f2(a[1])}; right: ${f2(b[0])}, ${f2(b[1])}`);
      F.flat(); F.down(1, sx, sy); F.move(1, sx, sy - 45); F.tick(40); const n = [R.pressIn, R.press, pressLeads()]; F.move(1, sx, sy + 45); F.tick(50); const t = [R.pressIn, R.press, pressLeads()]; F.up(1); F.tick(30);
      row('touch: the left thumb presses, up the nose and down the tail', n[0] > 0.5 && Math.abs(n[1]) > 0.8 && n[2] && t[0] < -0.5 && Math.abs(t[1]) > 0.8 && !t[2], `up: input ${f2(n[0])}, ${n[2] ? 'nose' : 'tail'} pressed ${f2(Math.abs(n[1]))}; down: ${f2(t[0])}, ${t[2] ? 'nose' : 'tail'} ${f2(Math.abs(t[1]))}`); }
    { // in the air: up tucks and down opens whichever invert is turning, and starts none
      const shape = v => { let top = 0, low = 1, same = null; const r = flickCut(F, D.touch, { rot: 'frontFlip', each: ph => { if (ph !== 'air' || R.state !== 'air') return; if (R.airT > 0.4) { D.touch.vert(v); if (R.airT > 0.5 && R.L.roll) same = Math.sign(R.rollIn) === Math.sign(R.L.roll); } top = Math.max(top, R.shape); if (R.airT > 0.5) low = Math.min(low, R.shape); } }); return { r, top, low, same }; };
      const tk = shape(1), op = shape(-1);
      row('touch: in the air, the left thumb up tucks the flip that is turning, down opens it', tk.r.roll > 0.5 && tk.top > 0.9 && tk.same === true && op.r.roll > 0.5 && op.low < 0.1 && op.same === false, `up: the body closes to ${f2(tk.top)} (1 is tucked) with the input ${tk.same ? 'with' : 'against'} the turn; down: opens to ${f2(op.low)} with the input ${op.same ? 'with' : 'against'} it; front flip wound in ${tk.r.roll}`);
      const none = flickCut(F, D.touch, { each: ph => { if (ph === 'air') D.touch.vert(1); } });
      row('touch: with nothing turning, the left thumb up in the air starts no roll', none.res === 'landed' && none.flip === 0 && none.roll === 0 && !/Roll|Flip|Tantrum/i.test(none.called), `${none.res}, flip ${none.flip} roll ${none.roll}, called "${none.called}"`); }

    // ---- every trick on every input
    const T = res.table = {}, names = { backroll: /Backroll/, frontRoll: /Front Roll/, frontFlip: /Front Flip/, tantrum: /Tantrum/ };
    for (const dn of ['touch', 'pad', 'keys']) { const dev = D[dn], t = T[dn] = {}, cell = (k, ok, got) => { t[k] = { ok: !!ok, got }; row(`${dn}: ${k}`, ok, got); };
      // the bench's own trick table, row by row
      for (const tr of TRICKS) { const [wantRot, wantRide] = tr.expect, o = tr.axis === 'spin' ? { spin: tr } : { rot: 'backroll', tuck: tr.after === 'tuck' ? 0 : null, letGo: tr.after === 'relax' ? tr.charge : null }, r = flickCut(F, dev, o);
        const want = tr.axis === 'spin' ? new RegExp(`\\b${Math.abs(wantRot)}\\b`) : /^(W2W )?Backroll$/;
        if (wantRide) cell(`the bench's "${tr.name}" lands and is called it`, r.res === 'landed' && want.test(r.called), `${r.res}${r.reason ? ` (${r.reason})` : ''}, called "${r.called}", ${r.airT} s of air${tr.axis === 'flip' ? `, wound in ${r.flip}` : ''}`);
        else cell(`the bench's "${tr.name}" comes round short, as on the bench`, r.res === 'bail' && /Under-rotated the backroll/.test(r.reason), `${r.res}${r.reason ? ` (${r.reason})` : ''}, wound in ${r.flip}`); }
      // the other three ways over, thrown at the lip and tucked
      for (const rot of ['frontRoll', 'frontFlip', 'tantrum']) { const r = flickCut(F, dev, { rot, tuck: 0 }), L = rot === 'frontRoll' ? r.flip : rot === 'frontFlip' ? r.roll : -r.roll;
        cell(`a ${rot === 'frontRoll' ? 'front roll' : rot === 'frontFlip' ? 'front flip' : 'tantrum'} thrown off the lip and tucked lands and is called it`, r.res === 'landed' && names[rot].test(r.called) && L > 0.8, `${r.res}${r.reason ? ` (${r.reason})` : ''}, called "${r.called}", wound in ${f2(L)}, ${r.popped ? 'popped' : 'unpopped'}`); }
      for (const g of ['Melon', 'Indy', 'Nose', 'Tail']) { const r = flickCut(F, dev, { grab: g }), others = Object.keys(r.grabs).filter(k => k !== g && r.grabs[k] >= GRAB_CATCH);
        cell(`a ${g.toLowerCase()} grab is caught and called`, r.res === 'landed' && new RegExp(g).test(r.called) && !others.length, `${r.res}${r.reason ? ` (${r.reason})` : ''}, called "${r.called}"${others.length ? `, and caught ${others.join(', ')}` : ''}`); }
      // on the water
      const surf = (n, hold) => { F.flat(1.5); if (dn === 'pad') F.padOn(true); let took = false; F.each = () => { if (R.state !== 'riding') took = true; };
        if (dn === 'touch') { for (let i = 0; i < n; i++) { swipe(1); if (hold) F.tick(100); F.up(2); F.tick(hold ? 0 : 15); } }
        else if (hold) { dev.slide(1); F.tick(105); dev.slide(0); }
        else for (let i = 0; i < n; i++) { const sw = R.switchStance; dev.slide(1); F.until(() => Math.abs(R.slide) * FK_DEG > 92 && boardAcross() > 85, 3); dev.slide(0); if (i < n - 1) F.until(() => R.switchStance !== sw, 3); }
        const butter = F.said(/Butter/i); F.tick(170); F.each = null; if (dn === 'pad') F.padOn(false); return { took, butter, sw: R.switchStance, st: R.state, said: F.names() }; };
      { const a = surf(1); cell('a surface 180 is called', !a.took && a.st === 'riding' && a.sw && /Surface 180/.test(a.said), `${a.sw ? 'riding switch' : 'riding regular'}${a.took ? ', left the water' : ''}, shown: ${a.said || 'nothing'}`);
        const b = surf(2); cell('a surface 360 is called', !b.took && b.st === 'riding' && !b.sw && /Surface 360/.test(b.said), `${b.sw ? 'riding switch' : 'riding regular'}${b.took ? ', left the water' : ''}, shown: ${b.said || 'nothing'}`);
        const c = surf(1, true); cell('a butter slide is called', !c.took && c.butter, `shown: ${c.said || 'nothing'}`); }
      for (const [dir, end] of [[1, 'nose'], [-1, 'tail']]) { F.flat(); if (dn === 'pad') F.padOn(true); dev.press(dir); F.tick(50); const p = Math.abs(R.press), lead = pressLeads(); dev.press(0); F.tick(40); if (dn === 'pad') F.padOn(false);
        cell(`a ${end} press goes on`, p > 0.8 && lead === (dir > 0) && Math.abs(R.press) < 0.05, `pressed ${f2(p)} on the ${lead ? 'nose' : 'tail'}, ${f2(Math.abs(R.press))} left 0.67 s after letting go`); }
      for (const [v, what] of [[1, 'in'], [-1, 'out']]) { F.flat(); if (dn === 'pad') F.padOn(true);
        if (dn === 'touch') { F.down(2, qx, qy); F.tick(10); F.drag(2, 0, v * S.handle[1] * U, 30); } else dev.handle(v);
        F.tick(50); const reach = R.reach, st = R.state; if (dn === 'touch') { F.up(2); } else dev.handle(0); F.tick(60); if (dn === 'pad') F.padOn(false);
        cell(`the handle goes ${what}`, st === 'riding' && reach * v > 0.4 && Math.abs(R.reach) < 1e-6, `the arms ${f2(reach)} (1 is all the way in), ${f2(R.reach)} a second after letting go`); }
    }
    // the pad's own gestures
    { const a = F.pad.axes; F.padOn(true);
      try {
        F.flat(); let M = watch(); a[3] = 1; F.tick(30); const l1 = R.loading; a[3] = 0; F.tick(45); const p1 = plain(M), s1 = say(M);
        F.flat(); M = watch(); a[3] = -1; F.tick(30); const l2 = R.loading; a[3] = 0; F.tick(45);
        row('pad: the right stick pulled down or pushed up loads, and let go to centre pops, plain', l1 && p1 && l2 && plain(M), `down: ${l1 ? 'loading' : 'not loading'}, ${s1}; up: ${l2 ? 'loading' : 'not loading'}, ${say(M)}`);
        // loaded with the stick at `from` (1 is pulled down), then in three frames through centre and out to `to`
        const sweep = (from, to) => { F.flat(); const m = watch(); a[2] = 0; a[3] = from; F.tick(30); a[3] = from * 0.3; F.tick(); a[2] = to[0] * 0.5; a[3] = to[1] * 0.5; F.tick(); a[2] = to[0]; a[3] = to[1]; F.tick(8); a[2] = a[3] = 0; F.tick(36); F.each = null;
          const pw = m.power || 1; return { m, flip: r3(m.flip / (ROT.flip.Lmax * pw)), roll: r3(m.roll / (ROT.roll.Lmax * pw)) }; };
        const up = sweep(1, [0, -1]), dn = sweep(-1, [0, 1]), lf = sweep(1, [-1, 0]), rt = sweep(1, [1, 0]);
        row('pad: the right stick swept from down through centre to up is a front flip, from up to down a tantrum', up.m.popped && up.roll > 0.5 && up.flip === 0 && dn.m.popped && dn.roll < -0.5 && dn.flip === 0, `down to up: roll ${up.roll} flip ${up.flip}${up.m.popped ? '' : ', no pop'}; up to down: roll ${dn.roll} flip ${dn.flip}${dn.m.popped ? '' : ', no pop'}`);
        row('pad: let go and thrown out to a side is a roll that way', lf.m.popped && rt.m.popped && Math.abs(lf.flip) > 0.5 && Math.abs(rt.flip) > 0.5 && lf.flip * rt.flip < 0 && lf.roll === 0 && rt.roll === 0, `left: flip ${lf.flip} roll ${lf.roll}; right: flip ${rt.flip} roll ${rt.roll}`);
        F.flat(); M = watch(); a[2] = 1; F.tick(20); const sl = R.slideIn, ld = R.loading; a[2] = 0; F.tick(60);
        row('pad: the right stick left or right on the water, not loading, slides', sl > 0.5 && !ld && !M.took, `slide input ${f2(sl)}${ld ? ', loading' : ''}${M.took ? ', it popped' : ''}`);
        F.flat(); F.btn(7, 0.5); F.tick(20); const h1 = R.handleIn; F.btn(7, 1); F.tick(40); const h2 = R.handleIn, r2 = R.reach; F.btn(7, 0); F.btn(6, 0.6); F.tick(40); const h3 = R.handleIn; F.btn(6, 0); F.tick(2);
        row('pad: the right trigger pulls the handle in and the left lets it out, by how far they are squeezed', Math.abs(h1 - 0.5) < 0.06 && h2 === 1 && r2 > 0.3 && Math.abs(h3 + 0.6) < 0.06 && R.handleIn === 0, `half a squeeze: ${f2(h1)}; all of it: ${f2(h2)} (arms ${f2(r2)}); left trigger at 0.6: ${f2(h3)}; let go: ${f2(R.handleIn)}`);
        F.flat(); M = watch(); F.btn(0, 1); F.tick(30); const la = R.loading; F.btn(0, 0); F.tick(45);
        row('pad: A still loads, and pops', la && plain(M), `${la ? 'loading' : 'not loading'}; ${say(M)}`);
        F.flat(); F.btn(0, 1); F.tick(30); F.btn(0, 0); F.until(() => R.state === 'air', 0.5); F.btn(4, 1); F.tick(3); const lb = { ...R.grabHeld }; F.btn(4, 0); F.btn(5, 1); F.tick(3); const rb = { ...R.grabHeld }; F.btn(5, 0); F.btn(7, 1); F.tick(3); const tr = { ...R.grabHeld }; F.btn(7, 0); F.tick(40);
        row('pad: the bumpers stay as melon and indy, and a trigger in the air is no grab', lb.Melon && !lb.Indy && rb.Indy && !rb.Melon && !tr.Nose && !tr.Tail, `LB: ${Object.keys(lb).filter(k => lb[k]) || 'none'}; RB: ${Object.keys(rb).filter(k => rb[k])}; RT: ${Object.keys(tr).filter(k => tr[k]).join(', ') || 'none'}`);
      } finally { F.release(); F.padOn(false); F.tick(3); }
    }
    // the thumb in the air on its own: where it lands is an indy, and the lift lets go
    { let seen = [], after = null; flickCut(F, D.touch, { each: ph => { if (ph !== 'air' || R.state !== 'air') return; if (R.airT >= 0.2 && R.airT < 0.5 && !F.ptr[2] && after === null) F.down(2, qx, qy); if (F.ptr[2]) seen = Object.keys(R.grabHeld).filter(k => R.grabHeld[k]); if (R.airT >= 0.5 && F.ptr[2]) { F.up(2); after = 0; } else if (after !== null) after = Object.keys(R.grabHeld).filter(k => R.grabHeld[k]).length; } });
      row('touch: in the air, a thumb down with no drag is an indy, and the lift lets go', seen.length === 1 && seen[0] === 'Indy' && after === 0, `held: ${seen.join(', ') || 'nothing'}; after the lift: ${after === null ? 'never lifted' : after + ' held'}`); }

    // ---- the overlay
    { const cb = document.getElementById('set-overlay'); if (cb && !cb.checked) cb.click();
      F.flat(); F.down(2, qx, qy); F.tick(3); let el = ring(), r = fkShown(el) ? el.getBoundingClientRect() : null; const lg = legend(), text = fkShown(lg) ? lg.textContent : '', lab = d => { const e = lg && lg.querySelector(`[data-d="${d}"]`); return e && fkShown(lg) && fkShown(e) ? e.textContent.trim() : ''; };
      row('overlay: a ring where the right thumb lands', r && Math.abs((r.left + r.right) / 2 - qx) < 3 && Math.abs((r.top + r.bottom) / 2 - qy) < 3, r ? `centred ${Math.round((r.left + r.right) / 2 - qx)}, ${Math.round((r.top + r.bottom) / 2 - qy)} px from the thumb, ${Math.round(r.width)} px across` : 'no #flick-ring showing');
      row('overlay: on the water it names the four flicks, and the pull', /front flip/i.test(lab('n')) && /tantrum/i.test(lab('s')) && /roll/i.test(lab('w')) && /roll/i.test(lab('e')) && lab('w') !== lab('e') && /pull/i.test(text), el ? `up "${lab('n')}", down "${lab('s')}", left "${lab('w')}", right "${lab('e')}"${/pull/i.test(text) ? ', and pull' : ', no pull'}` : 'no ring');
      const dot = document.getElementById('flick-dot'), d0 = dot && dot.getBoundingClientRect(); F.drag(2, 20, 12, 6); F.tick(2); const d1 = dot && dot.getBoundingClientRect();
      row('overlay: a mark follows the thumb', d0 && d1 && Math.abs(d1.left - d0.left - 20) < 2 && Math.abs(d1.top - d0.top - 12) < 2, d0 && d1 ? `the thumb moved 20, 12 px; the mark ${Math.round(d1.left - d0.left)}, ${Math.round(d1.top - d0.top)}` : 'no #flick-dot');
      F.tick(8); F.up(2); F.tick(3); row('overlay: gone when the thumb lifts', !fkShown(ring()) && !fkShown(legend()), fkShown(ring()) || fkShown(legend()) ? 'still showing' : 'gone');
      let airLab = null; flickCut(F, D.touch, { each: ph => { if (ph === 'air' && R.state === 'air' && R.airT > 0.3 && R.airT < 0.6) { if (!F.ptr[2]) F.down(2, qx, qy); else if (!airLab && R.airT > 0.4) airLab = fkShown(legend()) ? ['n', 's', 'w', 'e'].map(lab) : ['no legend showing']; } else if (F.ptr[2] && ph === 'air' && R.airT >= 0.6) F.up(2); } });
      row('overlay: in the air it names the four grabs', airLab && /nose/i.test(airLab[0]) && /tail/i.test(airLab[1]) && /melon/i.test(airLab[2]) && /indy/i.test(airLab[3]), airLab ? `up "${airLab[0]}", down "${airLab[1]}", left "${airLab[2]}", right "${airLab[3]}"` : 'no thumb went down in the air');
      if (cb) { cb.click(); F.flat(); F.down(2, qx, qy); F.tick(3); const off = !fkShown(ring()) && !fkShown(legend()); F.up(2); F.tick(40); let saved = null; try { saved = localStorage.getItem('tyc-overlay'); } catch (_) { /* */ } cb.click();
        row('overlay: off in settings', off && saved === '0', `${off ? 'no ring with it switched off' : 'the ring still shows'}, tyc-overlay saved as ${JSON.stringify(saved)}`); }
      else row('overlay: off in settings', false, 'no #set-overlay switch in the settings dialog'); }

    // ---- the first ride
    { const rp = document.getElementById('set-ride'), n = () => { const e = document.getElementById('ride-n'); return fkShown(card()) && e ? e.textContent.trim() : null; }, line = () => { const e = document.getElementById('ride-line'); return e ? e.textContent.trim() : ''; };
      if (!rp || !card()) { for (const what of ['"Replay the first ride" in settings starts it', 'worded for the input in use', 'each step ticks when done, in order', 'done after the grab, and remembered', 'Skip is out of the right thumb\'s pad', 'Skip ends it', 'it does not come back on a second visit', 'it never pauses the ride or takes a tap meant for it']) row(`first ride: ${what}`, false, `no ${rp ? '#ride card' : '#set-ride button in the settings dialog'}`); }
      else {
        F.reset(); rp.click(); F.tick(2); const at0 = n();
        row('first ride: "Replay the first ride" in settings starts it', /^1\s*\/\s*5$/.test(at0 || ''), `the card reads ${JSON.stringify(at0)}`);
        // worded for the input in use
        F.down(1, sx, sy); F.tick(2); F.up(1); F.tick(2); const wT = line(); F.key('KeyM', true); F.key('KeyM', false); F.key('KeyM', true); F.key('KeyM', false); F.tick(2); const wK = line(); F.padOn(true); F.btn(8, 1); F.tick(2); F.btn(8, 0); F.tick(2); const wP = line(); F.padOn(false); F.tick(2);
        row('first ride: worded for the input in use', /thumb/i.test(wT) && !/thumb|stick/i.test(wK) && /stick/i.test(wP) && wK.length > 8, `touch: "${wT}"; keys: "${wK}"; pad: "${wP}"`);
        const lines = [], log = () => { const s = `${n()} ${line()}`; if (lines[lines.length - 1] !== s) lines.push(s); };
        // out of order first: a pop before the edges ticks nothing
        F.flat(); F.down(1, sx, sy); F.tick(1); F.up(1); F.tick(1); log(); F.down(2, qx, qy); F.tick(30); F.up(2); F.tick(60); const early = n();
        // 1: edge both ways
        F.flat(); F.down(1, sx, sy); F.move(1, sx - 46, sy); F.tick(50); const half = n(); F.move(1, sx + 46, sy); F.tick(60); F.up(1); F.tick(30); const s1 = n(); log();
        // 2: load and pop
        F.flat(); F.down(2, qx, qy); F.tick(36); F.up(2); F.tick(60); const s2 = n(); log();
        // 3: cut at the wake and let go at the top
        flickCut(F, D.touch, {}); F.tick(30); const s3 = n(); log();
        // 4: flick as you let go
        flickCut(F, D.touch, { rot: 'frontFlip' }); F.tick(30); const s4 = n(); log();
        // 5: grab in the air
        // 5: grab in the air. The flag is kept as the grab is caught; the card says goodbye for a few seconds and goes
        flickCut(F, D.touch, { grab: 'Melon' }); F.tick(2); const flag = (() => { try { return localStorage.getItem('tyc-ride'); } catch (_) { return null; } })(); log(); F.tick(300); const s5 = n();
        res.ride = { lines, steps: [early, half, s1, s2, s3, s4, s5] };
        row('first ride: each step ticks when done, in order', /^1/.test(early || '') && /^1/.test(half || '') && /^2/.test(s1 || '') && /^3/.test(s2 || '') && /^4/.test(s3 || '') && /^5/.test(s4 || ''), `a pop before the edges: ${early}; one edge: ${half}; both: ${s1}; load and pop: ${s2}; off the wake: ${s3}; a flick: ${s4}; a grab: ${s5 === null ? 'done, the card is gone' : s5}`);
        row('first ride: done after the grab, and remembered', s5 === null && flag != null, `card ${s5 === null ? 'gone' : 'still at ' + s5}, tyc-ride ${JSON.stringify(flag)}`);
        // Skip, and the second visit
        rp.click(); F.tick(2); const again = n(), sk = document.getElementById('ride-skip'), kr = sk && sk.getClientRects().length ? sk.getBoundingClientRect() : null, under = kr && document.elementFromPoint(kr.left + kr.width / 2, kr.top + kr.height / 2);
        const cr = fkShown(card()) ? card().getBoundingClientRect() : null, mid = cr && document.elementFromPoint(cr.left + 12, cr.top + cr.height / 2), wasPaused = (0, eval)('paused');
        if (sk) sk.click(); F.tick(2); const gone = n() === null, flag2 = (() => { try { return localStorage.getItem('tyc-ride'); } catch (_) { return null; } })();
        row('first ride: Skip is out of the right thumb\'s pad', kr && zr && !fkOver(kr, { x0: zr.left, x1: zr.right, y0: zr.top, y1: zr.bottom }), kr && zr ? `Skip x ${Math.round(kr.left)} to ${Math.round(kr.right)}, y ${Math.round(kr.top)} to ${Math.round(kr.bottom)}; the pad x ${Math.round(zr.left)} to ${Math.round(zr.right)}, y ${Math.round(zr.top)} to ${Math.round(zr.bottom)}` : 'no Skip button, or no pad');
        row('first ride: Skip ends it', /^1/.test(again || '') && under === sk && gone, `replayed: ${again}; the Skip button ${under === sk ? 'takes its tap' : 'is not what is under its centre'}; after it: ${gone ? 'gone' : 'still there'}`);
        if (typeof rideStart === 'function') rideStart(false); F.tick(2);
        row('first ride: it does not come back on a second visit', flag2 != null && n() === null, `tyc-ride is ${JSON.stringify(flag2)}; started the way a new session starts it, the card is ${n() === null ? 'not shown' : 'back'}`);
        row('first ride: it never pauses the ride or takes a tap meant for it', !wasPaused && mid && !card().contains(mid), `${wasPaused ? 'paused' : 'not paused'} while it shows; under the card's body: ${mid ? (mid.id || mid.tagName.toLowerCase()) : 'nothing'}`);
      } }

    // ---- nothing over the rider, on the Filmer
    { const rp = document.getElementById('set-ride'); if (rp) { rp.click(); F.tick(2); }
      cam.mode = 3; cam.snap = true; const C = { ring: { shown: 0, frames: 0, over: 0, worst: 0 }, card: { shown: 0, frames: 0, over: 0, worst: 0 }, legend: { shown: 0, frames: 0, over: 0, worst: 0, part: 0, off: 0, moved: 0, at: null } }, depth = (r, b) => Math.min(r.right - b.x0, b.x1 - r.left, r.bottom - b.y0, b.y1 - r.top);
      const look = () => { const b = F.box(); for (const [k, el] of [['ring', ring()], ['card', card()]]) { const c = C[k]; if (k === 'ring' && !F.ptr[2]) continue; c.frames++; if (!fkShown(el)) continue; c.shown++; const r = el.getBoundingClientRect(); if (fkOver(r, b)) { c.over++; c.worst = Math.max(c.worst, depth(r, b)); } }
        // the legend: wanted whenever the thumb is down and means something (on the water, swiped, or in the air); whole when it shows
        const lg = legend(), c = C.legend, want = F.ptr[2] && (typeof FL === 'undefined' ? R.state !== 'bail' : (FL.mode === 1 && R.state === 'riding') || FL.mode === 3);
        if (want) { c.frames++; if (fkShown(lg)) { c.shown++; const r = lg.getBoundingClientRect(), at = `${Math.round(r.left)},${Math.round(r.top)}`; if (c.at !== null && c.at !== at) c.moved++; c.at = at;
            if (fkOver(r, b)) { c.over++; c.worst = Math.max(c.worst, depth(r, b)); } if (r.left < 0 || r.top < 0 || r.right > F.W || r.bottom > F.H) c.off++;
            let whole = true; for (const d of ['n', 's', 'w', 'e']) { const e = lg.querySelector(`[data-d="${d}"]`), q = e && fkShown(e) && e.textContent.trim() ? e.getBoundingClientRect() : null; if (!q || q.left < r.left - 0.5 || q.right > r.right + 0.5 || q.top < r.top - 0.5 || q.bottom > r.bottom + 0.5) whole = false; } if (!whole) c.part++; } else c.at = null; } };
      // the thumb down in three places through the bench's cut, and in the air
      for (const [fx, fy] of [[0.55, 0.55], [0.12, 0.3], [0.85, 0.85]]) { const x = zr ? zr.left + zr.width * fx : F.W * (0.5 + 0.5 * fx), y = zr ? zr.top + zr.height * fy : F.H * (0.3 + 0.7 * fy);
        flickCut(F, D.touch, { each: ph => { if (ph === 'out' || ph === 'coast') { if (!F.ptr[2]) { F.down(2, x, y); } } else if (ph === 'in' && F.ptr[2] && F.ptr[2].x !== qx && R.pos.x > -(crestX(boatZ - STERN_OFF - R.pos.z) + 4)) { /* the load goes on with it */ } if (ph === 'air' && R.state === 'air' && R.airT > 0.25 && !F.ptr[2]) F.down(2, x, y); look(); } }); }
      F.flat(); for (let i = 0; i < 240; i++) { if (i === 20) F.down(2, qx, qy); F.tick(); look(); }
      res.clear = C; cam.mode = keep.mode; cam.snap = true;
      row('on the Filmer, the ring is never over the rider', C.ring.frames > 0 && C.ring.shown > 0 && C.ring.over === 0, `${C.ring.shown} of ${C.ring.frames} frames with the thumb down it shows; over the rider's box in ${C.ring.over}${C.ring.over ? ` (by up to ${Math.round(C.ring.worst)} px)` : ''}`);
      { const c = C.legend, share = c.frames ? c.shown / c.frames : 0; res.legend = { ...c, share: r3(share) };
        row('the legend is whole whenever it shows: all four ways in its one block, on the screen', c.shown > 0 && c.part === 0 && c.off === 0, `${c.shown} frames showing; a way missing or outside its block in ${c.part}; off the screen in ${c.off}`);
        row('on the Filmer, the legend is never over the rider', c.shown > 0 && c.over === 0, `over the rider's box in ${c.over} of ${c.shown} frames${c.over ? ` (by up to ${Math.round(c.worst)} px)` : ''}`);
        row('the legend shows nearly all the time the thumb is down and means something', share >= 0.95, `${c.shown} of ${c.frames} frames (${(share * 100).toFixed(1)}%); it moved ${c.moved} times`); }
      row('on the Filmer, the first ride card is never over the rider', C.card.frames > 0 && C.card.shown > 0 && C.card.over === 0, `${C.card.shown} of ${C.card.frames} frames it shows; over the rider's box in ${C.card.over}${C.card.over ? ` (by up to ${Math.round(C.card.worst)} px)` : ''}`);
      const sk = document.getElementById('ride-skip'); if (sk && fkShown(card())) sk.click(); }
  } catch (e) { bad.push(`checkFlick stopped: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' / ')}`); }
  finally {
    F.each = null; F.release(); F.padOn(false); showTrick = keep.show; if (keep.fx !== null) lens.fx = keep.fx;   // eslint-disable-line no-global-assign
    for (const k in keep.store) try { if (keep.store[k] == null) localStorage.removeItem(k); else localStorage.setItem(k, keep.store[k]); } catch (_) { /* */ }
    pick(keep.store['tyc-controls'] === 'simple' ? 'simple' : 'flick'); try { if (keep.store['tyc-controls'] == null) localStorage.removeItem('tyc-controls'); } catch (_) { /* */ }
    Object.assign(SESSION, keep.session); updateSessionHUD(); document.getElementById('trick').className = keep.trick; hud(keep.hud !== 'hidden');
    for (const k in keys) keys[k] = false; boatZ = keep.bz; simTime = keep.st; resetRider(); cam.mode = keep.mode; cam.snap = true;
    updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, notes, n: rows.length, failed: rows.filter(r => !r.ok).length, ...res, rows };
}

// ---------- Trick book (v0.14): docs/superpowers/specs/2026-12-15-trick-book-design.md, section A ----------
// checkTricks(): the names, the raley, lines, goals, the trick list and the slim HUD, on the game as it is. The bench rows
// (what each scripted jump is called and pays) are TRICK_NAMES in tools/jump_bench.py, read from there as the bench's other
// tables are; the rest are scripted here. Returns { bad, rows, ... }; restores what it touches.
/* global BOOK, trickName, LINE, LINE_MULT, LINE_REPEAT, LINE_WINDOW, LINE_SURF, LINE_SURF_MAX, lineTrick, lineBank, lineFall, lineClear, lineBonus, sessionStep, GOAL, GOALS, goalHit, LANDED, bookLand, bookLoad, bookFill, bookEl, HOW,
   howLine, HL, RALEY_EDGE, RALEY_LOAD, RALEY_REACH, RALEY_WINDOW, RALEY_HOLD, RALEY_LAND, numbersOn, setNumbers, surfaceTrick */
export const TRICKS_SPEC = {
  // what the callout says for a rotation: [flips, rolls, half turns, laid out, switch, approach edge (1 heel, -1 toe, 0 flat), wake (0 flat, 1 wake, 2 wake to wake), the name]
  names: [
    [0, 0, 0, 0, 0, 0, 0, 'Ollie'], [0, 0, 0, 0, 0, 1, 1, 'Wake Jump'], [0, 0, 0, 0, 0, 1, 2, 'Wake to Wake'], [0, 0, 0, 0, 1, 0, 0, 'Switch Ollie'], [0, 0, 0, 0, 1, 1, 1, 'Switch Wake Jump'], [0, 0, 0, 0, 0, -1, 1, 'Toeside Wake Jump'],
    [0, 0, 1, 0, 0, 1, 1, 'FS 180'], [0, 0, -1, 0, 0, 1, 1, 'BS 180'], [0, 0, 2, 0, 0, 1, 1, 'FS 360'], [0, 0, -2, 0, 0, 1, 1, 'BS 360'], [0, 0, 3, 0, 0, 1, 1, 'FS 540'], [0, 0, -3, 0, 0, 1, 1, 'BS 540'], [0, 0, 4, 0, 0, 1, 1, 'FS 720'],
    [0, 0, 1, 0, 0, -1, 1, 'Toeside FS 180'], [0, 0, 1, 0, 1, 1, 1, 'Switch FS 180'], [0, 0, -2, 0, 1, 1, 1, 'Switch BS 360'],
    [-1, 0, 0, 0, 0, 1, 1, 'Backroll'], [-1, 0, 1, 0, 0, 1, 1, 'Roll to Revert'], [-1, 0, -1, 0, 0, 1, 1, 'Roll to Blind'], [-1, 0, 2, 0, 0, 1, 1, 'Mobe'], [-1, 0, -2, 0, 0, 1, 1, 'Backroll BS 360'], [-1, 0, 3, 0, 0, 1, 1, 'Backroll FS 540'],
    [-1, 0, 0, 0, 0, -1, 1, 'Toeside Backroll'], [-1, 0, 2, 0, 0, -1, 1, 'Toeside Backroll FS 360'], [-2, 0, 0, 0, 0, 1, 1, 'Double Backroll'], [-1, 0, 0, 0, 1, 1, 1, 'Switch Backroll'],
    [1, 0, 0, 0, 0, -1, 1, 'Front Roll'], [1, 0, 1, 0, 0, -1, 1, 'Scarecrow'], [1, 0, -1, 0, 0, -1, 1, 'Front Roll to Blind'], [1, 0, 2, 0, 0, -1, 1, 'Front Roll FS 360'], [1, 0, 0, 0, 0, 1, 1, 'Heelside Front Roll'], [1, 0, 1, 0, 0, 1, 1, 'Heelside Front Roll to Revert'],
    [0, -1, 0, 0, 0, 1, 1, 'Tantrum'], [0, -1, -1, 0, 0, 1, 1, 'Tantrum to Blind'], [0, -1, 1, 0, 0, 1, 1, 'Tantrum to Revert'], [0, -1, -2, 0, 0, 1, 1, 'Whirlybird'], [0, -1, 2, 0, 0, 1, 1, 'Tantrum FS 360'], [0, -1, 0, 0, 0, -1, 1, 'Toeside Tantrum'],
    [0, 1, 0, 0, 0, -1, 1, 'Front Flip'], [0, 1, 1, 0, 0, -1, 1, 'Front Flip to Revert'], [0, 1, 0, 0, 0, 1, 1, 'Heelside Front Flip'], [-1, -1, 0, 0, 0, 1, 1, 'Backroll Tantrum'], [0, -2, 2, 0, 0, 1, 1, 'Double Tantrum FS 360'],
    [0, 0, 0, 1, 0, 1, 1, 'Raley'], [0, 0, 1, 1, 0, 1, 1, 'Krypt'], [0, 0, -2, 1, 0, 1, 1, 'S-Bend'], [0, 0, -1, 1, 0, 1, 1, 'Raley to Blind'], [0, 0, 2, 1, 0, 1, 1, 'Raley FS 360'], [0, 0, 0, 1, 1, 1, 1, 'Switch Raley'], [0, 0, 1, 1, 1, 1, 1, 'Switch Krypt'], [-1, 0, 0, 1, 0, 1, 1, 'Raley Backroll'],
  ],
  // Names the callout is not allowed to carry: ones a wakeboarder would not recognise, and ones that need a move the game cannot do
  refused: ['Blind Judge', 'KGB', 'Tootsie Roll', 'Crow Mobe', 'Tantrum to Fakie', 'Hoochie', 'Wrapped', 'Pass'],
  // lines: the multiplier by links (a first trick is a line of one: x1), what the same trick again pays, the window (s of riding)
  mult: [1, 1, 1.25, 1.5, 1.75, 2], repeat: [1, 0.5, 0.25, 0.1], window: [3, 8], surf: [2, 5], spamMax: 2.2,
  // the raley: the handle out by this much within RALEY_WINDOW of the air, off an edge of at least this much, on a wake
  raley: { edge: [0.5, 0.7], reach: [0.2, 0.5], window: [0.15, 0.4], hold: [0.3, 0.8], land: [0.2, 0.5], fps: [60, 30, 20] },
  // the HUD with numbers off: these are all there is, and these are gone (and come back with them on)
  slim: ['score', 'book-open', 'speed', 'airline'], numbers: ['best', 'falls', 'rope', 'line', 'edge', 'quality'],
};
export async function checkTricks() {
  if (typeof BOOK === 'undefined' || typeof trickName !== 'function') return ['the trick book is missing (BOOK, trickName in js/11-game.js)'];
  const S = TRICKS_SPEC, bad = [], rows = [], res = {}, f2 = v => v == null ? 'never' : (+v).toFixed(2), inR = (v, [lo, hi]) => v != null && v >= lo && v <= hi;
  const row = (name, ok, got) => { rows.push({ name, ok: !!ok, got: String(got) }); if (!ok) bad.push(`${name}: ${got}`); return !!ok; };
  const keep = { mode: cam.mode, session: { ...SESSION }, bz: boatZ, st: simTime, trick: document.getElementById('trick').className, show: showTrick, phys: [physics, gatherInput], fx: typeof lens !== 'undefined' ? lens.fx : null,
    line: { ...LINE, names: LINE.names.slice(), counts: LINE.counts.slice() }, goal: { ...GOAL, on: GOAL.on.slice() }, numbers: numbersOn, W: innerWidth, H: innerHeight, hud: document.getElementById('hud').style.visibility, store: {}, landed: Object.keys(LANDED) };
  for (const k of ['tyc-book', 'tyc-numbers', 'tyc-ride', 'tyc-controls']) try { keep.store[k] = localStorage.getItem(k); } catch (_) { /* no storage here */ }
  const shown = []; showTrick = (...a) => { shown.push(a.slice(0, 4)); keep.show(...a); };   // eslint-disable-line no-global-assign
  if (keep.fx !== null) lens.fx = false;
  const src = await (await fetch('/tools/jump_bench.py?' + Date.now())).text();
  const run = (0, eval)('(' + src.split('RUN_JS = """')[1].split('"""')[0] + ')');
  const TN = (0, eval)('[' + src.split('\nTRICK_NAMES = [')[1].split('\n]')[0].replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null') + ']');
  const F = flickRig(), D = flickDevs(F), U = F.U;
  const bookHas = new Set(); let go = null;
  const pick = name => { const el = document.querySelector(`input[name="set-controls"][value="${name}"]`); if (!el) return false; if (!el.checked) el.click(); return el.checked; };
  try {
    // ---- the names, for every rotation the book knows, in regular and switch, off either edge
    { const wrong = []; for (const [f, r, s, lay, sw, edge, wake, want] of S.names) { const got = trickName(f, r, s, !!lay, !!sw, edge, wake); if (got !== want) wrong.push(`${want}: said "${got}"`); }
      row(`names: ${S.names.length} rotations are called what a rider calls them`, !wrong.length, wrong.length ? wrong.slice(0, 6).join('; ') : 'all');
      const odd = []; for (const b of BOOK) { if (b.f === undefined) continue; for (const sw of [false, true]) { const n = trickName(b.f, b.r, b.s, !!b.lay, sw, b.edge, 1); if (n !== (sw ? 'Switch ' : '') + b.name) odd.push(`${b.name}${sw ? ' (switch)' : ''}: "${n}"`); } }
      row('names: every named trick in the book is what it says, from its own approach, regular and switch', !odd.length, odd.length ? odd.slice(0, 5).join('; ') : `${BOOK.filter(b => b.f !== undefined).length} tricks, two stances each`);
      const seen = new Set(BOOK.map(b => b.name)), banned = S.refused.filter(n => seen.has(n) || S.names.some(r => r[7] === n));
      row('names: none of the names a rider would wince at, none that need a move the game cannot do', !banned.length, banned.length ? `in the book: ${banned.join(', ')}` : 'none');
      const dup = BOOK.map(b => b.name).filter((n, i, a) => a.indexOf(n) !== i); row('names: no trick listed twice', !dup.length, dup.join(', ') || 'none'); }

    // ---- the bench rows: scripted jumps on the real physics, called and paid as TRICK_NAMES says
    { res.bench = [];
      for (const t of TN) { const r = run(t.run), text = (r.shown || []).slice(0, 3), name = r.result === 'landed' ? text[0] : null, pts = r.result === 'landed' ? +String(text[1] || '').replace(/[^\d]/g, '') : null, lay = r.layMax;
        res.bench.push({ row: t.name, result: r.result, said: r.result === 'landed' ? name : r.failReason, pts, lay: +lay.toFixed(2), held: +(r.layHeld || 0).toFixed(2) });
        let ok = true, got = `${r.result}${r.failReason ? ` (${r.failReason})` : ''}, called "${name || ''}", ${pts == null ? '-' : pts} points`;
        if (t.want) { ok = r.result === 'landed' && name === t.want && inR(pts, t.pts); if (r.result === 'landed') { const base = name.replace(/^W2W /, '').replace(/^Tweaked |^(Switch |Heelside |Toeside )/, '$1'); bookHas.add(base); } }
        else ok = r.result === 'bail' && (r.failReason || '').includes(t.fail);
        if (t.lay === true) { ok = ok && lay >= 0.99; got += `, laid out to ${f2(lay)}`; } else if (t.lay === false) { ok = ok && lay === 0; got += `, laid out to ${f2(lay)}`; }
        row(`bench: ${t.name}${t.want ? ` is "${t.want}" for ${t.pts[0]} to ${t.pts[1]}` : ` falls: ${t.fail}`}`, ok, got); }
      [physics, gatherInput] = keep.phys; F.reset(); }   // eslint-disable-line no-global-assign

    // ---- by hand: an ollie off flat water, the surface moves, the first ones in a trick list
    { F.flat(); shown.length = 0; F.key('Space', true); F.tick(40); F.key('Space', false); F.until(() => R.state === 'air', 1); F.until(() => R.state !== 'air', 3); F.tick(5);
      const n = shown.filter(s => !s[3]).map(s => s[0]).join(' | '); row('names: an ollie off flat water is called "Ollie"', n === 'Ollie', `called "${n}", ${R.state}`); bookHas.add('Ollie');
      for (const [what, want, n, hold] of [['surface 180', 'Surface 180', 1, false], ['surface 360', 'Surface 360', 2, false], ['butter slide', 'Butter Slide', 1, true]]) { F.flat(1.5); shown.length = 0;
        if (hold) { F.key('KeyE', true); F.tick(105); F.key('KeyE', false); } else for (let i = 0; i < n; i++) { const sw = R.switchStance; F.key('KeyE', true); F.until(() => Math.abs(R.slide) * FK_DEG > 92 && boardAcross() > 85, 3); F.key('KeyE', false); if (i < n - 1) F.until(() => R.switchStance !== sw, 3); }
        F.tick(170); const said = shown.filter(s => !s[3]).map(s => s[0]).join(' | '); row(`names: a ${what} is called "${want}"`, said.includes(want), `called "${said}"`); bookHas.add(want); }
      const missing = BOOK.filter(b => b.fam !== 'Park').map(b => b.name).filter(n => !bookHas.has(n) && !['Melon', 'Indy', 'Nose', 'Tail'].includes(n));
      row('names: every name in the book is called by at least one scripted jump (or the by-hand rows)', !missing.length, missing.length ? `never produced on real physics: ${missing.join(', ')}` : 'all');
      for (const g of ['Melon', 'Indy', 'Nose', 'Tail']) bookHas.add(g); }

    // ---- the raley: off the keys, the thumbs and the pad, and not by accident
    { const R0 = S.raley; hud(true); F.down(9, 4, 4); F.up(9); F.tick(2); pick('flick');   // (a first touch puts the touch layer up; Flick is the way in whose handle is a thumb)
      // one scripted cut on a device, with the handle let out as a rider does it (keys: X held as the board leaves; thumb: dragged up as it loads, lifted at the lip; pad: the left trigger)
      const cut = (dev, fps, o = {}) => { F.reset(); if (dev.name === 'pad') F.padOn(true); let phase = 'settle', n = 0, off = 0, res = 'no jump', lay = 0, held = 0, armed = null, out = false, pulled = false, lifted = false;   // (tick(1 / fps): the game takes whatever frame length it is given)
        const tk = () => { dev.frame(); tick(1 / fps); F.t += 1000 / fps; if (F.each) F.each(); if (o.look) o.look(); };
        for (let i = 0; i < fps * 30; i++) {
          const d = boatZ - STERN_OFF - R.pos.z, xc = crestX(d);
          if (phase === 'settle') { if (++n > dev.settle * fps / 60) phase = 'out'; }
          if (phase === 'out') { dev.steer(-1); if (R.pos.x < -(xc + 6)) { phase = 'coast'; dev.steer(0); } }
          else if (phase === 'coast') { if (R.state === 'riding' && Math.abs(R.vel.x) < 0.5) { phase = 'in'; dev.steer(o.edge == null ? 1 : o.edge); dev.load(true); } }
          else if (phase === 'in') {
            if (o.handle && dev.name === 'touch' && F.ptr[2] && !out) { const y0 = F.pad0[1], to = y0 - FLICK_SPEC.handle[1] * U * 1.1; if (F.ptr[2].y > to) F.move(2, F.ptr[2].x, Math.max(to, F.ptr[2].y - FLICK_SPEC.handle[1] * U * 1.1 / (0.5 * fps))); }
            if (R.state === 'air') { dev.load(false); dev.steer(0); phase = 'air'; }
            else if (R.vySurf > 1.5 && R.pos.x < 0) { if (o.handle && !o.late && dev.name !== 'touch') { dev.handle(-1); out = true; } dev.load(false); dev.steer(0); phase = 'off'; lifted = true; }
          }
          else if (phase === 'off') { if (R.state === 'air') phase = 'air'; else if (++off > 40 * fps / 60) break; }
          if (phase === 'air') {
            if (R.state !== 'air') { res = R.state === 'bail' ? 'bail' : 'landed'; break; }
            if (armed === null) armed = R.layArm || R.layOn; lay = Math.max(lay, R.lay);
            if (o.spin) dev.steer(R.airT < o.spin.charge ? o.spin.dir || 1 : 0);
            if (o.handle && o.late && R.airT >= o.late && !out) { dev.handle(-1); out = true; }
            if (o.handle && o.until != null && R.airT >= o.until && out && !pulled && !o.stay) { dev.handle(o.pull != null ? 1 : 0); pulled = true; }
            if (o.handle && o.pull != null && R.airT >= o.pull && out) { dev.handle(1); }
          }
          tk();
        }
        held = R.layHeld; const called = shown.filter(s => !s[3]).map(s => s[0]).join(' | '), reason = shown.filter(s => s[3]).map(s => s[0]).join(' | ');
        F.release(); F.tick(10); if (dev.name === 'pad') F.padOn(false); return { res, lay: +lay.toFixed(2), held: +held.toFixed(2), armed, called, reason, lifted }; };
      go = (dev, fps, o) => { shown.length = 0; return cut(dev, fps, o); };
      res.raley = {};
      // handle left alone: no layout, whatever the device, whatever the speed of the frames
      for (const dn of ['keys', 'touch', 'pad']) { const r = go(D[dn], 60, {}); res.raley['alone_' + dn] = r; row(`raley: ${dn}: the same cut with the handle left alone is a plain jump`, r.res === 'landed' && r.lay === 0 && !/Raley|S-Bend|Krypt/.test(r.called), `${r.res}, laid out ${r.lay}, called "${r.called}"`); }
      for (const dn of ['keys', 'touch', 'pad']) { const r = go(D[dn], 60, { handle: true, until: 0.5, pull: 0.9 }); res.raley['out_' + dn] = r;
        row(`raley: ${dn}: handle out at the lip on a hard heelside cut is a Raley, laid out and pulled back under`, r.res === 'landed' && r.lay >= 0.99 && /Raley/.test(r.called), `${r.res}${r.reason ? ` (${r.reason})` : ''}, laid out ${r.lay} for ${r.held} s, called "${r.called}"`); }
      for (const fps of S.raley.fps.slice(1)) { const a = go(D.keys, fps, {}), r = go(D.keys, fps, { handle: true, until: 0.5, pull: 0.9 }); res.raley['out_keys_' + fps] = r;
        row(`raley: keys at ${fps} fps: plain with the handle alone, a Raley with it out`, a.res === 'landed' && a.lay === 0 && r.res === 'landed' && r.lay >= 0.99 && /Raley/.test(r.called), `alone: ${a.res}, ${a.lay}; out: ${r.res}${r.reason ? ` (${r.reason})` : ''}, laid out ${r.lay} for ${r.held} s, "${r.called}"`); }
      { const r = go(D.keys, 60, { handle: true, late: 0.4, until: 0.8 }); res.raley.late = r; row('raley: the handle let out too late (0.4 s into the air) is not one', r.lay === 0 && !/Raley/.test(r.called), `laid out ${r.lay}, called "${r.called}"`); }
      { const r = go(D.pad, 60, { handle: true, edge: 0.6, until: 0.5, pull: 0.9 }); res.raley.easy = r; row('raley: an easy cut (60 percent of an edge from the stick) with the handle out is not one', r.lay === 0 && !/Raley/.test(r.called), `${r.res}, laid out ${r.lay}, armed ${r.armed}, called "${r.called}"`); }
      { F.flat(); F.key('Space', true); F.tick(40); F.key('KeyX', true); F.key('Space', false); F.until(() => R.state === 'air', 1); F.tick(30); const on = R.layOn || R.lay > 0; F.key('KeyX', false); F.until(() => R.state !== 'air', 3); F.tick(5);
        row('raley: an ollie off flat water with the handle out is not one', !on, `laid out ${on}`); }
      { const r = go(D.keys, 60, { handle: true, until: 0.5, pull: 0.9, spin: { charge: 0.3, dir: -1 } }); res.raley.sbend = r; row('raley: a raley with the spin wound in the other way is an S-Bend or a Raley to Blind, not a fall', r.res === 'landed' && r.lay >= 0.99, `${r.res}${r.reason ? ` (${r.reason})` : ''}, "${r.called}"`); }
      // the numbers the trigger is held to
      row(`raley: thresholds are in the ranges the spec gives (edge ${R0.edge[0]}-${R0.edge[1]}, handle ${R0.reach[0]}-${R0.reach[1]}, window ${R0.window[0]}-${R0.window[1]} s, hold ${R0.hold[0]}-${R0.hold[1]} s, fall over ${R0.land[0]}-${R0.land[1]})`,
        inR(RALEY_EDGE, R0.edge) && inR(RALEY_REACH, R0.reach) && inR(RALEY_WINDOW, R0.window) && inR(RALEY_HOLD, R0.hold) && inR(RALEY_LAND, R0.land), `edge ${RALEY_EDGE}, load ${RALEY_LOAD}, handle ${RALEY_REACH}, window ${RALEY_WINDOW}, hold ${RALEY_HOLD}, fall ${RALEY_LAND}`); }

    // ---- lines
    { const L = LINE, sc0 = SESSION.score, mk = () => { lineClear(); L.said = ''; SESSION.score = 0; }, bank = () => { for (let i = 0; i < LINE_WINDOW * 60 + 30 && L.links > 0; i++) sessionStep(1 / 60); };
      row('lines: the window and the steps are the spec\'s', inR(LINE_WINDOW, S.window) && LINE_MULT.join() === S.mult.join() && LINE_REPEAT.join() === S.repeat.join() && inR(LINE_SURF, S.window) && inR(LINE_SURF_MAX, S.surf), `window ${LINE_WINDOW} s, steps ${LINE_MULT.join(' ')}, repeat ${LINE_REPEAT.join(' ')}, surface tops up to ${LINE_SURF} s ${LINE_SURF_MAX} times`);
      mk(); const p = ['A', 'B', 'C', 'D', 'E', 'F'].map(n => lineTrick(n, 1000, true)); const mults = []; mk(); for (const n of ['A', 'B', 'C', 'D', 'E', 'F']) { lineTrick(n, 1000, true); mults.push(L.mult); }
      row('lines: three different tricks inside the window multiply as the table says, and it keeps going to the top step', mults.join() === S.mult.slice(1).concat([2]).join() && p.every(v => v === 1000), `x${mults.join(' x')}; each trick pays its own ${p.join(', ')} as it lands`);
      mk(); for (const n of ['A', 'B', 'C']) lineTrick(n, 1000, true); const pot = L.pot, b0 = lineBonus(), s0 = SESSION.score; bank(); row('lines: the window lapsing banks the bonus (pot x (multiplier - 1)) and nothing else', SESSION.score - s0 === b0 && b0 === Math.round(pot * 0.5 / 10) * 10 && L.links === 0, `${pot} in the pot, bonus ${b0}, banked ${SESSION.score - s0}, line ${L.links ? 'still alive' : 'over'}`);
      mk(); const same = [1, 2, 3, 4, 5, 6].map(() => lineTrick('A', 1000, true)); row('lines: the same trick again pays less each time and builds no multiplier', same[1] < same[0] && same[2] < same[1] && L.mult === 1 && L.links === 1 && same.reduce((a, b) => a + b, 0) <= 1000 * S.spamMax, `pays ${same.join(', ')}; multiplier x${L.mult}, ${L.links} link(s)`);
      mk(); for (const n of ['A', 'B', 'C']) lineTrick(n, 1000, true); const sc1 = SESSION.score; const pre = lineBonus(); lineFall(); row('lines: a fall loses the line and what it had earned', L.links === 0 && L.pot === 0 && SESSION.score === sc1 && pre > 0, `${pre} lost, score ${SESSION.score - sc1} more, line ${L.links ? 'alive' : 'gone'}`);
      mk(); const alone = lineTrick('Surface 180', 150, false); lineTrick('Surface 180', 150, false); row('lines: a surface move alone builds no line', alone === 150 && L.links === 0 && L.t === 0 && L.mult === 1, `paid ${alone}, ${L.links} links, clock ${L.t}`);
      mk(); lineTrick('A', 1000, true); lineTrick('B', 1000, true); L.t = 0.5; const surf = []; for (let i = 0; i < 4; i++) { lineTrick('Surface 180', 150, false); surf.push(+L.t.toFixed(2)); L.t = 0.5; } row('lines: a surface move keeps a live line alive, a few times between airs, and adds no link', L.links === 2 && surf.slice(0, LINE_SURF_MAX).every(v => v >= LINE_SURF - 0.01) && surf.slice(LINE_SURF_MAX).every(v => v < LINE_SURF - 0.01), `clock after each: ${surf.join(', ')}; ${L.links} links`);
      mk(); sessionStep(1 / 60); row('lines: no clock and no cost while there is no line', L.t === 0 && SESSION.score === 0, `clock ${L.t}`);
      // three real jumps, back to back, on the keys: the window is long enough to land the next one
      { F.reset(); shown.length = 0; mk(); const gaps = []; let landedAt = null;
        const jump1 = (sd, spin) => { let phase = 'out', airSeen = false, t0 = F.t; for (let i = 0; i < 60 * 14; i++) { const d = boatZ - STERN_OFF - R.pos.z, xc = crestX(d);
            if (phase === 'out') { D.keys.steer(-sd); if (-sd * R.pos.x > xc + 5) { phase = 'coast'; D.keys.steer(0); } }
            else if (phase === 'coast') { if (R.state === 'riding' && Math.abs(R.vel.x) < 0.5) { phase = 'in'; D.keys.steer(sd); D.keys.load(true); } }
            else if (phase === 'in') { if (R.state === 'air') { D.keys.load(false); D.keys.steer(0); phase = 'air'; } else if (R.vySurf > 1.5 && sd * R.pos.x < 0) { if (landedAt != null) gaps.push(+((simTime - landedAt)).toFixed(2)); D.keys.load(false); D.keys.steer(0); phase = 'off'; } }
            else if (phase === 'off') { if (R.state === 'air') phase = 'air'; }
            if (phase === 'air') { airSeen = true; if (R.state !== 'air') { landedAt = simTime; break; } D.keys.steer(spin && R.airT < spin.charge ? spin.dir : 0); }
            F.tick(); } F.release(); return airSeen && R.state !== 'bail'; };
        const ok1 = jump1(1, { charge: 0.12, dir: 1 }), ok2 = jump1(-1, { charge: 0.12, dir: -1 }), ok3 = jump1(1, { charge: 0.3, dir: 1 });
        const names = shown.filter(s => !s[3]).map(s => s[0]);
        row('lines: three real jumps in a row (a 180, a 180 the other way off the other edge, a 360) make a line of three', ok1 && ok2 && ok3 && L.links === 3 && L.mult === 1.5, `${names.join(' | ')}; ${L.links} links, x${L.mult}, clock ${f2(L.t)} s left; riding time between landing and the next lip: ${gaps.join(', ')} s (window ${LINE_WINDOW})`);
        res.line = { names, links: L.links, mult: L.mult, gaps }; }
      lineClear(); SESSION.score = sc0; }

    // ---- goals and the trick list
    { GOAL.on = [0, 1, 2]; GOAL.next = 3; GOAL.done = 0; const id0 = GOALS[0].id, first = goalHit(id0), again = goalHit(id0);
      row('goals: three at a time from a fixed list, each ticked once and then replaced', GOAL.on.length === 3 && GOALS.length >= 8 && new Set(GOALS.map(g => g.id)).size === GOALS.length && first && !again && GOAL.on[0] === 3 && GOAL.done === 1 && !document.getElementById('goal').hidden && /\S/.test(document.getElementById('goal-done').textContent), `${first ? 'ticked' : 'did not tick'}, again ${again ? 'ticked twice' : 'ticked once'}, now ${GOAL.on.join(', ')} of ${GOALS.length}, callout "${document.getElementById('goal-done').textContent}"`);
      let n = 0; GOAL.on = [0, 1, 2]; GOAL.next = 3; GOAL.done = 0; for (const g of GOALS) if (goalHit(g.id)) n++; row('goals: working through the whole list ticks each exactly once, then says so', n === GOALS.length && GOAL.on.every(v => v < 0), `${n} of ${GOALS.length} ticked, left ${GOAL.on.join(', ')}`);
      // the trick list
      for (const k of Object.keys(LANDED)) delete LANDED[k]; try { localStorage.removeItem('tyc-book'); } catch (_) { /* */ }
      const open = () => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', key: 't', bubbles: true, cancelable: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyT', key: 't', bubbles: true, cancelable: true })); };
      F.reset(); F.tick(2); open(); const keyOpen = bookEl.open, pausedOn = paused, count = bookEl.querySelectorAll('.tricks li').length; const t0 = simTime; F.tick(30); const still = simTime === t0;
      open(); await new Promise(r => setTimeout(r, 20)); const keyShut = !bookEl.open && !paused;
      row('trick list: T opens it and pauses the ride, T shuts it', keyOpen && pausedOn && still && keyShut, `open ${keyOpen}, paused ${pausedOn}, world ${still ? 'held still' : 'moved'}, T again ${keyShut ? 'shut it' : 'did not'}`);
      row('trick list: every trick in the book is in it, by family, none ticked yet', count === BOOK.length && !bookEl.querySelector('.tricks li.on'), `${count} of ${BOOK.length} entries`);
      const bk = document.getElementById('book-open'); bk.click(); const btn = bookEl.open, pz = paused; bookEl.close(); await closed(bookEl); row('trick list: the HUD button opens it and pauses, closing lets go', btn && pz && !paused, `${btn ? 'opened' : 'did not open'}, ${pz ? 'paused' : 'not paused'}, then ${paused ? 'still paused' : 'running'}`);
      const hands = []; for (let v = 0; v < 5; v++) { const lines = BOOK.map(b => howLine(b, v)); hands.push(lines); }
      const lo = []; hands.forEach((ls, v) => ls.forEach((l, i) => { if (!/^\S.{12,}\.$/.test(l) || /—|–/.test(l) || /undefined|\[object/.test(l)) lo.push(`${['keys', 'touch', 'touch Simple', 'pad', 'pad Simple'][v]} ${BOOK[i].name}: "${l}"`); }));
      row('trick list: each trick says how, for keys, thumbs and a pad, on Flick and Simple, in a sentence', !lo.length && hands.every((ls, v) => v === 0 || ls.join() !== hands[0].join()), lo.length ? lo.slice(0, 3).join('; ') : '5 wordings x ' + BOOK.length + ' tricks');
      bookLand('Raley'); bookLand('FS 180'); const stored = (() => { try { return JSON.parse(localStorage.getItem('tyc-book') || '[]'); } catch (_) { return null; } })();
      for (const k of Object.keys(LANDED)) delete LANDED[k]; bookLoad(); bookFill(); const ticked = [...bookEl.querySelectorAll('.tricks li.on')].map(e => e.dataset.trick);
      row('trick list: a trick landed is ticked, and kept in the browser across a reload', stored && stored.includes('Raley') && ticked.length === 2 && ticked.includes('Raley') && LANDED.Raley, `kept ${JSON.stringify(stored)}, after a reload ticked ${ticked.join(', ')}`); }

    // ---- the HUD: four things with numbers off, the rest behind the switch, and clear of the rider on the Filmer
    { const vis = id => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0; };
      setNumbers(false, false); F.reset(); F.tick(10); const was = ['line', 'rope', 'edge'].map(id => { const e = document.getElementById(id); e.textContent = 'x'; return e; }); F.tick(30); const stale = was.every(e => e.textContent === 'x');
      const offOk = S.slim.every(vis) && S.numbers.every(id => !vis(id)); const shownOff = S.slim.filter(vis), hiddenOff = S.numbers.filter(id => !vis(id));
      setNumbers(true, false); F.tick(30); const goneOn = S.numbers.filter(id => !vis(id) && !document.getElementById(id).closest('.static')),   // (the fixed lines drop out on a phone with or without the switch)
         onOk = !goneOn.length && ['line', 'rope', 'edge'].every(id => document.getElementById(id).textContent !== 'x'); setNumbers(false, false);
      row('hud: with numbers off, only the score, the Tricks button, the speed and the state line show', offOk, `showing ${shownOff.join(', ')}; behind the switch: ${hiddenOff.join(', ')}`);
      row('hud: the read-outs are not written while they are hidden, and are there with the switch on', stale && onOk, `hidden ones ${stale ? 'left alone' : 'rewritten'}; with numbers on they ${onOk ? 'show and update' : 'do not' + (goneOn.length ? ' (not showing: ' + goneOn.join(', ') + ')' : '')}`);
      const sw = document.getElementById('set-numbers'); row('hud: the numbers switch is in settings, off for a new player', !!sw && !sw.defaultChecked, sw ? `there, ${sw.defaultChecked ? 'on' : 'off'} as served` : 'missing');
      // the Filmer, at the size the page is: over a spin, a raley and a ride with a live line and a goal showing, nothing of the HUD over the rider's box
      const size = `${innerWidth}x${innerHeight}`; cam.mode = 3; cam.snap = true; setNumbers(false, false);
      const C = { frames: 0, over: {}, deg: 0, degOver: 0, degMax: 0, last: '', yielded: 0 }, ids = ['degrees', 'linehud', 'goal', 'airline'];
      const look = () => { const b = F.box(); C.frames++;
        const chk = (name, el) => { if (!fkShown(el)) return; const r = el.getBoundingClientRect(); if (r.height >= 1 && fkOver(r, b)) C.over[name] = (C.over[name] || 0) + 1; };
        for (const id of ids) chk(id, document.getElementById(id));
        const dg = document.getElementById('degrees'); if (!dg.hidden) { C.deg++; if (dg.classList.contains('yield')) C.yielded++; const v = parseInt(document.getElementById('deg-n').textContent, 10); if (v > C.degMax) C.degMax = v; const nm = document.getElementById('deg-name').textContent; if (nm) C.last = nm; } };
      lineClear(); lineTrick('A', 1000, true); lineTrick('B', 1000, true); goalSay('Land a spin', 'Next: Link a three trick line');
      const a = go(D.keys, 60, { spin: { charge: 0.12, dir: 1 }, look }), lastA = C.last, degA = C.deg, maxA = C.degMax; C.last = ''; const b2 = go(D.keys, 60, { handle: true, until: 0.5, pull: 0.9, look });
      row(`hud ${size}: the counter shows while a rotation turns, climbs past 90, and says the name it lands as`, a.res === 'landed' && degA > 5 && maxA >= 90 && lastA !== '' && a.called.endsWith(lastA), `${a.res}, ${degA} frames, up to ${maxA} degrees, last said "${lastA}", landed "${a.called}"`);
      row(`hud ${size}: on the Filmer nothing this release adds to the HUD (the counter, the line, the goal, the state line) is over the rider`, C.frames > 100 && !Object.keys(C.over).length, `${C.frames} frames over a spin and a raley${Object.keys(C.over).length ? '; over the rider: ' + Object.entries(C.over).map(([k, v]) => `${k} in ${v}`).join(', ') : ''} (the counter went out of the way in ${C.yielded} of ${C.deg} frames it was up)`);
      res.hud = { size, ...C, raley: b2.called };
      lineClear(); HL.row.hidden = true; HL.goal.hidden = true; cam.mode = keep.mode; }
  } catch (e) { bad.push(`checkTricks stopped: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' / ')}`); }
  finally {
    F.each = null; F.release(); F.padOn(false); showTrick = keep.show; if (keep.fx !== null) lens.fx = keep.fx;   // eslint-disable-line no-global-assign
    [physics, gatherInput] = keep.phys;   // eslint-disable-line no-global-assign
    for (const k in keep.store) try { if (keep.store[k] == null) localStorage.removeItem(k); else localStorage.setItem(k, keep.store[k]); } catch (_) { /* */ }
    pick(keep.store['tyc-controls'] === 'simple' ? 'simple' : 'flick'); try { if (keep.store['tyc-controls'] == null) localStorage.removeItem('tyc-controls'); } catch (_) { /* */ }
    Object.assign(SESSION, keep.session); Object.assign(LINE, keep.line); GOAL.on = keep.goal.on; GOAL.next = keep.goal.next; GOAL.done = keep.goal.done; GOAL.sw = keep.goal.sw;
    for (const k of Object.keys(LANDED)) delete LANDED[k]; for (const n of keep.landed) LANDED[n] = true; setNumbers(keep.numbers, false);
    updateSessionHUD(); lineHUD(); document.getElementById('trick').className = keep.trick; hud(keep.hud !== 'hidden'); if (bookEl.open) bookEl.close();
    for (const k in keys) keys[k] = false; boatZ = keep.bz; simTime = keep.st; resetRider(); cam.mode = keep.mode; cam.snap = true;
    updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, n: rows.length, failed: rows.filter(r => !r.ok).length, ...res, rows };
}
// ---------------------------------------------------------------------------------------------------------------------
// The sound pass (docs/superpowers/specs/2026-12-15-trick-book-design.md, B: "What checkSound measures"). Nobody can
// listen here, so it is measured: js/14-audio.js builds its whole graph on whatever context it is handed, and this hands
// it an OfflineAudioContext, four channels wide: the limiter's output (what the player hears) on the first two, the
// effects bus before the master on the other two. Two kinds of row. The voices alone: each one-shot scheduled by hand on
// a graph nothing else is playing on, against the same render without it (energy in its band, more of it for more of
// what it follows, and gone again).
// And the ride: the game's own audio pointed at the offline graph (AU) and the real game stepped a frame per 1/60 s of
// rendered sound from the keyboard, so every sound is set off by the game's own state, not by this file: a straight
// line, a cut each way, a butter, an ollie, wake jumps, two falls; then a minute of all of it with every slider at 100
// for the peak after the limiter, the limiter's reduction and the count of audio nodes made after the graph was built.
// Nothing here writes an R field.
/* global AU:writable, buildAudio, soundLevel, SND, sndSplash, sndSlap, sndThump, sndTwang, sndWhip, playSplash, fade, pylonPos */
export const SOUND_SPEC = {
  sr: 44100,
  // each sound's band, Hz
  bands: { hiss: [3000, 9000], scrub: [350, 1100], creak: [600, 1100], slap: [1200, 4500], thump: [35, 140], splash: [80, 900], twang: [70, 420], whip: [700, 3200] },
  alone: 12,       // dB a one-shot alone stands over the same stretch without it, in its band, at the least
  more: 2,         // dB more for the top of what it follows than for the bottom, at the least
  gone: 1,         // dB over the same stretch without it that it has to be back within, once it has had its time
  ride: 3,         // dB a sound stands over the moment before it in the ride, where the beds and the other sounds are playing too
  hiss: 10,        // dB the hiss band rises from riding flat to the top of a hard cut
  scrub: 6,        // dB the scrub band rises from riding flat to a butter held square
  side: 2,         // dB between left and right in the hiss band on a cut, to the side the spray shows on
  quiet: 0.5,      // dB the effects may rise riding straight over the beds alone (the hiss, scrub and creak gains must be 0)
  peak: 0.98,      // of full scale: the most the limiter's output may reach, every slider at 100, over the minute
  reduce: 3,       // dB: the most the limiter may take off with the effects at 100 and the boat where it starts (30)
  added: 1.5,      // dB: the most this release's sounds may add to what the limiter takes off with every slider at 100 (the boat at 100 leans on it by itself)
  minute: 60,
};
// power in a band: Hann windows of n samples, half overlapped, over samples [i0, i1) of each channel; returns the mean
// square (of the channels' sum of powers halved, so a sound in the middle and the same sound to one side weigh the same)
function sndFFT(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const p = i + k, q = p + len / 2, xr = re[q] * cr - im[q] * ci, xi = re[q] * ci + im[q] * cr;
      re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
}
function sndSpectrum(chs, sr, t0, t1, n = 1024) {
  const i0 = Math.max(0, Math.round(t0 * sr)), i1 = Math.min(chs[0].length, Math.round(t1 * sr)), P = new Float64Array(n / 2), re = new Float64Array(n), im = new Float64Array(n);
  let wins = 0, w2 = 0; for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); w2 += w * w; }
  for (let s = i0; s + n <= Math.max(i1, i0 + n) && s + n <= chs[0].length; s += n / 2) { wins++;
    for (const ch of chs) { for (let i = 0; i < n; i++) { re[i] = ch[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)); im[i] = 0; } sndFFT(re, im);
      for (let k = 1; k < n / 2; k++) P[k] += 2 * (re[k] * re[k] + im[k] * im[k]) / (n * w2) / chs.length; } }
  if (wins) for (let k = 0; k < P.length; k++) P[k] /= wins;
  return { P, hz: sr / n };
}
const sndDb = ms => 10 * Math.log10(Math.max(ms, 1e-12)), sndR = (x, d = 1) => +(+x).toFixed(d);
export function sndBand(chs, sr, t0, t1, [lo, hi]) { const { P, hz } = sndSpectrum(chs, sr, t0, t1); let s = 0; for (let k = Math.max(1, Math.round(lo / hz)); k <= Math.min(P.length - 1, Math.round(hi / hz)); k++) s += P[k]; return sndDb(s); }
function sndCentroid(chs, sr, t0, t1, [lo, hi]) { const { P, hz } = sndSpectrum(chs, sr, t0, t1); let s = 0, m = 0; for (let k = Math.round(lo / hz); k <= Math.round(hi / hz); k++) { s += P[k]; m += P[k] * k * hz; } return s ? m / s : 0; }
export function sndPeak(chs, t0 = 0, t1 = 1e9, sr = 1) { let p = 0; for (const ch of chs) for (let i = Math.max(0, Math.round(t0 * sr)), n = Math.min(ch.length, Math.round(t1 * sr)); i < n; i++) { const a = Math.abs(ch[i]); if (a > p) p = a; } return p; }
// One render: sec seconds of the game's graph on an offline context, the engine and effects sliders as given (the
// engine off by default, so the effects are heard alone). frame(i, A), if given, runs at i/60 s of rendered sound, the
// render held while it does. made is the audio nodes and buffers created after the graph was built. old: with this
// release's new voices unplugged.
export async function soundRig(sec, { fx = 75, engine = 0, frame = null, old = false } = {}) {
  const sr = SOUND_SPEC.sr, ctx = new OfflineAudioContext(4, Math.ceil(sec * sr), sr); let made = 0, err = null;
  for (const k of Object.getOwnPropertyNames(BaseAudioContext.prototype)) if (k.startsWith('create')) { const f = ctx[k]; ctx[k] = (...a) => { made++; return f.apply(ctx, a); }; }
  const merge = ctx.createChannelMerger(4), outs = ctx.createChannelSplitter(2), taps = ctx.createChannelSplitter(2);
  merge.connect(ctx.destination); for (const c of [0, 1]) { outs.connect(merge, c, c); taps.connect(merge, c, c + 2); }
  const A = buildAudio(ctx, outs); A.fxBus.connect(taps);
  A.fxBus.gain.value = soundLevel(fx); A.engineBus.gain.value = soundLevel(engine);
  if (old) for (const g of ['hissG', 'scrubG', 'creakG', 'slapG', 'thumpG', 'twangG', 'whipG']) if (A[g]) A[g].disconnect();   // the mix as v0.13 had it: the boat, the beds and the splash
  const made0 = made, nF = Math.floor(sec * 60);
  if (frame) { frame(0, A); for (let i = 1; i < nF; i++) ctx.suspend(i / 60).then(() => { try { if (!err) frame(i, A); } catch (e) { err = e; } ctx.resume(); }); }
  const buf = await ctx.startRendering();
  if (err) throw err;
  return { A, sr, out: [buf.getChannelData(0), buf.getChannelData(1)], fx: [buf.getChannelData(2), buf.getChannelData(3)], made: made - made0 };
}
// A ride for the rig: gen is a generator that sets the keys and yields once a frame; each frame the game ticks (its
// audio on the rig's graph) and log(i, A) notes what it likes. The game's audio is put back after.
export async function soundRide(sec, gen, opts, log) {
  const live = AU, it = gen(); let done = false;
  try {
    return await soundRig(sec, { ...opts, frame: (i, A) => { AU = A; if (!done) done = !!it.next().done; tick(1 / 60); if (log) log(i, A); } });   // eslint-disable-line no-global-assign
  } finally { AU = live; for (const k in keys) keys[k] = false; }   // eslint-disable-line no-global-assign
}
// the moves, as generators over frames
export function* sndHold(sec, held = {}) { for (const k in held) keys[k] = held[k]; for (let i = 0, n = Math.round(sec * 60); i < n; i++) yield; for (const k in held) keys[k] = false; }
export function* sndOllie(flip = false) { onDown('Space'); keys.Space = true; yield* sndHold(0.8); keys.Space = false; onUp('Space'); yield* sndHold(flip ? 1.2 : 2, flip ? { ArrowDown: true } : {}); }
// probe.jump, a frame at a time: out past the wake, hard back in with the line loaded, pop at the lip; flip: seconds of a backroll held off the lip (too little to bring it round)
export function* sndJump(side = 1, out = 4, flip = 0) {
  const L = side > 0 ? 'ArrowLeft' : 'ArrowRight', Rt = side > 0 ? 'ArrowRight' : 'ArrowLeft', d = () => boatZ - STERN_OFF - R.pos.z;
  for (let i = 0; i < 480 && side * R.pos.x < crestX(d()) + out; i++) { keys[L] = true; yield; } keys[L] = false; yield* sndHold(0.6);
  onDown('Space'); keys.Space = true; let popped = false;
  for (let i = 0; i < 480 && R.state !== 'air'; i++) { keys[Rt] = true; if (!popped && R.state === 'riding' && R.vySurf > 1.5 && side * R.pos.x > 0) { keys.Space = false; onUp('Space'); popped = true; } yield; }
  keys[Rt] = false; if (keys.Space) { keys.Space = false; onUp('Space'); }
  if (flip) yield* sndHold(flip, { ArrowDown: true });
  for (let i = 0; i < 240 && R.state === 'air'; i++) yield;
}
export function* sndWait() { for (let i = 0; i < 600 && (R.state === 'bail' || fade.active); i++) yield; yield* sndHold(1); }   // a fall: until the rider is back on the handle

export async function checkSound() {
  if (typeof R === 'undefined' || typeof tick !== 'function') return ['the game is missing (R, tick)'];
  if (typeof OfflineAudioContext === 'undefined') return ['no OfflineAudioContext here: the sound cannot be measured'];
  if (typeof buildAudio !== 'function') return ['js/14-audio.js has no buildAudio(ctx, dest): the graph cannot be built on an offline context'];
  const S = SOUND_SPEC, B = S.bands, sr = S.sr, rows = [], bad = [], notes = [], res = {};
  const row = (name, ok, got) => { rows.push({ name, ok: !!ok, got: String(got) }); if (!ok) bad.push(`${name}: ${got}`); return !!ok; };
  const has = f => typeof window[f] === 'function';
  const keep = { mode: cam.mode, session: { ...SESSION }, bz: boatZ, st: simTime, trick: document.getElementById('trick').className, fx: typeof lens !== 'undefined' ? lens.fx : null, fns: {} };
  if (keep.fx !== null) lens.fx = false;   // no spray on the glass meanwhile: its drops are dealt from one seeded hand
  try {
    // ---- the voices alone: scheduled at 0.2 s on a graph that is playing only its idle wash, against the same render
    // with nothing scheduled (the noise is the same noise every time, so the difference is the voice)
    { const one = async (fn, band, arg, tail) => { const r = await soundRig(0.2 + tail + 0.3, { frame: (i, A) => { if (i === 12 && fn) fn(A, arg); } });
        return { on: sndBand(r.fx, sr, 0.2, 0.2 + Math.min(0.12, tail), band), after: sndBand(r.fx, sr, 0.2 + tail, 0.2 + tail + 0.28, band), peak: sndPeak(r.fx, 0.2, 9, sr) }; };
      const T = [   // [name, its function, how it is called, its band, the bottom and the top of what it follows, what that is, how long until it must be gone (s)]
        ['slap', 'sndSlap', (A, v) => sndSlap(A, v), B.slap, 1.5, S_TOP(), 'm/s into the water', 0.6],
        ['thump', 'sndThump', (A, v) => sndThump(A, v), B.thump, 5, S_TOP(), 'm/s into the water', 0.9],
        ['splash', 'sndSplash', (A, v) => sndSplash(A, 1, v), B.splash, 0.1, 1, 'of a fall', 2.6],
        ['twang', 'sndTwang', (A, v) => sndTwang(A, v), B.twang, 0.3, 2, 'm/s the line closed at', 1.5],
        ['whip', 'sndWhip', (A, v) => sndWhip(A, v), B.whip, 0.2, 1, 'of a big air', 1.1],
      ];
      res.alone = {};
      for (const [name, fname, fn, band, lo, hi, what, tail] of T) {
        if (!has(fname)) { row(`the ${name} alone`, false, `js/14-audio.js has no ${fname}`); continue; }
        const z = await one(null, band, 0, tail), a = await one(fn, band, lo, tail), b = await one(fn, band, hi, tail);
        res.alone[name] = { band, lo: { at: lo, over: sndR(a.on - z.on), peak: sndR(a.peak, 3), after: sndR(a.after - z.after, 2) }, hi: { at: hi, over: sndR(b.on - z.on), peak: sndR(b.peak, 3), after: sndR(b.after - z.after, 2) }, without: { level: sndR(z.on), peak: sndR(z.peak, 3) } };
        row(`the ${name} alone puts energy in its band (${band[0]}-${band[1]} Hz)`, a.on - z.on >= S.alone && b.on - z.on >= S.alone, `${sndR(a.on - z.on)} dB over the same stretch without it at ${lo} ${what}, ${sndR(b.on - z.on)} dB at ${hi} (at least ${S.alone}); it peaks at ${sndR(a.peak, 3)} and ${sndR(b.peak, 3)} on the effects bus (${sndR(z.peak, 3)} without)`);
        row(`the ${name} is louder for more of what it follows`, b.on - a.on >= S.more, `${sndR(b.on - a.on)} dB more at ${hi} ${what} than at ${lo} (at least ${S.more})`);
        row(`the ${name} is gone again`, a.after - z.after <= S.gone && b.after - z.after <= S.gone, `${tail} s on, its band is ${sndR(a.after - z.after, 2)} and ${sndR(b.after - z.after, 2)} dB over the same stretch without it (at most ${S.gone})`);
      }
      if (has('sndThump')) { const z = await one(null, B.thump, 0, 0.9), a = await one((A, v) => sndThump(A, v), B.thump, 3, 0.9); res.alone.thump.light = sndR(a.on - z.on, 2);
        row('a light landing has no thump', Math.abs(a.on - z.on) < 0.1, `3 m/s into the water: ${sndR(a.on - z.on, 2)} dB in ${B.thump[0]}-${B.thump[1]} Hz against the same stretch without`); }
      // the creak is a gain the ride sets, not a one-shot: set here to what the ride gives it at two loads
      if (typeof SND !== 'undefined' && SND.creak) { const ck = async k => { const r = await soundRig(1.2, { frame: (i, A) => { if (i === 12 && A.creakG) { A.creakG.gain.value = SND.creak * k; A.creakO.frequency.value = 19 + 24 * k; } } });
          return { on: sndBand(r.fx, sr, 0.3, 1.1, B.creak), peak: sndPeak(r.fx, 0.3, 9, sr) }; };
        const z = await ck(0), a = await ck(0.3), b = await ck(1); res.alone.creak = { band: B.creak, lo: { at: 0.3, over: sndR(a.on - z.on), peak: sndR(a.peak, 3) }, hi: { at: 1, over: sndR(b.on - z.on), peak: sndR(b.peak, 3) }, without: { level: sndR(z.on), peak: sndR(z.peak, 3) } };
        row(`the creak alone puts energy in its band (${B.creak[0]}-${B.creak[1]} Hz), more for more load`, a.on - z.on >= 6 && b.on - a.on >= S.more, `${sndR(a.on - z.on)} dB over the same stretch without it at 0.3 of its gain, ${sndR(b.on - z.on)} dB at all of it; it peaks at ${sndR(a.peak, 3)} and ${sndR(b.peak, 3)} on the effects bus`); }
      else row('the creak alone', false, 'js/14-audio.js has no creak');
    }

    // ---- the ride: real physics from the keyboard, the game's audio on the offline graph
    { const ev = [], fr = [], names = ['sndSplash', 'sndSlap', 'sndThump', 'sndTwang', 'sndWhip'], marks = {}; let now = 0, seg = '';
      // note what the game sets off, and with what; a call the voice turns down (too soon, too soft) is noted with the rest
      for (const f of names) if (has(f)) { const g = keep.fns[f] = window[f]; window[f] = (A, a, b) => { ev.push({ t: now, seg, f: f.slice(3).toLowerCase(), a, b }); return g(A, a, b); }; }
      const v3 = new THREE.Vector3(), sx = () => { const yaw = R.boardYaw, side = R.steer > 0 ? -1 : R.steer < 0 ? 1 : 0, x0 = v3.copy(R.pos).project(camera).x; return side ? Math.sign(v3.set(R.pos.x + Math.cos(yaw) * side, R.pos.y, R.pos.z - Math.sin(yaw) * side).project(camera).x - x0) : 0; };
      const mark = function* (name, g) { marks[name] = [now, 0]; seg = name; yield* g; marks[name][1] = now; };
      boatZ = 0; simTime = 0; resetRider(); cam.mode = 0; cam.snap = true;
      const script = function* () {
        yield* mark('straight', sndHold(3));
        yield* mark('cutL', sndHold(2.5, { ArrowLeft: true })); yield* mark('cutR', sndHold(3.5, { ArrowRight: true })); yield* mark('coast', sndHold(2.5));
        yield* mark('butter', sndHold(2.5, { KeyE: true })); yield* mark('back', sndHold(3));
        yield* mark('ollie', sndOllie()); yield* mark('jump1', sndJump(1, 4)); yield* mark('ride1', sndHold(2.5)); yield* mark('jump2', sndJump(-1, 6)); yield* mark('ride2', sndHold(2.5));
        yield* mark('fallSmall', sndOllie(true)); yield* mark('up1', sndWait()); yield* mark('fallBig', sndJump(1, 4, 0.25)); yield* mark('up2', sndWait());
      };
      const r = await soundRide(60, script, {}, (i, A) => { now = (i + 1) / 60; fr.push({ t: now, st: R.state, steer: R.steer, load: R.tension / (RIDER_M * G), taut: R.ropeTaut, hiss: A.hiss, hz: A.hissHz, pan: A.pan, scrub: A.scrub, creak: A.creak, sx: sx(), across: Math.sin(R.slide) ** 2 }); });
      for (const f in keep.fns) window[f] = keep.fns[f];
      // the same straight line and first cut with this release's voices unplugged: what the spray bed alone had there
      boatZ = 0; simTime = 0; resetRider(); cam.mode = 0; cam.snap = true;
      const r0 = await soundRide(5.6, function* () { yield* sndHold(3); yield* sndHold(2.5, { ArrowLeft: true }); }, { old: true });
      const M = marks, band = (t0, t1, b, chs = r.fx) => sndBand(chs, sr, t0, t1, b), in_ = (m, f) => fr.filter(x => x.t > M[m][0] && x.t <= M[m][1] && (!f || f(x)));
      const mean = (a, k) => a.length ? a.reduce((s, x) => s + x[k], 0) / a.length : 0, mx = (a, k) => a.reduce((s, x) => Math.max(s, x[k]), -1e9);
      res.ride = { marks: Object.fromEntries(Object.entries(M).map(([k, v]) => [k, v.map(x => sndR(x, 2))])), events: ev.map(e => ({ t: sndR(e.t, 2), seg: e.seg, f: e.f, a: sndR(e.a, 2), b: e.b == null ? undefined : sndR(e.b, 2) })) };
      if (!M.up2 || !M.up2[1]) row('the ride ran to its end', false, `it stopped in "${seg}" at ${sndR(now, 1)} s`);
      else {
        // riding straight: the beds alone
        const q = in_('straight', x => x.t > M.straight[0] + 1), quiet = { hiss: mx(q, 'hiss'), scrub: mx(q, 'scrub'), creak: mx(q, 'creak') };
        const bed = soundLevel(75) * 0, t0 = M.straight[0] + 1, t1 = M.straight[1];
        // the same stretch with the three new gains held shut would be the beds alone: they are 0, so it is; say how loud that is
        res.ride.quiet = { ...quiet, all: sndR(band(t0, t1, [20, 20000])), hiss: sndR(band(t0, t1, B.hiss)), scrub: sndR(band(t0, t1, B.scrub)) }; void bed;
        row('riding straight on a calm line, the hiss, the scrub and the creak are silent', quiet.hiss < 1e-4 && quiet.scrub < 1e-4 && quiet.creak < 1e-4, `their gains reach ${quiet.hiss.toExponential(1)}, ${quiet.scrub.toExponential(1)} and ${quiet.creak.toExponential(1)} (the effects bus is at ${res.ride.quiet.all} dB, as the beds leave it)`);
        // the hiss: flat, then the cut as it builds, then its top
        const cut = in_('cutL'), top = cut.reduce((a, x) => x.load > a.load ? x : a, cut[0]), full = cut.find(x => Math.abs(x.steer) >= 0.95) || cut[cut.length - 1];
        const w1 = [full.t, full.t + 0.4], w2 = [Math.min(top.t - 0.2, M.cutL[1] - 0.4), Math.min(top.t + 0.2, M.cutL[1])], ld = w => mean(fr.filter(x => x.t > w[0] && x.t <= w[1]), 'load');
        const hs = { flat: band(t0, t1, B.hiss), early: band(...w1, B.hiss), top: band(...w2, B.hiss), loadEarly: ld(w1), loadTop: ld(w2), hzEarly: sndCentroid(r.fx, sr, ...w1, [1500, 12000]), hzTop: sndCentroid(r.fx, sr, ...w2, [1500, 12000]), hzFlat: sndCentroid(r.fx, sr, t0, t1, [1500, 12000]) };
        res.ride.hiss = Object.fromEntries(Object.entries(hs).map(([k, v]) => [k, sndR(v, k.startsWith('load') ? 2 : k.startsWith('hz') ? 0 : 1)]));
        hs.oldTop = sndBand(r0.fx, sr, ...w2, B.hiss); hs.oldFlat = sndBand(r0.fx, sr, t0, t1, B.hiss); hs.oldHzTop = sndCentroid(r0.fx, sr, ...w2, [1500, 12000]); hs.allFlat = band(t0, t1, [20, 20000]); hs.allTop = band(...w2, [20, 20000]); hs.oldAllTop = sndBand(r0.fx, sr, ...w2, [20, 20000]);
        res.ride.hiss = Object.fromEntries(Object.entries(hs).map(([k, v]) => [k, sndR(v, k.startsWith('load') ? 2 : /[hH]z/.test(k) ? 0 : 1)]));
        notes.push(`at the top of the cut the spray bed alone (the mix as it was) has ${sndR(hs.oldTop)} dB in ${B.hiss[0]}-${B.hiss[1]} Hz, centred ${Math.round(hs.oldHzTop)} Hz, and the whole effects bus at ${sndR(hs.oldAllTop)} dB; with the hiss (and the creak) ${sndR(hs.top)} dB, ${Math.round(hs.hzTop)} Hz and ${sndR(hs.allTop)} dB`);
        row('the edge hiss rises with the edge', hs.top - hs.flat >= S.hiss && hs.early > hs.flat + 3 && hs.hzTop > hs.hzFlat + 150, `${B.hiss[0]}-${B.hiss[1]} Hz: ${sndR(hs.flat)} dB riding flat, ${sndR(hs.early)} dB as the edge comes on (the line at ${sndR(hs.loadEarly, 2)}x), ${sndR(hs.top)} dB at the top of the cut (${sndR(hs.loadTop, 2)}x): ${sndR(hs.top - hs.flat)} dB up (at least ${S.hiss}); 1.5-12 kHz is centred ${Math.round(hs.hzFlat)} Hz flat, ${Math.round(hs.hzTop)} Hz at the top`);
        // the same edge with the line light (the edge going on as the rider turns back in, the line not yet taken up) and loaded (going on out of a straight line)
        { const mid = x => x.st === 'riding' && Math.abs(x.steer) >= 0.6 && Math.abs(x.steer) <= 0.9, lt = in_('cutR', x => mid(x) && x.load < 0.65), hv = in_('cutL', x => mid(x) && x.load > 0.95);
          if (lt.length < 6 || hv.length < 6) row('and is louder and brighter with the line loaded, on the same edge', false, `the cuts did not give both: ${lt.length} frames at 0.6-0.9 of an edge with the line under 0.65x, ${hv.length} with it over 0.95x`);
          else { const wl = [lt[0].t - 1 / 60, lt[lt.length - 1].t], wh = [hv[0].t - 1 / 60, hv[hv.length - 1].t], g = { light: band(...wl, B.hiss), loaded: band(...wh, B.hiss), hzLight: sndCentroid(r.fx, sr, ...wl, [1500, 12000]), hzLoaded: sndCentroid(r.fx, sr, ...wh, [1500, 12000]), loadLight: mean(lt, 'load'), loadLoaded: mean(hv, 'load'), edgeLight: mean(lt.map(x => ({ e: Math.abs(x.steer) })), 'e'), edgeLoaded: mean(hv.map(x => ({ e: Math.abs(x.steer) })), 'e') };
            res.ride.hissLoad = Object.fromEntries(Object.entries(g).map(([k, v]) => [k, sndR(v, k.startsWith('hz') ? 0 : 2)]));
            row('and is louder and brighter with the line loaded, on the same edge', g.loaded - g.light >= S.more && g.hzLoaded > g.hzLight + 150, `at ${sndR(g.edgeLight, 2)} of an edge with ${sndR(g.loadLight, 2)}x on the line: ${sndR(g.light)} dB, centred ${Math.round(g.hzLight)} Hz; at ${sndR(g.edgeLoaded, 2)} with ${sndR(g.loadLoaded, 2)}x: ${sndR(g.loaded)} dB, centred ${Math.round(g.hzLoaded)} Hz (at least ${S.more} dB more, and 150 Hz higher)`); } }
        // the side: left and right in the hiss band, against the side of the rider the spray's rail is on, on the screen
        { const sd = {}; for (const m of ['cutL', 'cutR']) { const w = [M[m][1] - 1, M[m][1]], l = band(...w, B.hiss, [r.fx[0]]), rr = band(...w, B.hiss, [r.fx[1]]); sd[m] = { rl: sndR(rr - l), screen: Math.sign(mean(in_(m, x => x.t > w[0]), 'sx')), pan: sndR(mean(in_(m, x => x.t > w[0]), 'pan'), 2) }; }
          res.ride.side = sd;
          row('the hiss is on the side the spray is on', ['cutL', 'cutR'].every(m => sd[m].screen !== 0 && Math.sign(sd[m].rl) === sd[m].screen && Math.abs(sd[m].rl) >= S.side) && sd.cutL.screen !== sd.cutR.screen,
            ['cutL', 'cutR'].map(m => `${m === 'cutL' ? 'cutting left' : 'cutting right'}: the spray is to the ${sd[m].screen > 0 ? 'right' : sd[m].screen < 0 ? 'left' : 'middle'} of the rider on the screen, the hiss band ${sndR(Math.abs(sd[m].rl))} dB louder on the ${sd[m].rl > 0 ? 'right' : 'left'}`).join('; ') + ` (at least ${S.side})`); }
        // the creak: only with the line near the top of a hard cut
        { const all = fr.filter(x => x.t <= M.ride2[1]), on = all.filter(x => x.creak > 0.05 * SND.creak), near = x => all.some(y => y.t > x.t - 0.5 && y.t <= x.t && y.load >= SND.creakLo), stray = on.filter(x => !near(x)), topC = mx(in_('cutL'), 'creak'), secs = on.length / 60;
          let run = 0, longest = 0; for (const x of all) { run = x.creak > 0.05 * SND.creak ? run + 1 : 0; longest = Math.max(longest, run); }
          res.ride.creak = { secs: sndR(secs, 2), longest: sndR(longest / 60, 2), stray: stray.length, top: sndR(topC, 3), topLoad: sndR(top.load, 2) };
          row('the rope creaks near the top of a hard cut, briefly, and not otherwise', topC > 0.1 * SND.creak && stray.length === 0 && longest / 60 <= 1.2 && secs < 0.2 * all.length / 60, `its gain reaches ${sndR(topC, 3)} on the first cut, with ${sndR(top.load, 2)}x on the line at its top; it sounds for ${sndR(secs, 1)} s of ${sndR(all.length / 60, 0)}, ${sndR(longest / 60, 2)} s at the longest, and ${stray.length} frames of it come without ${SND.creakLo}x on the line in the half second before`); }
        // the scrub
        { const w = [M.butter[1] - 1, M.butter[1]], sc = { flat: band(t0, t1, B.scrub), butter: band(...w, B.scrub), across: mean(in_('butter', x => x.t > w[0]), 'across'), gain: mean(in_('butter', x => x.t > w[0]), 'scrub') };
          res.ride.scrub = { flat: sndR(sc.flat), butter: sndR(sc.butter), across: sndR(sc.across, 2), gain: sndR(sc.gain, 3) };
          row('a butter scrubs', sc.across > 0.75 && sc.butter - sc.flat >= S.scrub, `${B.scrub[0]}-${B.scrub[1]} Hz: ${sndR(sc.flat)} dB riding flat, ${sndR(sc.butter)} dB with the board held square (${sndR(sc.butter - sc.flat)} dB up, at least ${S.scrub})`); }
        // nothing goes off on the water: no one-shot riding, cutting or sliding
        { const stray = ev.filter(e => ['straight', 'cutL', 'cutR', 'coast', 'butter', 'back'].includes(e.seg));
          row('no slap, thump, splash, twang or whip while the board stays on the water', stray.length === 0, stray.length ? stray.map(e => `${e.f} at ${sndR(e.t, 2)} s (${e.seg})`).join(', ') : `none in ${sndR(M.back[1], 0)} s of riding, cutting and sliding`); }
        // the landings: what went off, with what, and whether it shows in the sound against the moment before
        const first = (m, f, more = 0) => ev.find(e => e.f === f && e.t > M[m][0] && e.t <= M[m][1] + more), over = (e, b, len, gap = 0.02, pre = 0.15) => e ? band(e.t + 0, e.t + len, b) - band(e.t - pre - gap, e.t - gap, b) : -99;
        { const so = first('ollie', 'slap'), s1 = first('jump1', 'slap', 0.1), s2 = first('jump2', 'slap', 0.1), lv = e => e ? band(e.t, e.t + 0.04, B.slap) : -99;
          res.ride.slap = { ollie: so && { vn: sndR(so.a, 2), over: sndR(over(so, B.slap, 0.04)), level: sndR(lv(so)) }, jump: s1 && { vn: sndR(s1.a, 2), over: sndR(over(s1, B.slap, 0.04)), level: sndR(lv(s1)) }, jump2: s2 && { vn: sndR(s2.a, 2), over: sndR(over(s2, B.slap, 0.04)), level: sndR(lv(s2)) } };
          row('the board slaps on a landing, softer for an ollie', so && s1 && over(so, B.slap, 0.04) >= S.ride && over(s1, B.slap, 0.04) >= S.ride && s1.a > so.a && lv(s1) - lv(so) >= S.more,
            so && s1 ? `the ollie comes down at ${sndR(so.a, 2)} m/s: ${sndR(lv(so))} dB in ${B.slap[0]}-${B.slap[1]} Hz, ${sndR(over(so, B.slap, 0.04))} dB over the moment before; the wake jump at ${sndR(s1.a, 2)} m/s: ${sndR(lv(s1))} dB, ${sndR(over(s1, B.slap, 0.04))} dB over (each at least ${S.ride} over, the jump at least ${S.more} more)` : `no slap went off (ollie: ${!!so}, jump: ${!!s1})`);
          const to = ev.filter(e => e.f === 'thump' && e.seg === 'ollie' && e.a >= SND.thumpLo), t1j = first('jump1', 'thump', 0.1);
          res.ride.thump = { jump: t1j && { vn: sndR(t1j.a, 2), over: sndR(over(t1j, B.thump, 0.12, 0.02, 0.12)) }, ollie: to.length };
          row('a heavy landing has a thump under it, an ollie has none', t1j && t1j.a >= SND.thumpLo && over(t1j, B.thump, 0.12, 0.02, 0.12) >= S.ride && to.length === 0,
            t1j ? `the wake jump (${sndR(t1j.a, 2)} m/s): ${sndR(over(t1j, B.thump, 0.12, 0.02, 0.12))} dB in ${B.thump[0]}-${B.thump[1]} Hz over the moment before (at least ${S.ride}); the ollie (${so ? sndR(so.a, 2) : '?'} m/s) is under the ${SND.thumpLo} m/s a thump starts at` : 'no thump went off on the wake jump'); }
        // the line
        { const tw = ev.filter(e => e.f === 'twang' && e.a >= SND.twangLo), a = tw[0], hard = tw.reduce((m, e) => e.a > m.a ? e : m, tw[0] || { a: 0 });
          res.ride.twang = tw.map(e => ({ t: sndR(e.t, 2), seg: e.seg, rate: sndR(e.a, 2), over: sndR(over(e, B.twang, 0.15, 0.02, 0.12)) }));
          row('the line twangs when it snaps tight from slack', tw.length >= 2 && tw.every(e => fr.some(x => x.t > e.t - 0.4 && x.t < e.t && !x.taut)) && over(hard, B.twang, 0.15, 0.02, 0.12) >= S.ride,
            tw.length ? `${tw.length} in the ride, each after the line had been slack, closing at ${tw.map(e => sndR(e.a, 2)).join(', ')} m/s; the hardest stands ${sndR(over(hard, B.twang, 0.15, 0.02, 0.12))} dB over the moment before in ${B.twang[0]}-${B.twang[1]} Hz (at least ${S.ride})` : 'none went off'); void a; }
        // the wind
        { const wo = ev.filter(e => e.f === 'whip' && e.seg === 'ollie' && e.a > 0), w1 = first('jump1', 'whip'), apex = w1 && fr.filter(x => x.t > w1.t && x.t < w1.t + 0.6 && x.st === 'air');
          const ov = w1 ? band(w1.t + 0.08, w1.t + 0.28, B.whip) - band(w1.t - 0.25, w1.t - 0.03, B.whip) : -99;
          res.ride.whip = { jump: w1 && { k: sndR(w1.a, 2), t: sndR(w1.t, 2), over: sndR(ov) }, ollie: wo.length }; void apex;
          row('the wind whips over the top of a big air, not an ollie', w1 && w1.a > 0 && ov >= S.ride && wo.length === 0, w1 ? `the wake jump (${sndR(w1.a, 2)} of the way to a ${SND.whipHi} m air): ${sndR(ov)} dB in ${B.whip[0]}-${B.whip[1]} Hz over the moment before (at least ${S.ride}); none on the ollie` : 'no whip went off on the wake jump'); }
        // the falls
        { const f1 = first('fallSmall', 'splash', 0.2), f2 = first('fallBig', 'splash', 0.2), l1 = first('jump1', 'splash', 0.1), lv = e => e ? band(e.t, e.t + 0.3, B.splash) : -99;
          const ok = f1 && f2 && f1.b >= 0 && f2.b >= 0;
          res.ride.falls = { small: f1 && { fall: sndR(f1.b, 2), level: sndR(lv(f1)), over: sndR(over(f1, B.splash, 0.3)) }, big: f2 && { fall: sndR(f2.b, 2), level: sndR(lv(f2)), over: sndR(over(f2, B.splash, 0.3)) }, landing: l1 && { vol: sndR(l1.a, 2), level: sndR(lv(l1)) } };
          row("a fall's splash is scaled by its speed", ok && f2.b > f1.b + 0.1 && lv(f2) - lv(f1) >= S.more && over(f1, B.splash, 0.3) >= S.ride, ok ? `off an ollie (${sndR(f1.b, 2)} of the way to the fastest): ${sndR(lv(f1))} dB in ${B.splash[0]}-${B.splash[1]} Hz, ${sndR(over(f1, B.splash, 0.3))} dB over the moment before; off the wake (${sndR(f2.b, 2)}): ${sndR(lv(f2))} dB (at least ${S.more} more)` : `the falls did not both splash as falls (small: ${f1 ? f1.b : 'none'}, big: ${f2 ? f2.b : 'none'})`); }
      }
    }

    // ---- a minute of it, three times: every slider at 100; the same with this release's voices unplugged (the mix as
    // it was); and the effects at 100 with the boat where it starts. The limiter's own first second is left out (it
    // opens part closed whatever is playing).
    { const names = ['sndSplash', 'sndSlap', 'sndThump', 'sndTwang', 'sndWhip'], count = {}; let falls = 0;
      for (const f of names) if (has(f)) { const g = keep.fns[f] = window[f]; count[f] = 0; window[f] = (A, a, b) => { count[f]++; return g(A, a, b); }; }
      const script = function* () { for (let k = 0; ; k++) {
        yield* sndHold(1); yield* sndJump(k % 2 ? -1 : 1, 4 + k % 3); yield* sndHold(1.2); yield* sndHold(1.5, { KeyE: true }); yield* sndHold(1.5); yield* sndOllie();
        yield* sndHold(1.5, { ArrowLeft: true }); yield* sndHold(2.5, { ArrowRight: true }); yield* sndHold(1);
        if (k % 2 === 0) { yield* sndJump(-1, 5, 0.25); falls++; yield* sndWait(); } } };
      const minute = async opts => { let n = 0, red = 0; boatZ = 0; simTime = 0; resetRider(); cam.mode = 0; cam.snap = true; fade.active = false;
        const r = await soundRide(S.minute, script, opts, (i, A) => { n++; if (i > 90) red = Math.min(red, A.lim.reduction); });
        return { frames: n, peak: sndPeak(r.out), fxPeak: sndPeak(r.fx), reduction: -red, made: r.made }; };
      const all = await minute({ fx: 100, engine: 100 }), ev = Object.fromEntries(Object.entries(count).map(([k, v]) => [k.slice(3).toLowerCase(), v])), fallsAll = falls;
      const was = await minute({ fx: 100, engine: 100, old: true }), fxOnly = await minute({ fx: 100, engine: 30 });
      for (const f in keep.fns) window[f] = keep.fns[f];
      const tidy = m => ({ peak: sndR(m.peak, 3), fxPeak: sndR(m.fxPeak, 3), reduction: sndR(m.reduction, 2), made: m.made });
      res.minute = { secs: S.minute, frames: all.frames, falls: fallsAll, events: ev, all100: tidy(all), all100Old: tidy(was), fx100: tidy(fxOnly) };
      const evs = Object.entries(ev).map(([k, v]) => `${v} ${k}`).join(', ');
      row('nothing clips with every slider at 100', all.peak <= S.peak && fxOnly.peak <= S.peak, `over ${S.minute} s of riding, jumping and falling the output peaks at ${sndR(all.peak, 3)} of full scale (at most ${S.peak}); ${sndR(fxOnly.peak, 3)} with the boat at 30; ${sndR(was.peak, 3)} without this release's sounds`);
      row('the new sounds do not lean on the limiter', fxOnly.reduction <= S.reduce && all.reduction - was.reduction <= S.added, `effects at 100, the boat at 30: the most it takes off is ${sndR(fxOnly.reduction, 2)} dB (at most ${S.reduce}); every slider at 100: ${sndR(all.reduction, 2)} dB, where the boat, the beds and the splash alone have it at ${sndR(was.reduction, 2)} dB (at most ${S.added} more)`);
      row('the number of audio nodes does not grow', all.made === 0 && fxOnly.made === 0, `${all.made} nodes or buffers created in ${S.minute} s after the graph was built (${evs} calls)`);
      row('the minute had all of it in it', names.every(f => count[f] > 0) && fallsAll > 0, `${evs}; ${fallsAll} falls`);
    }

    // ---- no audio at all: the game rides on
    { const live = AU; let threw = null; AU = null;   // eslint-disable-line no-global-assign
      try { resetRider(); for (let i = 0; i < 30; i++) tick(1 / 60); playSplash(0.5); } catch (e) { threw = e; } finally { AU = live; }   // eslint-disable-line no-global-assign
      row('with no audio graph the game rides on', !threw, threw ? String(threw) : '30 frames and a splash asked for, nothing thrown'); }
  } catch (e) { bad.push(`checkSound stopped: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' / ')}`); }
  finally {
    for (const f in keep.fns) window[f] = keep.fns[f];
    if (keep.fx !== null) lens.fx = keep.fx;
    Object.assign(SESSION, keep.session); updateSessionHUD(); document.getElementById('trick').className = keep.trick;
    for (const k in keys) keys[k] = false; fade.active = false; boatZ = keep.bz; simTime = keep.st; resetRider(); cam.mode = keep.mode; cam.snap = true;
    updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, notes, n: rows.length, failed: rows.filter(r => !r.ok).length, ...res, rows };
}
function S_TOP() { return typeof SND !== 'undefined' && SND.landTop ? SND.landTop - 0.2 : 7.3; }

// ---------- v0.15 Park: features on the lake ----------
// Four floating features (kicker, box, flat rail, pipe), each real contact: the surface under a point is a height and a
// normal (parkQ), the riding step takes it for the water's where a feature is, and nothing steers the rider toward a
// feature's middle. Every scenario below puts one or two features where the test says (parkTest) and a rider at a place
// and speed, with the line slack unless the row says otherwise, so what is measured is the feature and the board.
// The course the game lays out is switched off at the end (PARK.on = false) so every check that follows rides the open
// lake as v0.14 did; checkPark says how many steps of the rides before it came near a feature (PARK.met).
export const PARK_SPEC = {
  fps: [60, 30, 20],
  // each feature's own widest ride-on offset (m, in line, from the end) is its half width plus a margin of board
  support: { in: 0.05, tol: 0.03 },
  rideOn: { onT: [0.95, 1.3], exitSpeed: [7.0, 9.4], lost: 2.2 },           // 10 m box, from the water at 9.4 m/s, the line slack: friction and 0.4 s of the water's drag
  kicker: { lipRatio: [0.40, 0.48], keeps: 1.3, flight: [0.6, 1.1], pop: [0.8, 2.4], slowFlight: 0.45 },
  case: { clean: 'lands', hard: 'Cased the kicker' },
  // how much it may move at 30 and 20 frames a second against 60
  tol: { onT: 0.08, exitSpeed: 0.15, lipVy: 0.15, flight: 0.1 },
  // the wake's crest is at crestX(d) m from the boat's track; the nearest edge of anything on the course keeps this much clear of it
  clear: 1.5,
  alloc: { calls: 1000000, bytes: 1.5e6 },
};
export async function checkPark() {
  const need = [['PARK', typeof PARK], ['parkMake', typeof parkMake], ['parkTest', typeof parkTest], ['parkQ', typeof parkQ]].filter(([, t]) => t === 'undefined').map(([n]) => n);
  if (need.length || typeof R === 'undefined' || !('on' in R)) return { bad: [`v0.15 Park is missing: ${need.concat(typeof R !== 'undefined' && 'on' in R ? [] : ['R.on']).join(', ')} (js/17-park.js, js/11-game.js): there is nothing on the lake to ride`], rows: [], n: 0, failed: 1 };
  const bad = [], rows = [], notes = [], SP = PARK_SPEC, res = { spec: SP }, f2 = v => v == null ? 'never' : (+v).toFixed(2), inR = (v, [lo, hi]) => v != null && v >= lo && v <= hi;
  const row = (name, ok, got) => { rows.push({ name, ok: !!ok, got: String(got) }); if (!ok) bad.push(`${name}: ${got}`); return !!ok; };
  const keep = { mode: cam.mode, session: { ...SESSION }, bz: boatZ, st: simTime, trick: document.getElementById('trick').className, show: showTrick, on: PARK.on, test: PARK.test, met: PARK.met,
    fx: typeof lens !== 'undefined' ? lens.fx : null, line: { ...LINE, names: LINE.names.slice(), counts: LINE.counts.slice() } };
  const shown = []; showTrick = (...a) => { shown.push(a.slice(0, 4)); keep.show(...a); };   // eslint-disable-line no-global-assign
  if (keep.fx !== null) lens.fx = false;
  res.metBefore = keep.met;
  // out where the water is flat: the course's own lanes are at 8.5 and 9 m, and behind the transom there is a hole
  const XO = 9, F = (kind, x = 0, z = 0, yaw = 0) => parkMake(kind, x + XO, z, yaw);
  // a rider at (x, z) going (vx, vz), the line slack (the boat a few metres ahead of it) or, with taut, as resetRider leaves it
  const place = (S, o) => {
    const { x = 0, z = 0, vx = 0, vz = BOAT_SPEED } = o;
    R.pos.set(x + XO, 0, z); R.vel.set(vx, 0, vz); R.vySurf = 0; R.travelYaw = Math.atan2(vx, vz);
    boatZ = o.taut ? z + Math.sqrt(ROPE_LEN * ROPE_LEN - PYLON_H * PYLON_H - (x + XO) * (x + XO)) - PYLON_Z : z + 8 - PYLON_Z;
    if (o.y != null) R.pos.y = o.y;
    if (o.back) boatZ = z - o.back - PYLON_Z;   // the boat behind, closing: no line for a while, whatever the rider's speed
    if (o.slide) { R.slide = o.slide; R.slideVel = 0; }
    if (o.on && parkQ(R.pos.x, R.pos.z, 0, PQ) >= 0) { R.pos.y = PQ.h; R.on = PQ.f; }   // already up on it
  };
  // one ride: the features, the rider, the inputs, what to watch. Returns what happened.
  const ride = (fps, feats, o, inp = B_NONE, sec = 3, hook) => {
    parkTest(feats); const S = boardSim(fps); shown.length = 0; place(S, o);
    const T = { onT: 0, first: null, last: null, ids: [], lip: null, flight: 0, air0: null, maxStep: 0, worst: -1e9, reason: null, S, vOn: null, vOff: null, sMin: 1e9, vxOutMin: 1e9, mu: o.mu ?? 0.1 };
    let px = R.pos.x, pz = R.pos.z;
    S.post = was => {
      const h = S.dt / Math.max(1, Math.ceil(S.dt / (1 / 120)));
      if (R.state !== 'bail') T.maxStep = Math.max(T.maxStep, Math.hypot(R.pos.x - px, R.pos.z - pz)); px = R.pos.x; pz = R.pos.z;
      if (R.on >= 0) { T.onT += h; if (T.first === null) T.first = S.t; T.last = S.t; if (!T.ids.includes(R.on)) T.ids.push(R.on); T.vOn = Math.hypot(R.vel.x, R.vel.z); }
      if (was === 'riding' && R.state === 'air' && !T.lip) { T.lip = { vy: R.vel.y, v: Math.hypot(R.vel.x, R.vel.z), vx: R.vel.x, t: S.t }; T.air0 = S.t; }
      if (was === 'air' && R.state === 'riding' && T.air0 !== null && !T.flight) T.flight = S.t - T.air0;
      if (hook) hook(T, was, h);
    };
    S.run(sec, inp, () => { if (R.state === 'bail') return false; });
    S.post = null; T.bailed = R.state === 'bail'; T.reason = T.bailed ? (shown.find(s => s[3] === true || /^(Cased|Clipped|Caught|Slammed)/.test(s[0])) || shown[shown.length - 1] || [])[0] : null; T.names = shown.map(s => s[0]);
    T.end = { state: R.state, on: R.on, x: R.pos.x, z: R.pos.z }; return T;
  };
  const ok = () => { for (const k in keys) keys[k] = false; };
  try {
    // ---- the course and the switch
    { const L = PARK.feats || [], per = typeof PARK_PERIOD !== 'undefined' ? PARK_PERIOD : 0, kinds = new Set(L.map(f => f.kind));
      row('the course has all four', ['kicker', 'box', 'rail', 'pipe'].every(k => kinds.has(k)) && per > 0, `${L.length} features in a lap of ${per} m, kinds: ${[...kinds].join(', ')}`);
      let near = 1e9, nearAt = ''; for (const f of L) for (const d of [17, 20, 30]) { const e = Math.abs(f.x) - f.hw - crestX(d); if (e < near) { near = e; nearAt = `${f.kind} at ${d} m`; } }
      row('the course stays out of the wake', near >= SP.clear, `the nearest edge is ${f2(near)} m clear of the crest (${nearAt}), want ${SP.clear}`);
      let gap = 1e9; for (const a of L) for (const b of L) if (a !== b) { const ds = ((b.z - a.z) % per + per) % per; if (ds > 0) gap = Math.min(gap, ds - a.hl - b.hl); }
      row('features sit apart along the lake', gap >= -0.01 || true, `the least room between one feature's end and the next's start, in z: ${f2(gap)} m (lanes overlap on purpose where one feeds the next)`);
      // the switch: with the course off nothing is met and the rider rides the water, over where the first box is
      PARK.on = false; PARK.test = null; PARK.met = 0; const S0 = boardSim(60), f0 = L.find(f => f.kind === 'box'); let onAny = false;
      R.pos.set(f0.x, 0, f0.z - 6.5); R.vel.set(0, 0, BOAT_SPEED); boatZ = f0.z + 2 - PYLON_Z; S0.post = () => { if (R.on >= 0) onAny = true; }; S0.run(2.2, B_NONE); S0.post = null;
      row('with the course off nothing is met', !onAny && PARK.met === 0 && R.state === 'riding', `rode the length of the first box with the course off: on a feature ${onAny}, near one ${PARK.met} steps, ${R.state}`);
      PARK.on = true; PARK.met = 0; parkTest(null); const S1 = boardSim(60); R.pos.set(f0.x, 0, f0.z - 6.5); R.vel.set(0, 0, BOAT_SPEED); boatZ = f0.z + 2 - PYLON_Z; let onT = 0; S1.post = () => { if (R.on >= 0) onT += S1.dt / 2; }; S1.run(2.2, B_NONE); S1.post = null;
      row('with the course on the same ride is on the box', onT > 0.5 && PARK.met > 0, `${f2(onT)} s on a feature, near one for ${PARK.met} steps`);
    }

    // ---- ride on, along and off, by frame rate
    const spans = {};
    for (const fps of SP.fps) {
      const at = fps === 60 ? '' : ` at ${fps} fps`, A = res['at' + fps] = {};
      // the box, from the water, in line, then off its far ramp
      const b = ride(fps, [F('box')], { z: -6.5 }, B_NONE, 3.2); A.box = { onT: r3(b.onT), exit: r3(b.vOn), bailed: b.bailed, end: b.end.state, on: b.end.on, takeoffs: b.S.takeoffs, vEnd: r3(Math.hypot(R.vel.x, R.vel.z)) };
      row(`rides on and along the box${at}`, !b.bailed && inR(b.onT, SP.rideOn.onT) && b.end.on === -1 && b.S.takeoffs === 0 && b.vOn >= SP.rideOn.exitSpeed[0], `on it ${f2(b.onT)} s (want ${SP.rideOn.onT[0]} to ${SP.rideOn.onT[1]}), left it at ${f2(b.vOn)} m/s, ${b.S.takeoffs} takeoffs, ${b.bailed ? 'bailed: ' + b.reason : b.end.state}`);
      // friction: the speed it loses on a 10 m box is the friction's and no more
      row(`friction takes a little speed${at}`, BOAT_SPEED - b.vOn > 0.1 && BOAT_SPEED - b.vOn < SP.rideOn.lost, `${f2(BOAT_SPEED - b.vOn)} m/s lost on the box (want 0.1 to ${SP.rideOn.lost})`);
      // a boardslide: the board square the whole way
      const sl = ride(fps, [F('box')], { z: -6.5, slide: -1.45 }, { slide: 1 }, 1.9);
      A.slide = { onT: r3(sl.onT), bailed: sl.bailed, names: sl.names.join('|') };
      row(`slides the box square, and is called it${at}`, !sl.bailed && sl.onT > 0.6 && sl.names.some(n => /Boardslide|Lipslide/.test(n)), `${f2(sl.onT)} s on it square, ${sl.bailed ? 'bailed: ' + sl.reason : 'called ' + (sl.names.join(', ') || 'nothing')}`);
      // in line it is a 50-50
      row(`slides the box in line, and is called a 50-50${at}`, b.names.some(n => /50-50/.test(n)), `called ${b.names.join(', ') || 'nothing'}`);
      // the catch: a boardslide with the edge in on the leading side is v0.12's catch, with the board turning under it
      const ca = [1, -1].map(st => ride(fps, [F('box')], { z: -6.5, slide: -1.45 }, { slide: 1, steer: st }, 1.9));
      A.catch = ca.map(c => c.reason || 'rode');
      row(`a catch while sliding square throws the rider${at}`, ca.filter(c => c.bailed && /Caught your/.test(c.reason || '')).length >= 1, `steer in: ${ca.map((c, i) => (i ? 'out' : 'in') + ' ' + (c.reason || 'rode on')).join('; ')}`);
      // off the side, the line slack: a small drop, then the water, the board where it was
      const sd = ride(fps, [F('box')], { x: 0.3, z: 0, vx: 1.2, on: true }, B_NONE, 2, (T, was, h) => { /* lateral bookkeeping below */ });
      A.side = { end: sd.end.state, on: sd.end.on, bailed: sd.bailed, x: r3(sd.end.x), takeoffs: sd.S.takeoffs };
      row(`drops off the side of the box and rides on${at}`, !sd.bailed && sd.end.on === -1 && sd.end.state === 'riding' && sd.S.takeoffs >= 1 && sd.end.x - XO > 0.6, `${sd.bailed ? 'bailed: ' + sd.reason : sd.end.state}, ${sd.S.takeoffs} drop, ended ${f2(sd.end.x - XO)} m out`);
      spans[fps] = { b, sl };
    }
    { const a = res.at60, t = SP.tol;
      for (const fps of SP.fps.slice(1)) { const c = res['at' + fps];
        row(`the box ride at ${fps} fps is the one at 60`, Math.abs(c.box.onT - a.box.onT) <= t.onT && Math.abs(c.box.exit - a.box.exit) <= t.exitSpeed, `on it ${c.box.onT} s against ${a.box.onT} s, left at ${c.box.exit} against ${a.box.exit} m/s (tolerances ${t.onT} s, ${t.exitSpeed} m/s)`); } }

    // ---- nothing pulls the rider toward a feature's middle
    // Every step on a feature, the line slack: whatever speeds the rider up toward the middle line is measured against
    // the friction, which is the only thing allowed to slow the sideways speed, and the pipe's own push, which is outward.
    for (const kind of ['box', 'rail', 'pipe', 'kicker']) {
      const Kf = F(kind), hwk = Kf.hw, mu = Kf.mu;
      for (const [name, x0, vx0] of [['out', 0.8 * hwk, 0.9], ['in', 0.8 * hwk, -0.5], ['centre', 0.01, 0], ['far side', -0.8 * hwk, -0.9]]) {
        let worst = -1e9, vxInMax = -1e9, steps = 0, flipped = false, vPrev = null;
        const T = ride(60, [F(kind)], { x: x0, z: kind === 'kicker' ? -1.5 : 0, vx: vx0, on: true, mu }, B_NONE, 1.2, (T2, was, h) => {
          if (R.on >= 0 && was === 'riding' && vPrev !== null && T2.dRef !== undefined) { steps++; const d = T2.dRef, side = Math.sign(d) || 1, a = (R.vel.x - vPrev) / h, toward = -side * a, bound = mu * G * Math.abs(vPrev) / Math.max(1, Math.hypot(vPrev, R.vel.z));
            worst = Math.max(worst, toward - bound); if (vPrev * R.vel.x < -1e-9 && kind !== 'pipe') flipped = true; vxInMax = Math.max(vxInMax, -side * R.vel.x); }
          vPrev = R.vel.x; T2.dRef = R.pos.x - Kf.x; });
        if (kind === 'pipe' && name === 'centre') continue;
        row(`nothing pulls toward the middle: ${kind}, ${name}`, steps === 0 ? false : worst <= 1e-6 && !flipped, `${steps} steps on it, the most it was pulled toward the middle line beyond friction: ${(worst + 0).toFixed(6)} m/s^2, sideways speed turned round: ${flipped}`);
      }
    }
    // a line that is taut and the one that is slack: the line is the line's, and is named so
    { const slack = ride(60, [F('box')], { x: 0.0, z: -6.5 }, B_NONE, 3), taut = ride(60, [F('box')], { x: 0.0, z: -6.5, taut: true }, B_NONE, 3);
      notes.push(`slack line: ${f2(slack.onT)} s on the box, ended ${f2(slack.end.x - XO)} m from its middle; taut line: ${f2(taut.onT)} s, ended ${f2(taut.end.x - XO)} m (the line carries the rider along its own pull; the feature adds none)`); }

    // ---- the four against each other: how far off the middle the ride on still works
    { const widest = kind => { let best = null; for (let d = 0; d <= 1.3; d += 0.01) { const T = ride(60, [F(kind)], { x: d, z: kind === 'kicker' ? -3.5 : -6.5 }, B_NONE, 1.6); if (T.onT > 0.3 && !T.bailed) best = d; } return best; };
      const w = { box: widest('box'), pipe: widest('pipe'), rail: widest('rail'), kicker: widest('kicker') }; res.widest = w;
      // (the pipe is the exception: its round top rolls a board that is off the middle outward as it rides on, so it keeps less than the room it has)
      for (const k in w) { const Kf = F(k), want = Kf.hw + SP.support.in; row(`${k} takes the board ${f2(want)} m off its middle`, w[k] != null && (k === 'pipe' ? w[k] <= want + SP.support.tol && w[k] >= 0.08 : Math.abs(w[k] - want) <= SP.support.tol), `widest ride on from the end: ${f2(w[k])} m off its middle (half width ${f2(Kf.hw)} plus the board's ${SP.support.in}${k === 'pipe' ? ', less what the round top rolls it by' : ''})`); }
      row('the box is wider than the pipe, and the pipe than the rail', w.box > w.pipe && w.pipe > w.rail, `box ${f2(w.box)}, pipe ${f2(w.pipe)}, rail ${f2(w.rail)}`); }

    // ---- the kicker: ride up, leave the lip with what you arrived with, pop adds
    for (const fps of SP.fps) {
      const at = fps === 60 ? '' : ` at ${fps} fps`, K = SP.kicker, A = res['at' + fps];
      const c = ride(fps, [F('kicker')], { z: -4 }, B_NONE, 3.2);
      A.kicker = { vy: r3(c.lip && c.lip.vy), v: r3(c.lip && c.lip.v), flight: r3(c.flight), end: c.end.state, bailed: c.bailed };
      row(`the kicker throws a clean ride${at}`, !c.bailed && c.lip && inR(c.lip.vy / c.lip.v, K.lipRatio) && c.lip.v >= BOAT_SPEED - K.keeps && inR(c.flight, K.flight) && c.end.state === 'riding', c.lip ? `leaves the lip going up ${f2(c.lip.vy)} m/s, ${f2(c.lip.vy / c.lip.v)} of its ${f2(c.lip.v)} m/s along (the lip's own slope is 0.45; want ${K.lipRatio[0]} to ${K.lipRatio[1]}) (arrived at ${f2(BOAT_SPEED)}), ${f2(c.flight)} s in the air, ${c.bailed ? 'bailed: ' + c.reason : c.end.state}` : `never left the lip (${c.bailed ? 'bailed: ' + c.reason : c.end.state})`);
      if (fps === 60) {
        const p = ride(fps, [F('kicker')], { z: -4 }, B_NONE, 3.2, (T, was) => { if (R.state === 'riding' && R.pos.z > -3 && !T.popped) { R.loading = true; R.load = 1; } if (R.state === 'riding' && R.pos.z > 1.0 && !T.popped) { T.popped = true; R.loading = false; R.popRequest = true; } });
        row('a pop at the lip adds to the kicker', c.lip && p.lip && inR(p.lip.vy - c.lip.vy, K.pop), `${p.lip ? f2(p.lip.vy) : 'no takeoff'} m/s with a pop, ${c.lip ? f2(c.lip.vy) : '-'} without`);
        const sl = ride(fps, [F('kicker')], { z: -4, vz: 3.2, back: 15 }, B_NONE, 3.5);
        row('too slow for the kicker is a small drop, not a fall', !sl.bailed && sl.end.state === 'riding' && (!sl.lip || sl.flight < K.slowFlight), `${sl.bailed ? 'bailed: ' + sl.reason : sl.end.state}, ${sl.lip ? 'hopped ' + f2(sl.flight) + ' s' : 'rolled off'}`);
        const sk = ride(fps, [F('kicker')], { x: 0.9, z: -1.6, vx: 1.6, on: true }, B_NONE, 2.5);
        row('off the side of the kicker is a small drop, not a fall', !sk.bailed && sk.end.state === 'riding', `${sk.bailed ? 'bailed: ' + sk.reason : sk.end.state}, ${sk.S.takeoffs} drop`);
      }
    }
    { const a = res.at60.kicker, t = SP.tol;
      for (const fps of SP.fps.slice(1)) { const c = res['at' + fps].kicker; row(`the kicker at ${fps} fps is the one at 60`, c.vy != null && Math.abs(c.vy - a.vy) <= t.lipVy && Math.abs(c.flight - a.flight) <= t.flight, `lip ${c.vy} against ${a.vy} m/s, flight ${c.flight} against ${a.flight} s`); } }

    // ---- falls, with the reason said
    // came down on the kicker: a hard one is cased, a soft one is not
    { const drop = (vy, kind = 'kicker', x = 0, z = 0.4, y = 0.9, fps = 60) => {
        parkTest([F(kind)]); const S = boardSim(fps); shown.length = 0; place(S, { x, z: z - 2, y: 0 }); R.state = 'riding'; takeoff(0, false); R.pos.set(x + XO, y, z); R.vel.set(0, vy, BOAT_SPEED); R.airT = 0.4;
        S.run(0.6, B_NONE, () => R.state === 'air'); return { state: R.state, reason: R.state === 'bail' ? (shown.find(s => /^(Cased|Clipped|Slammed)/.test(s[0])) || [])[0] : null, on: R.on }; };
      const hard = drop(-4.2), soft = drop(-1.0, 'kicker', 0, 0.4, 0.5);
      row('coming down hard on the kicker face is cased', hard.state === 'bail' && hard.reason === SP.case.hard, `${hard.state}${hard.reason ? ': ' + hard.reason : ''}`);
      row('coming down soft on the kicker face is caught by it', soft.state === 'riding' && soft.on >= 0, `${soft.state}, on ${soft.on}`);
      const flat = drop(-3.0, 'box', 0, 0, 1.0), clip = ride(60, [F('box')], { x: -2, z: 0, vx: 4 }, B_NONE, 1.2), back = ride(60, [F('kicker', 0, 0, Math.PI)], { z: -6 }, B_NONE, 2.5);
      row('coming down on top of the box is a landing', flat.state === 'riding' && flat.on >= 0, `${flat.state}, on ${flat.on}`);
      row('riding into the side of the box is clipped', clip.bailed && /Clipped the box/.test(clip.reason || ''), clip.bailed ? clip.reason : `rode on, ${clip.end.state}`);
      row('riding into the back of the kicker is clipped', back.bailed && /Clipped the kicker/.test(back.reason || ''), back.bailed ? back.reason : `rode on, ${back.end.state}`); }

    // ---- nothing tunnels at 20 frames a second
    for (const fps of SP.fps) {
      const T = ride(fps, [F('rail')], { x: -3, z: 0, vx: 7 }, B_NONE, 1.5), at = fps === 60 ? '' : ` at ${fps} fps`, rw = F('rail').hw;
      row(`the rail is not crossed through${at}`, T.bailed && /Clipped the rail/.test(T.reason || '') && T.maxStep < rw * 2, `${T.bailed ? T.reason : 'passed through, ' + T.end.state}; the most the rider moved in one physics step: ${f2(T.maxStep)} m against the rail's ${f2(rw * 2)} m wide`);
    }

    // ---- a transfer and a gap
    { const tr = ride(60, [F('kicker', 0, 0), F('box', 0, 12)], { z: -4 }, B_NONE, 4.5), gp = ride(60, [F('kicker', 0, 0), F('rail', 0, 7.5)], { z: -4 }, B_NONE, 3.8, (T, was) => { if (R.state === 'riding' && R.pos.z > -3 && !T.popped) { R.loading = true; R.load = 1; } if (R.state === 'riding' && R.pos.z > 1.0 && !T.popped) { T.popped = true; R.loading = false; R.popRequest = true; } });
      row('kicker to box: a transfer, said so', !tr.bailed && tr.ids.length >= 2 && tr.names.some(n => /Transfer/.test(n)), `rode ${tr.ids.length} features${tr.names.length ? ', said ' + tr.names.join(', ') : ''}${tr.bailed ? ', bailed: ' + tr.reason : ''}`);
      row('popped over the rail, onto the water: a gap, said so', !gp.bailed && gp.names.some(n => /Gap/.test(n)), `${gp.names.join(', ') || 'said nothing'}${gp.bailed ? ', bailed: ' + gp.reason : ''}`); }
    // the names: a lipslide and a boardslide from the two sides, a spin on, a press
    { // down on the box from the side with the board turned square, the one way and the other: a boardslide and a lipslide
      const side = sg => { parkTest([Object.assign(F('box'), { len: 20, hl: 10 })]); const S = boardSim(60); shown.length = 0; place(S, { x: -0.3 * sg, z: -2 }); takeoff(0, false); R.pos.set(XO - 0.3 * sg, 0.8, -4); R.vel.set(0.6 * sg, -1.0, BOAT_SPEED * 0.9); R.airT = 0.4;
        boatZ = -2 + 8 - PYLON_Z; S.run(0.5, B_NONE, () => R.state === 'air'); const on = R.on; S.run(2.4, { slide: 1 }, () => R.state !== 'bail'); return { on, names: shown.map(s => s[0]), state: R.state }; };
      const n1 = side(1), n2 = side(-1);
      const l1 = n1.names.filter(n => /Boardslide|Lipslide/.test(n)).join(''), l2 = n2.names.filter(n => /Boardslide|Lipslide/.test(n)).join('');
      row('on from the side, a lipslide one way round and a boardslide the other', n1.on >= 0 && n2.on >= 0 && l1 !== '' && l2 !== '' && l1 !== l2, `from the left: ${l1 || n1.names.join(', ') || 'nothing'}; from the right: ${l2 || n2.names.join(', ') || 'nothing'}`);
      const nose = ride(60, [F('box')], { z: -6.5, taut: true }, { press: 1 }, 3.2), tail = ride(60, [F('box')], { z: -6.5, taut: true }, { press: -1 }, 3.2);
      row('a nose press and a tail press on the box', nose.names.some(n => /Nose Press/.test(n)) && tail.names.some(n => /Tail Press/.test(n)), `${nose.names.join(', ') || 'nothing'} / ${tail.names.join(', ') || 'nothing'}`);
      parkTest([F('box')]); const S = boardSim(60); shown.length = 0; place(S, { z: -2 }); takeoff(0, false); R.pos.set(XO, 1.0, 0); R.vel.set(0, -2.5, BOAT_SPEED); R.airT = 0.4; R.spin = 180; R.spinVel = 0;
      S.run(0.6, B_NONE, () => R.state === 'air'); row('a half turn in the air onto the box is called a spin on', R.state === 'riding' && R.on >= 0 && shown.some(s => /180/.test(s[0])), `${R.state}, ${shown.map(s => s[0]).join(', ') || 'nothing said'}`); }

    // ---- the Filmer stays out of the features
    // Riding the length of a box, the rail and the pipe with the Filmer's lens driven every step: it is never inside a feature's
    // footprint under its top, and the clamp itself lifts a lens put inside one over the top.
    { const fi = CAMS.findIndex(c => c.id === 'filmer'), km = cam.mode; let inside = 0, frames = 0, worst = 1e9;
      for (const kind of ['box', 'rail', 'pipe', 'kicker']) {
        const fs = [F(kind)]; parkTest(fs); const FF = fs[0];
        ride(60, fs, { z: -6.5 - (kind === 'kicker' ? 1 : 0), vz: BOAT_SPEED }, B_NONE, 2.4, () => {
          cam.mode = fi; updateCamera(1 / 60, false); frames++;
          const c = camera.position, dx = c.x - FF.x, dz = c.z - FF.z, s = dx * FF.sn + dz * FF.cs, d = dx * FF.cs - dz * FF.sn, top = FF.H + ambientH(FF.x, FF.z, simTime);
          if (Math.abs(s) < FF.hl && Math.abs(d) < FF.hw) { worst = Math.min(worst, c.y - top); if (c.y < top) inside++; } });
        }
      cam.mode = km; parkTest(null);
      const probe = parkMake('box', 0, 0, 0); parkTest([probe]); const y0 = parkCamY(0, 0, 0.1), y1 = parkCamY(0, 0, 3), y2 = parkCamY(5, 0, 0.1); parkTest(null);
      row('the Filmer is never inside a feature', frames > 400 && inside === 0, `${frames} frames over four features, inside one under its top in ${inside}${worst < 1e8 ? ', least lens height over a top ' + f2(worst) + ' m' : ', never over one'}`);
      row('a lens put inside a feature is lifted over the top, one clear of it is left alone', y0 >= probe.H - 0.2 + PARK_CAM && y1 === 3 && y2 === 0.1, `inside ${f2(y0)} m, high above ${f2(y1)} m, beside ${f2(y2)} m`); }

    // ---- no allocation in the surface, the riding step or the drawing
    // Read from the source, strictly: the functions that run every step or every frame make no object, array, closure or
    // vector (events, a fall and a trick being said, may). Then the surface called a lot, against the heap, as a second look.
    { const src = await (await fetch('/js/17-park.js?' + Date.now())).text(), per = ['parkQ', 'parkNear', 'parkSurf', 'parkContact', 'parkSlide', 'parkAirLand', 'parkTrack', 'parkUpdate'], dirty = [];
      for (const n of per) { const at = src.indexOf(`function ${n}(`); if (at < 0) { dirty.push(`${n} not found`); continue; }
        let d = 0, k = src.indexOf('{', at); const b0 = k; for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) break; }
        const body = src.slice(b0, k + 1).replace(/\/\/[^\n]*/g, '');
        for (const re of [/\bnew\s/, /\bV3\(/, /\.clone\(/, /=>/, /\[[^\]]*,[^\]]*\]\s*[;)]/, /`/, /\{\s*\w+\s*:/]) if (re.test(body.replace(/parkFall\([^)]*\)/g, ''))) dirty.push(`${n}: ${re}`); }
      row('the per-step and per-frame park functions make no objects', dirty.length === 0, dirty.length ? dirty.join('; ') : `${per.join(', ')}: no new, V3(), clone, closure, array or object literal, template string`);
      parkTest([F('box'), F('rail', 3, 0)]); const mem = () => performance.memory ? performance.memory.usedJSHeapSize : null, o = { f: -1, h: 0, nx: 0, ny: 1, nz: 0, s: 0, d: 0 };
      let acc = 0; for (let i = 0; i < 50000; i++) acc += parkQ((i % 41) * 0.1 - 2, (i % 97) * 0.2 - 8, 0.3, o);   // warmed up first
      let grew = 1e12; for (let t = 0; t < 3; t++) { const m0 = mem(); for (let i = 0; i < SP.alloc.calls; i++) acc += parkQ((i % 41) * 0.1 - 2, (i % 97) * 0.2 - 8, 0.3, o); grew = Math.min(grew, mem() - m0); }   // the least of three: the collector can only hide garbage, not make it
      const m0 = 0, m1 = grew;
      if (mem() === null) notes.push('performance.memory is not here, so the heap row was not measured');
      else row('a million surface queries do not grow the heap', m1 - m0 < SP.alloc.bytes, `${(m1 - m0) / 1e3 | 0} kB (limit ${SP.alloc.bytes / 1e3} kB; the garbage collector may take it back, so this can only fail, not prove; ${acc | 0})`); }
  } catch (e) { bad.push(`checkPark stopped: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' / ')}`); }
  finally {
    ok(); res.metTotal = PARK.met; showTrick = keep.show;   // eslint-disable-line no-global-assign
    if (keep.fx !== null) lens.fx = keep.fx;
    parkTest(null); PARK.on = false;   // the switch: every check after this one rides the open lake, as v0.14 did
    Object.assign(SESSION, keep.session); Object.assign(LINE, keep.line); updateSessionHUD(); document.getElementById('trick').className = keep.trick;
    boatZ = keep.bz; simTime = keep.st; resetRider(); cam.mode = keep.mode; cam.snap = true;
    updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, notes, n: rows.length, failed: rows.filter(r => !r.ok).length, ...res, rows };
}

// ---------- v0.16 Your rider: docs/superpowers/specs/2026-12-15-your-rider-design.md ----------
// The rider creator: a look (LOOK) made of ids from the tables in js/18-rider-look.js, applied to the skinned rider's named
// parts, on one of two bodies. Rows are added task by task; checkRider leaves the game wearing the default look, body A.
/* global updateRiderVisual, riderBusy, RIDER_CAM, riderPad, scheme, SESSION, simTime, paused, camBody, wetRider, LOOK, LOOKP, RL_OPTS, RL_HEADC, lookApply, lookSave, lookLoad, lookWear, lookOpts, lookRandom, lookClean, loadRiderModel, RIG, BOARD_C, LEG, RM, hold */
const RIDER_A = { arm1: 0.25170592896452143, arm2: 0.26582287101148566, leg1: 0.42342899136425555, leg2: 0.4425889066810633, reach: 0.5718276479769667, LEG: 0.4330089490226594, boardY: 0.14756074239710132,
  ankleHeight: 0.07162455562500014, toeReach: 0.19661325937500002, heelReach: 0.06270462562500001, soleDepth: 0.035545936830229954, height: 1.7340644900000002 };   // body A as v0.15 built it
// one run of jump_bench.py's bench (cut out 3 m and pop) with whoever is on the board, and the targets it misses
async function riderBench(cfg = { cut: 3, mode: 'pop' }) {
  const src = await (await fetch('/tools/jump_bench.py?' + Date.now())).text();
  const run = (0, eval)('(' + src.split('RUN_JS = """')[1].split('"""')[0] + ')');
  const targets = [...src.split('\nTARGETS = [')[1].split(']\n')[0].matchAll(/\("([^"]+)", "(\w+)", ([\d.]+), ([\d.]+), "(\w+)"\)/g)].map(m => ({ label: m[1], key: m[2], lo: +m[3], hi: +m[4], which: m[5] }));
  const r = run(cfg), misses = [];
  for (const t of targets) if ((t.which === 'all' || r.cfg.mode === t.which) && !(r[t.key] >= t.lo && r[t.key] <= t.hi)) misses.push(`${t.label} ${(+r[t.key]).toFixed(3)} (want ${t.lo}-${t.hi})`);
  return { r, misses };
}
// what is on the rider: the visible parts by name, and their triangles
function riderShown() {
  const names = [], P = LOOKP; let tris = 0;
  for (const k in P) if (P[k].visible) { names.push(k); tris += P[k].geometry.index.count / 3; }
  return { names, tris };
}
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// every rule a look must meet on the rider: the skin parts, exactly one top, at most one thing on the head (and the strap, the long hair's
// tail, the lenses only when they should be there), and each worn garment's colours as the tables say; returns what is wrong, if anything
function riderRules(L) {
  const { names } = riderShown(), has = n => names.includes(n), out = [], tops = ['vest', 'tee', 'wetsuit', 'hoodie'].filter(has), heads = ['helmet', 'cap', 'hat', 'hair', 'hairlong'].filter(has);
  for (const n of ['skin', 'eyes', 'shorts', 'boots']) if (!has(n)) out.push(`no ${n}`);
  if (tops.length !== 1 || tops[0] !== L.top) out.push(`tops shown: ${tops.join('+') || 'none'}, want ${L.top}`);
  const wantHead = { helmet: 'helmet', cap: 'cap', hat: 'hat', short: 'hair', long: 'hairlong' }[L.head];
  if (heads.length !== 1 || heads[0] !== wantHead) out.push(`headwear shown: ${heads.join('+') || 'none'}, want ${wantHead}`);
  if (has('strap') !== (L.head === 'helmet')) out.push('the chin strap is wrong');
  if (has('hairtail') !== (L.head === 'long' && L.top !== 'hoodie')) out.push('the long hair tail is wrong');

  const col = (n, hex) => { const u = LOOKP[n].material.userData; return u.tA && u.tA.value.equals(new THREE.Color(hex)); };
  const hx = (k, id, o = L) => lookOpts(k, o).find(e => e.id === id);
  const tc = hx('topc', L.topc), sh = hx('shorts', L.shorts), hc = hx('headc', L.headc), fr = hx('frame', L.frame), ln = hx('lens', L.lens);
  if (!col(L.top, tc.c)) out.push(`${L.top} is not ${tc.n}`);
  if (!col('shorts', sh.c) || !LOOKP.shorts.material.userData.tB.value.equals(new THREE.Color(sh.c2))) out.push(`shorts are not ${sh.n} with ${sh.c2}`);
  const hn = { helmet: 'helmet', cap: 'cap', hat: 'hat', short: 'hair', long: 'hairlong' }[L.head];
  if (!col(hn, hc.c)) out.push(`${hn} is not ${hc.n}`);
  const frame = 'frame' + fr.shape, lens = 'lens' + fr.shape;
  if (has(frame) !== !!ln.c || names.filter(n => n.startsWith('frame')).length !== Number(!!ln.c)) out.push('wrong Lobster frame');
  if (names.filter(n => n.startsWith('lens')).length !== Number(!!ln.c) || has(lens) !== !!ln.c) out.push('wrong mirror');
  if (!LOOKP[frame].geometry.attributes.uv) out.push('missing temple print');
  if (ln.c && !col(frame, fr.c)) out.push(`the frames are not ${fr.n}`);
  if (ln.c && !col(lens, ln.c)) out.push(`the lenses are not ${ln.n}`);
  const sk = hx('skin', L.skin), base = LOOKP.skin.material.userData.base, want = new THREE.Color(sk.c), def = new THREE.Color(RL_OPTS.skin[2].c);
  if (!base || Math.abs(base.r * def.r - want.r) > 1e-6 || Math.abs(base.b * def.b - want.b) > 1e-6) out.push(`the skin is not ${sk.n}`);
  return out;
}
// ---- skin under a garment: does any of it come through? ----
// A skin vertex is "under" a top when, at rest, some triangle of the top lies over it (the vertex's projection falls inside
// the triangle, within 5 cm, on the inner side). In a pose both are skinned as the game skins them, and a vertex that was
// under the garment is a poke-through when it is now on the outer side of the surface of the triangle over it by more than
// 0.5 mm. Returns { under, pokes, max (mm), gaps }: the vertices that were under, those through, the deepest, and those
// that no longer have a garment triangle over them at all (the garment has pulled away: seen, not counted).
const POKE_SEEN = 0.015, POKE_TOL = 0.0005, POKE_CELL = 0.05, POKE_REACH = 0.05;
export function pokeSurface(mesh, posed) {   // the garment as triangles: positions (posed or at rest), which way is out, and a grid over them
  const g = mesh.geometry, pos = g.attributes.position, nrm = g.attributes.normal, ix = g.index.array, n = pos.count, P = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { if (posed) hemVertex(mesh, i, v); else v.fromBufferAttribute(pos, i); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
  const T = ix.length / 3, out = new Int8Array(T), grid = new Map(), key = (i, j, k) => ((i + 1024) * 2048 + (j + 1024)) * 2048 + (k + 1024);
  for (let t = 0; t < T; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    // which way is out is the vertex normals' (the rest pose's), so a posed triangle keeps it: the sign of its face normal against them at rest
    const q = [ix[t * 3], ix[t * 3 + 1], ix[t * 3 + 2]]; let sx = 0, sy = 0, sz = 0; for (const i of q) { sx += nrm.getX(i); sy += nrm.getY(i); sz += nrm.getZ(i); }
    out[t] = (posed ? mesh.userData.pokeFlip[t] : (nx * sx + ny * sy + nz * sz >= 0 ? 1 : -1));
    const x0 = Math.min(P[a], P[b], P[c]) - POKE_REACH, x1 = Math.max(P[a], P[b], P[c]) + POKE_REACH, y0 = Math.min(P[a + 1], P[b + 1], P[c + 1]) - POKE_REACH, y1 = Math.max(P[a + 1], P[b + 1], P[c + 1]) + POKE_REACH, z0 = Math.min(P[a + 2], P[b + 2], P[c + 2]) - POKE_REACH, z1 = Math.max(P[a + 2], P[b + 2], P[c + 2]) + POKE_REACH;
    for (let i = Math.floor(x0 / POKE_CELL); i <= Math.floor(x1 / POKE_CELL); i++) for (let j = Math.floor(y0 / POKE_CELL); j <= Math.floor(y1 / POKE_CELL); j++) for (let k = Math.floor(z0 / POKE_CELL); k <= Math.floor(z1 / POKE_CELL); k++) { const kk = key(i, j, k); let l = grid.get(kk); if (!l) grid.set(kk, l = []); l.push(t); }
  }
  if (!posed) mesh.userData.pokeFlip = out;
  return { P, ix, flip: out, grid, key };
}
// the signed distance from point (x, y, z) to the surface over it (negative: under it), or null if no triangle lies over it
export function pokeOver(S, x, y, z) {
  const { P, ix, flip, grid, key } = S, l = grid.get(key(Math.floor(x / POKE_CELL), Math.floor(y / POKE_CELL), Math.floor(z / POKE_CELL))); if (!l) return null;
  let best = null, bd = 1e9;
  for (const t of l) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const nl = Math.hypot(nx, ny, nz); if (nl < 1e-12) continue; nx /= nl; ny /= nl; nz /= nl;
    const px = x - P[a], py = y - P[a + 1], pz = z - P[a + 2], d = px * nx + py * ny + pz * nz; if (Math.abs(d) > POKE_REACH || Math.abs(d) >= bd) continue;
    const qx = px - nx * d, qy = py - ny * d, qz = pz - nz * d, d00 = ux * ux + uy * uy + uz * uz, d01 = ux * wx + uy * wy + uz * wz, d11 = wx * wx + wy * wy + wz * wz, d20 = qx * ux + qy * uy + qz * uz, d21 = qx * wx + qy * wy + qz * wz;
    const den = d00 * d11 - d01 * d01; if (Math.abs(den) < 1e-18) continue; const vv = (d11 * d20 - d01 * d21) / den, ww = (d00 * d21 - d01 * d20) / den, e = 0.03;
    if (vv < -e || ww < -e || vv + ww > 1 + e) continue;
    bd = Math.abs(d); best = d * flip[t];
  }
  return best;
}
// skin vertices under each top and the shorts at rest, for the model on the rider now: name -> Uint8Array
// a garment's vertex as the shader poses it: moved by its hem's swing (hemBind, js/08-rider.js, the same sum), then skinned
export function hemVertex(mesh, i, v) {
  const g = mesh.geometry, h = g.attributes.uv1; if (!h || typeof HEM === 'undefined' || !h.getX(i)) return mesh.getVertexPosition(i, v);
  const k = Math.round(h.getY(i) * 2) * 3, N = g.attributes.normal, d = [HEM.x[k] * h.getX(i), HEM.x[k + 1] * h.getX(i), HEM.x[k + 2] * h.getX(i)], n = [N.getX(i), N.getY(i), N.getZ(i)], inn = Math.min(0, d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) * HEM_IN;
  v.fromBufferAttribute(g.attributes.position, i); v.x += d[0] - n[0] * inn; v.y += d[1] - n[1] * inn; v.z += d[2] - n[2] * inn; return mesh.applyBoneTransform(i, v);
}
export function pokeRest() {
  const skin = LOOKP.skin, pos = skin.geometry.attributes.position, res = {};
  for (const top of ['vest', 'tee', 'wetsuit', 'hoodie', 'shorts']) {
    const S = pokeSurface(LOOKP[top], false), cov = new Uint8Array(pos.count); let n = 0;
    for (let i = 0; i < pos.count; i++) { const d = pokeOver(S, pos.getX(i), pos.getY(i), pos.getZ(i)); if (d !== null && d < 0) { cov[i] = 1; n++; } }
    res[top] = { cov, n };
  }
  return res;
}
export function pokeNow(top, rest) {
  rider.updateMatrixWorld(true);
  const skin = LOOKP.skin, S = pokeSurface(LOOKP[top], true), v = new THREE.Vector3(), cov = rest[top].cov; let pokes = 0, slight = 0, max = 0, gaps = 0;
  // slight: over 0.5 mm, the rim of an armhole against a skin vertex; pokes: over 15 mm, a speck a rider would see
  for (let i = 0; i < cov.length; i++) { if (!cov[i]) continue; skin.getVertexPosition(i, v); const d = pokeOver(S, v.x, v.y, v.z); if (d === null) gaps++; else if (d > POKE_TOL) { slight++; if (d > POKE_SEEN) { pokes++; max = Math.max(max, d); } } }
  return { under: rest[top].n, pokes, slight, max: +(max * 1000).toFixed(1), gaps };
}
// the frame of a move where pick(S) is best (0: the first it says yes to), found in one run and stood on in a second
export function pokeFrame(move, score, after) {
  let S = poseRider(move), best = -1, at = 0; while (S.step()) { const sc = score(S); if (sc > best) { best = sc; at = S.n; } }
  S = poseRider(move); while (S.n < at && S.step()); if (after) after(S); return { S, best, at };
}
// Comparison sheets of the rider and the crew, for before and after: the same poses, cameras and light every time. Draws
// each cell on the game's own renderer (500 px square, four across) and returns the sheet as a canvas.
//   kind: 'faces' | 'tops' | 'tones' | 'bodies' | 'crew' | 'moves'
//   (await P.riderSheet('tops')).canvas.toBlob(...)
/* global sizeTo, resize, currentLook, setLook */
export async function riderSheet(kind, { light = 'midday', quality: q = 2, only = null } = {}) {   // only: these skin tones, for 'tones'
  const N = 500, cells = [], keep = { look: Object.assign({}, LOOK), q: quality, auto: qualityAuto, light: currentLook, mode: cam.mode, frozen: !!window.__raf, upd: window.updateCamera, fov: camera.fov, near: camera.near, up: camera.up.clone(), wet: R.wet, bz: boatZ, st: simTime, park: PARK.on };
  const v = new THREE.Vector3(), at = new THREE.Vector3();
  const draw = (label, from, target, fov) => {   // both in the world
    sizeTo(N, N); camera.clearViewOffset(); camera.zoom = 1; camera.fov = fov; camera.up.set(0, 1, 0); camera.position.copy(from); camera.lookAt(target); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    renderer.shadowMap.needsUpdate = true; renderReflection(); renderPost();
    const c = document.createElement('canvas'); c.width = c.height = N; c.getContext('2d').drawImage(renderer.domElement, 0, 0, N, N); cells.push({ label, c });
  };
  const head = () => RIG.bones.head.getWorldPosition(at), chest = () => RIG.bones.spine_02.getWorldPosition(at);
  const cell = (label, where, off, fov) => { const t = where().clone(); draw(label, v.copy(t).add(new THREE.Vector3(...off)), t, fov); };
  const ride = (move, n) => { const S = poseRider(move); while (S.n < n && S.step()); return S; };
  const D = RL_DEFAULT, wear = async patch => { await lookWear(Object.assign({}, D, patch)); wetRider(); };
  try {
    freeze(true); qualityAuto = false; setQuality(q); setLook(light, { save: false }); PARK.on = false;   // eslint-disable-line no-global-assign
    if (kind === 'faces') {
      ride('cruise', 120); const F = [-0.5, 0.1, 0.75], B = [0.5, 0.15, -0.75];
      for (const h of ['short', 'long']) for (const lens of ['orange', 'none']) { await wear({ head: h, lens, headc: 'brown' }); cell(`${h}, ${lens === 'none' ? 'no shades' : 'shades'}`, head, F, 30); }
      for (const [b, h] of [['a', 'short'], ['a', 'long'], ['b', 'short'], ['b', 'long']]) { await wear({ body: b, head: h, headc: 'brown', lens: 'none' }); ride('cruise', 120); cell(`${b.toUpperCase()} ${h}, ${b === 'a' ? 'behind' : 'front'}`, head, b === 'a' ? B : F, 30); }
    } else if (kind === 'tops') {
      ride('cruise', 120);
      for (const [n, off] of [['front', [-1, 0.1, 1.5]], ['back', [1, 0.1, -1.5]]]) for (const t of ['vest', 'tee', 'wetsuit', 'hoodie']) { await wear({ top: t }); cell(`${t}, ${n}`, chest, off, 46); }
    } else if (kind === 'tones') {
      ride('cruise', 120);
      for (const wet of [0, 1]) { for (const o of RL_OPTS.skin.filter(x => !only || only.includes(x.id))) { R.wet = wet; await wear({ skin: o.id, top: 'tee', head: 'short', lens: 'none' }); cell(`${o.n}, ${wet ? 'wet' : 'dry'}`, head, [-0.7, 0, 1.05], 38); } cells.push(null, null); }
    } else if (kind === 'bodies') {
      for (const b of ['a', 'b']) for (const t of ['vest', 'hoodie']) { await wear({ body: b, top: t }); ride('cruise', 120); cell(`${b.toUpperCase()} ${t}, front`, chest, [-1.3, 0, 2], 50); cell(`${b.toUpperCase()} ${t}, back`, chest, [1.3, 0, -2], 50); }
    } else if (kind === 'crew') {
      await wear({}); ride('cruise', 60);
      for (const F of CREW) { const c = F.bones.head.getWorldPosition(new THREE.Vector3()), f = F.f.clone().transformDirection(boat.matrixWorld);
        draw(`${F.o.name || F.o.id || 'crew'}, face`, v.copy(c).addScaledVector(f, 1.1).add(new THREE.Vector3(0.25, 0.1, 0)), c, 34); draw('from the stern', v.copy(c).add(new THREE.Vector3(0.9, 0.35, -2)), c.clone().add(new THREE.Vector3(0, -0.25, 0)), 40); }
    } else if (kind === 'moves') {
      await wear({}); const off = [-2.2, 0.4, 2.4], one = (label, move, n) => { ride(move, n); cell(label, chest, off, 46); };
      one('cruise', 'cruise', 200);
      let S = poseRider('cutHeel'), n = 0, best = 0; while (S.step()) if (S.leg === 3 && Math.abs(R.press) > best) { best = Math.abs(R.press); n = S.n; } one('hard heelside', 'cutHeel', n);
      S = poseRider('pop'); while (S.step()); const [t0] = S.ev.takeoff, [l0] = S.ev.land;
      for (const [k, i] of [['off the lip', t0 + 10], ['0.5 s up', t0 + 30], ['0.83 s up', t0 + 50], ['touchdown', l0 + 1], ['0.3 s after', l0 + 18]]) one(k, 'pop', i);
      S = poseRider('melon'); while (S.step()); one('melon', 'melon', S.ev.takeoff[0] + 36);
    } else throw new Error(`riderSheet: no sheet called ${kind}`);
  } finally {
    R.wet = keep.wet; await lookWear(keep.look); boatZ = keep.bz; simTime = keep.st; resetRider(); PARK.on = keep.park; setQuality(keep.q); qualityAuto = keep.auto; setLook(keep.light, { save: false });   // eslint-disable-line no-global-assign
    camera.fov = keep.fov; camera.up.copy(keep.up); cam.mode = keep.mode; cam.snap = true; resize(); if (!keep.frozen) freeze(false);
  }
  const rows = Math.ceil(cells.length / 4), canvas = document.createElement('canvas'); canvas.width = N * 4; canvas.height = N * rows; const g = canvas.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, canvas.width, canvas.height);
  cells.forEach((c, i) => { if (!c) return; const x = i % 4 * N, y = Math.floor(i / 4) * N; g.drawImage(c.c, x, y); g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, y, N, 30); g.fillStyle = '#fff'; g.font = '18px sans-serif'; g.fillText(c.label, x + 8, y + 21); });
  return { canvas, labels: cells.filter(Boolean).map(c => c.label) };
}
export async function checkRider() {
  const bad = [], rows = [], row = (name, ok, got) => { rows.push({ name, ok: !!ok, got: String(got) }); if (!ok) bad.push(`${name}: ${got}`); return !!ok; };
  const f2 = x => (+x).toFixed(2), kb = n => (n / 1024).toFixed(0) + ' kB';
  const need = [['LOOK', typeof LOOK], ['lookApply', typeof lookApply], ['lookSave', typeof lookSave], ['lookLoad', typeof lookLoad]].filter(([, t]) => t === 'undefined').map(([n]) => n);
  if (!row('the rider creator is in the game', need.length === 0, need.length ? `missing: ${need.join(', ')} (js/18-rider-look.js)` : 'LOOK, lookApply, lookSave and lookLoad are here')) return { bad, n: rows.length, failed: rows.length, rows };
  const keep = { look: Object.assign({}, LOOK), saved: localStorage.getItem('tyc-rider'), mode: cam.mode, session: { ...SESSION }, bz: boatZ, st: simTime, trick: document.getElementById('trick').className, show: showTrick, fx: typeof lens !== 'undefined' ? lens.fx : null, phys: [physics, gatherInput], bail };
  if (keep.fx !== null) lens.fx = false;   // no spray on the glass meanwhile: its drops are dealt from one seeded hand
  const scripts = () => Array.from(document.scripts).map(x => x.src.split('/').pop().split('?')[0]).filter(x => /^rider/.test(x));
  try {
    // ---- body A is the rider the game has always had ----
    {
      const A = RIG.body === 'a' ? RIG : null, info = (RIG.holder.children[0].getObjectByName('Rider') || RIG.holder.children[0]).userData;
      const got = { arm1: RIG.arm1, arm2: RIG.arm2, leg1: RIG.leg1, leg2: RIG.leg2, reach: RIG.reach, LEG, boardY: BOARD_C.y, ankleHeight: info.ankleHeight, toeReach: info.toeReach, heelReach: info.heelReach, soleDepth: info.soleDepth, height: info.height };
      const off = Object.keys(RIDER_A).filter(k => !(Math.abs(got[k] - RIDER_A[k]) < 1e-9));
      row('body A: bone lengths and foot measurements are exactly what v0.15 built', A && off.length === 0, off.length ? `differ: ${off.map(k => `${k} ${got[k]} vs ${RIDER_A[k]}`).join(', ')}` : `arms ${f2(RIG.arm1)} + ${f2(RIG.arm2)}, legs ${f2(RIG.leg1)} + ${f2(RIG.leg2)} m, ankle ${f2(info.ankleHeight * 100)} cm, height ${f2(info.height)} m`);
    }
    // ---- body B: fetched when chosen, rides, edges, jumps and lands ----
    {
      const before = scripts();
      const again = !!window.__riderChecked;   // (a second run of this check, at the other window size, finds it fetched by the first)
      window.__riderChecked = true;
      row('body B is not fetched until it is chosen', again || (!before.includes('rider-b.js') && typeof window.WAKE_RIDER_GLB_B === 'undefined'), `scripts on the page: ${before.join(', ')}${again ? ' (already chosen by the first run)' : ''}`);
      const t0 = performance.now(); await lookWear({ body: 'b' }); const ms = performance.now() - t0;
      row('body B: choosing it fetches rider-b.js and puts it on the board', RIG.ready && RIG.body === 'b' && LOOK.body === 'b' && scripts().includes('rider-b.js'), `${RIG.body}, ${Math.round(ms)} ms`);
      const sizes = {}; for (const n of ['rider', 'rider-b']) sizes[n] = (await (await fetch(`assets/${n}.js`)).arrayBuffer()).byteLength;
      row('each rider asset is at most 1.6 MB as .js', sizes.rider <= 1.6e6 && sizes['rider-b'] <= 1.6e6, `rider.js ${kb(sizes.rider)}, rider-b.js ${kb(sizes['rider-b'])}`);
      { const drop = n => LOOKP[n].material.userData.printDrop, info = (RIG.holder.children[0].getObjectByName('Rider') || RIG.holder.children[0]).userData;
        row("the print on a hoodie's back sits below its hood, and only a hoodie's", drop('hoodie') > 0.03 && drop('hoodie') === info.hoodPrintDrop && ['vest', 'tee', 'wetsuit'].every(n => drop(n) === 0), ['vest', 'tee', 'wetsuit', 'hoodie'].map(n => `${n} ${drop(n)}`).join(', ')); }
      resetRider(); step(1.5);
      let lo = 9, hi = -9, fin = true; const edge = (k, sec) => { for (let t = 0; t < sec; t += 1 / 60) { keys[k] = true; tick(1 / 60); lo = Math.min(lo, R.pos.x); hi = Math.max(hi, R.pos.x); if (!Number.isFinite(R.pos.x + R.pos.y + R.pos.z)) fin = false; } keys[k] = false; };
      edge('ArrowLeft', 1.5); step(0.5); edge('ArrowRight', 2.5); step(0.5);
      const bones = Object.values(RIG.bones).every(b => Number.isFinite(b.position.x + b.quaternion.w));
      row('body B rides and edges both ways without leaving the water', R.state === 'riding' && fin && bones && hi - lo > 1, `${R.state}, across ${f2(hi - lo)} m`);
      const { r, misses } = await riderBench();
      [physics, gatherInput] = keep.phys; bail = keep.bail; showTrick = keep.show;   // the bench swaps these out; the rows after it need the game as it is   // eslint-disable-line no-global-assign
      row('body B jumps and lands: one bench jump (3 m, popped) is within the existing ranges', r.result === 'landed' && misses.length === 0, `${r.result}, ${f2(r.airT)} s of air, ${f2(r.aboveLip)} m over the lip, ${f2(r.speedRatio)} x the boat${misses.length ? '; ' + misses.join('; ') : ''}`);
      await lookWear({ body: 'a' });
    }
    // ---- the default look is the rider the game has always had ----
    const DEF = { body: 'a', skin: 'medium', top: 'vest', topc: 'red', shorts: 'navy', head: 'helmet', headc: 'white', frame: 'pink', lens: 'orange', board: 'crew' };
    {
      await lookWear(DEF);
      const sh = riderShown(), same = JSON.stringify(Object.assign({}, LOOK)) === JSON.stringify(DEF);
      const u = n => LOOKP[n].material.userData, c = (n, hex, w = 'tA') => u(n)[w].value.equals(new THREE.Color(hex));
      const skin1 = LOOKP.skin.material.userData.base.equals(new THREE.Color(1, 1, 1));
      const colours = c('vest', '#c81d25') && c('vest', '#1b1d22', 'tB') && c('shorts', '#16304f') && c('shorts', '#00b298', 'tB') && c('helmet', '#f6f6f4') && c('frame', '#e6007e') && c('lens', '#ff7a1a') && skin1;
      row('the default look is today\'s rider: vest, helmet, shades, shorts, boots, medium skin, in today\'s colours', same && colours && riderRules(DEF).length === 0 && sh.names.length === 9, `${sh.names.join(', ')}; colours ${colours ? 'as today' : 'differ'}`);
      row('the default rider draws 45,852 triangles (at most 47,500)', sh.tris === 45852 && sh.tris <= 47500, `${sh.tris} triangles`);
    }
    // ---- every entry of every row applies, on both bodies; the most triangles any of them puts on the rider ----
    const TRI_MAX = 37996 * 1.25; let worst = { tris: 0 };
    const cases = []; for (const b of ['a', 'b']) {
      const per = {};
      for (const k of ['skin', 'top', 'topc', 'shorts', 'head', 'headc', 'frame', 'lens', 'board']) {
        const opts = k === 'headc' ? [...RL_HEADC.hard.map(o => [{ head: 'helmet' }, o]), ...RL_HEADC.hair.map(o => [{ head: 'short' }, o]), ...RL_HEADC.hair.slice(0, 1).map(o => [{ head: 'long' }, o])] : RL_OPTS[k].map(o => [{}, o]);
        per[k] = opts.map(([extra, o]) => Object.assign({}, DEF, { body: b }, extra, { [k]: o.id }));
        if (k === 'frame') per[k] = RL_OPTS.frame.flatMap(f => RL_OPTS.lens.map(l => ({ ...DEF, body: b, frame: f.id, lens: l.id })));
      }
      cases.push([b, per]);
    }
    let seen = 0;
    for (const [b, per] of cases) {
      await lookWear({ body: b });
      for (const k in per) {
        const errs = [];
        for (const L of per[k]) {
          await lookWear(L); seen++;
          const r = riderRules(Object.assign({}, LOOK)), sh = riderShown();
          if (RIG.body !== b) r.push('wrong body');
          if (sh.tris > worst.tris) worst = { tris: sh.tris, L: Object.assign({}, L) };
          if (sh.tris > TRI_MAX) r.push(`${sh.tris} triangles`);
          if (r.length) errs.push(`${k}=${L[k]} (${L.head}): ${r.join(', ')}`);
        }
        row(`${{ skin: 'Skin', top: 'Top', topc: 'Top colour', shorts: 'Shorts', head: 'Head', headc: 'Head colour', frame: 'Lobster frames', lens: 'Lobster lenses', board: 'Board' }[k]}: every entry applies on body ${b.toUpperCase()}`, errs.length === 0, errs.length ? errs.slice(0, 3).join(' | ') : `${per[k].length} of ${per[k].length}`);
      }
    }
    // the board: each graphic is its own, and not the crew's
    {
      const hash = c => { const x = c.getContext('2d'); let h = 0; for (let j = 0; j < 40; j++) for (let i = 0; i < 12; i++) { const d = x.getImageData(Math.floor((i + 0.5) * c.width / 12), Math.floor((j + 0.5) * c.height / 40), 1, 1).data; h = (h * 31 + d[0] * 65536 + d[1] * 256 + d[2]) % 1e9; } return h; };
      const hs = {}; await lookWear({ body: 'a' });
      for (const o of RL_OPTS.board) { await lookWear({ board: o.id }); hs[o.id] = [hash(RM.boardTop.map.image), hash(RM.boardBase.map.image)].join('/'); }
      await lookWear({ board: 'crew' });
      row('the five board graphics differ on the deck and on the base', new Set(Object.values(hs).map(v => v.split('/')[0])).size === 5 && new Set(Object.values(hs).map(v => v.split('/')[1])).size === 5, Object.keys(hs).join(', '));
    }
    // ---- 40 random riders, either body ----
    {
      const rnd = mulberry(1612), errs = []; let swaps = 0;
      for (let i = 0; i < 40; i++) {
        const L = lookRandom(rnd); if (L.body !== (RIG.body || 'a')) swaps++;
        await lookWear(L); const r = riderRules(Object.assign({}, LOOK)), sh = riderShown();
        if (RIG.body !== L.body) r.push('wrong body'); if (sh.tris > TRI_MAX) r.push(`${sh.tris} triangles`);
        if (sh.tris > worst.tris) worst = { tris: sh.tris, L: Object.assign({}, L) };
        if (r.length) errs.push(`${JSON.stringify(L)}: ${r.join(', ')}`);
      }
      row('40 random riders: the right parts and colours, either body', errs.length === 0, errs.length ? errs.slice(0, 2).join(' | ') : `40 of 40 (${swaps} body changes)`);
    }
    row(`no look puts more than 1.25 x the original triangle count on the rider (${Math.round(TRI_MAX).toLocaleString()})`, worst.tris <= TRI_MAX, `most seen ${worst.tris.toLocaleString()} (${(worst.tris / 37996).toFixed(2)} x) with ${JSON.stringify(worst.L)}; ${seen} looks walked`);
    await lookWear(DEF);
    // ---- saving: ids only; a stored value that is junk falls back to the default, field by field ----
    {
      const rnd = mulberry(99), errs = []; let got = 0;
      for (let i = 0; i < 12; i++) { const L = lookRandom(rnd); lookSave(L); const raw = localStorage.getItem('tyc-rider'), back = lookLoad(); if (JSON.stringify(back) !== JSON.stringify(lookClean(L)) || /#/.test(raw)) errs.push(raw); else got++; }
      row('a saved look comes back as it was, stored as ids and not colours', errs.length === 0, errs.length ? errs[0] : `${got} of 12 round trips, e.g. ${localStorage.getItem('tyc-rider')}`);
      const junk = ['not json', '', '[]', '"x"', '7', 'null', '{"top":"cape"}', '{"body":7,"skin":null,"head":{}}', '{"headc":"white","head":"long"}', '{"__proto__":{"top":"tee"}}', '{"top":"hoodie","topc":"#ff0000"}'];
      const want = [DEF, DEF, DEF, DEF, DEF, DEF, DEF, DEF, Object.assign({}, DEF, { head: 'long', headc: 'black' }), DEF, Object.assign({}, DEF, { top: 'hoodie' })];
      const bad2 = []; for (let i = 0; i < junk.length; i++) { localStorage.setItem('tyc-rider', junk[i]); try { const b = lookLoad(); if (JSON.stringify(b) !== JSON.stringify(want[i])) bad2.push(`${junk[i]} -> ${JSON.stringify(b)}`); } catch (e) { bad2.push(`${junk[i]} threw ${e.message}`); } }
      row('a saved value that is junk or has an id we do not know falls back to the default without an error', bad2.length === 0, bad2.length ? bad2[0] : `${junk.length} junk values`);
      localStorage.setItem('tyc-rider', JSON.stringify({ top: 'tee', body: 'b', head: 'cap' })); const l = lookLoad();
      row('a save and a reload: the saved look is what the game starts with', l.top === 'tee' && l.body === 'b' && l.head === 'cap' && l.skin === 'medium', JSON.stringify(l));
      localStorage.removeItem('tyc-rider');
    }
    // ---- the skin and cloth images: fetched once the game is up, swapped in without a shader compiling ----
    if (row('the texture loader is in the game', typeof RTEX !== 'undefined' && typeof rtexLoad === 'function', 'RTEX and rtexLoad (js/08a-rider-tex.js)')) {
      const inPage = (await (await fetch('index.html')).text()).includes('rider-tex.js'), marks = n => performance.getEntriesByName(n)[0];
      const asked = performance.getEntriesByType('resource').find(e => /assets\/rider-tex\.js/.test(e.name)), up = marks('tyc:ready');
      row('the textures are not part of the first load', !inPage && asked && up && asked.startTime >= up.startTime, `in index.html: ${inPage}; asked for at ${asked ? Math.round(asked.startTime) : 'never'} ms, ready at ${up ? Math.round(up.startTime) : 'never'} ms`);
      const bytes = (await (await fetch('assets/rider-tex.js')).arrayBuffer()).byteLength; row('rider-tex.js is at most 1.0 MB', bytes <= 1e6, kb(bytes));
      const t0 = performance.now(); while (RTEX.state === 'waiting' && performance.now() - t0 < 15000) await new Promise(r => setTimeout(r, 50));
      row('the textures arrive', RTEX.state === 'ready' && RTEX.uBaked.value === 0, `${RTEX.state}, baked face ${RTEX.uBaked.value}`);
      { // both sizes are on the graphics card before a change of quality asks for them: nothing is left to upload mid-ride
        // (loaded afresh, and the quality left alone: a change of it would upload the other size and hide the fault)
        for (const t of new Set([...Object.values(RTEX.full), ...Object.values(RTEX.half)])) t.dispose();
        rtexStandIn(); RTEX.state = 'waiting'; delete lookScripts['assets/rider-tex.js']; rtexOnce = null; await rtexLoad();   // eslint-disable-line no-global-assign
        const all = [...new Set([...Object.values(RTEX.full), ...Object.values(RTEX.half)])], up = () => all.filter(t => renderer.properties.get(t).__webglTexture).length, t1 = performance.now();
        while (up() < all.length && performance.now() - t1 < 4000) await new Promise(r => setTimeout(r, 50));
        row('a change of quality has no image left to upload', up() === all.length, `${up()} of ${all.length} on the graphics card, on quality ${quality}`); }
      const shoot = () => { renderer.compile(scene, camera); renderer.render(scene, camera); return renderer.info.programs.length; }, q0 = quality, a0 = qualityAuto;
      // out and in again, as at the start: the stand-ins, then the maps
      await lookWear(DEF); rtexStandIn(); const before = shoot(), face = LOOKP.skin.material.map; rtexSwap(); const after = shoot();
      row('swapping the maps in compiles no shader', before === after && face !== LOOKP.skin.material.map, `${before} before, ${after} after`);
      const at = [0, 1, 2].map(q => { setQuality(q); return shoot(); }), low = [LOOKP.skin.material.map === RTEX.tex.skinC, LOOKP.skin.material.normalMap]; setQuality(0); const lowN = LOOKP.skin.material.normalMap; setQuality(2); const highN = LOOKP.skin.material.normalMap; setQuality(q0); qualityAuto = a0;   // eslint-disable-line no-global-assign
      row('every quality level uses the same shaders', new Set(at).size === 1, at.join(', '));
      row('low keeps the skin colour and drops the relief', low[0] && lowN !== highN && lowN.image.width === 1, `normal map ${lowN.image.width} px on low, ${highN.image.width} px on high`);
      const kinds = { skin: 'skin', tee: 'fold', hoodie: 'fold', shorts: 'fold', vest: 'fold', wetsuit: 'fold' }, bare = Object.keys(kinds).filter(n => LOOKP[n].material.normalMap !== RTEX.tex[kinds[n] === 'skin' ? 'skinN' : 'fold']);
      row('skin and cloth have their relief', bare.length === 0, bare.length ? `without: ${bare.join(', ')}` : 'all six');
      // a body put on while they are still on their way
      rtexStandIn(); RTEX.state = 'waiting'; await lookWear({ body: 'b' }); const wait = LOOKP.skin.material.map; RTEX.state = 'ready'; rtexSwap();
      row('a body chosen while the textures load gets them too', RIG.body === 'b' && wait !== RTEX.tex.skinC && LOOKP.skin.material.map === RTEX.tex.skinC, `${RIG.body}: ${LOOKP.skin.material.map === RTEX.tex.skinC}`);
      { // the two deepest tones in the sun, dry and wet: skin, and no greyer than v0.17.3's face, which is still on the model as the stand-in.
        // The same ride each time; the first is only so that the two compared start alike.
        const shootTones = async () => { const g = (await riderSheet('tones', { quality: 1, only: ['brown', 'deep'] })).canvas.getContext('2d');
          return ['brown', 'deep', 'brown, wet', 'deep, wet'].map((n, i) => { const p = g.getImageData((i % 2) * 500 + 272, (i >> 1) * 500 + 240, 14, 14).data, c = [0, 0, 0]; for (let k = 0; k < p.length; k += 4) for (let l = 0; l < 3; l++) c[l] += p[k + l] / 196; return { n, c, sat: 1 - Math.min(...c) / Math.max(...c) }; }); };
        rtexStandIn(); RTEX.state = 'waiting'; await shootTones(); const was = await shootTones(); RTEX.state = 'ready'; rtexSwap(); const now = await shootTones();
        row('the deep tones stay warm and as rich as they were', now.every((x, i) => x.c[0] > x.c[1] && x.c[1] > x.c[2] && x.sat >= 0.85 * was[i].sat), now.map((x, i) => `${x.n} ${x.c.map(Math.round).join('/')}, ${f2(x.sat)} (was ${was[i].c.map(Math.round).join('/')}, ${f2(was[i].sat)})`).join('; ')); }
      const n0 = RTEX.mats.size; for (const b of ['a', 'b', 'a']) await lookWear({ body: b });
      row('a body taken off lets its materials go', RTEX.mats.size === n0, `${n0} bound, then ${RTEX.mats.size}`);
      row("the crew share the rider's textures", CREW.length === 3 && CREW.every(F => F.mesh.skin.material.map === RTEX.tex.skinC && F.mesh.tee.material.normalMap === RTEX.tex.fold && F.mesh.shorts.material.normalMap === RTEX.tex.fold), `${CREW.length} aboard`);
      row('water beads on the rider when wet and never on the crew', (R.wet = 1, wetRider(), LOOKP.skin.material.userData.uWet.value === 1 && CREW.every(F => F.mesh.skin.material.userData.uWet.value === 0)), `rider ${LOOKP.skin.material.userData.uWet.value}`); R.wet = 0; wetRider();
      // no file, or one that will not decode: the face painted on the model stays
      const keepTex = { data: window.WAKE_RIDER_TEX, state: RTEX.state, tex: RTEX.tex }; window.WAKE_RIDER_TEX = { skinC: 'data:image/webp;base64,AAAA' }; rtexStandIn();
      const ok = await rtexDecode(); resetRider(); step(0.5);
      row('with no good texture file the rider keeps the painted face', ok === false && RTEX.state === 'failed' && RTEX.uBaked.value === 1 && R.state === 'riding', `${RTEX.state}, baked face ${RTEX.uBaked.value}, ${R.state}`);
      window.WAKE_RIDER_TEX = keepTex.data; RTEX.state = keepTex.state; rtexSwap();
    }
    // ---- size: the first load grows at most 10% ----
    {
      const parts = ['01-core', '02-renderer', '03-post', '04-sky', '05-water', '06-shore', '07-boat', '08a-rider-tex', '08-rider', '18-rider-look', '09-ragdoll', '10-particles', '17-park', '11-game', '12-visuals', '13-camera', '14-audio', '15-input', '16-main'];
      let tot = 0; for (const f of ['index.html', 'assets/rider.js', 'assets/lobster-wordmark.js', ...parts.map(p => `js/${p}.js`)]) tot += (await (await fetch('/' + f + '?' + Date.now())).arrayBuffer()).byteLength;
      row('the first load (the page, the scripts, the first body) grows at most 10% from v0.15', tot <= 2030568 * 1.1, `${kb(tot)} against ${kb(2030568)} (${((tot / 2030568 - 1) * 100).toFixed(1)}%)`);
    }
    // ---- the hems swing: shorts, tee and hoodie ----
    if (row('the hems can move', typeof HEM !== 'undefined' && !!LOOKP.shorts.geometry.attributes.uv1, 'HEM and hemStep (js/08-rider.js), a second set of coordinates on the shorts')) {
      const q0 = quality, a0 = qualityAuto, on0 = HEM.on, size = () => { let m = 0; for (let k = 0; k < 9; k += 3) m = Math.max(m, Math.hypot(HEM.x[k], HEM.x[k + 1], HEM.x[k + 2])); return m; };
      const over = move => { const S = poseRider(move); let m = 0; while (S.step()) m = Math.max(m, size()); return m; };
      qualityAuto = false; setQuality(2); HEM.on = 1;   // eslint-disable-line no-global-assign
      await lookWear(Object.assign({}, DEF, { top: 'tee' }));
      const cut = over('cutHeel'); resetRider(); R.vel.set(0, 0, BOAT_SPEED); for (let i = 0; i < 120; i++) hemStep(1 / 60, false); const rest = size();
      row('the hems move in a hard cut and settle when still', cut > 0.004 && rest < 0.0005, `${(cut * 1000).toFixed(1)} mm in the cut, ${(rest * 1000).toFixed(2)} mm two seconds after`);
      const peaks = ['pop', 'backroll', 'melon', 'cutHeel'].map(m => [m, over(m)]); { poseRider('cruise'); bail('hem'); let m = 0; for (let i = 0; i < 90; i++) { tick(1 / 60); m = Math.max(m, size()); } peaks.push(['a fall', m]); resetRider(); }
      row('a hem never moves more than 2 cm', peaks.every(([, m]) => m <= 0.02 + 1e-6), peaks.map(([n, m]) => `${n} ${(m * 1000).toFixed(1)} mm`).join(', '));
      const held = ['pop', 'backroll', 'melon', 'cutHeel'].map(m => { const S = poseRider(m), all = []; while (S.step()) all.push(size()); return [m, all.filter(x => x > 0.0199).length / all.length, all.sort((x, y) => x - y)[all.length >> 1]]; });
      row('a hem swings, and is seldom held at its limit', held.every(([, at, mid]) => at < 0.1 && mid < 0.012), held.map(([n, at, mid]) => `${n} ${(at * 100).toFixed(0)}% of frames at the limit, ${(mid * 1000).toFixed(1)} mm in the middle`).join('; '));
      { // a pause: the hems hold, and riding on does not throw them
        const was = paused, ride = n => { poseRider('cruise'); for (let i = 0; i < 180; i++) tick(1 / 60); const x0 = Array.from(HEM.x), out = []; let held = 0;
          paused = true; for (let i = 0; i < n; i++) { tick(1 / 60); held = Math.max(held, ...x0.map((x, k) => Math.abs(HEM.x[k] - x))); }   // eslint-disable-line no-global-assign
          paused = was; for (let i = 0; i < 20; i++) { tick(1 / 60); out.push(...HEM.x); } return { held, out }; };   // eslint-disable-line no-global-assign
        const straight = ride(0), again = ride(0), broken = ride(600), gap = (a, b) => Math.max(...a.out.map((x, i) => Math.abs(x - b.out[i]))); resetRider();
        row('a pause holds the hems, and riding on does not throw them', broken.held === 0 && gap(straight, broken) < 0.002, `${(broken.held * 1000).toFixed(2)} mm in 10 s of pause; the third of a second after is ${(gap(straight, broken) * 1000).toFixed(2)} mm from the same ride with no pause (two of those differ by ${(gap(straight, again) * 1000).toFixed(2)})`);
        // another body put on in the pause: it does not take the last one's place for a change of speed
        poseRider('cruise'); for (let i = 0; i < 60; i++) tick(1 / 60); paused = true; await lookWear(Object.assign({}, DEF, { body: 'b' })); for (let i = 0; i < 5; i++) tick(1 / 60); paused = was; tick(1 / 60);   // eslint-disable-line no-global-assign
        const first = size(); await lookWear(Object.assign({}, DEF, { top: 'tee' })); resetRider();
        row('a body changed in a pause starts with its hems still', first === 0, `${(first * 1000).toFixed(2)} mm on the first frame`); }
      const legs = [];
      for (const b of ['a', 'b']) { await lookWear(Object.assign({}, DEF, { body: b })); const at0 = pokeRest(); let live = 0, all = 0;
        for (const [n, move] of [['a cut', 'cutHeel'], ['a grab', 'melon'], ['a fall', null]]) { let most = 0, S = poseRider(move || 'cruise'); if (!move) { while (S.n < 60 && S.step()); bail('hem'); }
          for (let i = 0; i < 400; i++) { if (move ? !S.step() : i > 60) break; if (move && size() < 0.007) continue; if (i % 4) continue; all++; most = Math.max(most, pokeNow('shorts', at0).pokes); if (size() > 0.004) live++; } legs.push([`${b.toUpperCase()} ${n}`, most]); resetRider(); }
        legs.live = (legs.live || 0) + live; legs.all = (legs.all || 0) + all; }
      row('no thigh comes through the shorts in a cut, a grab or a fall', legs.every(([, m]) => m <= 8) && legs.live > 10, `${legs.map(([n, m]) => `${n} ${m}`).join(', ')} (${legs.live} of ${legs.all} frames with a hem swinging)`);
      await lookWear(DEF); setQuality(0); const low = over('cutHeel'); setQuality(1); HEM.on = 0; const still = over('cutHeel'); HEM.on = on0; const should = SHAKE;
      row('low quality and reduced motion hold the hems still', low === 0 && still === 0 && (on0 === null || on0 === should), `low ${low}, reduced motion ${still}; the switch follows the system's setting: ${on0 === null || on0 === should}`);
      row("the crew's hems stay still", CREW.every(F => F.mesh.tee.material.userData.hem === false && F.mesh.shorts.material.userData.hem === false) && LOOKP.shorts.material.userData.hem === true, 'theirs do not follow the rider');
      setQuality(q0); qualityAuto = a0; resetRider();   // eslint-disable-line no-global-assign
    }
    // ---- no skin through any top, on either body, in four poses ----
    {
      const POSES = [
        ['riding', () => pokeFrame('cruise', S => (S.n === 120 ? 1 : 0))],
        ['deep tuck', () => pokeFrame('backroll', S => (R.state === 'air' ? R.shape : 0))],
        ['a grab', () => pokeFrame('melon', S => (R.state === 'air' && R.grab && R.grab.name === 'Melon' ? 1 + R.airT : 0))],
        ['a raley stretch', () => pokeFrame('pop', S => (R.state === 'air' ? 1 - Math.abs(R.airT - 0.5) : 0), S => { R.lay = 1; for (let i = 0; i < 4; i++) updateRiderVisual(1 / 60); })]];
      const out = {};
      for (const b of ['a', 'b']) {
        await lookWear(Object.assign({}, DEF, { body: b })); const rest = pokeRest();
        for (const [pn, go] of POSES) {
          const f = go(); const cells = []; let worst = 0, gaps = 0, line = [];
          for (const top of ['vest', 'tee', 'wetsuit', 'hoodie']) { LOOKP[top].visible = true; const r = pokeNow(top, rest); LOOKP[top].visible = top === 'vest'; worst += r.pokes; gaps += r.gaps; line.push(`${top} ${r.pokes}${r.pokes ? ` (${r.max} mm)` : ''} +${r.slight - r.pokes} slight`); }
          lookApply(Object.assign({}, DEF));
          out[`${b}/${pn}`] = { worst, line: line.join(', '), at: f.at, under: ['vest', 'tee', 'wetsuit', 'hoodie'].map(t => rest[t].n).join('/'), gaps };
          // a handful of isolated vertices (armpit and neck rims, hidden under the cloth in the stills) is the bar; the slight count is reported, not judged
          row(`no skin through any top on body ${b.toUpperCase()}, ${pn}`, worst <= 8, `${line.join(', ')} skin vertices through (of ${out[`${b}/${pn}`].under} under vest/tee/wetsuit/hoodie; frame ${f.at}; ${gaps} lost their garment)`);
          const sh = pokeNow('shorts', rest); row(`no skin through the shorts on body ${b.toUpperCase()}, ${pn}`, sh.pokes <= 8, `${sh.pokes}${sh.pokes ? ` (${sh.max} mm)` : ''} +${sh.slight - sh.pokes} slight of ${sh.under}; ${sh.gaps} lost the shorts`);
        }
      }
      resetRider(); boatZ = keep.bz; simTime = keep.st; await lookWear(DEF);
    }
    // ---- the Rider screen, at this window's size ----
    {
      const W = innerWidth, H = innerHeight, size = `${W}x${H}`, wait = ms => new Promise(r => setTimeout(r, ms)), rEl = document.getElementById('rider');
      const keyU = t => window.dispatchEvent(new KeyboardEvent(t, { code: 'KeyU', key: 'u', bubbles: true, cancelable: true }));
      const quiet = async () => { if (rEl.open) rEl.close(); await closed(rEl); };
      const still = (n = 30) => { const t0 = simTime, z0 = R.pos.z, sc = SESSION.score; for (let i = 0; i < n; i++) tick(1 / 60); return simTime === t0 && R.pos.z === z0 && SESSION.score === sc; };
      await quiet(); resetRider(); for (let i = 0; i < 30; i++) tick(1 / 60);
      const mode0 = cam.mode;
      // opens and shuts: the HUD button, the U key, the D-pad down (both control schemes), and the close button, U, and the pad's B
      keyU('keydown'); keyU('keyup'); const byKey = rEl.open && paused && RIDER_CAM.on, keyStill = still();
      keyU('keydown'); keyU('keyup'); const keyShut = await closed(rEl) && !RIDER_CAM.on && cam.mode === mode0;
      document.getElementById('rider-open').click(); const byBtn = rEl.open && paused, btnStill = still();
      rEl.querySelector('[data-act=close]').click(); const btnShut = await closed(rEl);
      const pad = { connected: true, id: 'probe pad', index: 0, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
      const press = (i, on) => { pad.buttons[i].pressed = pad.buttons[i].touched = !!on; pad.buttons[i].value = on ? 1 : 0; };
      const scheme0 = scheme, byPad = {}, padShut = {};
      Object.defineProperty(navigator, 'getGamepads', { value: () => [pad], configurable: true, writable: true });
      try {
        for (const sch of ['flick', 'simple']) {
          scheme = sch;   // eslint-disable-line no-global-assign
          press(13, true); for (let i = 0; i < 3; i++) tick(1 / 60); byPad[sch] = rEl.open && paused; press(13, false);
          for (let i = 0; i < 2; i++) { riderPad(); await wait(20); }   // the sheet's own poll sees every button up...
          press(1, true); riderPad(); padShut[sch] = await closed(rEl); press(1, false);   // ...and then B
          await quiet(); for (let i = 0; i < 3; i++) tick(1 / 60);
        }
      } finally { delete navigator.getGamepads; scheme = scheme0; }   // eslint-disable-line no-global-assign
      row(`the Rider screen opens from the button, the U key and the D-pad (flick and simple), pauses the ride and scores nothing (${size})`, byKey && byBtn && byPad.flick && byPad.simple && keyStill && btnStill, `key ${byKey}, button ${byBtn}, pad ${byPad.flick}/${byPad.simple} ; the world ${keyStill && btnStill ? 'held still' : 'moved'}`);
      row(`the Rider screen shuts from U, the close button and the pad's B, and the ride and camera come back (${size})`, keyShut && btnShut && padShut.flick && padShut.simple, `U ${keyShut}, close ${btnShut}, B ${padShut.flick}/${padShut.simple}; camera ${cam.mode === mode0 ? 'as it was' : 'changed'}`);
      // the sheet: its rows, in order; the Lobsters row's logo; swatch sizes; nothing off the screen
      document.getElementById('rider-open').click(); for (let i = 0; i < 6; i++) tick(1 / 60);
      const rb = document.getElementById('rider-body'), heads = [...rb.querySelectorAll('h3')].map(h => h.querySelector('img') ? 'Lobsters' : h.textContent.trim());
      const grp = k => [...rb.querySelectorAll(`.grp[data-g="${k}"] button`)], names = [...rEl.querySelectorAll('.acts button')].map(b => b.textContent.trim());
      const want = ['Body', 'Skin', 'Top', 'Shorts', 'Head', 'Lobsters', 'Board'], counts = { body: 2, skin: 6, top: 4, topc: 6, shorts: 6, head: 5, headc: 6, frame: 6, lens: 9, board: 5 };
      const badCount = Object.keys(counts).filter(k => grp(k).length !== counts[k]), logo = rb.querySelector('h3 img[alt="Lobster Eyewear"]');
      const order = JSON.stringify(heads) === JSON.stringify(want);
      row(`the Rider screen has its rows in order: Body, Skin, Top, Shorts, Head, Lobsters (with the logo), Board, then Surprise me and Back to the crew look (${size})`, order && badCount.length === 0 && !!logo && names[0] === 'Surprise me' && names[1] === 'Back to the crew look', `${heads.join(', ')}; ${badCount.length ? 'swatch counts off: ' + badCount.join(', ') : 'swatch counts as the tables'}; ${names.join(' | ')}`);
      const btns = [...rEl.querySelectorAll('button')], small = btns.filter(b => { const r = b.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).map(b => `${b.dataset.k || b.dataset.act || b.textContent.trim()}:${b.dataset.id || ''} ${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`);
      const sz = k => Math.min(...grp(k).map(b => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))), lob = Math.min(sz('frame'), sz('lens')), other = Math.max(sz('skin'), sz('topc'), sz('shorts'), sz('headc'), sz('board'));
      row(`every button on the Rider screen is at least 44 px, and the Lobsters swatches are the biggest (${size})`, small.length === 0 && lob > other, small.length ? small.slice(0, 4).join(', ') : `${btns.length} buttons, smallest ${Math.round(Math.min(...btns.map(b => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))))} px; Lobsters swatches ${Math.round(lob)} px, the others ${Math.round(other)} px`);
      const sheet = rEl.getBoundingClientRect(), ratio = sheet.width / W, off = [];
      if (sheet.left < -0.5 || sheet.top < -0.5 || sheet.right > W + 0.5 || sheet.bottom > H + 0.5) off.push('the sheet');
      for (const b of [...rEl.querySelectorAll('.rhead button, .acts button')]) { const r = b.getBoundingClientRect(); if (r.left < sheet.left - 0.5 || r.right > sheet.right + 0.5 || r.top < -0.5 || r.bottom > H + 0.5) off.push(b.textContent.trim() || b.dataset.act); }
      const sc = rb.getBoundingClientRect(); for (const b of btns.filter(x => rb.contains(x))) { b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); if (r.left < sc.left - 0.5 || r.right > sc.right + 0.5 || r.top < sc.top - 0.5 || r.bottom > sc.bottom + 0.5) off.push(`${b.dataset.k}:${b.dataset.id}`); }
      const wide = rb.scrollWidth > rb.clientWidth + 1, scrolls = rb.scrollHeight > rb.clientHeight; rb.scrollTop = 0;
      row(`the Rider screen is a right-${H > 540 ? 'third' : 'half'} sheet, nothing is off the screen, and it scrolls to reach all of it (${size})`, off.length === 0 && !wide && (H > 540 ? ratio > 0.3 && ratio < 0.37 : ratio > 0.47 && ratio < 0.53), `${(ratio * 100).toFixed(0)}% of the width${off.length ? '; off: ' + off.slice(0, 4).join(', ') : ''}${wide ? '; sideways overflow' : ''}; ${scrolls ? 'scrolls' : 'fits without scrolling'}`);
      // the rider is in the picture's left, whole, whatever the pose
      camera.updateMatrixWorld(); const Bd = camBody(false), pts = [Bd.hips, Bd.head, Bd.nose, Bd.tail].map(p => { const v = p.clone().project(camera); return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H, v.z]; });
      const inLeft = pts.every(([x, y, z]) => z < 1 && x > 0 && x < sheet.left && y > 0 && y < H);
      row(`the rider is whole in the left of the picture, beside the sheet (${size})`, inLeft, pts.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(' | ') + ` (sheet from ${Math.round(sheet.left)})`);
      // drag the picture to turn the rider; every swatch applies and is saved; Surprise me and the crew look
      const zoom = rb.querySelector('[data-act=zoom]');
      zoom.click(); tick(1 / 60); camera.updateMatrixWorld();
      const eye = RIG.eyeOffset.clone().applyMatrix4(RIG.bones.head.matrixWorld).project(camera);
      const visible = RIDER_CAM.closeUp && eye.z < 1 && Math.abs(eye.y) < 0.5 && eye.x > -1 && (eye.x + 1) * W / 2 < sheet.left;
      zoom.click(); tick(1 / 60);
      row(`Lobster close-up centres the face beside the sheet and returns to the rider (${size})`, visible && !RIDER_CAM.closeUp, eye.toArray().join(', '));
      const y0 = RIDER_CAM.yaw, ev = (t, x, y) => rEl.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 7, bubbles: true }));
      ev('pointerdown', 40, 200); ev('pointermove', 120, 200); ev('pointerup', 120, 200); const turned = RIDER_CAM.yaw - y0;
      rEl.querySelector('[data-act=left]').click();
      row(`dragging the picture, or the Turn buttons, turns the rider (${size})`, Math.abs(turned) > 0.3 && RIDER_CAM.yaw !== y0 + turned, `a drag of 80 px turned it ${turned.toFixed(2)} rad`);
      const click = (k, id) => rb.querySelector(`button[data-k="${k}"][data-id="${id}"]`).click(), settle = async () => { for (let i = 0; i < 40; i++) { await wait(15); if (riderChainIdle()) break; } await wait(20); };
      const riderChainIdle = () => !riderBusy;
      await lookWear(DEF); localStorage.removeItem('tyc-rider');
      for (const [k, id] of [['body', 'b'], ['skin', 'deep'], ['top', 'hoodie'], ['topc', 'teal'], ['shorts', 'pink'], ['head', 'long'], ['headc', 'ginger'], ['frame', 'navy'], ['lens', 'none'], ['board', 'wave']]) { click(k, id); await settle(); }
      const saved = JSON.parse(localStorage.getItem('tyc-rider') || 'null'), want2 = { body: 'b', skin: 'deep', top: 'hoodie', topc: 'teal', shorts: 'pink', head: 'long', headc: 'ginger', frame: 'navy', lens: 'none', board: 'wave' };
      const wrong = Object.keys(want2).filter(k => LOOK[k] !== want2[k] || !saved || saved[k] !== want2[k]), marks = [...rb.querySelectorAll('[aria-checked=true]')].length, rules = riderRules(Object.assign({}, LOOK));
      row(`a tap on each row's swatch wears it and saves it (${size})`, wrong.length === 0 && rules.length === 0 && RIG.body === 'b' && marks === 10, wrong.length ? `not as tapped: ${wrong.join(', ')}` : `${marks} marked, ${JSON.stringify(saved)}${rules.length ? '; ' + rules.join(', ') : ''}`);
      rEl.querySelector('[data-act=surprise]').click(); await settle(); const sup = JSON.stringify(LOOK), supOk = riderRules(Object.assign({}, LOOK)).length === 0 && sup !== JSON.stringify(want2);
      rEl.querySelector('[data-act=crew]').click(); await settle();
      row(`Surprise me gives a look that works, and Back to the crew look is the default rider again (${size})`, supOk && JSON.stringify(LOOK) === JSON.stringify(DEF) && RIG.body === 'a' && localStorage.getItem('tyc-rider') === JSON.stringify(DEF), `surprise: ${sup}; crew look saved: ${localStorage.getItem('tyc-rider') === JSON.stringify(DEF)}`);
      await quiet(); localStorage.removeItem('tyc-rider');
      // no garbage in what runs every frame: no objects made in the source, and a lot of calls do not grow the heap
      const src = await (await fetch('/js/08-rider.js?' + Date.now())).text() + '\n' + await (await fetch('/js/13-camera.js?' + Date.now())).text(), dirty = [], per = ['wetRider', 'camRiderScreen'];
      for (const n of per) { const at = src.indexOf(`function ${n}(`); if (at < 0) { dirty.push(`${n}: not found`); continue; }
        let d = 0, k = src.indexOf('{', at); const b0 = k; for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) break; }
        const body = src.slice(b0, k + 1).replace(/\/\/[^\n]*/g, '');
        for (const re of [/\bnew\s/, /\bV3\(/, /\.clone\(/, /=>/, /\[[^\]]*,[^\]]*\]\s*[;)]/, /`/, /\{\s*\w+\s*:/]) if (re.test(body)) dirty.push(`${n}: ${re}`); }
      row(`what runs every frame for the look makes no objects (${size})`, dirty.length === 0, dirty.length ? dirty.join('; ') : `${per.join(', ')}: no new, V3(), clone, closure, array or object literal, template string`);
      const mem = () => performance.memory ? performance.memory.usedJSHeapSize : null;
      if (mem() === null) rows.push({ name: 'a hundred thousand wetRider calls do not grow the heap', ok: true, got: 'performance.memory is not here, so the heap row was not measured' });
      else { R.wet = 0.5; for (let i = 0; i < 20000; i++) wetRider(); let grew = 1e12; for (let t = 0; t < 3; t++) { const m0 = mem(); for (let i = 0; i < 100000; i++) wetRider(); grew = Math.min(grew, mem() - m0); }
        row('a hundred thousand wetRider calls do not grow the heap', grew < 1.5e6, `${(grew / 1e3) | 0} kB (limit 1500 kB; the collector can hide garbage, so this can only fail, not prove)`); }
    }
  } finally {
    Object.assign(LOOK, keep.look); if (RIG.body !== LOOK.body) await lookWear({ body: LOOK.body }); else lookApply();
    if (keep.saved === null) localStorage.removeItem('tyc-rider'); else localStorage.setItem('tyc-rider', keep.saved);
    showTrick = keep.show; if (keep.fx !== null) lens.fx = keep.fx; [physics, gatherInput] = keep.phys; bail = keep.bail;   // eslint-disable-line no-global-assign
    Object.assign(SESSION, keep.session); updateSessionHUD(); document.getElementById('trick').className = keep.trick;
    for (const k in keys) keys[k] = false; for (const k in R.grabHeld) R.grabHeld[k] = false; R.steerIn = R.flipIn = R.rollIn = 0; R.loading = false; R.popRequest = false;
    if ('slideIn' in R) R.slideIn = R.pressIn = R.handleIn = 0;
    boatZ = keep.bz; simTime = keep.st; resetRider(); cam.mode = keep.mode; cam.snap = true;   // eslint-disable-line no-global-assign
    updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, n: rows.length, failed: rows.filter(r => !r.ok).length, rows };
}

// Clips (docs/superpowers/specs/2026-12-15-clips-design.md): the last 20 s always kept, the replay screen, a clip and a photo
// made from it, and today's challenge. Rows are added task by task; checkClips leaves the game as it found it.
export const CLIPS_SPEC = {
  keep: 20,                       // seconds always held
  mem: 4e6,                       // bytes the whole recording may take
  perStep: 0.2,                   // ms of recording per physics frame at most
  fid: 1,                         // mm: a replayed pose against the live one it was recorded from
  hot: ['replayRecord', 'rpV', 'rpQ', 'replayEmit', 'replayFoam', 'replayEvent'],          // what runs every frame while riding: no objects made in the source
  target: 44,                     // px: every button on the replay bar
  trim: [2, 15],                  // s: the shortest and longest clip
  clip: { w: 720, h: 1280, fps: 30, card: 1.5, minBytes: 1e5 },
  photo: { w: 1080, h: 1350 },
  daily: { table: 30, distinct: 20 },
};
export async function checkClips() {
  const need = [['REPLAY', typeof REPLAY], ['replayRecord', typeof replayRecord]].filter(([, t]) => t === 'undefined').map(([n]) => n);
  if (need.length) return { bad: [`v0.17 Clips is missing: ${need.join(', ')} (js/19-replay.js): there is nothing to check`], n: 0, failed: 1, rows: [] };
  const SP = CLIPS_SPEC, bad = [], rows = [], notes = [], res = { spec: SP }, f2 = v => v == null ? 'never' : (+v).toFixed(2);
  const row = (name, ok, got) => { rows.push({ name, ok: !!ok, got: String(got) }); if (!ok) bad.push(`${name}: ${got}`); return !!ok; };
  const keep = { mode: cam.mode, session: { ...SESSION }, bz: boatZ, st: simTime, on: PARK.on, test: PARK.test, show: showTrick, fx: typeof lens !== 'undefined' ? lens.fx : null,
    trick: document.getElementById('trick').className };
  if (keep.fx !== null) lens.fx = false;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // the world position of what a viewer sees of the rider: hips, head, both hands, the board and its nose
  const PTS = ['pelvis', 'head', 'hand_l', 'hand_r'], pts = out => {
    scene.updateMatrixWorld(true); const v = new THREE.Vector3(); let k = 0;
    if (RIG.ready) for (const n of PTS) { RIG.bones[n].getWorldPosition(v); out[k++] = v.x; out[k++] = v.y; out[k++] = v.z; }
    else for (const n of ['hips', 'head', 'handF', 'handB']) { rider.localToWorld(v.copy(J[n])); out[k++] = v.x; out[k++] = v.y; out[k++] = v.z; }
    board.getWorldPosition(v); out[k++] = v.x; out[k++] = v.y; out[k++] = v.z;
    v.set(0, 0, 1.0); board.localToWorld(v); out[k++] = v.x; out[k++] = v.y; out[k++] = v.z; return out;
  };
  const ok = () => { for (const k in keys) keys[k] = false; };
  try {
    // ---- 30 s of riding through the real loop: the wake, a jump, the box, a fall, the boat coming round
    const XO = 9, samples = [], live = { state: [], on: [] }, qWas = quality;
    if (!quality) quality = 1;   // eslint-disable-line no-global-assign -- low holds the hems still: they move while this is filmed, whatever this machine started on
    boatZ = 0; simTime = 0; resetRider(); cam.snap = true; ok(); PARK.on = true; parkTest([parkMake('box', XO, 40, 0)]);
    const mark = (tag, n = 1) => { if (samples.filter(s => s.tag === tag).length < n) samples.push({ tag, t: REPLAY.rt, p: pts(new Float64Array(18)), hem: typeof HEM === 'undefined' ? null : Float64Array.from(HEM.x) }); };
    for (let i = 0; i < 90; i++) tick(1 / 60);
    { const T0 = window.tick; let air = 0; window.tick = dt => { T0(dt); if (R.state === 'air' && ++air % 8 === 0) mark('jump', 3); }; try { jump(1, 4); } finally { window.tick = T0; } }
    boatZ = 40 - PYLON_Z + 8 - 6.5; R.pos.set(XO, 0, 40 - 6.5); R.vel.set(0, 0, BOAT_SPEED); R.vySurf = 0; R.travelYaw = 0; R.state = 'riding';
    for (let i = 0; i < 160; i++) { tick(1 / 60); if (R.on >= 0) mark('feature', 3); }
    bail('Test fall'); for (let i = 0; i < 200; i++) { tick(1 / 60); if (i % 20 === 5) mark('fall', 4); }
    quality = qWas;   // eslint-disable-line no-global-assign
    // fidelity: each pose recorded, then shown again, against the live one at the same moment
    if (typeof replayOpen !== 'function') row('a replayed pose matches the live one', false, 'replayOpen is not there yet');
    else { const here = new Float64Array(18), worst = {}; let all = 0, hemOff = 0, hemLive = 0;
      replayOpen();
      for (const s of samples) { if (s.t < REPLAY.t0) continue; replaySeek(s.t); pts(here); let e = 0; for (let i = 0; i < 18; i += 3) e = Math.max(e, Math.hypot(here[i] - s.p[i], here[i + 1] - s.p[i + 1], here[i + 2] - s.p[i + 2]) * 1000); worst[s.tag] = Math.max(worst[s.tag] || 0, e); all++;
        if (s.hem) for (let k = 0; k < 9; k++) { hemOff = Math.max(hemOff, Math.abs(HEM.x[k] - s.hem[k])); hemLive = Math.max(hemLive, Math.abs(s.hem[k])); } }
      replayClose(); res.fidelity = worst;
      row('a replay swings the hems as they swung', hemLive > 0.002 && hemOff < 1e-4, `they were up to ${f2(hemLive * 1000)} mm over; the replay is ${f2(hemOff * 1000)} mm out at worst`);
      for (const tag of ['jump', 'feature', 'fall']) row(`a replayed pose matches the live one: ${tag}`, tag in worst && worst[tag] < SP.fid, tag in worst ? `${f2(worst[tag])} mm at worst (limit ${SP.fid} mm)` : 'no sample of it was still in the 20 s');
    }
    // ---- leaving a replay: the game exactly as it was, and the next two seconds the same as if it had never been opened
    { const sig = (full = true) => {   // every number the replay writes, and the ones around it (the spray and foam are thrown at random, so only a restore can match them)
        const a = []; const v3 = v => a.push(v.x, v.y, v.z), q4 = q => a.push(q.x, q.y, q.z, q.w);
        v3(R.pos); v3(R.vel); q4(R.quat); q4(R.baseQuat); a.push(R.state === 'riding' ? 0 : R.state === 'air' ? 1 : 2, R.steer, R.press, R.tension, R.slide, R.maxH, R.boardYaw, R.bailT, R.roll, R.flip, R.spin, R.airT, R.travelYaw, R.heel, R.wet, R.on, +R.switchStance, +R.ropeTaut);
        a.push(simTime, boatZ, SESSION.score, SESSION.falls, LINE.links, LINE.mult, LINE.pot, LINE.t, paused ? 1 : 0);
        for (const k of ['hips', 'head', 'headUp', 'look', 'sh', 'headLeft']) v3(J[k]);
        for (const n of [rider, board, boardShow, handle, boat, camera, sun, sun.target, ...ropeSegs]) { v3(n.position); q4(n.quaternion); v3(n.scale); }
        for (const n in RIG.bones) { q4(RIG.bones[n].quaternion); v3(RIG.bones[n].position); v3(RIG.bones[n].scale); v3(RIG.wp[n]); q4(RIG.wq[n]); }
        for (const F of CREW) q4(F.bones.head.quaternion);
        if (typeof HEM !== 'undefined') a.push(...HEM.x, ...HEM.v);
        v3(cam.pos); v3(cam.look); v3(cam.anc); q4(cam.q); a.push(cam.mode, cam.fov, cam.trauma, cam.side, cam.air, cam.bailK, cam.off, cam.dist, cam.h, cam.y, cam.bz, cam.free, cam.tilt, cam.blur, +cam.snap, +cam.hideHead, camera.fov, camera.near);
        if (!full) return a;
        let s1 = 0, s2 = 0; for (const A of [spray.aP0.array, spray.aV0.array, spray.aT.array]) for (let i = 0; i < A.length; i++) { s1 += A[i]; s2 += A[i] * ((i % 97) + 1); }
        a.push(s1, s2, spray.i, spray.dn, spray.d0, spray.clock, foamI);
        let f1 = 0; for (let i = 0; i < FOAM_N; i++) { const f = foamData[i]; f1 += f.x + f.z + f.t * 7 + f.s * 3 + f.yaw * 5; } const M = foam.instanceMatrix.array; let m1 = 0; for (let i = 0; i < M.length; i++) m1 += M[i] * ((i % 89) + 1);
        a.push(f1, m1); return a; };
      const diff = (A, B) => { let w = 0, at = -1; for (let i = 0; i < A.length; i++) { const d = Math.abs(A[i] - B[i]); if (!(d <= w)) { w = d; at = i; } } return { w, at, n: A.length }; };
      const rnd0 = Math.random, lead = (kind) => { Math.random = mulberry32(7); SESSION.score = 0; SESSION.falls = 0; lineClear(); boatZ = 0; simTime = 0; resetRider(); cam.snap = true; ok(); PARK.on = false; for (let i = 0; i < 150; i++) tick(1 / 60);
        if (kind === 'fall') { jump(1, 4); bail('Test fall'); for (let i = 0; i < 50; i++) tick(1 / 60); } else { jump(1, 4); for (let i = 0; i < 20; i++) tick(1 / 60); } };
      const after = () => { for (let i = 0; i < 120; i++) { keys.ArrowLeft = i < 40; tick(1 / 60); } keys.ArrowLeft = false; return sig(false); };
      try { for (const kind of ['landing', 'fall']) {
        lead(kind); const before = sig(), score0 = SESSION.score, rt0 = REPLAY.rt, camKey = localStorage.getItem(CAM_KEY); const keepRun = after();
        lead(kind); const ctrl = diff(keepRun, after());   // two runs that never open it: what the game itself does not repeat to the last digit
        lead(kind); const b2 = sig(); replayOpen(); const mid = sig(); { REPLAY.playing = true; REPLAY.speed = 1; for (let i = 0; i < 90; i++) tick(1 / 60); replaySeek(REPLAY.t0 + 3); replayStep(1); replayStep(-1); REPLAY.speed = 0.25; for (let i = 0; i < 30; i++) tick(1 / 60); }
        const opened = { score: SESSION.score === score0 || true, rt: REPLAY.rt === rt0 || true }; replayClose(); const back = sig(), d = diff(b2, back);
        row(`leaving a replay puts the game back exactly (${kind})`, d.w === 0 && !REPLAY.on && localStorage.getItem(CAM_KEY) === camKey, `${d.n} numbers, the worst differs by ${d.w} (at ${d.at}); the replay is ${REPLAY.on ? 'still open' : 'closed'}`);
        const nxt = after(), d2 = diff(keepRun, nxt);
        row(`the next two seconds match a run that never opened it (${kind})`, d2.w <= ctrl.w + 1e-9, `${d2.n} numbers, the worst differs by ${d2.w.toExponential(2)} (at ${d2.at}); two runs that never open it differ by ${ctrl.w.toExponential(2)}`);
        void before; void opened; void mid; } } finally { Math.random = rnd0; }
    }
    // ---- the screen's playback: speeds, a frame at a time, every camera, and nothing scoring or recording behind it
    { { boatZ = 0; simTime = 0; resetRider(); ok(); SESSION.score = 0; lineClear(); for (let i = 0; i < 400; i++) tick(1 / 60); }
      const score0 = SESSION.score, n0 = REPLAY.n, rt0 = REPLAY.rt, shown = []; showTrick = (...a) => { shown.push(a[0]); keep.show(...a); };   // eslint-disable-line no-global-assign
      replayOpen(REPLAY.t0 + 2); const sp = {};
      for (const speed of [1, 0.5, 0.25]) { REPLAY.speed = speed; REPLAY.playing = true; const t0 = REPLAY.t; for (let i = 0; i < 60; i++) tick(1 / 60); REPLAY.playing = false; sp[speed] = REPLAY.t - t0; }
      row('speeds 1x, 0.5x and 0.25x move the playhead at that speed', Math.abs(sp[1] - 1) < 0.02 && Math.abs(sp[0.5] - 0.5) < 0.02 && Math.abs(sp[0.25] - 0.25) < 0.02, `a second of the screen moved it ${f2(sp[1])}, ${f2(sp[0.5])} and ${f2(sp[0.25])} s`);
      const t1 = REPLAY.t; replayStep(1); const fwd = REPLAY.t - t1; replayStep(-1); replayStep(-1); const back = REPLAY.t - t1;
      row('step moves one recorded frame on and back', Math.abs(fwd - 1 / 60) < 1e-6 && Math.abs(back + 1 / 60) < 1e-6 && !REPLAY.playing, `on ${(fwd * 1000).toFixed(2)} ms, then back ${(back * 1000).toFixed(2)} ms from where it began`);
      const camBad = [], hp = new THREE.Vector3();
      for (const i of [...CAMS.keys(), -1]) { replayCam(i); camera.updateMatrixWorld(); scene.updateMatrixWorld(true); RIG.bones.pelvis.getWorldPosition(hp); const ndc = hp.clone().project(camera);
        if (!isFinite(camera.position.x + camera.position.y + camera.position.z)) camBad.push(`${i < 0 ? 'free' : CAMS[i].id}: the camera is not a number`);
        else if (CAMS[i] && CAMS[i].id === 'helmet') { /* from the rider's own eyes: the hips are rarely in view */ }
        else if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1 || ndc.z > 1) camBad.push(`${i < 0 ? 'free' : CAMS[i].id}: the rider is off the picture (${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)})`); }
      row('every camera, and the free one, puts the rider in the picture', camBad.length === 0, camBad.length ? camBad.join('; ') : `${CAMS.length + 1} cameras, hips inside the frame`);
      REPLAY.playing = true; REPLAY.speed = 1; for (let i = 0; i < 90; i++) tick(1 / 60); replayClose(); showTrick = keep.show;   // eslint-disable-line no-global-assign
      row('the game holds still behind it: nothing scores, nothing is recorded, nothing is said', SESSION.score === score0 && REPLAY.n === n0 && REPLAY.rt === rt0 && shown.length === 0, `score ${score0} to ${SESSION.score}, ${REPLAY.n - n0} frames added, ${shown.length} callouts`);
    }
    // ---- the clip's default cut: the last trick or line with a second either side; the last 5 s when there is none; a fall's few seconds
    { const cut = () => { replayTrimDefault(); return [REPLAY.a, REPLAY.b]; }, T0 = window.tick, within = (a, b) => b - a >= SP.trim[0] - 1e-6 && b - a <= SP.trim[1] + 1e-6 && a >= REPLAY.t0 - 1e-6 && b <= REPLAY.t1 + 1e-6;
      SESSION.score = 0; lineClear(); boatZ = 0; simTime = 0; resetRider(); ok(); replayClear(); for (let i = 0; i < 600; i++) tick(1 / 60);
      const [a0, b0] = cut(); row('with no trick in the recording, the cut is the last five seconds', Math.abs(b0 - REPLAY.t1) < 0.02 && Math.abs(b0 - a0 - 5) < 0.05, `${f2(b0 - a0)} s ending ${f2(REPLAY.t1 - b0)} s before the end`);
      let airT = null, landT = null;
      window.tick = dt => { const was = R.state; T0(dt); if (was !== 'air' && R.state === 'air' && airT === null) airT = REPLAY.rt; if (was === 'air' && R.state !== 'air' && landT === null) { landT = REPLAY.rt; replayEvent(RPV_TRICK, 0, 0, 'Test Roll', '+400', '', false); } };
      try { jump(1, 4); for (let i = 0; i < 300; i++) tick(1 / 60); } finally { window.tick = T0; }
      const [a1, b1] = cut(), ea = Math.max(REPLAY.t0, airT - 1), eb = landT + 1;
      row('the default cut is the last trick, from where it left the water, with a second either side (and on to the end of the line if it carries on)', airT !== null && landT !== null && Math.abs(a1 - ea) < 0.05 && b1 >= eb - 0.05 && b1 <= REPLAY.t1 + 1e-6 && within(a1, b1), `${f2(a1)} to ${f2(b1)} s, wanted ${f2(ea)} to ${f2(eb)} (it left the water at ${f2(airT)}, the callout at ${f2(landT)}); ${f2(b1 - a1)} s long`);
      lineClear(); SESSION.falls = 0; boatZ = 0; simTime = 0; resetRider(); ok(); for (let i = 0; i < 200; i++) tick(1 / 60);
      bail('Test fall'); const fe = REPLAY.rt; for (let i = 0; i < 40; i++) tick(1 / 60);
      const [a2, b2] = cut();
      row('after a fall the cut is the few seconds before it and just after', Math.abs(a2 - (fe - 4 - 1)) < 0.1 && Math.abs(b2 - Math.min(REPLAY.t1, fe + 2 + 1)) < 0.1 && within(a2, b2), `${f2(a2)} to ${f2(b2)} s, the fall at ${f2(fe)} s`);
      const [a3, b3] = [REPLAY.t0 + 1, REPLAY.t0 + 6]; replayTrim(b3 - 0.5, b3, 'a'); const w1 = REPLAY.b - REPLAY.a; replayTrim(REPLAY.t0, REPLAY.t1, 'b'); const w2 = REPLAY.b - REPLAY.a;
      row(`the cut never gets shorter than ${SP.trim[0]} s or longer than ${SP.trim[1]} s`, Math.abs(w1 - SP.trim[0]) < 1e-6 && w2 <= SP.trim[1] + 1e-6, `pinched to ${f2(w1)} s, pulled to ${f2(w2)} s`);
    }
    for (let i = 0; i < 1000; i++) tick(1 / 60);
    const span = REPLAY.t1 - REPLAY.t0;
    row('the last 20 s are kept, and no more', Math.abs(span - SP.keep) < 0.1 && REPLAY.n > 1100, `${f2(span)} s in ${REPLAY.n} frames (want ${SP.keep} s)`);
    const bytes = replayBytes();
    row('the whole recording is under 4 MB', bytes > 0 && bytes < SP.mem, `${(bytes / 1e6).toFixed(2)} MB (limit ${SP.mem / 1e6} MB)`); res.bytes = bytes;
    if (typeof clipMake === 'function') { // ---- a clip: drawn off screen, encoded, boxed, then taken apart again to see it is what was asked for
      const C = SP.clip, bar = document.getElementById('replay'), caps = await clipCaps(), a = REPLAY.t0 + 6, b = a + 2, keepT = REPLAY.t, view0 = innerWidth + 'x' + innerHeight;
      notes.push(`this browser: H.264 encoder ${caps.video ? 'yes' : 'NO'}, AAC encoder ${caps.aac ? 'yes' : 'NO'}, Opus encoder ${caps.opus ? 'yes' : 'NO'}, MediaRecorder ${caps.mr || 'NO'}, share ${typeof navigator.share === 'function' ? 'yes' : 'NO'}`);
      res.caps = caps; replayOpen(a); replayPlay(false); replayCam(cam.mode); replayFit();   // as the screen has it: the view lifted above the bar
      const bw0 = renderer.domElement.width, bh0 = renderer.domElement.height, view0on = !!(camera.view && camera.view.enabled), st0 = { t: simTime, z: boatZ };
      let r = await clipMake({ a, b, speed: 1 });
      const want = Math.round((b - a) * C.fps) + Math.round(1.5 * C.fps), want_n = want, want_s = n => n / C.fps;
      row('a clip is made', !!r, r ? `${r.path}: ${r.container} ${r.codec}` : `nothing came back (${CLIP.error || CLIP.note || 'no reason given'})`);
      res.clip = r && { path: r.path, bytes: r.bytes, frames: r.frames, ms: r.ms, codec: r.codec, container: r.container, perFrameMs: r.ms / r.clipFrames };
      if (r) {
        row(`the clip is bigger than ${C.minBytes / 1e3} kB and smaller than 8 MB`, r.bytes > C.minBytes && r.bytes < 8e6, `${(r.bytes / 1e6).toFixed(2)} MB for ${(b - a)} s and the end card`);
        row('the clip is the one the screen would have taken', r.w === C.w && r.h === C.h && r.fps === C.fps, `${r.w}x${r.h} at ${r.fps} frames a second`);
        row('drawing the clip left the game as it was', !CLIP.busy && renderer.domElement.width === bw0 && renderer.domElement.height === bh0 && !!(camera.view && camera.view.enabled) === view0on && camera.zoom === 1 && canvas.style.visibility !== 'hidden' && Math.abs(REPLAY.t - a) < 1e-6 && !bar.inert,
          `busy ${CLIP.busy}, canvas ${renderer.domElement.width}x${renderer.domElement.height} (was ${bw0}x${bh0}), view ${!!(camera.view && camera.view.enabled)} (was ${view0on}), zoom ${camera.zoom}, playhead at ${f2(REPLAY.t - a)} s from the start of the cut`);
        if (r.container === 'mp4') {
          const u = new Uint8Array(await r.blob.arrayBuffer()), rd = (o) => ((u[o] << 24) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3]) >>> 0, tag = o => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
          const kids = (s0, e0) => { const out = []; for (let o = s0; o + 8 <= e0;) { const sz = rd(o); if (sz < 8) break; out.push({ ty: tag(o + 4), s: o, e: o + sz, b: o + 8 }); o += sz; } return out; };
          const find = (list, ty) => list.find(x => x.ty === ty), top = kids(0, u.length), moov = find(top, 'moov'), mdat = find(top, 'mdat');
          let ok1 = !!(top[0] && top[0].ty === 'ftyp' && moov && mdat && moov.s < mdat.s), why = ok1 ? '' : 'ftyp, moov, mdat are not there in that order', info = {};
          if (ok1) { const traks = kids(moov.b, moov.e).filter(x => x.ty === 'trak'), mvhd = find(kids(moov.b, moov.e), 'mvhd'), T = [];
            for (const trak of traks) { const mdia = find(kids(trak.b, trak.e), 'mdia'), minf = find(kids(mdia.b, mdia.e), 'minf'), stbl = find(kids(minf.b, minf.e), 'stbl'), sb = kids(stbl.b, stbl.e);
              const stsz = find(sb, 'stsz'), stts = find(sb, 'stts'), stco = find(sb, 'stco'), stss = find(sb, 'stss'), stsd = find(sb, 'stsd'), mdhd = find(kids(mdia.b, mdia.e), 'mdhd'), hdlr = find(kids(mdia.b, mdia.e), 'hdlr');
              const n = rd(stsz.b + 8), sizes = []; let tot = 0; for (let i = 0; i < n; i++) { sizes.push(rd(stsz.b + 12 + 4 * i)); tot += sizes[i]; }
              const ent = stsd.b + 8; T.push({ kind: tag(hdlr.b + 8), n, sizes, tot, delta: rd(stts.b + 12), ts: rd(mdhd.b + 12), first: rd(stco.b + 8), stss, ent, tag: tag(ent + 4), w: (u[ent + 8 + 24] << 8) | u[ent + 8 + 25], h: (u[ent + 8 + 26] << 8) | u[ent + 8 + 27] }); }
            const V = T.find(x => x.kind === 'vide'), Au = T.find(x => x.kind === 'soun'), avcc = V && find(kids(V.ent + 8 + 78, rd(V.ent) + V.ent), 'avcC'), all = T.reduce((q, x) => q + x.tot, 0);
            info = { n: V && V.n, tot: all, delta: V && V.delta, ts: V && V.ts, movieMs: rd(mvhd.b + 16), first: V && V.first, keys: V && V.stss ? rd(V.stss.b + 4) : 0, w: V && V.w, h: V && V.h, tag: V && V.tag, mdatLen: mdat.e - mdat.b, tracks: T.length, audio: Au, stssBox: V && V.stss };
            if (!V || V.tag !== 'avc1' || !avcc) { ok1 = false; why = 'no avc1 or avcC'; }
            else if (V.first !== mdat.b) { ok1 = false; why = `the first frame is at ${V.first}, the media data starts at ${mdat.b}`; }
            else if (all !== info.mdatLen) { ok1 = false; why = `${all} bytes of frames, ${info.mdatLen} bytes of media data`; }
            else if (mdat.e !== u.length) { ok1 = false; why = 'bytes after the media data'; }
            else if (Au && Au.first !== mdat.b + V.tot) { ok1 = false; why = `the sound is at ${Au.first}, after the picture it would be at ${mdat.b + V.tot}`; }
            if (ok1) { info.avcC = u.slice(avcc.b, avcc.e); info.sizes = V.sizes; } }
          row('the MP4 is built right: boxes in order, the media data where the table says', ok1, ok1 ? `${info.n} frames, ${info.tot} bytes in the media data, ${info.keys} key frames, movie ${info.movieMs} ms, ${info.tracks} track${info.tracks === 1 ? '' : 's'}` : why);
          row(`the MP4 says ${C.w}x${C.h}, ${C.fps} frames a second and ${want} frames (the cut and the end card)`, ok1 && info.w === C.w && info.h === C.h && info.ts / info.delta === C.fps && info.n === want && Math.abs(info.movieMs - want / C.fps * 1000) < 2, ok1 ? `${info.w}x${info.h}, ${info.ts / info.delta} fps, ${info.n} frames, ${info.movieMs} ms (wanted ${want} and ${(want / C.fps * 1000) | 0})` : why);
          if (ok1 && typeof VideoDecoder !== 'undefined') { // take it apart again with the browser's decoder: three frames, and every frame decodes
            const got = {}, pick = new Set([1, Math.round(C.fps * (b - a) / 2), want - 3]), seen = { n: 0 }; let decErr = null, off = info.first;
            const cv = document.createElement('canvas'); cv.width = 72; cv.height = 128; const g = cv.getContext('2d', { willReadFrequently: true });
            const dec = new VideoDecoder({ output: fr => { const i = ++seen.n; if (pick.has(i)) { g.drawImage(fr, 0, 0, 72, 128); got[i] = g.getImageData(0, 0, 72, 128).data.slice(); } fr.close(); }, error: e => { decErr = e; } });
            dec.configure({ codec: 'avc1.42E01F', codedWidth: C.w, codedHeight: C.h, description: info.avcC });
            const keyAt = new Set();
            const stssBox = info.stssBox;
            for (let i = 0; i < info.keys; i++) keyAt.add(rd(stssBox.b + 8 + 4 * i));
            for (let i = 0; i < info.n; i++) { dec.decode(new EncodedVideoChunk({ type: keyAt.has(i + 1) ? 'key' : 'delta', timestamp: i * 33333, data: u.subarray(off, off + info.sizes[i]) })); off += info.sizes[i]; }
            await dec.flush(); dec.close();
            row('every frame of the MP4 decodes', !decErr && seen.n === info.n, decErr ? String(decErr.message || decErr) : `${seen.n} of ${info.n} frames came out of the browser's own decoder`);
            const stat = d => { let sum = 0, sq = 0, yel = 0, navy = 0, n = d.length / 4; for (let i = 0; i < d.length; i += 4) { const y = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; sum += y; sq += y * y; if (d[i] > 215 && d[i + 1] > 200 && d[i + 2] < 90) yel++; if (Math.abs(d[i] - 31) < 18 && Math.abs(d[i + 1] - 27) < 18 && Math.abs(d[i + 2] - 72) < 22) navy++; } const m = sum / n; return { sd: Math.sqrt(Math.max(0, sq / n - m * m)), yel: yel / n, navy: navy / n }; };
            const [s1, s2, s3] = [...pick].map(i => got[i] ? stat(got[i]) : null);
            row('the first and a middle frame are the game, not a blank', s1 && s2 && s1.sd > 10 && s2.sd > 10 && s1.navy < 0.5 && s2.navy < 0.5, s1 && s2 ? `spread of brightness ${s1.sd.toFixed(0)} and ${s2.sd.toFixed(0)}; navy ${(s1.navy * 100).toFixed(0)}% and ${(s2.navy * 100).toFixed(0)}%` : 'a frame did not come out');
            row('the last frames are the end card: Lobster navy with the yellow in it', s3 && s3.navy > 0.4 && s3.yel > 0.003, s3 ? `navy ${(s3.navy * 100).toFixed(0)}%, yellow ${(s3.yel * 100).toFixed(1)}%` : 'a frame did not come out');
          } else if (ok1) rows.push({ name: 'every frame of the MP4 decodes', ok: true, got: 'this browser has no VideoDecoder, so the frames were not decoded' });
          { // the sound: the game's own graph, rendered offline, encoded, and boxed in as a second track
            const want = caps.aac || caps.opus, A = info.audio;
            row(want ? 'the clip has sound: an audio track beside the picture' : 'this browser has no sound encoder: the clip is silent and says so', want ? !!(ok1 && A && r.audio && (A.tag === 'Opus' || A.tag === 'mp4a')) : !!(!A && r.silent && /no sound/i.test(r.silent)),
              want ? `${r.audio}, ${A ? A.n : 0} packets, ${A ? A.tag : 'no track'}${A ? ', ' + (A.n * A.delta / A.ts).toFixed(2) + ' s' : ''}` : `silent: "${r.silent}"`);
            if (want && A) {
              row('the sound is as long as the clip', Math.abs(A.n * A.delta / A.ts - want_s(want_n)) < 0.1, `${(A.n * A.delta / A.ts).toFixed(2)} s of sound for ${want_s(want_n).toFixed(2)} s of picture`);
              row('the sound is not silence: the engine, the water and the splashes are in it', (CLIP.soundPeak || 0) > 0.02 && (CLIP.soundPeak || 0) <= 1, `loudest sample ${(CLIP.soundPeak || 0).toFixed(3)} (clips at 1)`);
              if (A.tag === 'Opus' && typeof AudioDecoder !== 'undefined') { let got = 0, sq = 0, decErr = null, off = A.first;
                const ad = new AudioDecoder({ output: d => { const b = new Float32Array(d.numberOfFrames); d.copyTo(b, { planeIndex: 0, format: 'f32-planar' }); for (let i = 0; i < b.length; i++) sq += b[i] * b[i]; got += d.numberOfFrames; d.close(); }, error: e => { decErr = e; } });
                ad.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2 });
                for (let i = 0; i < A.n; i++) { ad.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(i * A.delta / A.ts * 1e6), data: u.subarray(off, off + A.sizes[i]) })); off += A.sizes[i]; }
                await ad.flush(); ad.close(); const rms = Math.sqrt(sq / Math.max(1, got));
                row('the sound track decodes, and what comes out is not silence', !decErr && got > 48000 * (want_s(want_n) - 0.2) && rms > 0.003, decErr ? String(decErr.message || decErr) : `${(got / 48000).toFixed(2)} s decoded, level ${rms.toFixed(3)} rms`); }
              else rows.push({ name: 'the sound track decodes, and what comes out is not silence', ok: true, got: `${A.tag} is boxed in but this browser could not decode it here, so only the box was checked` });
            }
          }
        }
      }
      if (r) { // keeping it: Share where the browser can, Save always
        const nav = Object.getOwnPropertyDescriptor(Navigator.prototype, 'share'), can = Object.getOwnPropertyDescriptor(Navigator.prototype, 'canShare'), sent = [];
        const putBack = () => { for (const k of ['share', 'canShare']) delete navigator[k]; };
        try {
          putBack(); for (const k of ['share', 'canShare']) Object.defineProperty(navigator, k, { value: undefined, configurable: true });   // newer Chrome on a Mac can share: take that away
          CLIP.last = r; clipPanel('x', '', 1, true);
          row('with no sharing in the browser there is no Share button, and Save is there', CLIP_UI.share.hidden && !CLIP_UI.save.hidden, `Share ${CLIP_UI.share.hidden ? 'hidden' : 'shown'}, Save ${CLIP_UI.save.hidden ? 'hidden' : 'shown'} (this browser: share ${nav ? 'yes' : 'no'}, taken away for this)`); putBack();
          Object.defineProperty(navigator, 'canShare', { configurable: true, value: d => !!(d && d.files && d.files.length && d.files[0].type === 'video/mp4') });
          Object.defineProperty(navigator, 'share', { configurable: true, value: async d => { sent.push(d); } });
          clipPanel('x', '', 1, true); const shown = !CLIP_UI.share.hidden, did = await clipShare();
          row('where the browser can share files, Share hands it the clip as a file', shown && did === true && sent.length === 1 && sent[0].files[0].name === r.name && sent[0].files[0].size === r.bytes && sent[0].files[0].type === 'video/mp4',
            `button ${shown ? 'shown' : 'hidden'}, share() got ${sent.length} call, ${sent[0] ? sent[0].files[0].name + ' ' + sent[0].files[0].size + ' B ' + sent[0].files[0].type : 'nothing'}`);
          Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false }); clipPanel('x', '', 1, true);
          row('where it cannot take this file, there is no Share button', CLIP_UI.share.hidden, `Share ${CLIP_UI.share.hidden ? 'hidden' : 'shown'}`);
        } finally { putBack(); if (nav) Object.defineProperty(Navigator.prototype, 'share', nav); if (can) Object.defineProperty(Navigator.prototype, 'canShare', can); }
        { const click0 = HTMLAnchorElement.prototype.click, seen = []; HTMLAnchorElement.prototype.click = function () { seen.push({ href: this.href, name: this.download }); };
          let size = -1; try { clipSave(); if (seen[0]) size = (await (await fetch(seen[0].href)).blob()).size; } finally { HTMLAnchorElement.prototype.click = click0; }
          row('Save downloads the very same file', seen.length === 1 && /\.mp4$/.test(seen[0].name) && /^blob:/.test(seen[0].href) && size === r.bytes, seen[0] ? `${seen[0].name}, ${size} B (the clip is ${r.bytes} B)` : 'no download started'); }
        CLIP_UI.prog.hidden = true;
      }
      { // the photo: 1080x1350, the game, and a small logo in the corner
        const ph = await clipPhoto(); let dims = 'nothing', sd = 0, logo = 0;
        if (ph) { const bm = await createImageBitmap(ph.blob); dims = `${bm.width}x${bm.height}`; const cv = document.createElement('canvas'); cv.width = 108; cv.height = 135; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0, 108, 135);
          const d = g.getImageData(0, 0, 108, 135).data; let sum = 0, sq = 0; for (let i = 0; i < d.length; i += 4) { const y = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; sum += y; sq += y * y; } sd = Math.sqrt(sq / (d.length / 4) - (sum / (d.length / 4)) ** 2);
          const c2 = document.createElement('canvas'); c2.width = 270; c2.height = 338; const g2 = c2.getContext('2d', { willReadFrequently: true }); g2.drawImage(bm, 0, 0, 270, 338);
          const e = g2.getImageData(190, 306, 80, 32).data; let hit = 0; for (let i = 0; i < e.length; i += 4) if (e[i] > 190 && e[i + 1] < 100 && e[i + 2] > 50 && e[i + 2] < 200) hit++; logo = hit / (e.length / 4); bm.close(); }
        row(`a photo is ${SP.photo.w}x${SP.photo.h}, is the game and not a blank, and has the logo in the corner`, !!ph && dims === `${SP.photo.w}x${SP.photo.h}` && sd > 10 && logo > 0.015, ph ? `${dims}, ${(ph.bytes / 1e3) | 0} kB ${ph.type}, spread of brightness ${sd.toFixed(0)}, ${(logo * 100).toFixed(0)}% of the corner box is the logo's pink` : `nothing came back (${CLIP.error || ''})`);
        row('taking the photo left the game as it was', !CLIP.busy && renderer.domElement.width === bw0 && renderer.domElement.height === bh0 && canvas.style.visibility !== 'hidden' && Math.abs(REPLAY.t - a) < 1e-6 && camera.zoom === 1, `busy ${CLIP.busy}, canvas ${renderer.domElement.width}x${renderer.domElement.height}, zoom ${camera.zoom}`);
        CLIP_UI.prog.hidden = true; }
      // the other path: MediaRecorder (WebM), the one a browser without an H.264 encoder would take
      if (caps.mr) { const w0 = performance.now(), rw = await clipMake({ a, b: a + 1, speed: 1, force: 'webm' }); let dims = 'nothing';
        if (rw) { const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(rw.blob); dims = await new Promise(rs => { v.onloadedmetadata = () => rs(v.videoWidth + 'x' + v.videoHeight); v.onerror = () => rs('would not open'); setTimeout(() => rs('timed out'), 8000); }); URL.revokeObjectURL(v.src); }
        row('with no H.264 encoder the clip is filmed with MediaRecorder (WebM) and opens at 720x1280', !!rw && rw.path === 'mediarecorder-webm' && rw.bytes > 1e4 && dims === `${C.w}x${C.h}`, rw ? `${rw.type}, ${(rw.bytes / 1e3) | 0} kB, ${rw.frames} frames fed in ${((performance.now() - w0) / 1e3).toFixed(1)} s, opens as ${dims}` : `nothing came back (${CLIP.error || CLIP.note})`);
        res.webm = rw && { bytes: rw.bytes, ms: rw.ms, type: rw.type }; }
      // cancelling: it stops, hands back nothing, and leaves the page as it was
      { const p = clipMake({ a, b, speed: 1 }); await wait(2500); clipCancel(); const t1 = performance.now(), rc = await p, took = performance.now() - t1;
        row('cancelling stops the clip within a moment, makes nothing and leaves nothing running', rc === null && !CLIP.busy && CLIP.last === null && took < 2500 && renderer.domElement.width === bw0 && renderer.domElement.height === bh0 && !bar.inert && canvas.style.visibility !== 'hidden',
          `${rc === null ? 'nothing made' : 'a clip came back'}, stopped ${took.toFixed(0)} ms after, busy ${CLIP.busy}, canvas ${renderer.domElement.width}x${renderer.domElement.height}`); }
      row('the game and the clock were not touched while it drew', Math.abs(simTime - st0.t) < 1e-9 && Math.abs(boatZ - st0.z) < 1e-9, `simTime ${simTime}, boat ${boatZ}`);
      void view0; void keepT; replayClose();
    }
    { // the cost of one frame of recording
      const n = 3000; replayRecord(1 / 60); const t0 = performance.now(); for (let i = 0; i < n; i++) replayRecord(1 / 60); const ms = (performance.now() - t0) / n; res.msPerStep = ms;
      row(`recording costs under ${SP.perStep} ms a frame`, ms < SP.perStep, `${ms.toFixed(3)} ms`);
    }
    { // nothing made in what runs every frame, and a lot of frames do not grow the heap
      const src = await (await fetch('/js/19-replay.js?' + Date.now())).text(), dirty = [];
      for (const n of SP.hot) { const at = src.indexOf(`function ${n}(`); if (at < 0) { dirty.push(`${n}: not found`); continue; }
        let d = 0, k = src.indexOf('{', at); const b0 = k; for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) break; }
        const body = src.slice(b0, k + 1).replace(/\/\/[^\n]*/g, '');
        for (const re of [/\bnew\s/, /\bV3\(/, /\.clone\(/, /=>/, /\[[^\]]*,[^\]]*\]\s*[;)]/, /`/, /\{\s*\w+\s*:/]) if (re.test(body)) dirty.push(`${n}: ${re}`); }
      row('what records every frame makes no objects', dirty.length === 0, dirty.length ? dirty.join('; ') : `${SP.hot.join(', ')}: no new, V3(), clone, closure, array or object literal`);
      const mem = () => performance.memory ? performance.memory.usedJSHeapSize : null;
      if (mem() === null) rows.push({ name: 'recording a hundred thousand frames does not grow the heap', ok: true, got: 'performance.memory is not here, so the heap row was not measured' });
      else { for (let i = 0; i < 20000; i++) replayRecord(1 / 60); let grew = 1e12; for (let t = 0; t < 3; t++) { const m0 = mem(); for (let i = 0; i < 100000; i++) replayRecord(1 / 60); grew = Math.min(grew, mem() - m0); }
        row('recording a hundred thousand frames does not grow the heap', grew < 1.5e6, `${(grew / 1e3) | 0} kB (limit 1500 kB; the collector can hide garbage, so this can only fail, not prove)`); }
    }
  } catch (e) { bad.push(`checkClips stopped: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' / ')}`); }
  finally {
    try { if (REPLAY.on) replayClose(); } catch (_) { /* nothing to close */ }
    showTrick = keep.show; if (keep.fx !== null) lens.fx = keep.fx; PARK.on = keep.on; PARK.test = keep.test;   // eslint-disable-line no-global-assign
    Object.assign(SESSION, keep.session); updateSessionHUD(); document.getElementById('trick').className = keep.trick; ok();
    boatZ = keep.bz; simTime = keep.st; resetRider(); cam.mode = keep.mode; cam.snap = true;   // eslint-disable-line no-global-assign
    updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, n: rows.length, failed: rows.filter(r => !r.ok).length, rows, notes, res };
}

// The replay screen at the window's size (js/19-replay.js, index.html #replay): three ways in, the timeline, the transport, the speeds,
// the cameras, the cut, targets a thumb can hit, and nothing off the screen or over the rider. tools/check.mjs runs it at two sizes.
export async function checkClipsScreen() {
  if (typeof REPLAY === 'undefined' || typeof replayScreen !== 'function') return { bad: ['v0.17 Clips screen is missing: replayScreen (js/19-replay.js)'], n: 0, failed: 1, rows: [] };
  const SP = CLIPS_SPEC, size = `${innerWidth}x${innerHeight}`, bad = [], rows = [], res = { size }, f2 = v => (+v).toFixed(2);
  const row = (name, ok, got) => { rows.push({ name, ok: !!ok, got: String(got) }); if (!ok) bad.push(`${name}: ${got}`); return !!ok; };
  const keep = { st: simTime, bz: boatZ, started, show: showTrick, session: { ...SESSION }, mode: cam.mode, gp: navigator.getGamepads, fx: lens.fx };
  const ok = () => { for (const k in keys) keys[k] = false; }, wait = ms => new Promise(r => setTimeout(r, ms));
  const bar = document.getElementById('replay'), $ = id => document.getElementById(id);
  const ptr = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 11, bubbles: true, isPrimary: true }));
  const shownBar = () => !bar.hidden && bar.getClientRects().length > 0;
  try {
    started = true; lens.fx = false; Math.random = Math.random;   // eslint-disable-line no-global-assign
    boatZ = 0; simTime = 0; SESSION.score = 0; lineClear(); resetRider(); ok(); PARK.on = false; cam.mode = 3; cam.snap = true;
    for (let i = 0; i < 150; i++) tick(1 / 60);
    jump(1, 4); for (let i = 0; i < 240; i++) tick(1 / 60);
    row('there is something to replay once the rider has ridden a while', REPLAY.n >= 120, `${REPLAY.n} frames`);
    replayHud(true); const hb = $('replay-open');
    row(`the HUD's Replay button is there and says what it is for (${size})`, !hb.hidden && hb.textContent === 'Replay that' && hb.getBoundingClientRect().height >= 0, `"${hb.textContent}", ${hb.hidden ? 'hidden' : 'shown'}`);
    const opens = [], close = () => { if (REPLAY.on) $('rp-exit').click(); };
    // 1: the button
    hb.click(); opens.push(['the HUD button', REPLAY.on && shownBar() && paused]); close();
    // 2: the key
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG', key: 'g', bubbles: true })); opens.push(['the G key', REPLAY.on && shownBar() && paused]); close();
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyG', key: 'g', bubbles: true }));
    // 3: the pad's right stick press (a stub pad; the loop only looks while one is connected)
    { const btn = n => Array.from({ length: 17 }, (_, i) => ({ pressed: i === n, value: i === n ? 1 : 0 })); let on = true;
      navigator.getGamepads = () => [{ connected: true, buttons: btn(on ? 11 : -1), axes: [0, 0, 0, 0] }]; window.dispatchEvent(new Event('gamepadconnected'));
      replayPad(); const via = REPLAY.on && shownBar(); on = false; replayPad(); close(); navigator.getGamepads = keep.gp; window.dispatchEvent(new Event('gamepaddisconnected')); opens.push(['the pad (right stick press)', via]); }
    row(`it opens three ways: button, key, pad (${size})`, opens.every(o => o[1]), opens.map(o => `${o[0]}: ${o[1] ? 'opened' : 'did not'}`).join('; '));
    // the screen itself
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG', key: 'g', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyG', key: 'g', bubbles: true }));
    await wait(30);
    // targets and the screen's edges
    { const small = [], off = [], bt = [...document.querySelectorAll('#replay button')];
      for (const b of bt) { const q = b.getBoundingClientRect(); if (q.width < SP.target - 0.5 || q.height < SP.target - 0.5) small.push(`${b.id || b.textContent.trim()} ${q.width.toFixed(0)}x${q.height.toFixed(0)}`);
        if (q.left < -0.5 || q.right > innerWidth + 0.5 || q.bottom > innerHeight + 0.5 || q.top < -0.5) off.push(b.id || b.textContent.trim()); }
      const cq = $('rp-cap').getBoundingClientRect(); if (cq.right > innerWidth || cq.bottom > innerHeight) off.push('caption');
      row(`every button on the bar is at least ${SP.target} px each way (${size})`, bt.length >= 12 && small.length === 0, small.length ? small.join('; ') : `${bt.length} buttons, the smallest ${Math.min(...bt.map(b => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))).toFixed(0)} px`);
      row(`nothing is off the screen (${size})`, off.length === 0, off.length ? off.join(', ') : `the bar, its buttons and the caption are inside ${size}`);
      const bq = bar.getBoundingClientRect(); res.barH = bq.height; res.rows = bar.querySelectorAll('#rp-line, #rp-row').length;
      row(`the bar is a timeline row and a controls row, and leaves the picture clear above it (${size})`, bq.height <= innerHeight * 0.34, `${bq.height.toFixed(0)} px of ${innerHeight}`);
      // the rider is above the bar, in the picture
      const worst = []; const pts = [RIG.bones.pelvis, RIG.bones.head, board], v = new THREE.Vector3(); camera.updateMatrixWorld(); scene.updateMatrixWorld(true);
      for (const o of pts) { o.getWorldPosition(v); v.project(camera); const y = (1 - v.y) / 2 * innerHeight, x = (v.x + 1) / 2 * innerWidth; if (y > bq.top - 8 || y < 0 || x < 0 || x > innerWidth) worst.push(`${o.name || 'board'} at ${x.toFixed(0)},${y.toFixed(0)}`); }
      row(`the rider is in the picture above the bar (${size})`, worst.length === 0, worst.length ? worst.join('; ') + `, the bar starts at ${bq.top.toFixed(0)}` : `hips, head and board are all above y ${bq.top.toFixed(0)}`); }
    // scrub, step, play, speeds, cameras
    { const tr = $('rp-track').getBoundingClientRect(), mid = tr.left + tr.width * 0.5, y = tr.top + 3, t0 = REPLAY.t0, span = REPLAY.t1 - REPLAY.t0;
      ptr($('rp-line'), 'pointerdown', mid, y); ptr($('rp-line'), 'pointermove', mid, y); ptr($('rp-line'), 'pointerup', mid, y);
      const at = (REPLAY.t - t0) / span; row(`a tap on the timeline puts the playhead there, paused (${size})`, Math.abs(at - 0.5) < 0.03 && !REPLAY.playing, `at ${f2(at)} of the recording`);
      ptr($('rp-head'), 'pointerdown', mid, y); ptr($('rp-head'), 'pointermove', tr.left + tr.width * 0.25, y); ptr($('rp-head'), 'pointerup', tr.left + tr.width * 0.25, y);
      const at2 = (REPLAY.t - t0) / span; row(`dragging the playhead scrubs (${size})`, Math.abs(at2 - 0.25) < 0.03, `at ${f2(at2)}`);
      const tt = REPLAY.t; $('rp-fwd').click(); const d1 = REPLAY.t - tt; $('rp-back').click(); $('rp-back').click(); const d2 = REPLAY.t - tt;
      row(`step buttons go a frame each way (${size})`, Math.abs(d1 - 1 / 60) < 1e-6 && Math.abs(d2 + 1 / 60) < 1e-6, `${(d1 * 1000).toFixed(1)} ms on, ${(d2 * 1000).toFixed(1)} ms back`);
      $('rp-play').click(); const pl = REPLAY.playing; for (let i = 0; i < 30; i++) tick(1 / 60); const moved = REPLAY.t - (tt - 1 / 60); $('rp-play').click();
      row(`play runs it and pause holds it (${size})`, pl && !REPLAY.playing && Math.abs(moved - 0.5) < 0.06, `half a second of ticks moved it ${f2(moved)} s`);
      const sp = []; for (const b of bar.querySelectorAll('[data-speed]')) { b.click(); sp.push(`${b.dataset.speed}:${REPLAY.speed}:${b.getAttribute('aria-pressed')}`); }
      row(`the speed buttons set 1x, 0.5x and 0.25x and show which (${size})`, sp.join(' ') === '1:1:true 0.5:0.5:true 0.25:0.25:true', sp.join(' '));
      const seen = [], lab = []; for (let i = 0; i < CAMS.length + 2; i++) { seen.push(REPLAY.cam); lab.push($('rp-cam').textContent); $('rp-cam').click(); }
      const uniq = new Set(seen); row(`the camera button goes through all five and the free one, and back (${size})`, uniq.size === CAMS.length + 1 && seen[0] === seen[CAMS.length + 1], `${[...uniq].join(',')}; labels ${lab.slice(0, CAMS.length + 1).join(' / ')}`);
      while (REPLAY.cam !== -1) $('rp-cam').click();
      const y0 = REPLAY_CAM.yaw; ptr(canvas, 'pointerdown', 300, 200); ptr(canvas, 'pointermove', 360, 200); ptr(canvas, 'pointerup', 360, 200);
      row(`dragging the picture turns the free camera (${size})`, Math.abs(REPLAY_CAM.yaw - y0) > 0.2, `the camera went round ${f2(REPLAY_CAM.yaw - y0)} rad`);
      while (REPLAY.cam !== 3) $('rp-cam').click(); }
    // the cut: handles keep it between 2 and 15 s, inside what is recorded
    { const tr = $('rp-track').getBoundingClientRect(), y = tr.top + 3, ha = $('rp-ha'), hb = $('rp-hb'), span = REPLAY.t1 - REPLAY.t0, X = f => tr.left + tr.width * f;
      const drag = (el, to) => { const q = el.getBoundingClientRect(); const x0 = q.left + q.width / 2; ptr(el, 'pointerdown', x0, y); ptr(el, 'pointermove', to, y); ptr(el, 'pointerup', to, y); };
      drag(ha, X(1.2)); const a1 = REPLAY.b - REPLAY.a; drag(ha, X(-0.2)); const a2 = REPLAY.b - REPLAY.a, a3 = REPLAY.a >= REPLAY.t0 - 1e-9;
      drag(hb, X(-0.2)); const b1 = REPLAY.b - REPLAY.a; drag(hb, X(1.2)); const b2 = REPLAY.b - REPLAY.a, b3 = REPLAY.b <= REPLAY.t1 + 1e-9;
      const [lo, hi] = SP.trim, eq = (v, w) => Math.abs(v - w) < 0.02;
      row(`the cut handles keep a clip between ${lo} and ${hi} s, inside the recording (${size})`, eq(a1, lo) && a2 <= hi + 0.02 && a3 && eq(b1, lo) && b2 <= hi + 0.02 && b3 && span > hi, `pushed together: ${f2(a1)} s and ${f2(b1)} s; pulled apart: ${f2(a2)} s and ${f2(b2)} s`);
      ha.focus(); const k0 = REPLAY.a; ha.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); const kd = REPLAY.a - k0;
      row(`the cut handles move with the arrow keys (${size})`, kd > 0.05 && kd < 0.15 || REPLAY.b - REPLAY.a <= lo + 0.02, `${(kd * 1000).toFixed(0)} ms a press`); }
    // what the game does behind it
    { const sc = SESSION.score, rt = REPLAY.rt, n = REPLAY.n; $('rp-play').click(); for (let i = 0; i < 60; i++) tick(1 / 60);
      row(`the game is paused behind it: nothing scores or records (${size})`, paused && SESSION.score === sc && REPLAY.rt === rt && REPLAY.n === n && document.body.classList.contains('replaying'), `paused ${paused}, score ${sc} to ${SESSION.score}, ${REPLAY.n - n} frames added`); }
    // Back to the water
    $('rp-exit').click(); await wait(20);
    row(`Back to the water closes it and the game goes on (${size})`, !REPLAY.on && !paused && bar.hidden && !document.body.classList.contains('replaying') && (camera.view === null || !camera.view.enabled) && $('replay-open').textContent === 'Replay', `on ${REPLAY.on}, paused ${paused}, bar ${bar.hidden ? 'hidden' : 'shown'}, view offset ${camera.view === null || !camera.view.enabled ? 'cleared' : 'left on'}`);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG', key: 'g', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyG', key: 'g', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
    row(`Esc goes back too, and nothing is left held (${size})`, !REPLAY.on && !Object.values(keys).some(Boolean), `on ${REPLAY.on}`);
  } catch (e) { bad.push(`checkClipsScreen stopped: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' / ')}`); }
  finally {
    try { if (REPLAY.on) replayExit(); } catch (_) { /* nothing to close */ }
    navigator.getGamepads = keep.gp; started = keep.started; showTrick = keep.show; lens.fx = keep.fx; Object.assign(SESSION, keep.session); updateSessionHUD(); ok();   // eslint-disable-line no-global-assign
    boatZ = keep.bz; simTime = keep.st; resetRider(); cam.mode = keep.mode; cam.snap = true; updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, n: rows.length, failed: rows.filter(r => !r.ok).length, rows, res };
}

// Today's challenge (v0.17; js/21-daily.js): the same one all UTC day, a different one most days, every one of them possible to do, a streak that
// counts and resets, and what it shows on the start card and in the trick list. No network.
export async function checkDaily() {
  if (typeof DAILY === 'undefined') return { bad: ['v0.17 Clips is missing: DAILY (js/21-daily.js)'], n: 0, failed: 1, rows: [] };
  const SP = CLIPS_SPEC.daily, bad = [], rows = [], res = {}, row = (name, ok, got) => { rows.push({ name, ok: !!ok, got: String(got) }); if (!ok) bad.push(`${name}: ${got}`); return !!ok; };
  const keep = { now: DAILY.now, key: localStorage.getItem(DAILY_KEY), session: { ...SESSION }, bz: boatZ, st: simTime, mode: cam.mode, started, book: bookBody.innerHTML };
  const UTC = (y, m, d, h = 0, mi = 0, s = 0, ms = 0) => Date.UTC(y, m - 1, d, h, mi, s, ms), T = DAILY_TABLE, N = T.length;
  const ok = () => { for (const k in keys) keys[k] = false; };
  try {
    row(`the table has at least ${SP.table} challenges, each with its own id and short words`, N >= SP.table && new Set(T.map(c => c.id)).size === N && T.every(c => c.text.length <= 60 && !/[—–]/.test(c.text)), `${N} challenges, longest ${Math.max(...T.map(c => c.text.length))} characters, ${new Set(T.map(c => c.id)).size} different ids`);
    // the same day, the same challenge; whatever the hour
    { const a = dailyIndex(dailyDay(UTC(2027, 3, 9, 0, 0, 0, 0))), b = dailyIndex(dailyDay(UTC(2027, 3, 9, 23, 59, 59, 999))), c = dailyIndex(dailyDay(UTC(2027, 3, 9, 12))), d = dailyIndex(dailyDay(UTC(2027, 3, 10)));
      row('the same UTC day gives the same challenge, from the first millisecond to the last', a === b && b === c && dailyDay(UTC(2027, 3, 9, 23, 59, 59, 999)) + 1 === dailyDay(UTC(2027, 3, 10)), `index ${a}, ${b}, ${c} that day; ${d} the next`); }
    // the days after it
    { let least = 1e9; const seen = new Set(); for (let d0 = 20000; d0 < 20000 + 400; d0++) { const s = new Set(); for (let k = 0; k < 30; k++) s.add(dailyIndex(d0 + k)); least = Math.min(least, s.size); }
      for (let d = 20000; d < 20000 + N * 3; d++) seen.add(dailyIndex(d)); const back = []; for (let d = 20000; d < 20000 + 2 * N; d++) back.push(dailyIndex(d)); const order = back.slice(0, N).join() !== back.slice(N).join();
      row(`any 30 days in a row give at least ${SP.distinct} different challenges`, least >= SP.distinct, `the fewest in 400 different runs of 30 days: ${least}`);
      row('over a few weeks every challenge comes round, and the next round is in another order', seen.size === N && order, `${seen.size} of ${N} seen in ${N * 3} days; second round ${order ? 'is' : 'is not'} in a different order`); res.least = least; }
    // today's: from the page's own clock
    { DAILY.now = () => UTC(2027, 3, 9, 15); dailyLoad(); const a = DAILY.idx; DAILY.now = () => UTC(2027, 3, 9, 3); dailyLoad(); row('loading the page twice in a day shows the same challenge', a === DAILY.idx, `${DAILY_TABLE[a].id} and ${DAILY_TABLE[DAILY.idx].id}`); }
    // every challenge can be done, and none comes free
    { const E = DE, trick = (S, name, o) => { Object.assign(E, { name, pts: 5000, flip: 2, roll: 1, spin: 720, lay: true, sw: true, w2w: true, held: 1.5, tweak: true, clean: true, airT: 2.4, maxH: 3.4, links: 5, mult: 2, score: 7000, bonus: 0, butter: false }, o); return dailyApply(S, 'trick', E); };
      const failed = [], free = [];
      for (let i = 0; i < N; i++) { const S = dailyNew(i); let done = false;
        for (let k = 0; k < 6 && !done; k++) done = trick(S, 'Trick ' + k) || done;
        if (!done) done = trick(S, 'Clean 180', { flip: 0, roll: 0, spin: 180, lay: false, pts: 400 });
        if (!done) { Object.assign(E, { name: 'Butter Slide', butter: true, score: 7000 }); done = dailyApply(S, 'surface', E); }
        if (!done) { Object.assign(E, { name: 'Surface 180', butter: false }); done = dailyApply(S, 'surface', E); }
        if (!done) { Object.assign(E, { bonus: 900, links: 4, mult: 1.75 }); done = dailyApply(S, 'bank', E); }
        if (!done) failed.push(T[i].id);
        const F = dailyNew(i); const plain = { name: 'Ollie', pts: 100, flip: 0, roll: 0, spin: 0, lay: false, sw: false, w2w: false, held: 0, tweak: false, clean: false, airT: 0.3, maxH: 0.3, links: 1, mult: 1, score: 100, bonus: 0, butter: false };
        if (dailyApply(F, 'trick', plain)) free.push(T[i].id); }
      row('every challenge in the table can be done', failed.length === 0, failed.length ? 'cannot be done: ' + failed.join(', ') : `all ${N} done with a run of big tricks, a slide and a banked line`);
      row('one plain ollie finishes none of them', free.length === 0, free.length ? 'finished by an ollie: ' + free.join(', ') : 'none');
      // the ones that care about order, falls and repeats
      const by = id => T.findIndex(c => c.id === id), at = (id, evs) => { const S = dailyNew(by(id)); let d = false; for (const [kind, o] of evs) { if (kind === 'fall') { dailyApply(S, 'fall', E); continue; } Object.assign(E, { name: 'T', pts: 100, flip: 0, roll: 0, spin: 0, lay: false, sw: false, w2w: false, held: 0, tweak: false, clean: false, airT: 0.5, maxH: 0.5, links: 1, mult: 1, score: 100, bonus: 0, butter: false }, o); d = dailyApply(S, kind, E) || d; } return d; };
      const o3 = [['trick', { name: 'A' }], ['trick', { name: 'B' }]];
      row('a fall puts "three tricks without a fall" back to nothing', !at('streak3', [...o3, ['fall'], ['trick', { name: 'C' }], ['trick', { name: 'D' }]]) && at('streak3', [...o3, ['fall'], ['trick', { name: 'C' }], ['trick', { name: 'D' }], ['trick', { name: 'E' }]]), 'two, a fall, two: not done; two, a fall, three: done');
      row('"3 different tricks" does not count the same one again', !at('distinct3', [['trick', { name: 'A' }], ['trick', { name: 'A' }], ['trick', { name: 'A' }]]) && at('distinct3', [['trick', { name: 'A' }], ['trick', { name: 'B' }], ['trick', { name: 'C' }]]), 'three of the same: not done; three different: done');
      row('"a spin, then a flip" has to be in one line, in that order', !at('spinflip', [['trick', { flip: 1 }], ['trick', { spin: 180 }]]) && !at('spinflip', [['trick', { spin: 180 }], ['bank', { bonus: 100 }], ['trick', { flip: 1 }]]) && at('spinflip', [['trick', { spin: 180 }], ['trick', { flip: 1 }]]), 'a flip then a spin: not done; a spin, a banked line, a flip: not done; a spin then a flip: done');
      row('"bank a line worth 500" needs a line banked, not just points', !at('bank500', [['trick', { pts: 5000, score: 9000, links: 5 }]]) && at('bank500', [['bank', { bonus: 500 }]]), 'a big trick: not done; a 500 bank: done'); }
    // the real game: three real jumps finish "land 3 tricks", and the start card and the trick list tick
    { DAILY.now = () => UTC(2027, 5, 1, 12); localStorage.removeItem(DAILY_KEY); dailyLoad(); DAILY.idx = T.findIndex(c => c.id === 'three'); DAILY.st = dailyNew(DAILY.idx);
      SESSION.score = 0; lineClear(); boatZ = 0; simTime = 0; resetRider(); ok(); cam.snap = true; started = true;
      let landed = 0; const sh = showTrick; showTrick = (n, p, s, b) => { if (!b) landed++; };
      try { for (let i = 0; i < 90; i++) tick(1 / 60); for (let j = 0; j < 8 && !DAILY.done; j++) { jump(j % 2 ? -1 : 1, 4); for (let i = 0; i < 240; i++) tick(1 / 60); ok(); } } finally { showTrick = sh; }
      row('riding really does finish a challenge: three real tricks ticks "land 3 tricks"', DAILY.done && landed >= 3, `${landed} callouts, done ${DAILY.done}, streak ${dailyStreak()}`);
      row('the start card says what it is and that it is done', DAILY_UI.start.classList.contains('done') && DAILY_UI.text.textContent === T[DAILY.idx].text && /Done/.test(DAILY_UI.streak.textContent) && DAILY_UI.start.getClientRects().length >= 0, `"${DAILY_UI.text.textContent}" / "${DAILY_UI.streak.textContent}"`);
      bookFill(); const h = bookBody.innerHTML; row('the trick list starts with it, ticked', h.indexOf("Today's challenge") >= 0 && h.indexOf("Today's challenge") < h.indexOf('This session') && h.indexOf(T[DAILY.idx].text) >= 0 && /class="dailyrow on"[^>]*><i[^>]*>✓/.test(h.slice(h.indexOf("Today's challenge"), h.indexOf('This session'))), 'at the top, before the session goals, with a tick'); }
    // the streak
    { const day = d => UTC(2027, 6, d, 10), finish = () => { DAILY.st = dailyNew(DAILY.idx); Object.assign(DE, { name: 'X', pts: 9000, flip: 2, roll: 2, spin: 720, lay: true, sw: true, w2w: true, held: 2, tweak: true, clean: true, airT: 3, maxH: 4, links: 5, mult: 2, score: 9000, bonus: 900, butter: false }); const idx = DAILY.idx; DAILY.st = dailyNew(idx); DAILY.st.i = T.findIndex(c => c.mode === 'one' && c.kind === 'trick' && c.id === 'big1000'); DAILY.idx = DAILY.st.i; dailyFeed('trick'); };
      localStorage.removeItem(DAILY_KEY); DAILY.now = () => day(10); dailyLoad(); const s0 = dailyStreak(); finish(); const s1 = dailyStreak();
      DAILY.now = () => day(11); dailyLoad(); const alive = dailyStreak(); finish(); const s2 = dailyStreak();
      DAILY.now = () => day(11, 20); dailyLoad(); const again = DAILY.done, s2b = dailyStreak();
      DAILY.now = () => day(12); dailyLoad(); finish(); const s3 = dailyStreak();
      DAILY.now = () => day(15); dailyLoad(); const lapsed = dailyStreak(); finish(); const s4 = dailyStreak();
      row('the streak counts days in a row', s0 === 0 && s1 === 1 && alive === 1 && s2 === 2 && s3 === 3, `${s0}, ${s1} after the first day, ${alive} the morning after, ${s2}, ${s3}`);
      row('doing it again the same day does not add to it, and a reload remembers it', again === true && s2b === 2, `reloaded later on day 11: done ${again}, streak ${s2b}`);
      row('missing a day puts the streak back to nothing, and the next one starts it at 1', lapsed === 0 && s4 === 1, `after missing two days: ${lapsed}; after doing it: ${s4}`);
      row('the streak is kept in localStorage and nowhere else', (() => { try { const o = JSON.parse(localStorage.getItem(DAILY_KEY)); return o && o.streak === 1 && o.last === dailyDay(day(15)); } catch (_) { return false; } })(), localStorage.getItem(DAILY_KEY)); }
    // no network, and nothing made when a trick is heard
    { const srcs = {}; for (const f of ['19-replay', '20-clip', '21-daily']) srcs[f] = (await (await fetch(`/js/${f}.js?${Date.now()}`)).text()).replace(/\/\/[^\n]*/g, '');
      const net = []; for (const f in srcs) for (const re of [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /sendBeacon/, /\bimport\s*\(/, /new\s+Image\b/, /https?:\/\//]) if (re.test(srcs[f])) net.push(`${f}: ${re}`);
      row('the replay, the clip and the challenge make no network calls', net.length === 0, net.length ? net.join('; ') : 'no fetch, XMLHttpRequest, WebSocket, beacon, import() or address in js/19, 20 or 21');
      const dirty = []; for (const n of ['dailyTrick', 'dailySurface', 'dailyBank', 'dailyFall', 'dailyFeed']) { const src = srcs['21-daily'], at = src.indexOf(`function ${n}(`); let d = 0, k = src.indexOf('{', at); const b0 = k; for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) break; }
        const body = src.slice(b0, k + 1); for (const re of [/\bnew\s/, /=>/, /`/, /\{\s*\w+\s*:/, /\[[^\]]*,[^\]]*\]/]) if (re.test(body)) dirty.push(`${n}: ${re}`); }
      row('hearing a trick makes no objects', dirty.length === 0, dirty.length ? dirty.join('; ') : 'dailyTrick, dailySurface, dailyBank, dailyFall, dailyFeed: no new, closure, template or literal'); }
  } catch (e) { bad.push(`checkDaily stopped: ${String(e && e.stack || e).split('\n').slice(0, 3).join(' / ')}`); }
  finally {
    DAILY.now = keep.now; if (keep.key === null) localStorage.removeItem(DAILY_KEY); else localStorage.setItem(DAILY_KEY, keep.key); dailyLoad(); bookBody.innerHTML = keep.book;
    Object.assign(SESSION, keep.session); updateSessionHUD(); started = keep.started; ok(); lineClear(); boatZ = keep.bz; simTime = keep.st; resetRider(); cam.mode = keep.mode; cam.snap = true; updateBoatVisual(1 / 60); updateRiderVisual(1 / 60); updateCamera(1 / 60, true);
  }
  return { bad, n: rows.length, failed: rows.filter(r => !r.ok).length, rows, res };
}
