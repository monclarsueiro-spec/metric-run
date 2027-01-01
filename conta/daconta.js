/* Traduz os dados da conta (km, segundos, passos em partes) para o formato que as telas do app ja entendem. */
(function (G) {
  const MI = 1.609344, seg = t => t.split(":").reduce((a, b) => a * 60 + Number(b), 0);
  const rel = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ":" + ("0" + m).slice(-2) : m) + ":" + ("0" + s % 60).slice(-2); };
  const ms = s => { s = Math.round(s); return Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2); };
  const c2 = x => Math.round(x * 100) / 100;

  /* Passos: {u: "mi", e: [etapa ou {x: vezes, e: [etapas]}]}. Etapa: t tipo, d distancia em u, s segundos, a pace alvo, p [rapido, lento], lim pace mais rapido permitido. Paces em segundos por u. */
  const TIPOS = [["easy run at a conversational pace", "leve"], ["warm up at a conversational pace", "aquecer"], ["cool down at a conversational pace", "desaquecer"]];
  function etapa(l) {
    let m;
    if (m = l.match(/^(\d+)s walking rest$/)) return [{ t: "pausa", s: +m[1] }];
    if (m = l.match(/^(.+ conversational pace \(.+\)), (\d+)s walking rest$/)) return etapa(m[1]).concat({ t: "pausa", s: +m[2] });
    if (m = l.match(/^([\d.]+)(?:mi|km) race at (\d+:\d\d)-(\d+:\d\d)\/(?:mi|km)$/)) return [{ t: "prova", d: +m[1], p: [seg(m[2]), seg(m[3])] }];
    for (const [f, t] of TIPOS) if (m = l.match(new RegExp("^([\\d.]+)(mi|km|s) " + f + " \\((?:no faster than (\\d+:\\d\\d)/(?:mi|km)|(\\d+:\\d\\d)-(\\d+:\\d\\d)/(?:mi|km)|or slower!)\\)$"))) { const o = { t }; o[m[2] === "s" ? "s" : "d"] = +m[1]; if (m[3]) o.lim = seg(m[3]); if (m[4]) o.p = [seg(m[4]), seg(m[5])]; return [o]; }
    if (m = l.match(/^([\d.]+)(mi|km|s) at (\d+:\d\d)\/(?:mi|km) \((\d+:\d\d)-(\d+:\d\d)\/(?:mi|km)\)(?:, (\d+)s walking rest)?$/)) {
      const o = { t: "ritmo", a: seg(m[3]), p: [seg(m[4]), seg(m[5])] }; o[m[2] === "s" ? "s" : "d"] = +m[1];
      return m[6] ? [o, { t: "pausa", s: +m[6] }] : [o];
    }
    throw new Error("Passo desconhecido: " + l);
  }
  function lerPassos(txt) {
    const e = [];
    txt.split("\n\n").forEach(b => {
      const l = b.split("\n"), m = l[0].match(/^(\d+) reps of:$/);
      if (m) e.push({ x: +m[1], e: l.slice(1).flatMap(z => { if (!z.startsWith("\u2022 ")) throw new Error("Passo desconhecido: " + z); return etapa(z.slice(2)); }) });
      else l.forEach(z => e.push(...etapa(z)));
    });
    return { u: /\d\/km\b|\dkm /.test(txt) ? "km" : "mi", e };
  }
  function umPasso(o, u) {
    if (o.t === "pausa") return o.s + "s walking rest";
    if (o.t === "prova") return o.d + u + " race at " + ms(o.p[0]) + "-" + ms(o.p[1]) + "/" + u;
    const f = TIPOS.find(x => x[1] === o.t);
    if (f) return (o.d ? o.d + u + " " : o.s + "s ") + f[0] + (o.p ? " (" + ms(o.p[0]) + "-" + ms(o.p[1]) + "/" + u + ")" : o.lim ? " (no faster than " + ms(o.lim) + "/" + u + ")" : " (or slower!)");
    return (o.d ? o.d + u : o.s + "s") + " at " + ms(o.a) + "/" + u + " (" + ms(o.p[0]) + "-" + ms(o.p[1]) + "/" + u + ")";
  }
  const textoPassos = p => p.texto != null ? p.texto : p.e.map(o => {
    const u = p.u || "mi"; if (!o.x) return umPasso(o, u);
    const l = [];
    o.e.forEach(z => { if (z.t === "pausa" && l.length) l[l.length - 1] += ", " + umPasso(z, u); else l.push("\u2022 " + umPasso(z, u)); });
    return o.x + " reps of:\n" + l.join("\n");
  }).join("\n\n");

  const noFuso = (iso, fuso) => { const p = {}; new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)).forEach(x => p[x.type] = x.value); return { dia: p.year + p.month + p.day, hora: p.hour + ":" + p.minute }; };
  const junta = d => String(d).slice(0, 10).replace(/-/g, "");
  const textoClima = c => c ? c.temp + " \u00b0C, umidade " + c.umidade + "%, sensa\u00e7\u00e3o " + c.sensacao + " \u00b0C, orvalho " + c.orvalho + " \u00b0C" + (c.estacao ? ", medido em " + c.estacao : "") : "";
  const em10 = (s, km) => s * Math.pow(10 / km, 1.06);

  /** Previsao de hoje na distancia, pela media dos tres ultimos esforcos fortes. */
  function previsao(marcas, km) {
    const F0 = marcas.filter(m => m.tipo === "forte"), R0 = F0.filter(m => !/^Estimativa/.test(m.nome)); // estimativa so vale enquanto nao ha corrida de verdade
    const f = (R0.length ? R0 : F0).sort((x, y) => x.dia < y.dia ? 1 : -1).slice(0, 3).map(m => em10(m.tempo_s, Number(m.km))), na = s => Math.round(s * Math.pow(km / 10, 1.06));
    return f.length ? { prev: na(f.reduce((x, y) => x + y, 0) / f.length), melhor: na(Math.min(...f)), pior: na(Math.max(...f)) } : null;
  }
  const TESTE = /^teste de (3|5) km$/i;
  /** O que a ultima corrida de teste muda nos paces. Um teste muda no maximo 5% para mais rapido e 8% para mais devagar. */
  function doTeste(marcas, F, hoje) {
    const d = x => Date.UTC(+x.slice(0, 4), +x.slice(4, 6) - 1, +x.slice(6)) / 864e5, L = marcas.filter(m => m.tipo === "forte" && m.dia).map(m => Object.assign({}, m, { dia: junta(m.dia) })), t = L.filter(m => TESTE.test(m.nome) && m.dia <= hoje && d(hoje) - d(m.dia) <= 21).sort((a, b) => a.dia < b.dia ? 1 : -1)[0]; if (!t) return null;
    const antes = L.filter(m => m.dia < t.dia); if (!antes.length) return null; const a = pacesDe(antes, F), b = pacesDe([t], F), cru = b.tiroLongo / a.tiroLongo, fator = Math.round(Math.min(1.08, Math.max(0.95, cru)) * 1000) / 1000;
    return { dia: t.dia, nome: t.nome, km: Number(t.km), s: t.tempo_s, fator, cru, igual: Math.abs(fator - 1) < 0.01 };
  }
  /** Paces de treino pela condicao de hoje (formula de Daniels e Gilbert, a mesma do montador), em segundos por unidade. */
  function pacesDe(marcas, F) {
    const q = previsao(marcas, 5); if (!q) return null; const m = q.prev / 60, vo = v => -4.6 + 0.182258 * v + 0.000104 * v * v, c = vo(5000 / m) / (0.8 + 0.1894393 * Math.exp(-0.012778 * m) + 0.2989558 * Math.exp(-0.1932605 * m));
    const p = f => Math.round(F * 1000 / ((-0.182258 + Math.sqrt(0.182258 * 0.182258 + 4 * 0.000104 * (4.6 + c * f))) / (2 * 0.000104)) * 60), I = p(0.975);
    return { leve: Math.round(p(0.72) / 5) * 5, moderado: p(0.8), limiar: p(0.88), tiroLongo: I, tiro: Math.round(I * 0.98) };
  }
  /** Provas de hoje em diante: as da regiao e as que a pessoa cadastrou. */
  const provas = (b, hoje) => b.provas.map(p => ({ dia: junta(p.dia), nome: p.nome, cidade: p.cidade, dist: p.dist.map(Number), hora: p.hora, preco: p.preco, link: p.link, certa: p.conferida, minha: false }))
    .concat((b.minhas || []).map(p => ({ dia: junta(p.dia), nome: p.nome, cidade: p.cidade, dist: p.dist.map(Number), hora: "", preco: "", link: "", certa: true, minha: true })))
    .filter(p => p.dia >= hoje && p.dist.length).sort((x, y) => x.dia < y.dia ? -1 : x.dia > y.dia ? 1 : x.nome < y.nome ? -1 : 1).slice(0, 60);
  /** Da para desfazer a troca de objetivo por 14 dias, enquanto o objetivo de antes nao passou. */
  function daParaDesfazer(a, hoje) {
    const n = x => Date.UTC(+x.slice(0, 4), +x.slice(4, 6) - 1, +x.slice(6)) / 86400000;
    return a && a.treinos.length && a.alvo.dia >= hoje && n(hoje) - n(a.quando) <= 14 ? a : null;
  }

  /** Da para desfazer enquanto sobrar algum treino que a revisao mudou, ainda por fazer e como ela deixou. */
  const daParaDesfazerRevisao = (b, r, hoje) => !r.desfeita_em && !b.ponte && !b.planilha && (r.mudancas || []).some(m => { const t = b.treinos.find(x => x.id === m.id); return t && m.para && t.nome === m.para.nome && junta(t.dia) >= hoje && !b.corridas.some(c => c.treino === t.id); });

  function paraApp(b, hoje) {
    const u = b.perfil.unidade, F = u === "mi" ? MI : 1, d = km => Number(km) / F, pace = c => Number(c.km) > 0.033 ? ms(c.duracao_s / d(c.km)) : "";
    const sobe = c => u === "mi" ? Math.round(Number(c.subida_m) * 3.28084) : 0;
    const forte = c => c.forte_min != null ? Number(c.forte_min) : (c.zonas_min || []).slice(3).reduce((x, y) => x + Number(y), 0);
    const sinais = c => c.origem === "planilha" || c.origem === "manual" ? "" : c.carga == null ? "sem batimentos" : ["carga " + c.carga, c.deriva_pct != null && "deriva " + Number(c.deriva_pct).toFixed(1) + "%", forte(c) > 0 && forte(c) + " min forte", sobe(c) >= 30 && "subida " + sobe(c) + " ft"].filter(Boolean).join(", ");
    const doTreino = {}; b.corridas.forEach(c => { if (c.treino && !(doTreino[c.treino] && Number(doTreino[c.treino].km) >= Number(c.km))) doTreino[c.treino] = c; });
    const treinos = b.treinos.map(t => {
      const c = doTreino[t.id];
      return { dia: junta(t.dia), semana: t.semana, fase: t.fase || "", treino: t.nome, planejado: c2(d(t.km)), feito: c ? c2(d(c.km)) : 0, tempo: c ? ms(c.duracao_s) : "", ritmo: c ? pace(c) : "", fc: c && c.fc_media ? String(c.fc_media) : "", cad: c && c.cadencia ? String(c.cadencia) : "",
        esforco: t.esforco ? String(t.esforco) : "", sinais: c ? sinais(c) : "", ...(c && c.esteira ? { naEsteira: true } : {}), ...(c && c.melhores && c.melhores.estimada ? { estimada: c.melhores.estimada } : {}), passos: textoPassos(t.passos), ...(t.passos.esteira ? { esteira: true } : {}) };
    }).sort((x, y) => x.dia < y.dia ? -1 : x.dia > y.dia ? 1 : 0);
    // "planilha" e "cadastro" sao corridas informadas a mao: contam no treino, mas nao tem trechos para o historico
    const corridas = b.corridas.filter(c => c.origem === "relogio" || c.origem === "intervals" || c.origem === "garmin").sort((x, y) => x.comecou_em < y.comecou_em ? -1 : 1).slice(-400).map(c => {
      const q = noFuso(c.comecou_em, c.fuso);
      return { dia: q.dia, ...(c.origem === "relogio" ? { em: Date.parse(c.comecou_em) } : {}), treino: c.nome, ...(c.esteira ? { esteira: true } : {}), ...(c.origem === "garmin" ? { garmin: true } : {}), mi: c2(d(c.km)), tempo: ms(c.duracao_s), ritmo: pace(c), fc: c.fc_media ? String(c.fc_media) : "", hora: q.hora, clima: textoClima(c.clima), melhores: c.melhores && c.melhores.texto || "", ...(c.melhores && c.melhores.pausas ? { pausas: c.melhores.pausas } : {}), ...(c.melhores && c.melhores.partes ? { partes: c.melhores.partes } : {}),
        zonas: c.zonas_min || null, ...(c.subida_m != null ? { sobe: Number(c.subida_m) } : {}), ...(c.melhores && c.melhores.sub ? { sub: c.melhores.sub } : {}),
        trechos: c.trechos.map((x, i) => (i + 1) + ") " + (x.km != null ? d(x.km).toFixed(2) + " " + u + " em " + ms(x.s) + ", " + (d(x.km) > 0.02 ? ms(x.s / d(x.km)) + "/" + u : "-") : "descanso " + ms(x.s)) + (x.ppm ? ", " + x.ppm + " ppm" : "") + (x.fc ? ", FC " + x.fc : "")).join("\n") };
    });
    const o = b.objetivo, q = o && previsao(b.marcas, Number(o.km)), dif = q && o.tempo_s ? q.prev - o.tempo_s : 0, v = daParaDesfazer(b.anterior, hoje), pd = b.pedido && junta(b.pedido.dia) > hoje ? b.pedido : null;
    const prova = o ? { nome: o.nome, km: Number(o.km), curto: o.nome.split(",")[0], dia: junta(o.dia), meta: o.tempo_s ? ms(o.tempo_s) : "", previsao: q ? ms(q.prev) : "", faixa: q ? ms(q.melhor) + " a " + ms(q.pior) : "", diferenca: q ? (dif > 0 ? "faltam " : "abaixo da meta por ") + ms(Math.abs(dif)) : "" } : { nome: "", km: 0, curto: "", dia: "", meta: "", previsao: "", faixa: "", diferenca: "" };
    const br = x => String(x).replace(".", ",");
    const recordes = b.marcas.filter(m => m.tipo !== "forte").map(m => [m.nome, m.tempo_s ? rel(m.tempo_s) : br(c2(d(m.km))), m.quando || ""]);
    const r = b.revisao, tl = b.tela || {}, w = b.relogio, k = b.calendario, quando = iso => { const x = new Date(iso), n = k => ("0" + k).slice(-2); return n(x.getDate()) + "/" + n(x.getMonth() + 1) + " \u00e0s " + n(x.getHours()) + ":" + n(x.getMinutes()); };
    return { lugar: b.perfil.lugar ? b.perfil.lugar.map(Number) : null, recordes, provas: tl.provas ? tl.provas.filter(p => p.dia >= hoje) : provas(b, hoje), revisao: r ? { dia: junta(r.criado_em), semana: r.semana, recado: r.desfeita_em ? "Voc\u00ea desfez as mudan\u00e7as. Os treinos est\u00e3o como antes." : r.texto, desfaz: daParaDesfazerRevisao(b, r, hoje), muda: (r.mudancas || []).filter(m => m.de && m.para && m.tipo !== "pace" && junta(m.dia) >= hoje).map(m => ({ dia: junta(m.dia), de: m.de.nome, para: m.para.nome })) } : null, revisa: !!b.revisa, regiao: b.perfil.regiao_provas || "", livre: true, ...(b.perfil.estilo && !b.ponte && !b.planilha ? { lugares: true, porque: b.perfil.porque || [], paces: pacesDe(b.marcas, F) } : {}), fcMax: Number(b.perfil.fc_max) || null, fcRef: Number(b.perfil.fc_max) || (b.perfil.ano_nascimento ? Math.round(208 - 0.7 * (Number(String(hoje).slice(0, 4)) - b.perfil.ano_nascimento)) : 190), volta: tl.volta ? (tl.volta.dia >= hoje ? tl.volta : null) : v ? { nome: v.alvo.nome.split(",")[0], dia: v.alvo.dia } : null, pedido: tl.pedido ? (tl.pedido.dia > hoje ? tl.pedido : null) : pd ? { nome: pd.nome, dia: junta(pd.dia), km: Number(pd.km) } : null, ...(tl.metasProva ? { metasProva: tl.metasProva } : !b.ponte && !b.planilha ? { metasProva: Object.fromEntries(b.treinos.filter(t => t.passos && t.passos.meta).map(t => [junta(t.dia), t.passos.meta])) } : {}), alvos: tl.alvos || (b.alvos || []).map(a => ({ dia: junta(a.dia), meta: ms(a.tempo_s) })), treinos, corridas, prova, ocupados: (b.perfil.dias_ocupados || []).map(x => x % 7), outro: b.perfil.outro_treino || "", relogio: k && k.ligado ? { igual: k.erro !== "chave", quando: k.leu_em ? quando(k.leu_em) : "", auto: true } : w && w.quando ? { igual: !!w.igual, quando: quando(w.quando) } : { igual: true, quando: "" } };
  }
  G.DaConta = { lerPassos, textoPassos, paraApp, previsao, pacesDe, doTeste, provas, daParaDesfazer, MI, seg, ms };
  if (typeof module !== "undefined") module.exports = G.DaConta;
})(typeof window !== "undefined" ? window : globalThis);
