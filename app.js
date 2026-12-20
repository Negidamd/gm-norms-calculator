// Gray Matter Norms Calculator. Everything runs in the browser.
// W = (log volume - expected log volume) / expected SD; expected mean and SD from the model tables (norms/norms.json) by sex,
// linearly interpolated in age, with the mean shifted by b_tiv * (log TIV - reference log TIV).
"use strict";
let NORMS = null, BRAIN = null, VIEW = null, WD = null;
let ENTRIES = [], SELECTED = -1, SEX = "F", CUR = null;
const $ = (id) => document.getElementById(id);
const EXTREME = -2.58, RANGE = 1.96;

async function init() {
  [NORMS, BRAIN, WD] = await Promise.all(["norms/norms.json", "norms/brain.json", "norms/w_dist.json"].map(u => fetch(u + "?v=9").then(r => r.json())));
  $("roilist").innerHTML = NORMS.rois.map(r => `<option value="${r}">`).join("");
  try {
    VIEW = new BrainViewer($("brain"), BRAIN, (r) => selectRegion(r, true), (r) => { $("hover").textContent = r >= 0 ? NORMS.rois[r] + wText(r) : ""; });
  } catch (e) { $("brain").replaceWith(Object.assign(document.createElement("div"), { className: "msg", textContent: "The 3D brain needs WebGL2: " + e.message })); }
  document.querySelectorAll("[data-mode]").forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));
  document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => VIEW && VIEW.view(b.dataset.view)));
  document.querySelectorAll("#sex button").forEach(b => b.addEventListener("click", () => {
    SEX = b.dataset.v; document.querySelectorAll("#sex button").forEach(x => x.classList.toggle("on", x === b)); update(true); }));
  $("roi").addEventListener("change", () => { const k = NORMS.rois.indexOf($("roi").value.trim()); if (k >= 0) selectRegion(k, false); else update(true); });
  for (const [box, sl, rescale] of [["age", "ageR", true], ["tiv", "tivR", true], ["vol", "volR", false]]) {
    $(box).addEventListener("input", () => { const v = parseFloat($(box).value); if (v >= +$(sl).min && v <= +$(sl).max) $(sl).value = v; update(rescale); });
    $(sl).addEventListener("input", () => { $(box).value = box === "vol" ? (+$(sl).value).toFixed(3) : $(sl).value; update(rescale); });
    $(box).addEventListener("keydown", e => { if (e.key === "Enter") addEntry(); });
  }
  $("add").addEventListener("click", addEntry);
  $("clear").addEventListener("click", () => { ENTRIES = []; renderEntries(); paint(); });
  renderEntries();
  const k0 = NORMS.rois.indexOf($("roi").value.trim()); if (k0 >= 0) { SELECTED = k0; selectRegion(k0, false); } else update(true);
}

