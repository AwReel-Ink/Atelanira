/* Isole le chant d'un morceau stéréo à 44 100 Hz.
   Modèle UVR-MDX-NET 9482 (équipe Ultimate Vocal Remover), exécuté avec ONNX Runtime Web (Microsoft, licence MIT). */
importScripts('ort.wasm.min.js');
const NFFT = 6144, HOP = 1024, DF = 2048, DT = 256, CHUNK = HOP * (DT - 1), TRIM = NFFT / 2, GEN = CHUNK - 2 * TRIM, GAIN = 1.035;
const win = Float64Array.from({ length: NFFT }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / NFFT));
let session;

/* Transformée de Fourier complexe de taille 6144 = 3 x 2048 */
const M = NFFT / 3, rev = new Uint16Array(M), cs = new Float64Array(M / 2), sn = new Float64Array(M / 2), C = new Float64Array(NFFT), Sn = new Float64Array(NFFT);
for (let i = 0; i < M; i++) { let r = 0; for (let b = 0; b < 11; b++) r |= (i >> b & 1) << (10 - b); rev[i] = r; }
for (let i = 0; i < M / 2; i++) { cs[i] = Math.cos(2 * Math.PI * i / M); sn[i] = -Math.sin(2 * Math.PI * i / M); }
for (let i = 0; i < NFFT; i++) { C[i] = Math.cos(2 * Math.PI * i / NFFT); Sn[i] = -Math.sin(2 * Math.PI * i / NFFT); }
const sr = [0, 1, 2].map(() => new Float64Array(M)), si = [0, 1, 2].map(() => new Float64Array(M));
function fft2(a, b) {
  for (let len = 2; len <= M; len <<= 1) {
    const h = len >> 1, st = M / len;
    for (let i = 0; i < M; i += len) for (let j = 0; j < h; j++) {
      const c = cs[j * st], s = sn[j * st], p = i + j, q = p + h, x = a[q] * c - b[q] * s, y = a[q] * s + b[q] * c;
      a[q] = a[p] - x; b[q] = b[p] - y; a[p] += x; b[p] += y;
    }
  }
}
function fft(re, im) {
  for (let k = 0; k < 3; k++) { for (let i = 0; i < M; i++) { const j = 3 * rev[i] + k; sr[k][i] = re[j]; si[k][i] = im[j]; } fft2(sr[k], si[k]); }
  const w = Math.sqrt(3) / 2;
  for (let i = 0; i < M; i++) {
    const r0 = sr[0][i], i0 = si[0][i], r1 = sr[1][i] * C[i] - si[1][i] * Sn[i], i1 = sr[1][i] * Sn[i] + si[1][i] * C[i], r2 = sr[2][i] * C[2 * i] - si[2][i] * Sn[2 * i], i2 = sr[2][i] * Sn[2 * i] + si[2][i] * C[2 * i];
    const a = r1 + r2, b = i1 + i2, c = w * (i1 - i2), d = w * (r1 - r2);
    re[i] = r0 + a; im[i] = i0 + b; re[i + M] = r0 - a / 2 + c; im[i + M] = i0 - b / 2 - d; re[i + 2 * M] = r0 - a / 2 - c; im[i + 2 * M] = i0 - b / 2 + d;
  }
}

// l, r : CHUNK échantillons. Rend le chant (moyenne des deux voies) sur la partie centrale, GEN échantillons.
async function chunk(l, r) {
  const at = i => i < 0 ? -i : i >= CHUNK ? 2 * CHUNK - 2 - i : i, inp = new Float32Array(4 * DF * DT), re = new Float64Array(NFFT), im = new Float64Array(NFFT), P = DF * DT;
  for (let t = 0; t < DT; t++) {
    const o = t * HOP - TRIM;
    for (let i = 0; i < NFFT; i++) { const j = at(o + i); re[i] = l[j] * win[i]; im[i] = r[j] * win[i]; }
    fft(re, im);
    for (let f = 3; f < DF; f++) {  // deux signaux réels dans une seule transformée
      const g = NFFT - f, k = f * DT + t;
      inp[k] = (re[f] + re[g]) / 2; inp[P + k] = (im[f] - im[g]) / 2; inp[2 * P + k] = (im[f] + im[g]) / 2; inp[3 * P + k] = (re[g] - re[f]) / 2;
    }
  }
  const res = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', inp, [1, 4, DF, DT]) }), y = res[session.outputNames[0]].data;
  const out = new Float64Array(CHUNK + NFFT), sum = new Float64Array(CHUNK + NFFT);
  for (let t = 0; t < DT; t++) {
    re.fill(0); im.fill(0);
    for (let f = 0; f < DF; f++) { const k = f * DT + t, a = (y[k] + y[2 * P + k]) / 2, b = (y[P + k] + y[3 * P + k]) / 2; re[f] = a; im[f] = -b; if (f) { re[NFFT - f] = a; im[NFFT - f] = b; } }  // inverse par conjugaison
    fft(re, im);
    const o = t * HOP; for (let i = 0; i < NFFT; i++) { out[o + i] += re[i] / NFFT * win[i]; sum[o + i] += win[i] ** 2; }
  }
  return Float32Array.from({ length: GEN }, (_, i) => GAIN * out[i + 2 * TRIM] / Math.max(sum[i + 2 * TRIM], 1e-8));
}

onmessage = async ({ data: d }) => {
  try {
    if (d.model) {
      const own = self.fetch; self.fetch = (u, o) => String(u?.url || u).endsWith('.wasm') ? Promise.resolve(new Response(d.wasm, { headers: { 'Content-Type': 'application/wasm' } })) : own(u, o);
      ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false; ort.env.wasm.simd = true;
      session = await ort.InferenceSession.create(d.model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      postMessage({ ready: true });
    } else { const y = await chunk(d.l, d.r); postMessage({ i: d.i, y }, [y.buffer]); }
  } catch (e) { postMessage({ error: String(e?.message || e) }); }
};
