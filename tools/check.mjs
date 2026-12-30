// Runs the game headless and puts it through tools/probe.js's self-checks: the wake shape and the shaders' copy of it,
// scoring, spray, trees, scenery, quality, crest spray, the freeze, the water grid, the foam, the jump bench's jump,
// trick, crash and grab tables (benchAll), the trough crossing and the looks (checkLook). Prints a summary and exits 1
// if anything fails or the page logs an error.
//   node tools/check.mjs                         three.js from jsDelivr, as the page loads it
//   node tools/check.mjs --three path/to/three   offline: an unpacked three.js package of the same version
//   node tools/check.mjs --json out.json         also write the raw results
//   node tools/check.mjs --stills dir            also save a few fixed views as PNGs (follow, long lens, tower, filmer, helmet, overhead)
//   node tools/check.mjs --only 'checkRider|checkPose'   just the checks whose names match (each run boots its own game, so a
//                                                few can go side by side)
//   node tools/check.mjs --channel chrome        in the installed Google Chrome, not Playwright's Chromium. checkClips needs
//                                                this: plain Chromium has no H.264 in the form an MP4 takes, nor a decoder
// Other options: --quality 0|1|2 (default 0, low: software WebGL is slow), --size 640x360, --headed.
// No package.json: Playwright is found through $PW (a path to the package) or plain `playwright` resolution, and needs
// a Chromium it has installed. Stepping the game never draws (software WebGL takes seconds a frame); the checks that
// read pixels (checkWakeGPU, checkFoam, the stills) draw for themselves.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = name => { const i = args.indexOf(name); return i < 0 ? null : (args[i + 1] ?? ''); };
const THREE_DIR = opt('--three'), JSON_OUT = opt('--json'), STILLS = opt('--stills');
const CHANNEL = opt('--channel'), ONLY = opt('--only') && new RegExp(opt('--only'));
const QUALITY = +(opt('--quality') ?? 0), [W, H] = (opt('--size') || '640x360').split('x').map(Number);

const require = createRequire(import.meta.url);
let playwright = null;
for (const id of [process.env.PW, 'playwright', 'playwright-core'].filter(Boolean)) { try { playwright = require(id); break; } catch (_) { /* next */ } }
if (!playwright) { console.error('Playwright not found: set PW to the playwright package directory, e.g. PW=/path/to/node_modules/playwright'); process.exit(2); }

// serve the repo as a static host would
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.json': 'application/json', '.py': 'text/plain' };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const port = server.address().port;

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const threeVer = html.match(/three@([0-9.]+)\/build\/three\.module\.js/)[1];
const gameVer = (html.match(/class="ver"[^>]*>([^<]*)</) || [])[1];

