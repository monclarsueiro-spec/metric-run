/* TCX do relogio -> FIT (o formato da Garmin, aceito pelo Strava e por quase todo app de corrida). Roda no celular: o trajeto nao passa pelo servidor.
   So vai o que o relogio gravou. O unico numero calculado aqui e a velocidade, tirada da distancia de 7 em 7 segundos. */
(function (G) {
  const CRC = [0, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400];
  const crc = b => { let c = 0; for (const x of b) { let t = CRC[c & 15]; c = (c >> 4) & 0xFFF ^ t ^ CRC[x & 15]; t = CRC[c & 15]; c = (c >> 4) & 0xFFF ^ t ^ CRC[x >> 4]; } return c; };
  // tipo: [codigo do FIT, bytes, valor de "sem dado"]
  const T = { e: [0, 1, 255], u8: [2, 1, 255], u16: [0x84, 2, 65535], s32: [0x85, 4, 0x7FFFFFFF], u32: [0x86, 4, 0xFFFFFFFF], u32z: [0x8C, 4, 0] }, EPOCA = 631065600;
  function escritor() {
    const B = [], defs = {}; let n = 0;
    const poe = (v, k) => { let x = Math.round(v); if (x < 0) x += 4294967296; for (let i = 0; i < k; i++) B.push(Math.floor(x / 2 ** (8 * i)) % 256); };
    /** campos: [numero, tipo, valor]; tipo "s" e texto. Valor nulo vai como "sem dado", nunca como zero. */
    return { B, msg(global, campos) {
      const L = campos.map(([c, t, v]) => t === "s" ? [c, t, [...new TextEncoder().encode(String(v || "")).slice(0, 80), 0]] : [c, t, v]), marca = global + ":" + L.map(([c, t, v]) => c + t + (t === "s" ? v.length : "")).join();
      if (defs[global] === undefined || defs[global].marca !== marca) { const id = defs[global] ? defs[global].id : n++; defs[global] = { id, marca }; B.push(0x40 | id, 0, 0); poe(global, 2); B.push(L.length); for (const [c, t, v] of L) t === "s" ? B.push(c, v.length, 7) : B.push(c, T[t][1], T[t][0]); }
      B.push(defs[global].id); for (const [, t, v] of L) if (t === "s") B.push(...v); else poe(v === null || v === undefined || !isFinite(v) ? T[t][2] : v, T[t][1]);
    } };
  }
  const um = (s, r) => { const m = s.match(r); return m ? Number(m[1]) : null; };
  function le(tcx) {
    const L = []; for (const b of tcx.split("<Lap ").slice(1)) {
      const cab = b.slice(0, b.indexOf("<Track>")), P = [];
      for (const p of b.split("<Trackpoint>").slice(1)) { const x = p.slice(0, p.indexOf("</Trackpoint>")); P.push({ s: Date.parse(x.match(/<Time>([^<]+)/)[1]) / 1000, lat: um(x, /<LatitudeDegrees>([^<]+)/), lon: um(x, /<LongitudeDegrees>([^<]+)/), alt: um(x, /<AltitudeMeters>([^<]+)/), m: um(x, /<DistanceMeters>([^<]+)/), fc: um(x, /<HeartRateBpm><Value>(\d+)/), cad: um(x, /<RunCadence>(\d+)/) }); }
      if (P.length) L.push({ s: Date.parse(cab.match(/StartTime="([^"]+)"/)[1]) / 1000, t: um(cab, /<TotalTimeSeconds>([^<]+)/), m: um(cab, /<DistanceMeters>([^<]+)/), kcal: um(cab, /<Calories>([^<]+)/), leve: /<Intensity>Resting/.test(b), P });
    }
    return L;
  }
  /** Quanto da distancia foi estimado pelos passos, em %. */
  const estimada = tcx => { const p = (tcx.match(/<Trackpoint>/g) || []).length, g = (tcx.match(/<Position>/g) || []).length; return g < p * 0.05 ? 100 : Math.min(100, um(tcx, /<MetricRun\b[^>]*\bestimada="(\d+)"/) || 0); };
  const nome = (tcx, titulo) => { const e = estimada(tcx), t = String(titulo || "Corrida").trim().slice(0, 60); return e >= 50 ? t + " (dist\u00e2ncia estimada, sem GPS)" : e >= 5 ? t + " (" + e + "% da dist\u00e2ncia estimada)" : t; };
  function deTcx(tcx, titulo, serie) {
    const V = le(tcx), P = V.flatMap(v => v.P); if (P.length < 2) throw new Error("corrida vazia");
    const sem = estimada(tcx) === 100, w = escritor(), hora = s => s - EPOCA, semi = g => g === null || sem ? null : g * 2147483648 / 180, ini = V[0].s, fim = P[P.length - 1].s, chama = nome(tcx, titulo); // meia duzia de pontos soltos nao faz um mapa
    const soma = (L, f) => L.reduce((a, x) => a + (f(x) || 0), 0), media = (L, f) => { const x = L.map(f).filter(v => v > 0); return x.length ? soma(x, v => v) / x.length : null; }, maior = (L, f) => { let r = 0; for (const x of L) r = Math.max(r, f(x) || 0); return r || null; };
    // pausa: buraco de mais de 5 s. O relogio grava todo segundo, com ou sem GPS
    P.forEach((p, i) => { p.volta = i > 0 && p.s - P[i - 1].s > 5; }); let a = 0, z = 0; P.forEach((p, i) => { if (p.volta) a = i; a = Math.max(a, i - 3); while (P[a].s < p.s - 4) a++; z = Math.max(z, i); while (z + 1 < P.length && !P[z + 1].volta && P[z + 1].s <= p.s + 3) z++; const d = P[z].s - P[a].s; p.v = d > 0 ? Math.max(0, (P[z].m - P[a].m) / d) : null; });
    w.msg(0, [[0, "e", 4], [1, "u16", 255], [2, "u16", 1], [3, "u32z", serie || 0], [4, "u32", hora(ini)], [8, "s", "Metric Run"]]);
    w.msg(23, [[253, "u32", hora(ini)], [0, "u8", 0], [2, "u16", 255], [4, "u16", 1], [27, "s", "Metric Run"]]);
    w.msg(26, [[4, "e", 1], [6, "u16", V.length], [8, "s", chama]]);
    const relogio = (s, tipo) => w.msg(21, [[253, "u32", hora(s)], [3, "u32", 0], [0, "e", 0], [1, "e", tipo]]); relogio(ini, 0);
    let i = 0; const faz = (g, v, k, extra) => {
      const c = maior(v.P, p => p.cad), m = v.m, t = v.t;
      w.msg(g, [[254, "u16", k], [253, "u32", hora(v.fim)], [0, "e", g === 19 ? 9 : 8], [1, "e", 1], [2, "u32", hora(v.s)], [7, "u32", (v.fim - v.s) * 1000], [8, "u32", t * 1000], [9, "u32", m * 100], [10, "u32", soma(v.P, p => p.cad) / 60], [11, "u16", v.kcal], ...(g === 19
        ? [[13, "u16", t ? m / t * 1000 : null], [14, "u16", maior(v.P, p => p.v) * 1000], [15, "u8", media(v.P, p => p.fc)], [16, "u8", maior(v.P, p => p.fc)], [17, "u8", media(v.P, p => p.cad)], [18, "u8", c], [23, "e", v.leve ? 1 : 0], [24, "e", 0], [25, "e", 1]]
        : [[14, "u16", t ? m / t * 1000 : null], [15, "u16", maior(v.P, p => p.v) * 1000], [16, "u8", media(v.P, p => p.fc)], [17, "u8", maior(v.P, p => p.fc)], [18, "u8", media(v.P, p => p.cad)], [19, "u8", c], ...extra])]);
    };
    V.forEach((v, k) => {
      for (const p of v.P) {
        if (p.volta) { relogio(P[i - 1].s, 4); relogio(p.s, 0); }
        w.msg(20, [[253, "u32", hora(p.s)], [0, "s32", semi(p.lat)], [1, "s32", semi(p.lon)], [5, "u32", p.m * 100], [73, "u32", p.v === null ? null : p.v * 1000], [78, "u32", p.alt === null ? null : (p.alt + 500) * 5], [3, "u8", p.fc], [4, "u8", p.cad]]); i++;
      }
      v.fim = Math.max(v.P[v.P.length - 1].s, k + 1 < V.length ? Math.min(V[k + 1].s, v.P[v.P.length - 1].s + 5) : 0); faz(19, v, k);
    });
    relogio(fim, 4); const T0 = { s: ini, fim, P, t: soma(V, v => v.t), m: soma(V, v => v.m), kcal: soma(V, v => v.kcal) };
    faz(18, T0, 0, [[5, "e", 1], [6, "e", 0], [25, "u16", 0], [26, "u16", V.length], [28, "e", 0]]); const fuso = -new Date(fim * 1000).getTimezoneOffset() * 60;
    w.msg(34, [[253, "u32", hora(fim)], [0, "u32", T0.t * 1000], [5, "u32", hora(fim) + fuso], [1, "u16", 1], [2, "e", 0], [3, "e", 26], [4, "e", 1]]);
    const n = w.B.length, h = [14, 0x20, 0x54, 0x08, n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24, 0x2E, 0x46, 0x49, 0x54], ch = crc(h); h.push(ch & 255, ch >> 8); const r = new Uint8Array(h.length + n + 2); r.set(h); r.set(w.B, 14); const c = crc(r.subarray(0, 14 + n)); r[14 + n] = c & 255; r[15 + n] = c >> 8; return r;
  }
  /** Nome do arquivo, facil de achar em Downloads: "Metric Run 2026-12-26 Longao 3.5 mi.fit". dia: AAAAMMDD */
  const arquivo = (dia, titulo) => "Metric Run " + String(dia).replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3") + " " + (String(titulo || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/(\d),(\d)/g, "$1.$2").replace(/[^A-Za-z0-9 .-]/g, " ").replace(/ +/g, " ").trim().slice(0, 50).trim() || "Corrida") + ".fit";
  const base64 = b => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s); };
  G.Fit = { deTcx, nome, estimada, le, arquivo, base64 };
  if (typeof module !== "undefined") module.exports = G.Fit;
})(globalThis);