const isDeep = (k) => /Accumbens|Amygdala|Brain Stem|Caudate|Cerebell|Hippocampus|Pallidum|Putamen|Thalamus|Ventral DC|Vermal|Basal Forebrain/.test(NORMS.rois[k]);
function setMode(m) { document.querySelectorAll("[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === m)); if (VIEW) VIEW.setMode(m); }
function selectRegion(k, fromBrain) {
  const changed = k !== SELECTED;
  SELECTED = k; $("roi").value = NORMS.rois[k];
  if (changed) {                                              // a new region starts at its expected volume, so W starts at 0
    const age = parseFloat($("age").value), tiv = parseFloat($("tiv").value);
    if (age >= NORMS.ages[0] && age <= NORMS.ages[NORMS.ages.length - 1] && tiv >= 800 && tiv <= 2500) $("vol").value = f3(Math.exp(expected(k, age, SEX, tiv).mu));
  }
  if (!fromBrain && VIEW) { const deep = isDeep(k); setMode(deep ? "deep" : "cortex");
    VIEW.view(deep ? (/^Right/.test(NORMS.rois[k]) ? "right" : "left") : (VIEW.bestView(k) || (/^Right/.test(NORMS.rois[k]) ? "right" : "left"))); }
  update(true);
}
function latestW() {                                        // region -> W of the latest saved entry for it
  const m = new Map();
  for (const e of ENTRIES) m.set(e.k, e.W);
  return m;
}
function wText(k) { const w = latestW().get(k); return w === undefined ? "" : `  ·  W ${w.toFixed(2)}`; }
function paint() {
  if (!VIEW) return;
  const m = latestW();
  VIEW.focus = SELECTED;
  VIEW.setColours((k) => k === SELECTED ? [0.95, 0.72, 0.02] : (m.has(k) ? rgb01(m.get(k)) : null));
}

function interp(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  const step = xs[1] - xs[0], i = Math.floor((x - xs[0]) / step), t = (x - xs[i]) / step;
  return ys[i] + t * (ys[i + 1] - ys[i]);
}
function expected(k, age, sex, tiv) {
  const z = NORMS.regions[NORMS.rois[k]];
  const mu = interp(age, NORMS.ages, z["mean_" + sex]) + z.b_tiv * (Math.log(tiv) - NORMS.tiv_ref_log), sd = interp(age, NORMS.ages, z["sd_" + sex]);
  return { mu, sd };
}
const fW = (w) => (w <= -0.005 ? "−" : "") + Math.abs(w).toFixed(2);   // signed W, no "−0.00"
const f3 = (x) => x.toFixed(3), fint = (x) => Math.round(x).toLocaleString("en-US");
// Share of the reference controls with a W-score at or below w, in this region (empirical, clipped to 0.5%-99.5%).
function ecdf(k, w) { const g = WD.grid, c = WD.cdf[NORMS.rois[k]]; return interp(Math.max(g[0], Math.min(g[g.length - 1], w)), g, c); }
const pctText = (p) => p <= 0.005 ? "< 0.5" : p >= 0.995 ? "> 99.5" : (100 * p).toFixed(1);

// Live result for the current inputs. rescale: reset the volume slider to this person's expected range.
function update(rescale) {
  const k = NORMS.rois.indexOf($("roi").value.trim()), age = parseFloat($("age").value), tiv = parseFloat($("tiv").value);
  const vol = parseFloat($("vol").value), A = NORMS.ages, bad = [];
  if (k < 0) bad.push("choose a region from the list or the brain");
  if (!(age >= A[0] && age <= A[A.length - 1])) bad.push(`an age between ${A[0]} and ${A[A.length - 1]} years`);
  if (!(tiv >= 800 && tiv <= 2500)) bad.push("a TIV between 800 and 2,500 mL");
  if (!(vol > 0)) bad.push("a positive regional volume in mL");
  if (k >= 0 && k !== SELECTED) { SELECTED = k; }
  paint();
  if (bad.length) { CUR = null; $("calcmsg").textContent = `Please enter ${bad.join("; ")}.`; blank(); return; }
  const { mu, sd } = expected(k, age, SEX, tiv), W = (Math.log(vol) - mu) / sd, q = WD.q[NORMS.rois[k]];   // q: control W at 1, 2.5, 97.5, 99%
  CUR = { k, age, sex: SEX, tiv, vol, W, exp: Math.exp(mu), lo: Math.exp(mu + q[1] * sd), hi: Math.exp(mu + q[2] * sd), p: ecdf(k, W) };
  if (rescale) {
    const lo = Math.exp(mu - 4 * sd), hi = Math.exp(mu + 4 * sd), s = $("volR");
    s.min = lo.toFixed(3); s.max = hi.toFixed(3); s.step = ((hi - lo) / 400).toFixed(4); s.value = Math.min(Math.max(vol, lo), hi);
    $("volhint").textContent = `For this region, age, sex and head size, 98% of controls lie between ${f3(Math.exp(mu + q[0] * sd))} and ${f3(Math.exp(mu + q[3] * sd))} mL (1st to 99th centile).`;
  }
  const wide = (CUR.hi - CUR.lo) / 2 / CUR.exp > 0.4;
  $("calcmsg").textContent = wide ? `The normal range of this structure is very wide (${f3(CUR.lo)}–${f3(CUR.hi)} mL): CAT12 classifies much of it as white matter, so its gray-matter volume, and the W-score, are less informative than for cortical regions.` : "";
  if (Math.abs(W) > 5) $("calcmsg").textContent = "|W| is above 5: check that the volume is in mL, is a CAT12 neuromorphometrics gray-matter volume, and belongs to this region.";
  render(CUR);
}
function blank() {
  $("rname").textContent = ""; $("wval").textContent = "—"; $("badge").textContent = "—"; $("badge").className = "badge";
  $("subline").textContent = ""; ["pred", "pct", "dev"].forEach(id => $(id).textContent = "—"); $("range").textContent = ""; $("interp").textContent = "";
  drawBell(null, SELECTED >= 0 ? SELECTED : undefined);
}
function render(c) {
  const W = c.W, cls = W < -RANGE ? "low" : W > RANGE ? "high" : "norm";
  $("rname").textContent = NORMS.rois[c.k];
  $("wval").textContent = fW(W);
  $("badge").className = "badge " + cls;
  $("badge").textContent = W < EXTREME ? "extreme deviation" : W < -RANGE ? "below expected range" : W > RANGE ? "above expected range" : "within expected range";
  $("subline").textContent = W < EXTREME ? "Beyond the extreme-deviation threshold used in the study (W < −2.58)."
    : W < -RANGE ? "Below the expected 95% range (W < −1.96)." : W > RANGE ? "Above the expected 95% range (W > 1.96)."
    : "Inside the expected 95% range (W from −1.96 to 1.96).";
  $("pred").textContent = f3(c.exp) + " mL";
  $("range").textContent = `95% range ${f3(c.lo)}–${f3(c.hi)} mL`;
  $("pct").textContent = pctText(c.p);
  const d = 100 * (c.vol / c.exp - 1);
  $("dev").textContent = (d < 0 ? "−" : "+") + Math.abs(d).toFixed(1) + "%";
  const who = `${+c.age.toFixed(1)}-year-old ${c.sex === "F" ? "woman" : "man"} with a TIV of ${fint(c.tiv)} mL`;
  $("interp").innerHTML = `For a ${who}, the expected ${NORMS.rois[c.k]} gray-matter volume is <b>${f3(c.exp)} mL</b> (95% range ${f3(c.lo)}–${f3(c.hi)} mL).
    The entered ${f3(c.vol)} mL is ${Math.abs(d).toFixed(1)}% ${d < 0 ? "smaller" : "larger"} than expected; ${pctText(c.p)}% of the reference
    controls have a lower W-score in this region.` + (W < EXTREME ? ` In this region, ${WD.below[NORMS.rois[c.k]][0].toFixed(1)}% of reference controls fall below W = −2.58.` : "");
  drawBell(W, c.k);
}
function drawBell(W, k) {
  const x0 = 40, x1 = 580, base = 150, top = 26, X = (z) => x0 + (z + 4) / 8 * (x1 - x0), g = WD.grid;
  const pdf = k === undefined ? g.map(z => Math.exp(-z * z / 2) / 2.5066) : WD.pdf[NORMS.rois[k]], pmax = Math.max(...pdf);
  const Y = (z) => base - (base - top) * interp(z, g, pdf) / pmax;
  const pts = (a, b) => { const p = []; for (let z = a; z <= b + 1e-9; z += 0.05) p.push(`${X(z).toFixed(1)},${Y(z).toFixed(1)}`); return p; };
  const area = (a, b) => `M${X(a).toFixed(1)},${base} L${pts(a, b).join(" L")} L${X(b).toFixed(1)},${base} Z`;
  let s = `<defs><linearGradient id="bf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2171b5" stop-opacity=".30"/><stop offset="1" stop-color="#2171b5" stop-opacity=".04"/></linearGradient></defs>`;
  s += `<path d="${area(-4, 4)}" fill="url(#bf)"/>`;
  s += `<path d="${area(-4, -RANGE)}" fill="#b2182b" fill-opacity=".22"/><path d="${area(RANGE, 4)}" fill="#2166ac" fill-opacity=".18"/>`;
  s += `<polyline points="${pts(-4, 4).join(" ")}" fill="none" stroke="#2171b5" stroke-width="2"/>`;
  s += `<line x1="${x0}" x2="${x1}" y1="${base}" y2="${base}" stroke="#9aa3b2"/>`;
  for (let t = -4; t <= 4; t++) s += `<line x1="${X(t)}" x2="${X(t)}" y1="${base}" y2="${base + 5}" stroke="#9aa3b2"/><text x="${X(t)}" y="${base + 18}" font-size="11" fill="#5b667a" text-anchor="middle">${t < 0 ? "−" + -t : t}</text>`;
  s += `<line x1="${X(EXTREME)}" x2="${X(EXTREME)}" y1="${top - 8}" y2="${base}" stroke="#b2182b" stroke-dasharray="4 3"/>`;
  s += `<text x="${X(EXTREME) - 4}" y="${top - 12}" font-size="11" font-weight="600" fill="#b2182b" text-anchor="end">extreme &lt; −2.58</text>`;
  s += `<text x="${(x0 + x1) / 2}" y="${base + 36}" font-size="11.5" fill="#5b667a" text-anchor="middle">W-score</text>`;
  if (W !== null && isFinite(W)) {
    const z = Math.max(-4, Math.min(4, W)), col = W < -RANGE ? "#b2182b" : W > RANGE ? "#2166ac" : "#1a1f2b";
    s += `<line x1="${X(z)}" x2="${X(z)}" y1="${Y(z)}" y2="${base}" stroke="${col}" stroke-width="2"/><circle cx="${X(z)}" cy="${Y(z)}" r="6" fill="${col}" stroke="#fff" stroke-width="2"/>`;
    const lx = Math.max(x0 + 30, Math.min(x1 - 30, X(z)));
    s += `<text x="${lx}" y="${Y(z) - 12}" font-size="13" font-weight="700" fill="${col}" text-anchor="middle">W = ${fW(W)}${Math.abs(W) > 4 ? (W < 0 ? " ◀" : " ▶") : ""}</text>`;
  }
  $("bell").innerHTML = s;
}

function addEntry() {
  update(false);
  if (!CUR) return;
  ENTRIES.push(Object.assign({}, CUR));
  renderEntries(); paint();
}
function renderEntries() {
  const tb = $("entries").querySelector("tbody");
  if (!ENTRIES.length) { tb.innerHTML = `<tr><td colspan="9" style="text-align:left;color:#5b667a">No saved entries yet. Press “Save entry” to keep the current result.</td></tr>`; return; }
  tb.innerHTML = ENTRIES.map((e, i) => `<tr><td>${NORMS.rois[e.k]}</td><td>${+e.age.toFixed(1)}</td><td>${e.sex}</td>
    <td>${fint(e.tiv)}</td><td>${f3(e.vol)}</td><td>${f3(e.exp)} (${f3(e.lo)}–${f3(e.hi)})</td>
    <td style="background:${colour(e.W)}">${fW(e.W)}</td><td>${pctText(e.p)}</td><td><button data-del="${i}">remove</button></td></tr>`).join("");
  document.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", () => { ENTRIES.splice(+b.dataset.del, 1); renderEntries(); paint(); }));
}

// ---------------- colors
function colour(w) { const c = rgb01(w); return `rgb(${c.map(v => Math.round(v * 255)).join(",")})`; }
function rgb01(w) {                                           // RdBu: red = smaller volume, blue = larger
  const t = Math.max(-1, Math.min(1, w / 3)), red = [0.698, 0.094, 0.169], blue = [0.129, 0.4, 0.675], white = [0.97, 0.97, 0.97];
  const c = t < 0 ? red : blue, a = Math.abs(t); return white.map((v, i) => v + a * (c[i] - v));
}
init();