const browser = await playwright.chromium.launch({ headless: !args.includes('--headed'), channel: CHANNEL || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const aborted = new Set(), pageErrors = [], consoleErrors = [];
if (THREE_DIR) {
  const cdn = `https://cdn.jsdelivr.net/npm/three@${threeVer}/`;
  await page.route(cdn + '**', route => {
    const f = path.join(THREE_DIR, route.request().url().slice(cdn.length).split('?')[0]);
    if (fs.existsSync(f)) route.fulfill({ body: fs.readFileSync(f), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
    else route.fulfill({ status: 404, body: '' });
  });
}
// the music streams from SoundCloud: keep it out, the game carries on without it (the failures it logs aren't counted)
await page.route(/soundcloud\.com|sndcdn\.com/, route => { aborted.add(route.request().url()); route.abort(); });
page.on('pageerror', e => pageErrors.push(String(e.stack || e).slice(0, 2000)));
page.on('console', m => { if (m.type() === 'error' && !aborted.has(m.location().url)) consoleErrors.push(`${m.text().slice(0, 2000)}${m.location().url ? ` (${m.location().url}:${m.location().lineNumber})` : ''}`); });

const t0 = Date.now(), secs = () => ((Date.now() - t0) / 1000).toFixed(0) + ' s';
const out = { game: gameVer, three: threeVer, quality: QUALITY, size: `${W}x${H}`, checks: {}, info: {}, pageErrors, consoleErrors };
let failed = false;
const finish = async code => {
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1) + '\n');
  await browser.close(); server.close(); process.exit(code);
};

await page.goto(`http://127.0.0.1:${port}/index.html`);
// booted is the game's (js/11-game.js), bootFailed the loading screen's; reading booted throws if its script crashed
// before declaring it, so that counts as not yet
const boot = await page.waitForFunction(() => { if (bootFailed) return 'failed'; try { return booted ? 'ok' : null; } catch (_) { return null; } },
  null, { timeout: 300000, polling: 250 }).then(h => h.jsonValue(), e => `timeout (${e.message.split('\n')[0]})`);
out.info.boot = boot;
console.log(`boot: ${boot} (${secs()})`);
if (boot !== 'ok') { console.log(await page.evaluate(() => document.getElementById('boot-msg')?.textContent)); failed = true; }

// one check at a time, each in its own evaluate so a slow one shows where it got to
const run = async (name, body) => {
  if (ONLY && !ONLY.test(name)) return null;
  const t = Date.now();
  let v; try { v = await page.evaluate(body); } catch (e) { v = { error: String(e.message || e).split('\n')[0] }; }
  out.checks[name] = v;
  const bad = v && v.error ? [v.error] : Array.isArray(v) ? v : v && Array.isArray(v.bad) ? v.bad : v && Array.isArray(v.misses) ? v.misses : [];
  if (bad.length) failed = true;
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)${bad.length ? '\n      ' + bad.slice(0, 12).join('\n      ') + (bad.length > 12 ? `\n      ...and ${bad.length - 12} more` : '') : ''}`);
  return v;
};

// the game hears of a new window size with the next drawn frame, which software WebGL takes its time over: wait for it, or
// the check after this one starts with the last size's touch distances
const size = async (width, height) => { await page.setViewportSize({ width, height }); await page.evaluate(() => new Promise(r => { const raf = (window.__raf || window.requestAnimationFrame).bind(window); raf(() => raf(r)); })); };   // __raf: the real one, while probe.freeze holds the game's

if (boot === 'ok') {
  // take the handle on the chosen quality, then hold the game loop (probe.freeze) so nothing moves between checks except
  // what they step themselves; stepping goes through a tick that never draws
  await page.evaluate(async q => {
    window.PRB = await import('/tools/probe.js');
    const rr = window.renderReflection, rp = window.renderPost, noop = () => {};
    window.__quiet = fn => { window.renderReflection = noop; window.renderPost = noop; try { return fn(); } finally { window.renderReflection = rr; window.renderPost = rp; } };
    // the checks below were all written from the classic follow camera: note the one a new player starts on, then
    // put that one on, so their numbers stay comparable from version to version
    window.__bootCam = typeof CAMS === 'undefined' ? undefined : CAMS[cam.mode].id; cam.mode = 0; cam.snap = true;
    await window.__quiet(() => PRB.start(q));
    setLook('midday', { save: false });   // the checks' pixel ranges were set under the midday light
  }, QUALITY);
  out.info.camera = await page.evaluate(() => window.__bootCam);
  console.log(`started on quality ${QUALITY} (${secs()})`);
  await run('checkFreeze', () => PRB.checkFreeze());   // needs the real loop, so before it's held
  await page.evaluate(() => { PRB.freeze(true); const T = window.__tick; window.tick = dt => window.__quiet(() => T(dt)); });
  out.info.buildMs = await page.evaluate(() => PRB.build());
  out.info.render = await page.evaluate(() => { const r = PRB.render(1); return { calls: r.calls, triangles: r.triangles, quality: r.quality }; });
  // v0.15's park first, with the course on; it switches the course off when it is done (PARK.on = false), so everything below
  // rides the open lake exactly as v0.14 did
  await run('checkPark', () => PRB.checkPark());
  await page.evaluate(() => { PARK.on = false; });   // also when --only leaves checkPark out
  await run('checkWake', () => PRB.checkWake());
  await run('checkScoring', () => PRB.checkScoring());
  await run('checkWakeGPU', () => PRB.checkWakeGPU());
  await run('checkSpray', () => PRB.checkSpray());
  await run('checkTrees', () => PRB.checkTrees());
  await run('checkScenery', () => PRB.checkScenery());
  await run('checkQuality', () => PRB.checkQuality());
  await run('checkCrestSpray', () => PRB.checkCrestSpray());
  await run('checkWater', () => PRB.checkWater(0));   // spacing and centring; its GPU timing needs a real GPU, so not here
  await run('checkFoam', () => PRB.checkFoam());
  // the bench and the trough check swap the physics out; put it back after, for the stills
  await page.evaluate(() => { window.__phys = [window.physics, window.gatherInput]; });
  await run('benchAll', () => PRB.benchAll());
  await run('checkTrough', () => PRB.checkTrough());
  await page.evaluate(() => { [window.physics, window.gatherInput] = window.__phys; });
  await run('checkCamera', () => PRB.checkCamera());
  await run('checkPose', () => PRB.checkPose());
  await run('checkLens', () => PRB.checkLens());
  await run('checkLook', () => PRB.checkLook());
  await run('checkBoard', () => PRB.checkBoard());
  for (const [w, h] of [[1024, 768], [844, 390]]) { await size(w, h); await run(`checkRider ${w}x${h}`, () => PRB.checkRider()); }   // the Rider screen's sheet at an iPad's size and a phone's
  for (const [w, h] of [[1024, 768], [844, 390], [W, H]]) { await size(w, h); if (w !== W) { await run(`checkFlick ${w}x${h}`, () => PRB.checkFlick()); await run(`checkTricks ${w}x${h}`, () => PRB.checkTricks()); } }   // the controls: an iPad, then a phone on its side
  await run('checkSound', () => PRB.checkSound());   // the sound, rendered on an offline audio context and measured: nobody hears it here
  await run('checkClips', () => PRB.checkClips());
  await run('checkDaily', () => PRB.checkDaily());
  for (const [w, h] of [[1024, 768], [844, 390]]) { await size(w, h); await run(`checkClipsScreen ${w}x${h}`, () => PRB.checkClipsScreen()); }   // the Replay screen's bar at a tablet's size and a phone's
  await size(W, H);   // v0.17: the replay, the clip and the photo made from it, and today's challenge

  if (STILLS !== null) {
    fs.mkdirSync(STILLS, { recursive: true });
    // the same moment each time: the run reset to the start of the lake, ridden straight for 1.5 s, then one frame drawn
    const views = [['follow', 0], ['longlens', 1], ['tower', 2], ['filmer', 3], ['helmet', 4], ['overhead', -1]];
    for (const [name, mode] of views) {
      await page.evaluate(m => {
        PRB.hud(false); boatZ = 0; simTime = 0; resetRider(); cam.mode = Math.max(0, m); cam.snap = true; PRB.step(1.5);
        if (m < 0) PRB.overhead(0, 20, 14);   // straight down on the wake, 20 m behind the transom
        else { renderer.shadowMap.needsUpdate = true; renderReflection(); renderPost(); PRB.flick(); }
      }, mode);
      await page.waitForTimeout(300);
      const f = path.join(STILLS, `${name}.png`);
      await page.screenshot({ path: f });
      console.log(`still ${f}`);
    }
  }
}

if (pageErrors.length || consoleErrors.length) failed = true;
for (const e of pageErrors) console.log('page error: ' + e.split('\n').slice(0, 4).join('\n    '));
for (const e of consoleErrors) console.log('console error: ' + e.split('\n').slice(0, 4).join('\n    '));
out.pass = !failed;
console.log(`${failed ? 'FAILED' : 'all ok'} (${secs()})`);
await finish(failed ? 1 : 0);
