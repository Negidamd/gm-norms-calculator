// Gray Matter Norms Calculator. Everything runs in the browser.
// W = (log volume - expected log volume) / expected SD; expected mean and SD from the model tables (norms/norms.json) by sex,
// linearly interpolated in age, with the mean shifted by b_tiv * (log TIV - reference log TIV).
"use strict";
let NORMS = null, GROUPS = null, BRAIN = null, VIEW = null, DATA = null;
let ENTRIES = [], SELECTED = -1, SHOWN = null, SEX = "F", CUR = null;   // SHOWN: W vector of a scan shown on the brain (file mode)
const $ = (id) => document.getElementById(id);
const EXTREME = -2.58, RANGE = 1.96;

async function init() {
  [NORMS, GROUPS, BRAIN] = await Promise.all(["norms/norms.json", "norms/group_maps.json", "norms/brain.json"].map(u => fetch(u + "?v=4").then(r => r.json())));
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
  $("clear").addEventListener("click", () => { ENTRIES = []; SHOWN = null; renderEntries(); paint(); });
  $("file").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) f.text().then(t => load(t, f.name)); });
  $("example").addEventListener("click", () => fetch("example/synthetic_example.csv").then(r => r.text()).then(t => load(t, "synthetic example")));
  $("person").addEventListener("change", () => show(+$("person").value));
  $("download").addEventListener("click", download);
  $("showbrain").addEventListener("click", () => { SHOWN = DATA[+$("person").value].Wadj; paint(); $("brain").scrollIntoView({ behavior: "smooth", block: "center" }); });
  renderEntries();
  const k0 = NORMS.rois.indexOf($("roi").value.trim()); if (k0 >= 0) selectRegion(k0, false); else update(true);
}

