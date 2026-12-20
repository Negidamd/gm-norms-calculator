// Minimal WebGL2 brain viewer: rotate (drag), zoom (wheel), hover to name a region, click to select it.
// BrainViewer(canvas, brain, onPick) ; .setColours(fn(regionIndex) -> [r,g,b] | null) ; .setMode("cortex"|"deep") ; .view(name)
"use strict";
class BrainViewer {
  constructor(canvas, brain, onPick, onHover) {
    this.c = canvas; this.b = brain; this.onPick = onPick; this.onHover = onHover;
    const gl = this.gl = canvas.getContext("webgl2", { antialias: true, alpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error("WebGL2 is not available in this browser");
    this.yaw = Math.PI / 2; this.pitch = 0; this.dist = 270; this.centre = [0, 18, -12]; this.mode = "cortex"; this.hemi = "both"; this.focus = -1; this.rnorm = new Map(); this.colourFn = () => null;
    const vs = `#version 300 es
      in vec3 p; in vec3 n; in vec3 col; in float rid; uniform mat4 mvp; uniform mat4 mv; out vec3 vc; out vec3 vn; flat out float vr;
      void main(){ gl_Position = mvp * vec4(p,1.0); vn = mat3(mv) * n; vc = col; vr = rid; }`;
    const fs = `#version 300 es
      precision highp float; in vec3 vc; in vec3 vn; flat in float vr; uniform int pick; uniform float alpha; out vec4 o;
      void main(){ if (pick == 1) { float id = vr + 2.0; o = vec4(mod(id,256.0)/255.0, floor(id/256.0)/255.0, 0.0, 1.0); return; }
        vec3 N = normalize(vn); float d = max(dot(N, normalize(vec3(0.3,0.4,1.0))), 0.0); float d2 = max(dot(N, normalize(vec3(-0.5,-0.2,0.6))), 0.0);
        o = vec4(vc * (0.32 + 0.62*d + 0.16*d2), alpha); }`;
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const pr = this.prog = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
    this.loc = { p: gl.getAttribLocation(pr, "p"), n: gl.getAttribLocation(pr, "n"), col: gl.getAttribLocation(pr, "col"), rid: gl.getAttribLocation(pr, "rid"),
                 mvp: gl.getUniformLocation(pr, "mvp"), mv: gl.getUniformLocation(pr, "mv"), pick: gl.getUniformLocation(pr, "pick"), alpha: gl.getUniformLocation(pr, "alpha") };
    this.meshes = []; this.bbox = {};
    const add = (v, f, r, group, shift, hemi) => {                    // r: region per vertex (cortex) or one region (deep)
      const nv = v.length / 3, pos = new Float32Array(v), rid = new Float32Array(nv);
      for (let i = 0; i < nv; i++) { rid[i] = Array.isArray(r) ? r[i] : r; pos[3*i] += shift[0]; pos[3*i+1] += shift[1]; pos[3*i+2] += shift[2]; }
      const nrm = new Float32Array(nv * 3);
      for (let t = 0; t < f.length; t += 3) {
        const a = f[t]*3, b = f[t+1]*3, c = f[t+2]*3;
        const ux = pos[b]-pos[a], uy = pos[b+1]-pos[a+1], uz = pos[b+2]-pos[a+2], wx = pos[c]-pos[a], wy = pos[c+1]-pos[a+1], wz = pos[c+2]-pos[a+2];
        const nx = uy*wz-uz*wy, ny = uz*wx-ux*wz, nz = ux*wy-uy*wx;
        for (const k of [a, b, c]) { nrm[k] += nx; nrm[k+1] += ny; nrm[k+2] += nz; }
      }
      if (Array.isArray(r)) for (let i = 0; i < nv; i++) {         // summed unit normals per region: which side a region faces
        if (r[i] < 0) continue; const L = Math.hypot(nrm[3*i], nrm[3*i+1], nrm[3*i+2]) || 1, a = this.rnorm.get(r[i]) || [0, 0, 0];
        a[0] += nrm[3*i] / L; a[1] += nrm[3*i+1] / L; a[2] += nrm[3*i+2] / L; this.rnorm.set(r[i], a);
      }
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const buf = (data, loc, size) => { const bb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); return bb; };
      buf(pos, this.loc.p, 3); buf(nrm, this.loc.n, 3); buf(rid, this.loc.rid, 1);
      const colBuf = buf(new Float32Array(nv * 3), this.loc.col, 3);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(f), gl.STATIC_DRAW);
      this.meshes.push({ vao, colBuf, rid, count: f.length, group, nv, hemi });
      const bb = this.bbox[group] || (this.bbox[group] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
      for (let i = 0; i < nv; i++) for (let d = 0; d < 3; d++) { bb[d] = Math.min(bb[d], pos[3*i+d]); bb[d+3] = Math.max(bb[d+3], pos[3*i+d]); }
    };
    const gap = 6;                                                 // small gap between hemispheres
    add(brain.lh.v, brain.lh.f, brain.lh.r, "cortex", [-gap, 0, 0], "lh");
    add(brain.rh.v, brain.rh.f, brain.rh.r, "cortex", [gap, 0, 0], "rh");
    for (const s of brain.sub) {                                   // deep structures, pulled slightly apart from the centre
      let cx = 0, cy = 0, cz = 0; const n = s.v.length / 3;
      for (let i = 0; i < n; i++) { cx += s.v[3*i]; cy += s.v[3*i+1]; cz += s.v[3*i+2]; }
      add(s.v, s.f, s.r, "deep", [0.35 * cx / n, 0.35 * (cy / n + 18), 0.35 * (cz / n)]);
    }
    this.fit();
    this.pickFb = gl.createFramebuffer(); this.pickTex = gl.createTexture(); this.pickDepth = gl.createRenderbuffer();
    this.resize(); window.addEventListener("resize", () => { this.resize(); this.draw(); });
    let drag = null, moved = 0;
    canvas.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY]; moved = 0; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", (e) => {
      if (drag) { const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; moved += Math.abs(dx) + Math.abs(dy);
        this.yaw += dx * 0.01; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dy * 0.01)); drag = [e.clientX, e.clientY]; this.draw(); }
      else if (this.onHover) this.onHover(this.pickAt(e), e);
    });
    canvas.addEventListener("pointerup", (e) => { if (drag && moved < 4 && this.onPick) { const r = this.pickAt(e); if (r >= 0) this.onPick(r); } drag = null; });
    canvas.addEventListener("pointerleave", () => this.onHover && this.onHover(-1));
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); this.dist = Math.max(140, Math.min(700, this.dist * (1 + e.deltaY * 0.001))); this.draw(); }, { passive: false });
    this.setColours(() => null);
  }
  resize() {
    const r = this.c.getBoundingClientRect(), s = window.devicePixelRatio || 1, gl = this.gl;
    this.c.width = Math.round(r.width * s); this.c.height = Math.round(r.height * s);
    gl.bindTexture(gl.TEXTURE_2D, this.pickTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.c.width, this.c.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.pickDepth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, this.c.width, this.c.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.pickTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.pickDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  setColours(fn) {
    this.colourFn = fn; const gl = this.gl;
    for (const m of this.meshes) {
      const c = new Float32Array(m.nv * 3);
      for (let i = 0; i < m.nv; i++) {
        const r = m.rid[i], col = r < 0 ? [0.42, 0.42, 0.42] : (fn(r) || [0.82, 0.82, 0.82]);
        c[3*i] = col[0]; c[3*i+1] = col[1]; c[3*i+2] = col[2];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, m.colBuf); gl.bufferData(gl.ARRAY_BUFFER, c, gl.DYNAMIC_DRAW);
    }
    this.draw();
  }
  setFocus(k) { this.focus = k; this.draw(); }
  setMode(m) { this.mode = m; if (m === "deep") this.hemi = "both"; this.fit(); this.draw(); }
  fit() {                                                          // centre the shown set and fit it in view whatever the rotation
    const b = this.bbox[this.mode === "cortex" ? "cortex" : "deep"];
    this.centre = [-(b[0] + b[3]) / 2, -(b[1] + b[4]) / 2, -(b[2] + b[5]) / 2];
    const r = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2;
    this.dist = r / Math.sin(0.35) * 0.92;
  }
  view(name) {
    const V = { left: [Math.PI / 2, 0], right: [-Math.PI / 2, 0], front: [Math.PI, 0], back: [0, 0], top: [Math.PI / 2, Math.PI / 2],
                bottom: [Math.PI / 2, -Math.PI / 2], medialL: [-Math.PI / 2, 0], medialR: [Math.PI / 2, 0] };
    [this.yaw, this.pitch] = V[name]; this.hemi = name === "medialL" ? "lh" : name === "medialR" ? "rh" : "both"; this.draw();
  }
  bestView(k) {                                                    // the view that faces a cortical region most directly
    const n = this.rnorm.get(k); if (!n) return null;
    const lhSide = this.meshes.some(m => m.hemi === "lh" && m.rid.includes(k));
    const D = { top: [0, 0, 1], bottom: [0, 0, -1], front: [0, 1, 0], back: [0, -1, 0] };
    if (lhSide) { D.left = [-1, 0, 0]; D.medialL = [1, 0, 0]; } else { D.right = [1, 0, 0]; D.medialR = [-1, 0, 0]; }
    let best = null, bv = -Infinity;
    for (const [name, d] of Object.entries(D)) { const v = (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) * (name.length > 6 || name === "left" || name === "right" ? 1.15 : 1);
      if (v > bv) { bv = v; best = name; } }
    return best;
  }
  matrices() {                                                     // column-major 4x4; model space = MNI (x right, y anterior, z up)
    const w = this.c.width, h = this.c.height, a = w / h, f = 1 / Math.tan(0.35), near = 10, far = 2000;
    const P = [f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
    const mul = (A, B) => { const C = new Array(16).fill(0);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) C[j*4+i] += A[k*4+i] * B[j*4+k]; return C; };
    const rz = (t) => { const c = Math.cos(t), s = Math.sin(t); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
    const rx = (t) => { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
    const tr = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
    const MV = mul(tr(0, 0, -this.dist), mul(rx(this.pitch), mul(rx(-Math.PI / 2), mul(rz(this.yaw), tr(this.centre[0], this.centre[1], this.centre[2])))));
    return { MV, MVP: mul(P, MV) };
  }
  render(pick) {
    const gl = this.gl, { MV, MVP } = this.matrices();
    gl.bindFramebuffer(gl.FRAMEBUFFER, pick ? this.pickFb : null);
    gl.viewport(0, 0, this.c.width, this.c.height);
    gl.clearColor(pick ? 0 : 1, pick ? 0 : 1, pick ? 0 : 1, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.loc.mvp, false, MVP); gl.uniformMatrix4fv(this.loc.mv, false, MV); gl.uniform1i(this.loc.pick, pick ? 1 : 0);
    const shown = this.meshes.filter(m => (this.mode === "cortex") === (m.group === "cortex") && !(m.hemi && this.hemi !== "both" && m.hemi !== this.hemi));
    const draw = (m) => { gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0); };
    // Deep structures: when one is selected, draw it solid and the others see-through so a buried structure stays visible.
    const sel = !pick && this.mode === "deep" && this.focus >= 0 && shown.some(m => m.rid[0] === this.focus);
    gl.uniform1f(this.loc.alpha, 1.0);
    if (!sel) shown.forEach(draw);
    else {
      shown.filter(m => m.rid[0] === this.focus).forEach(draw);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.uniform1f(this.loc.alpha, 0.28);
      shown.filter(m => m.rid[0] !== this.focus).forEach(draw);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  draw() { this.render(false); }
  pickAt(e) {
    const r = this.c.getBoundingClientRect(), s = this.c.width / r.width;
    const x = Math.round((e.clientX - r.left) * s), y = Math.round(this.c.height - (e.clientY - r.top) * s);
    this.render(true); const px = new Uint8Array(4), gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pickFb); gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.draw();
    const id = px[0] + px[1] * 256; return id ? id - 2 : -1;    // id = region + 2 (0 = background, 1 = medial wall)
  }
}
