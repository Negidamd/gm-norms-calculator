// Gray Matter Norms Calculator: scores CAT12 neuromorphometrics gray matter volumes against the normative model.
// Everything runs in the browser. W = (log volume - expected log volume) / expected SD, where the expected mean and SD come from
// the model tables (norms/norms.json) by sex, interpolated linearly in age, with the mean shifted by b_tiv * (log TIV - reference).
"use strict";
let NORMS = null, GROUPS = null, DATA = null, RESULTS = null;
const $ = (id) => document.getElementById(id);

async function init() {
  [NORMS, GROUPS] = await Promise.all([fetch("norms/norms.json").then(r => r.json()), fetch("norms/group_maps.json").then(r => r.json())]);
  $("file").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) f.text().then(t => load(t, f.name)); });
  $("example").addEventListener("click", () => fetch("example/synthetic_example.csv").then(r => r.text()).then(t => load(t, "synthetic example")));
  $("person").addEventListener("change", () => show(+$("person").value));
  $("download").addEventListener("click", download);
}

function parseCSV(text) {                                    // RFC 4180: quoted fields, commas and newlines inside quotes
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

function interp(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  const step = xs[1] - xs[0], i = Math.floor((x - xs[0]) / step), t = (x - xs[i]) / step;
  return ys[i] + t * (ys[i + 1] - ys[i]);
}
const normcdf = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };

function load(text, name) {
  const msg = $("loadmsg"); msg.innerHTML = "";
  const rows = parseCSV(text.replace(/^\uFEFF/, ""));
  if (rows.length < 2) { msg.innerHTML = `<span class="bad">No data rows in ${name}.</span>`; return; }
  const head = rows[0].map(h => h.trim()), col = Object.fromEntries(head.map((h, i) => [h, i]));
  const need = ["id", "age", "sex", "TIV_ml"].filter(c => !(c in col));
  const missing = NORMS.rois.filter(r => !(r in col));
  if (need.length) { msg.innerHTML = `<span class="bad">Missing column(s): ${need.join(", ")}.</span>`; return; }
  if (missing.length) { msg.innerHTML = `<span class="bad">${missing.length} of 122 regions are missing, e.g. ${missing.slice(0, 3).join("; ")}. Use the template's column names.</span>`; return; }
  const ages = NORMS.ages, amin = ages[0], amax = ages[ages.length - 1], skipped = [];
  DATA = [];
  for (const r of rows.slice(1)) {
    const id = r[col.id], age = parseFloat(r[col.age]), sex = (r[col.sex] || "").trim().toUpperCase().slice(0, 1), tiv = parseFloat(r[col.TIV_ml]);
    const role = "role" in col ? (r[col.role] || "").trim().toLowerCase() : "";
    const vol = NORMS.rois.map(x => parseFloat(r[col[x]]));
    let why = "";
    if (!(age >= amin && age <= amax)) why = `age ${r[col.age]} outside ${amin}-${amax}`;
    else if (sex !== "F" && sex !== "M") why = `sex "${r[col.sex]}"`;
    else if (!(tiv > 500 && tiv < 3000)) why = `TIV ${r[col.TIV_ml]} ml`;
    else if (vol.some(v => !(v > 0))) why = "a missing or non-positive regional volume";
    if (why) { skipped.push(`${id}: ${why}`); continue; }
    DATA.push({ id, age, sex, tiv, role, vol });
  }
  msg.innerHTML = `<span class="ok">${DATA.length} scan(s) loaded from ${name}.</span>` +
    (skipped.length ? ` <span class="bad">${skipped.length} not scored (${skipped.slice(0, 3).join("; ")}${skipped.length > 3 ? "; …" : ""}).</span>` : "");
  if (!DATA.length) return;
  score();
}