const isDeep = (k) => /Accumbens|Amygdala|Brain Stem|Caudate|Cerebell|Hippocampus|Pallidum|Putamen|Thalamus|Ventral DC|Vermal|Basal Forebrain/.test(NORMS.rois[k]);
function setMode(m) { document.querySelectorAll("[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === m)); if (VIEW) VIEW.setMode(m); }
function selectRegion(k, fromBrain) {
  SELECTED = k; $("roi").value = NORMS.rois[k];
  if (!fromBrain && VIEW) { const deep = isDeep(k); setMode(deep ? "deep" : "cortex");
    VIEW.view(deep ? (/^Right/.test(NORMS.rois[k]) ? "right" : "left") : (VIEW.bestView(k) || (/^Right/.test(NORMS.rois[k]) ? "right" : "left"))); }
  update(true);
}
function latestW() {                                        // region -> W of the latest entry for it (or of the scan shown)
  const m = new Map();
  if (SHOWN) SHOWN.forEach((w, k) => m.set(k, w));
  for (const e of ENTRIES) m.set(e.k, e.W);
  return m;
}
function wText(k) { const w = latestW().get(k); return w === undefined ? "" : `  ·  W ${w.toFixed(2)}`; }
function paint() {
  if (!VIEW) return;
  const m = latestW();
  VIEW.setColours((k) => k === SELECTED ? [0.95, 0.72, 0.02] : (m.has(k) ? rgb01(m.get(k)) : null));
}

function interp(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  const step = xs[1] - xs[0], i = Math.floor((x - xs[0]) / step), t = (x - xs[i]) / step;
  return ys[i] + t * (ys[i + 1] - ys[i]);
}
const normcdf = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
function expected(k, age, sex, tiv) {
  const z = NORMS.regions[NORMS.rois[k]];
  const mu = interp(age, NORMS.ages, z["mean_" + sex]) + z.b_tiv * (Math.log(tiv) - NORMS.tiv_ref_log), sd = interp(age, NORMS.ages, z["sd_" + sex]);
  return { mu, sd };
}
const f3 = (x) => x.toFixed(3), fint = (x) => Math.round(x).toLocaleString("en-US");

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
  const { mu, sd } = expected(k, age, SEX, tiv), W = (Math.log(vol) - mu) / sd;
  CUR = { k, age, sex: SEX, tiv, vol, W, exp: Math.exp(mu), lo: Math.exp(mu - RANGE * sd), hi: Math.exp(mu + RANGE * sd), pct: 100 * normcdf(W) };
  if (rescale) {
    const lo = Math.exp(mu - 4 * sd), hi = Math.exp(mu + 4 * sd), s = $("volR");
    s.min = lo.toFixed(3); s.max = hi.toFixed(3); s.step = ((hi - lo) / 400).toFixed(4); s.value = Math.min(Math.max(vol, lo), hi);
    $("volhint").textContent = `For this region, age, sex and head size, 98% of controls lie between ${f3(Math.exp(mu - 2.326 * sd))} and ${f3(Math.exp(mu + 2.326 * sd))} mL (1st to 99th centile).`;
  }
  $("calcmsg").textContent = Math.abs(W) > 5 ? "|W| is above 5: check that the volume is in mL, is a CAT12 neuromorphometrics gray-matter volume, and belongs to this region." : "";
  render(CUR);
}
function blank() {
  $("rname").textContent = ""; $("wval").textContent = "—"; $("badge").textContent = "—"; $("badge").className = "badge";
  $("subline").textContent = ""; ["pred", "pct", "dev"].forEach(id => $(id).textContent = "—"); $("range").textContent = ""; $("interp").textContent = "";
  drawBell(null);
}
function render(c) {
  const W = c.W, cls = W < -RANGE ? "low" : W > RANGE ? "high" : "norm";
  $("rname").textContent = NORMS.rois[c.k];
  $("wval").textContent = (W < 0 ? "−" : "") + Math.abs(W).toFixed(2);
  $("badge").className = "badge " + cls;
  $("badge").textContent = W < EXTREME ? "extreme deviation" : W < -RANGE ? "below expected range" : W > RANGE ? "above expected range" : "within expected range";
  $("subline").textContent = W < EXTREME ? "Beyond the extreme-deviation threshold used in the study (W < −2.58)."
    : W < -RANGE ? "Below the expected 95% range (W < −1.96)." : W > RANGE ? "Above the expected 95% range (W > 1.96)."
    : "Inside the expected 95% range (W from −1.96 to 1.96).";
  $("pred").textContent = f3(c.exp) + " mL";
  $("range").textContent = `95% range ${f3(c.lo)}–${f3(c.hi)} mL`;
  $("pct").textContent = c.pct < 0.1 ? "< 0.1" : c.pct > 99.9 ? "> 99.9" : c.pct.toFixed(1);
  const d = 100 * (c.vol / c.exp - 1);
  $("dev").textContent = (d < 0 ? "−" : "+") + Math.abs(d).toFixed(1) + "%";
  const who = `${+c.age.toFixed(1)}-year-old ${c.sex === "F" ? "woman" : "man"} with a TIV of ${fint(c.tiv)} mL`;
  $("interp").innerHTML = `For a ${who}, the expected ${NORMS.rois[c.k]} gray-matter volume is <b>${f3(c.exp)} mL</b> (95% range ${f3(c.lo)}–${f3(c.hi)} mL).
    The entered ${f3(c.vol)} mL is ${Math.abs(d).toFixed(1)}% ${d < 0 ? "smaller" : "larger"} than expected; ${c.pct < 0.1 ? "fewer than 0.1%" : c.pct > 99.9 ? "more than 99.9%" : c.pct.toFixed(1) + "%"}
    of matched controls have a smaller volume.` + (W < EXTREME ? " Fewer than 0.5% of controls fall this far below the expected volume." : "");
  drawBell(W);
}
function drawBell(W) {
  const x0 = 40, x1 = 580, base = 150, top = 26, X = (z) => x0 + (z + 4) / 8 * (x1 - x0), Y = (z) => base - (base - top) * Math.exp(-z * z / 2);
  const pts = (a, b) => { const p = []; for (let z = a; z <= b + 1e-9; z += 0.05) p.push(`${X(z).toFixed(1)},${Y(z).toFixed(1)}`); return p; };
  const area = (a, b) => `M${X(a).toFixed(1)},${base} L${pts(a, b).join(" L")} L${X(b).toFixed(1)},${base} Z`;
  let s = `<defs><linearGradient id="bf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2171b5" stop-opacity=".30"/><stop offset="1" stop-color="#2171b5" stop-opacity=".04"/></linearGradient></defs>`;
  s += `<path d="${area(-4, 4)}" fill="url(#bf)"/>`;
  s += `<path d="${area(-4, -RANGE)}" fill="#b2182b" fill-opacity=".22"/><path d="${area(RANGE, 4)}" fill="#2166ac" fill-opacity=".18"/>`;
  s += `<polyline points="${pts(-4, 4).join(" ")}" fill="none" stroke="#2171b5" stroke-width="2"/>`;
  s += `<line x1="${x0}" x2="${x1}" y1="${base}" y2="${base}" stroke="#9aa3b2"/>`;
  for (let t = -4; t <= 4; t++) s += `<line x1="${X(t)}" x2="${X(t)}" y1="${base}" y2="${base + 5}" stroke="#9aa3b2"/><text x="${X(t)}" y="${base + 18}" font-size="11" fill="#5b667a" text-anchor="middle">${t < 0 ? "−" + -t : t}</text>`;
  s += `<line x1="${X(EXTREME)}" x2="${X(EXTREME)}" y1="${top - 8}" y2="${base}" stroke="#b2182b" stroke-dasharray="4 3"/>`;
  s += `<text x="${X(EXTREME) - 4}" y="${top - 12}" font-size="11" font-weight="600" fill="#b2182b" text-anchor="end">extreme ≤ −2.58</text>`;
  s += `<text x="${(x0 + x1) / 2}" y="${base + 36}" font-size="11.5" fill="#5b667a" text-anchor="middle">W-score</text>`;
  if (W !== null && isFinite(W)) {
    const z = Math.max(-4, Math.min(4, W)), col = W < -RANGE ? "#b2182b" : W > RANGE ? "#2166ac" : "#1a1f2b";
    s += `<line x1="${X(z)}" x2="${X(z)}" y1="${Y(z)}" y2="${base}" stroke="${col}" stroke-width="2"/><circle cx="${X(z)}" cy="${Y(z)}" r="6" fill="${col}" stroke="#fff" stroke-width="2"/>`;
    const lx = Math.max(x0 + 30, Math.min(x1 - 30, X(z)));
    s += `<text x="${lx}" y="${Y(z) - 12}" font-size="13" font-weight="700" fill="${col}" text-anchor="middle">W = ${(W < 0 ? "−" : "") + Math.abs(W).toFixed(2)}${Math.abs(W) > 4 ? (W < 0 ? " ◀" : " ▶") : ""}</text>`;
  }
  $("bell").innerHTML = s;
}

function addEntry() {
  update(false);
  if (!CUR) return;
  ENTRIES.push(Object.assign({}, CUR)); SHOWN = null;
  renderEntries(); paint();
}
function renderEntries() {
  const tb = $("entries").querySelector("tbody");
  if (!ENTRIES.length) { tb.innerHTML = `<tr><td colspan="9" style="text-align:left;color:#5b667a">No saved entries yet. Press “Save entry” to keep the current result.</td></tr>`; return; }
  tb.innerHTML = ENTRIES.map((e, i) => `<tr><td>${NORMS.rois[e.k]}</td><td>${+e.age.toFixed(1)}</td><td>${e.sex}</td>
    <td>${fint(e.tiv)}</td><td>${f3(e.vol)}</td><td>${f3(e.exp)} (${f3(e.lo)}–${f3(e.hi)})</td>
    <td style="background:${colour(e.W)}">${e.W.toFixed(2)}</td><td>${e.pct.toFixed(1)}</td><td><button data-del="${i}">remove</button></td></tr>`).join("");
  document.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", () => { ENTRIES.splice(+b.dataset.del, 1); renderEntries(); paint(); }));
}

// ---------------- file mode
function parseCSV(text) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); f = ""; if (row.length > 1 || row[0] !== "") rows.push(row); row = []; }
    else f += c;
  }
  if (f !== "" || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function load(text, name) {
  const msg = $("loadmsg"); msg.innerHTML = "";
  const rows = parseCSV(text.replace(/^\uFEFF/, ""));
  if (rows.length < 2) { msg.innerHTML = `<span class="bad">No data rows in ${name}.</span>`; return; }
  const head = rows[0].map(h => h.trim()), col = Object.fromEntries(head.map((h, i) => [h, i]));
  const need = ["id", "age", "sex", "TIV_ml"].filter(c => !(c in col)), missing = NORMS.rois.filter(r => !(r in col));
  if (need.length) { msg.innerHTML = `<span class="bad">Missing column(s): ${need.join(", ")}.</span>`; return; }
  if (missing.length) { msg.innerHTML = `<span class="bad">${missing.length} of 122 regions are missing, e.g. ${missing.slice(0, 3).join("; ")}. Use the template's column names.</span>`; return; }
  const A = NORMS.ages, skipped = []; DATA = [];
  for (const r of rows.slice(1)) {
    const id = r[col.id], age = parseFloat(r[col.age]), sex = (r[col.sex] || "").trim().toUpperCase().slice(0, 1), tiv = parseFloat(r[col.TIV_ml]);
    const role = "role" in col ? (r[col.role] || "").trim().toLowerCase() : "", vol = NORMS.rois.map(x => parseFloat(r[col[x]]));
    let why = "";
    if (!(age >= A[0] && age <= A[A.length - 1])) why = `age ${r[col.age]} outside ${A[0]}-${A[A.length - 1]}`;
    else if (sex !== "F" && sex !== "M") why = `sex "${r[col.sex]}"`;
    else if (!(tiv > 500 && tiv < 3000)) why = `TIV ${r[col.TIV_ml]} ml`;
    else if (vol.some(v => !(v > 0))) why = "a missing or non-positive regional volume";
    if (why) { skipped.push(`${id}: ${why}`); continue; }
    DATA.push({ id, age, sex, tiv, role, vol });
  }
  msg.innerHTML = `<span class="ok">${DATA.length} scan(s) loaded from ${name}.</span>` +
    (skipped.length ? ` <span class="bad">${skipped.length} not scored (${skipped.slice(0, 3).join("; ")}${skipped.length > 3 ? "; …" : ""}).</span>` : "");
  if (DATA.length) score();
}
function score() {
  const R = NORMS.rois;
  for (const p of DATA) { p.exp = []; p.W = [];
    R.forEach((_, k) => { const { mu, sd } = expected(k, p.age, p.sex, p.tiv); p.exp.push(Math.exp(mu)); p.W.push((Math.log(p.vol[k]) - mu) / sd); }); }
  const ctl = DATA.filter(p => p.role === "control"), sm = $("sitemsg"); $("sitecard").hidden = false;
  if (ctl.length >= 20) {
    const m = R.map((_, k) => ctl.reduce((s, p) => s + p.W[k], 0) / ctl.length);
    const s = R.map((_, k) => Math.sqrt(ctl.reduce((a, p) => a + (p.W[k] - m[k]) ** 2, 0) / (ctl.length - 1)));
    for (const p of DATA) p.Wadj = p.W.map((w, k) => (w - m[k]) / s[k]);
    const medOff = [...m].sort((a, b) => a - b)[Math.floor(m.length / 2)];
    sm.innerHTML = `<span class="ok">Site adaptation applied from ${ctl.length} controls.</span> <span class="note">Each region's W was re-centered on
      your controls' mean and scaled by their SD (median offset before adaptation ${medOff.toFixed(2)}).</span>`;
  } else {
    for (const p of DATA) p.Wadj = p.W.slice();
    sm.innerHTML = `<span class="bad">${ctl.length ? "Only " + ctl.length + " controls" : "No controls"} (role = control) in the file; at least 20 are needed for site adaptation.</span>
      <span class="note">W-scores include any offset between your scanner and the reference cohorts.</span>`;
  }
  const sel = $("person"); sel.innerHTML = DATA.map((p, i) => `<option value="${i}">${p.id}${p.role ? " (" + p.role + ")" : ""}</option>`).join("");
  sel.value = String(Math.max(0, DATA.findIndex(p => p.role !== "control"))); $("resultcard").hidden = false; show(+sel.value);
}
function colour(w) { const c = rgb01(w); return `rgb(${c.map(v => Math.round(v * 255)).join(",")})`; }
function rgb01(w) {                                           // RdBu: red = smaller volume, blue = larger
  const t = Math.max(-1, Math.min(1, w / 3)), red = [0.698, 0.094, 0.169], blue = [0.129, 0.4, 0.675], white = [0.97, 0.97, 0.97];
  const c = t < 0 ? red : blue, a = Math.abs(t); return white.map((v, i) => v + a * (c[i] - v));
}
function show(i) {
  const p = DATA[i], R = NORMS.rois, W = p.Wadj;
  const n258 = W.filter(w => w < -2.58).length, n196 = W.filter(w => w < -1.96).length, lowest = W.indexOf(Math.min(...W));
  $("summary").innerHTML = `<div class="stat"><b>${p.age.toFixed(1)} y, ${p.sex}</b><span>age, sex</span></div>
    <div class="stat"><b>${n258}</b><span>regions with W &lt; −2.58 (0.5% of controls each)</span></div>
    <div class="stat"><b>${n196}</b><span>regions with W &lt; −1.96 (2.5% of controls each)</span></div>
    <div class="stat"><b>${W[lowest].toFixed(2)}</b><span>lowest: ${R[lowest]}</span></div>`;
  const order = R.map((_, k) => k).sort((a, b) => W[a] - W[b]).slice(0, 25);
  $("bars").innerHTML = order.map(k => { const w = W[k], half = Math.min(Math.abs(w), 4) / 4 * 50;
    return `<div class="bar"><div class="name" title="${R[k]}">${R[k]}</div><div class="track"><div class="zero"></div>
      <div class="fill" style="${w < 0 ? `right:50%;width:${half}%` : `left:50%;width:${half}%`};background:${colour(w)}"></div></div><div class="val">${w.toFixed(2)}</div></div>`; }).join("")
    + `<div class="small">Axis ±4; the 25 lowest regions are shown.</div>`;
  const sims = GROUPS.groups.filter(g => g.use_for_similarity).map(g => ({ g, r: pearson(W, g.d) })).sort((a, b) => b.r - a.r);
  $("sim").innerHTML = sims.map(({ g, r }) => `<div class="bar"><div class="name" title="${g.label} (n = ${g.n})">${g.label}</div><div class="track">
      <div class="fill" style="left:0;width:${Math.max(0, r) * 100}%;background:#8c959f"></div></div><div class="val">${r.toFixed(2)}</div></div>`).join("");
  $("table").querySelector("tbody").innerHTML = R.map((roi, k) => `<tr><td>${roi}</td><td>${p.vol[k].toFixed(3)}</td><td>${p.exp[k].toFixed(3)}</td>
    <td style="background:${colour(W[k])}">${W[k].toFixed(2)}</td><td>${(100 * normcdf(W[k])).toFixed(1)}</td></tr>`).join("");
}
function pearson(x, y) { const n = x.length, mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n; let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; } return sxy / Math.sqrt(sxx * syy); }
function download() {
  const R = NORMS.rois, adapted = DATA.filter(p => p.role === "control").length >= 20;
  const head = ["id", "role", "age", "sex", "site_adapted", ...R].map(h => `"${h}"`).join(",");
  const lines = DATA.map(p => [`"${p.id}"`, p.role, p.age, p.sex, adapted, ...p.Wadj.map(w => w.toFixed(4))].join(","));
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([head + "\n" + lines.join("\n") + "\n"], { type: "text/csv" }));
  a.download = "W_scores.csv"; a.click();
}
init();
