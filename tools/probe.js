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
  await new Promise(r => { const t = setInterval(() => { if (typeof booted !== 'undefined' && booted) { clearInterval(t); r(); } }, 100); setTimeout(() => { clearInterval(t); r(); }, 15000); });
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
  const meshes = []; rider.traverse(o => { if (o.isSkinnedMesh && o.geometry.index) meshes.push(o); });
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
