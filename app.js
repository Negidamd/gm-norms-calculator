// Gray Matter Norms Calculator. Everything runs in the browser.
// W = (log volume - expected log volume) / expected SD; expected mean and SD from the model tables (norms/norms.json) by sex,
// linearly interpolated in age, with the mean shifted by b_tiv * (log TIV - reference log TIV).
"use strict";
let NORMS = null, GROUPS = null, BRAIN = null, VIEW = null, DATA = null;
let ENTRIES = [], SELECTED = -1, SHOWN = null;                 // SHOWN: W vector of a scan shown on the brain (file mode)
const $ = (id) => document.getElementById(id);

async function init() {
  [NORMS, GROUPS, BRAIN] = await Promise.all(["norms/norms.json", "norms/group_maps.json", "norms/brain.json"].map(u => fetch(u + "?v=2").then(r => r.json())));
  $("roilist").innerHTML = NORMS.rois.map(r => `<option value="${r}">`).join("");
  try {
    VIEW = new BrainViewer($("brain"), BRAIN, (r) => selectRegion(r, true), (r) => { $("hover").textContent = r >= 0 ? NORMS.rois[r] + wText(r) : ""; });
  } catch (e) { $("brain").replaceWith(Object.assign(document.createElement("div"), { className: "msg", textContent: "The 3D brain needs WebGL2: " + e.message })); }
  document.querySelectorAll("[data-mode]").forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));
  document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => VIEW && VIEW.view(b.dataset.view)));
  $("roi").addEventListener("change", () => { const k = NORMS.rois.indexOf($("roi").value.trim()); if (k >= 0) selectRegion(k, false); });
  $("add").addEventListener("click", addEntry);
  ["age", "tiv", "vol"].forEach(id => $(id).addEventListener("keydown", e => { if (e.key === "Enter") addEntry(); }));
  $("clear").addEventListener("click", () => { ENTRIES = []; SHOWN = null; $("latest").innerHTML = ""; renderEntries(); paint(); });
  $("file").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) f.text().then(t => load(t, f.name)); });
  $("example").addEventListener("click", () => fetch("example/synthetic_example.csv").then(r => r.text()).then(t => load(t, "synthetic example")));
  $("person").addEventListener("change", () => show(+$("person").value));
  $("download").addEventListener("click", download);
  $("showbrain").addEventListener("click", () => { SHOWN = DATA[+$("person").value].Wadj; paint(); $("brain").scrollIntoView({ behavior: "smooth", block: "center" }); });
  paint();
}

const isDeep = (k) => /Accumbens|Amygdala|Brain Stem|Caudate|Cerebell|Hippocampus|Pallidum|Putamen|Thalamus|Ventral DC|Vermal|Basal Forebrain/.test(NORMS.rois[k]);
function setMode(m) { document.querySelectorAll("[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === m)); if (VIEW) VIEW.setMode(m); }
function selectRegion(k, fromBrain) {
  SELECTED = k; $("roi").value = NORMS.rois[k];
  if (!fromBrain && VIEW) { setMode(isDeep(k) ? "deep" : "cortex"); VIEW.view(/^Right/.test(NORMS.rois[k]) ? "right" : "left"); }
  paint();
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
  VIEW.setColours((k) => m.has(k) ? rgb01(m.get(k)) : (k === SELECTED ? [0.95, 0.72, 0.02] : null));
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

function addEntry() {
  const msg = $("calcmsg"); msg.innerHTML = "";
  const k = NORMS.rois.indexOf($("roi").value.trim()), age = parseFloat($("age").value), sex = $("sex").value;
  const tiv = parseFloat($("tiv").value), vol = parseFloat($("vol").value), A = NORMS.ages;
  const bad = [];
  if (k < 0) bad.push("choose a region from the list or the brain");
  if (!(age >= A[0] && age <= A[A.length - 1])) bad.push(`age between ${A[0]} and ${A[A.length - 1]}`);
  if (!(tiv > 800 && tiv < 2500)) bad.push("TIV in ml (800–2,500)");
  if (!(vol > 0)) bad.push("a positive regional volume in ml");
  if (bad.length) { msg.innerHTML = `<span class="bad">Please enter ${bad.join("; ")}.</span>`; return; }
  const { mu, sd } = expected(k, age, sex, tiv), W = (Math.log(vol) - mu) / sd;
  const e = { k, age, sex, tiv, vol, W, exp: Math.exp(mu), lo: Math.exp(mu - 1.96 * sd), hi: Math.exp(mu + 1.96 * sd), pct: 100 * normcdf(W) };
  if (Math.abs(W) > 5) msg.innerHTML = `<span class="bad">|W| > 5: check that the volume is in ml, from CAT12 neuromorphometrics gray matter, and for this region.</span>`;
  ENTRIES.push(e); SELECTED = k; SHOWN = null;
  const word = W < -2.58 ? "well below the expected range" : W < -1.96 ? "below the expected range" : W > 1.96 ? "above the expected range" : "within the expected range";
  $("latest").innerHTML = `<div class="result"><div class="lab">${NORMS.rois[k]}</div><div class="big" style="color:${W < 0 ? "#b2182b" : "#2166ac"}">W = ${W.toFixed(2)}</div>
    <div>${e.pct.toFixed(1)}th percentile of controls of the same age, sex and head size; ${word}.</div>
    <div class="lab">Expected ${e.exp.toFixed(3)} ml (95% range ${e.lo.toFixed(3)} to ${e.hi.toFixed(3)} ml); entered ${vol.toFixed(3)} ml.</div></div>`;
  renderEntries(); paint();
}
function renderEntries() {
  $("entries").querySelector("tbody").innerHTML = ENTRIES.map((e, i) => `<tr><td>${NORMS.rois[e.k]}</td><td>${e.age}</td><td>${e.sex}</td>
    <td>${e.tiv}</td><td>${e.vol}</td><td>${e.exp.toFixed(3)} (${e.lo.toFixed(3)}–${e.hi.toFixed(3)})</td>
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