function score() {
  const R = NORMS.rois, A = NORMS.ages, ref = NORMS.tiv_ref_log;
  for (const p of DATA) {
    const lt = Math.log(p.tiv);
    p.exp = []; p.W = [];
    R.forEach((roi, k) => {
      const z = NORMS.regions[roi];
      const mu = interp(p.age, A, z["mean_" + p.sex]) + z.b_tiv * (lt - ref), sd = interp(p.age, A, z["sd_" + p.sex]);
      p.exp.push(Math.exp(mu)); p.W.push((Math.log(p.vol[k]) - mu) / sd);
    });
  }
  const ctl = DATA.filter(p => p.role === "control"), sm = $("sitemsg"); $("sitecard").hidden = false;
  if (ctl.length >= 20) {
    const m = R.map((_, k) => ctl.reduce((s, p) => s + p.W[k], 0) / ctl.length);
    const s = R.map((_, k) => Math.sqrt(ctl.reduce((a, p) => a + (p.W[k] - m[k]) ** 2, 0) / (ctl.length - 1)));
    for (const p of DATA) p.Wadj = p.W.map((w, k) => (w - m[k]) / s[k]);
    const medOff = [...m].sort((a, b) => a - b)[Math.floor(m.length / 2)];
    sm.innerHTML = `<span class="ok">Site adaptation applied from ${ctl.length} controls.</span> <span class="note">Each region's W was
      re-centered on your controls' mean and scaled by their SD (median offset before adaptation ${medOff.toFixed(2)}). Your controls
      are scored by a model that includes themselves, so their adapted W-scores are slightly narrower than those of new scans.</span>`;
  } else {
    for (const p of DATA) p.Wadj = p.W.slice();
    sm.innerHTML = `<span class="bad">${ctl.length ? "Only " + ctl.length + " controls" : "No controls"} (role = control) in the file; at least 20 are needed for site adaptation.</span>
      <span class="note">W-scores below include any offset between your scanner and the reference cohorts.</span>`;
  }
  RESULTS = DATA;
  const sel = $("person"); sel.innerHTML = DATA.map((p, i) => `<option value="${i}">${p.id}${p.role ? " (" + p.role + ")" : ""}</option>`).join("");
  const firstPatient = DATA.findIndex(p => p.role !== "control"); sel.value = String(Math.max(0, firstPatient));
  $("resultcard").hidden = false; show(+sel.value);
}

function colour(w) {                                          // RdBu-like: red = smaller volume
  const t = Math.max(-1, Math.min(1, w / 3));
  const red = [178, 24, 43], blue = [33, 102, 172], white = [247, 247, 247];
  const c = t < 0 ? red : blue, a = Math.abs(t);
  return `rgb(${white.map((v, i) => Math.round(v + a * (c[i] - v))).join(",")})`;
}

function show(i) {
  const p = DATA[i], R = NORMS.rois, W = p.Wadj;
  const n258 = W.filter(w => w < -2.58).length, n196 = W.filter(w => w < -1.96).length, lowest = W.indexOf(Math.min(...W));
  $("summary").innerHTML = `
    <div class="stat"><b>${p.age.toFixed(1)} y, ${p.sex}</b><span>age, sex</span></div>
    <div class="stat"><b>${n258}</b><span>regions with W &lt; −2.58 (0.5% of controls each)</span></div>
    <div class="stat"><b>${n196}</b><span>regions with W &lt; −1.96 (2.5% of controls each)</span></div>
    <div class="stat"><b>${W[lowest].toFixed(2)}</b><span>lowest: ${R[lowest]}</span></div>`;
  const order = R.map((_, k) => k).sort((a, b) => W[a] - W[b]).slice(0, 25);
  $("bars").innerHTML = order.map(k => {
    const w = W[k], half = Math.min(Math.abs(w), 4) / 4 * 50;
    const style = w < 0 ? `right:50%;width:${half}%` : `left:50%;width:${half}%`;
    return `<div class="bar"><div class="name" title="${R[k]}">${R[k]}</div><div class="track"><div class="zero"></div>
      <div class="fill" style="${style};background:${colour(w)}"></div></div><div class="val">${w.toFixed(2)}</div></div>`;
  }).join("") + `<div class="small">Axis ±4; the 25 lowest regions are shown.</div>`;
  const sims = GROUPS.groups.filter(g => g.use_for_similarity).map(g => ({ g, r: pearson(W, g.d) })).sort((a, b) => b.r - a.r);
  $("sim").innerHTML = sims.map(({ g, r }) => {
    const w = Math.max(0, r) * 100;
    return `<div class="bar"><div class="name" title="${g.label} (n = ${g.n})">${g.label}</div><div class="track">
      <div class="fill" style="left:0;width:${w}%;background:#8c959f"></div></div><div class="val">${r.toFixed(2)}</div></div>`;
  }).join("");
  $("table").querySelector("tbody").innerHTML = R.map((roi, k) => `<tr><td>${roi}</td><td>${p.vol[k].toFixed(3)}</td>
    <td>${p.exp[k].toFixed(3)}</td><td style="background:${colour(W[k])}">${W[k].toFixed(2)}</td><td>${(100 * normcdf(W[k])).toFixed(1)}</td></tr>`).join("");
}

function pearson(x, y) {
  const n = x.length, mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxy / Math.sqrt(sxx * syy);
}

function download() {
  const R = NORMS.rois, head = ["id", "role", "age", "sex", "site_adapted", ...R].map(h => `"${h}"`).join(",");
  const adapted = DATA.some(p => p.role === "control") && DATA.filter(p => p.role === "control").length >= 20;
  const lines = DATA.map(p => [`"${p.id}"`, p.role, p.age, p.sex, adapted, ...p.Wadj.map(w => w.toFixed(4))].join(","));
  const blob = new Blob([head + "\n" + lines.join("\n") + "\n"], { type: "text/csv" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "W_scores.csv"; a.click();
}

init();
