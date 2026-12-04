// Opt-in performance monitor. Press F3 in game (or open with ?perf=1).
//
// It answers the questions that decide what to optimise:
//   - Is the frame limited by JavaScript (CPU) or by the graphics card (GPU)?
//   - Which part of the game loop costs the most CPU time?
//   - How many draw calls / triangles / textures are being used?
//   - What caused each stutter (frame longer than 40 ms)?
//
// While it is switched off every method is an empty function, so it costs nothing.

const NOOP = () => {};
const MAX_SECTIONS = 32;
const RING = 600;           // frames kept for percentiles (~10 s at 60 fps)
const HITCH_MS = 40;
const REPORT_EVERY_MS = 500;

export function createPerfMonitor({ renderer, scene = null, getContextInfo = () => ({}) }) {
  const names = [];
  const index = new Map();
  const frameMs = new Float32Array(MAX_SECTIONS);
  const avgMs = new Float32Array(MAX_SECTIONS);
  const intervals = new Float32Array(RING);
  const scratch = new Float32Array(RING);

  let ringPos = 0, ringFilled = 0;
  let frameStart = 0, lastMark = 0, cpuAvg = 0, lastReport = 0;
  let hitches = [];
  let shadowDraws = 0, shadowTris = 0, shadowMs = 0, shadowSeen = false, origShadowRender = null;
  let overlay = null, text = null;

  // ---- GPU timer (not available in every browser) ----
  let gl = null, timerExt = null, activeQuery = null, gpuAvg = 0, gpuMax = 0, gpuSamples = 0;
  const pendingQueries = [];

  function sectionId(name) {
    let i = index.get(name);
    if (i === undefined && names.length < MAX_SECTIONS) {
      i = names.length;
      names.push(name);
      index.set(name, i);
    }
    return i ?? 0;
  }

  function begin(rawDtMs) {
    frameStart = lastMark = performance.now();
    frameMs.fill(0);
    renderer.info.reset(); // composer renders several passes per frame; count them all
    if (rawDtMs > 0 && rawDtMs < 500) {
      intervals[ringPos] = rawDtMs;
      ringPos = (ringPos + 1) % RING;
      if (ringFilled < RING) ringFilled++;
    }
  }

  function mark(name) {
    const now = performance.now();
    frameMs[sectionId(name)] += now - lastMark;
    lastMark = now;
  }

  function gpuBegin() {
    if (!timerExt || activeQuery) return;
    activeQuery = gl.createQuery();
    gl.beginQuery(timerExt.TIME_ELAPSED_EXT, activeQuery);
  }

  function gpuEnd() {
    if (!activeQuery) return;
    gl.endQuery(timerExt.TIME_ELAPSED_EXT);
    pendingQueries.push(activeQuery);
    activeQuery = null;
  }

  function pollGpu() {
    if (!timerExt) return;
    while (pendingQueries.length) {
      const q = pendingQueries[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      pendingQueries.shift();
      if (!gl.getParameter(timerExt.GPU_DISJOINT_EXT)) {
        const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        gpuAvg = gpuSamples ? gpuAvg + (ms - gpuAvg) * 0.05 : ms;
        gpuMax = Math.max(gpuMax * 0.995, ms);
        gpuSamples++;
      }
      gl.deleteQuery(q);
    }
    while (pendingQueries.length > 8) gl.deleteQuery(pendingQueries.shift());
  }

  function end(rawDtMs) {
    const now = performance.now();
    const work = now - frameStart;
    cpuAvg += (Math.min(work, 100) - cpuAvg) * 0.05;
    let top = -1, topMs = 0;
    for (let i = 0; i < names.length; i++) {
      avgMs[i] += (Math.min(frameMs[i], 60) - avgMs[i]) * 0.05;
      if (frameMs[i] > topMs) { topMs = frameMs[i]; top = i; }
    }
    if (rawDtMs > HITCH_MS && rawDtMs < 500) {
      const cpuBound = work > rawDtMs * 0.5;
      hitches.push({
        ms: rawDtMs,
        work,
        cause: cpuBound && top >= 0
          ? `CPU: ${names[top]} ${topMs.toFixed(1)} ms`
          : 'not in JS loop (GPU wait, GC or browser)',
      });
      if (hitches.length > 6) hitches.shift();
    }
    pollGpu();
    if (now - lastReport >= REPORT_EVERY_MS) {
      lastReport = now;
      if (text) text.textContent = buildReport(false);
    }
  }

  function percentile(sorted, n, p) {
    return sorted[Math.min(n - 1, Math.floor(n * p))];
  }

  function buildReport(full) {
    const n = ringFilled;
    let avg = 0, p95 = 0, p99 = 0, max = 0;
    if (n > 0) {
      for (let i = 0; i < n; i++) { scratch[i] = intervals[i]; avg += intervals[i]; }
      avg /= n;
      const sorted = scratch.subarray(0, n).sort();
      p95 = percentile(sorted, n, 0.95);
      p99 = percentile(sorted, n, 0.99);
      max = sorted[n - 1];
    }
    const info = renderer.info;
    const lines = [];
    lines.push(`FPS ${avg ? (1000 / avg).toFixed(0) : '-'}   frame avg ${avg.toFixed(1)}  p95 ${p95.toFixed(1)}  p99 ${p99.toFixed(1)}  max ${max.toFixed(0)} ms`);
    lines.push(`JS work ${cpuAvg.toFixed(1)} ms/frame   GPU ${timerExt ? (gpuSamples ? gpuAvg.toFixed(1) + ' ms (peak ' + gpuMax.toFixed(1) + ')' : 'measuring...') : 'n/a in this browser'}`);
    lines.push(`draws ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k  geometries ${info.memory.geometries}  textures ${info.memory.textures}  programs ${info.programs ? info.programs.length : '?'}`);
    lines.push(shadowSeen ? `shadow pass (last refresh): ${shadowDraws} draws  ${(shadowTris / 1000).toFixed(0)}k tris  ${shadowMs.toFixed(1)} ms CPU` : 'shadow pass: no refresh measured yet');
    if (performance.memory) lines.push(`JS heap ${(performance.memory.usedJSHeapSize / 1048576).toFixed(0)} MB`);
    lines.push('');
    lines.push('JS time per section (ms/frame):');
    const order = names.map((_, i) => i).sort((a, b) => avgMs[b] - avgMs[a]);
    for (const i of order) {
      if (avgMs[i] < 0.005) continue;
      lines.push(`  ${names[i].padEnd(16)} ${avgMs[i].toFixed(2).padStart(6)} ${'#'.repeat(Math.min(24, Math.round(avgMs[i] * 4)))}`);
    }
    lines.push('');
    lines.push(hitches.length ? `Stutters > ${HITCH_MS} ms (latest):` : `No stutters > ${HITCH_MS} ms yet`);
    for (const h of hitches) lines.push(`  ${h.ms.toFixed(0)} ms  (JS ${h.work.toFixed(1)})  ${h.cause}`);
    if (full) {
      lines.push('');
      const ctx = getContextInfo();
      for (const k of Object.keys(ctx)) lines.push(`${k}: ${ctx[k]}`);
      const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) lines.push(`gpu: ${gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)}`);
      lines.push(`viewport: ${innerWidth}x${innerHeight} @ pixelRatio ${renderer.getPixelRatio().toFixed(2)}`);
      lines.push(`ua: ${navigator.userAgent}`);
    }
    return lines.join('\n');
  }

  function buildOverlay() {
    overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;top:8px;left:8px;z-index:30000;background:rgba(0,0,0,.72);color:#9cff9c;' +
      'font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;padding:8px 10px;border-radius:6px;max-width:460px;pointer-events:none;';
    text = document.createElement('pre');
    text.style.cssText = 'margin:0;white-space:pre;';
    overlay.appendChild(text);
    const button = document.createElement('button');
    button.textContent = 'copy report';
    button.style.cssText = 'margin-top:6px;pointer-events:auto;font:11px ui-monospace,monospace;cursor:pointer;';
    button.addEventListener('click', () => navigator.clipboard?.writeText(buildReport(true)));
    overlay.appendChild(button);
    document.body.appendChild(overlay);
  }

  const api = {
    begin: NOOP, mark: NOOP, end: NOOP, gpuBegin: NOOP, gpuEnd: NOOP,
    isEnabled: () => enabled,
    report: () => buildReport(true),
    // Console: __perf.heavy()  lists the scene's heaviest top-level groups by triangle count.
    // Then e.g. __heavy[0].ref.visible = false  to see what it is and what it costs.
    heavy() {
      if (!scene) return console.warn('perf: no scene given');
      const groups = [];
      for (const top of scene.children) {
        let meshes = 0, tris = 0, instanced = 0;
        const sample = [];
        top.traverseVisible((o) => {
          if (!o.isMesh || !o.geometry) return;
          const g = o.geometry;
          const t = (g.index ? g.index.count : g.attributes.position.count) / 3;
          tris += t * (o.isInstancedMesh ? o.count : 1);
          if (o.isInstancedMesh) instanced++;
          if (sample.length < 3 && o.name) sample.push(o.name);
          meshes++;
        });
        if (top.visible && tris) {
          groups.push({ name: top.name || sample.join(',') || '(unnamed)', type: top.type, meshes, instancedMeshes: instanced, tris: Math.round(tris), ref: top });
        }
      }
      groups.sort((a, b) => b.tris - a.tris);
      window.__heavy = groups;
      console.table(groups.slice(0, 15).map(({ ref, ...r }, i) => ({ i, ...r })));
      return groups.length;
    },
    toggle() { enabled ? disable() : enable(); },
  };
  let enabled = false;

  function enable() {
    enabled = true;
    gl = renderer.getContext();
    timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    renderer.info.autoReset = false;
    // Measure the sun shadow pass on its own (it is a second scene render, only on refresh frames).
    if (!origShadowRender && renderer.shadowMap && typeof renderer.shadowMap.render === 'function') {
      origShadowRender = renderer.shadowMap.render;
      renderer.shadowMap.render = function (...args) {
        const r = renderer.info.render, c0 = r.calls, t0 = r.triangles, ms0 = performance.now();
        const out = origShadowRender.apply(this, args);
        if (r.calls !== c0) { shadowDraws = r.calls - c0; shadowTris = r.triangles - t0; shadowMs = performance.now() - ms0; shadowSeen = true; }
        return out;
      };
    }
    if (!overlay) buildOverlay();
    overlay.style.display = '';
    Object.assign(api, { begin, mark, end, gpuBegin, gpuEnd });
  }

  function disable() {
    enabled = false;
    renderer.info.autoReset = true;
    if (origShadowRender) { renderer.shadowMap.render = origShadowRender; origShadowRender = null; }
    if (overlay) overlay.style.display = 'none';
    Object.assign(api, { begin: NOOP, mark: NOOP, end: NOOP, gpuBegin: NOOP, gpuEnd: NOOP });
  }

  addEventListener('keydown', (e) => {
    if (e.code === 'F3') { e.preventDefault(); api.toggle(); }
  });
  if (new URLSearchParams(location.search).has('perf')) enable();

  window.__perf = api; // console: __perf.report()
  return api;
}
