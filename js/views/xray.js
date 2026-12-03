/* js/views/xray.js — Fase 2 (ES Modules). Raio-X (registra window.XT/XV/XLOAD/XB/XS/XL). Vira aba do Simulador na Fase 3. */
import { $, M, S, T, av, esc, fmt, mid, name } from '../state.js';
import { fetchJson } from '../data.js';
import { isDivElig, massDelta, pc, sr } from '../models.js';

/* Gancho da Fase 3: renderiza o Raio-X dentro de outro contêiner (#xr) sem
   trocar a página inteira — usado pela aba Raio-X do Simulador. A função é
   atribuída pelo IIFE abaixo; o binding é vivo (ESM). */
export let xrayInto = null;

/* ======== MÓDULO RAIO-X / LABORATÓRIO ESTATÍSTICO ======== */
(function() {
  const BASE = 1500, X = {d:null, err:false, tab:'xray', a:'', b:'', div:'ALL', min:1, act:3, msig:400, rk:'elo', ds:'ko', ca:'Lightweight', cb:'Heavyweight'};
  const nm = id => S.F.get(id)?.name || id, f1 = v => v == null ? '—' : v.toFixed(1), f2 = v => v == null ? '—' : v.toFixed(2), sum = a => a.reduce((x, y) => x + y, 0), fr = id => X.d && X.d.fighters[mid(id)];
  const dvs = () => Object.keys(X.d.divisions).filter(k => k !== 'ALL').sort(), YRMS = 31557600000;
  async function ld() {
    if (X.d || X.err) return;
    const j = await fetchJson('analytics');
    if (j) X.d = j; else X.err = true;
  }
  function mu(a, b) {
    const A = fr(a), B = fr(b), md = massDelta(a, b), sh = f => BASE + ((f.e_eff ?? f.e) - BASE) * f.n / (f.n + 3), ea = sh(A) + md.pts * 0.42, eb = sh(B) - md.pts * 0.42, p = 1 / (1 + 10 ** ((eb - ea) / 400)), L = X.d.league;
    const dv = A.div === B.div ? A.div : ((A.divs || []).map(d => d[0]).find(d => (B.divs || []).some(e => e[0] === d) && !['Catch Weight', 'Open Weight', 'Outros'].includes(d)) || 'ALL'), bm = X.d.divisions[dv] || X.d.divisions.ALL;
    const mp = (at, df) => {
      const k = 5, sw = sum(at.w), sl = sum(df.l), lg = L.k100 || 1;
      const v = bm.m.map((s, i) => { s = Math.max(s, .01); return ((at.w[i] + k * s) / (sw + k)) * ((df.l[i] + k * s) / (sl + k)) / s; });
      const tilt = Math.min(1.35, Math.max(.75, Math.sqrt((at.dli || 100) / 100) * Math.sqrt((df.kas || lg) / lg)));
      v[0] *= tilt; const z = sum(v); return v.map(x => x / z);
    };
    return {a, b, A, B, ea, eb, p, dv, ma: mp(A, B), mb: mp(B, A)};
  }
  const p0f = v => (v * 100).toFixed(0) + '%';
  function verdict(m) {
    const {A, B, p} = m, an = nm(m.a), bn = nm(m.b), L = X.d.league, fav = p >= .5 ? [an, p] : [bn, 1 - p], mx = fav[1], o = [], now = Date.now();
    o.push(mx < .55 ? T(`Near coin flip: ${pc(p)} for ${an} against ${pc(1 - p)} for ${bn}.`, `Confronto praticamente equilibrado: ${pc(p)} para ${an} contra ${pc(1 - p)} para ${bn}.`)
      : T(`${fav[0]} is the favorite (${pc(mx)}), with ${mx < .65 ? 'a slight' : mx < .8 ? 'a clear' : 'a big'} edge in ELO.`, `${fav[0]} é o favorito (${pc(mx)}), com vantagem ${mx < .65 ? 'ligeira' : mx < .8 ? 'clara' : 'grande'} no ELO.`));
    if (A.opp && B.opp && Math.abs(A.opp - B.opp) >= 40) {
      const s = A.opp > B.opp ? [an, A, bn, B] : [bn, B, an, A];
      o.push(T(`${s[0]} faced tougher opposition (average rival ELO ${Math.round(s[1].opp)} vs ${Math.round(s[3].opp)}).`, `${s[0]} enfrentou rivais mais fortes (ELO médio ${Math.round(s[1].opp)} contra ${Math.round(s[3].opp)}).`));
    }
    const pw = (f, n) => f.sl >= 400 && f.ss ? T(`${n} lands a knockdown about every ${Math.round(f.ss)} significant strikes (UFC average: one every ${Math.round(L.spk)}); DLI ${f.dli}.`, `${n} acerta um knockdown a cada ${Math.round(f.ss)} golpes significativos, em média (média da UFC: 1 a cada ${Math.round(L.spk)}); DLI ${f.dli}.`)
      : T(`${n}: too few recorded strikes to judge power.`, `${n}: poucos golpes registrados para julgar a pegada.`);
    o.push(pw(A, an)); o.push(pw(B, bn));
    return `<p>${o.join('</p><p>')}</p>`;
  }
  const slot = s => {
    const id = X[s], p = S.F.get(id);
    return `<div class="card" style="padding:.8rem 1rem"><div class="mu sm">${s === 'a' ? T('Fighter A', 'Lutador A') : T('Fighter B', 'Lutador B')}</div>${p ? `<div class="sel">${av(id, p.name, 'sm')}<b>${esc(p.name)}</b><button data-xc="${s}">×</button></div>` : `<input data-xq="${s}" type="search" placeholder="${T('Search a fighter…', 'Buscar lutador…')}"><div class="res" id="xr${s}"></div>`}</div>`;
  };
  function tMatch() {
    let h = `<div class="xs">${slot('a')}${slot('b')}</div>`;
    const A = fr(X.a), B = fr(X.b);
    if (!A || !B) return h + `<p class="empty">${T('Pick two fighters to see the X-ray.', 'Escolha dois lutadores para ver o Raio-X.')}</p>`;
    if (X.a === X.b) return h + `<p class="empty">${T('Pick two different fighters.', 'Escolha dois lutadores diferentes.')}</p>`;
    const m = mu(X.a, X.b), {p} = m, kn = ['KO/TKO', T('Submission', 'Finalização'), T('Decision / other', 'Decisão / outros')], L = X.d.league;
    const oa = [m.ma[0], m.ma[1], m.ma[2] + m.ma[3]].map(x => x * p), ob = [m.mb[0], m.mb[1], m.mb[2] + m.mb[3]].map(x => x * (1 - p));
    const rec = f => `${sum(f.w)}-${sum(f.l)}-${f.d}`;
    h += `<h2>${T('Win probability', 'Probabilidade de vitória')}</h2><div class="card" style="padding:1rem 1.1rem"><div class="pb"><i style="flex:${p};background:var(--gd)">${pc(p)}</i><i style="flex:${1 - p};background:var(--cb)">${pc(1 - p)}</i></div>
    <div class="sr"><span style="color:var(--gd)">${esc(nm(X.a))}</span><span></span><span style="color:var(--cb)">${esc(nm(X.b))}</span></div>
    <p class="mu sm">${T('From the opposition-adjusted ELO', 'Calculada pelo ELO ajustado ao nível de oposição')}: ${Math.round(m.ea)} vs ${Math.round(m.eb)}.</p></div>
    <h2>${T('X-ray of the indices', 'Raio-X dos índices')}</h2><div class="card" style="padding:.8rem 1.1rem">
    ${sr(T('ELO now', 'ELO atual'), Math.round(A.e), Math.round(B.e))}${sr(T('ELO peak', 'ELO máximo'), Math.round(A.pk), Math.round(B.pk))}${sr(T('Average rival ELO', 'ELO médio dos rivais'), f1(A.opp), f1(B.opp))}${sr(T('Best 3 wins (rival ELO)', '3 melhores vitórias (ELO do rival)'), f1(A.qw), f1(B.qw))}
    ${A.tf != null || B.tf != null ? sr(T('Title fights (Won / Fought)', 'Cinturão (Vitórias / Disputas)'), `${A.tw || 0} / ${A.tf || 0}`, `${B.tw || 0} / ${B.tf || 0}`) : ''}
    ${sr('DLI', A.dli ?? '—', B.dli ?? '—', A.dli || 0, B.dli || 0)}${sr(T('Knockdowns / 100 strikes', 'Knockdowns / 100 golpes'), f2(A.ks), f2(B.ks), A.ks || 0, B.ks || 0)}
    ${sr(T('Chin: KD suffered / 100 absorbed', 'Queixo: KD sofridos / 100 recebidos'), f2(A.kas), f2(B.kas))}${sr(T('Finish rate in wins', 'Taxa de finalização nas vitórias'), A.fin == null ? '—' : p0f(A.fin), B.fin == null ? '—' : p0f(B.fin), A.fin || 0, B.fin || 0)}${sr(T('Record (W-L-D)', 'Cartel (V-D-E)'), rec(A), rec(B))}</div>
    <h2>${T('How it should end', 'Como deve terminar')}</h2><div class="card" style="padding:.8rem 1.1rem">${kn.map((k, i) => sr(k, pc(oa[i]), pc(ob[i]), oa[i], ob[i])).join('')}</div>
    <h2>${T('Verdict', 'Parecer')}</h2><div class="card" style="padding:.8rem 1.1rem">${verdict(m)}</div>`;
    return h;
  }
  const tRank = () => `<div class="seg"><button data-xrk="elo" class="${X.rk === 'elo' ? 'on' : ''}">ELO</button><button data-xrk="dli" class="${X.rk === 'dli' ? 'on' : ''}">${T('Power punchers (DLI)', 'Pegadores (DLI)')}</button></div>
  <div class="ctl"><label>${T('Division', 'Divisão')}<select data-xf="div"><option value="ALL"${X.div === 'ALL' ? ' selected' : ''}>${T('All divisions', 'Todas as divisões')}</option>${dvs().map(d => `<option${d === X.div ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
  <label>${T('Minimum fights', 'Mínimo de lutas')}<input data-xf="min" type="number" min="1" value="${X.min}"></label>
  <label>${T('Active in the last N years (0 = all)', 'Ativo nos últimos N anos (0 = todos)')}<input data-xf="act" type="number" min="0" value="${X.act}"></label></div><div id="xl"></div>`;
  function fillRank() {
    const cut = X.act ? new Date(Date.now() - X.act * YRMS).toISOString().slice(0, 10) : '', dl = X.rk === 'dli', isHist = X.act === 0;
    const r = Object.entries(X.d.fighters).filter(([i, f]) => isDivElig(i, X.div, isHist, f.n) && f.n >= X.min && (!cut || f.last >= cut)).filter(([i, f]) => (!dl || ((f.sl || 0) >= X.msig && f.dli != null))).sort((x, y) => dl ? y[1].dli - x[1].dli : (isHist ? y[1].e - x[1].e : (y[1].e_eff ?? y[1].e) - (x[1].e_eff ?? x[1].e))).slice(0, 60);
    $('#xl').innerHTML = r.length ? r.map(([id, f], i) => `<a class="card rk" href="#/fighter/${id}"><span class="ring"><span>${i + 1}</span></span><span class="nm">${S.me.fav[id] ? '★ ' : ''}${esc(nm(id))}<small>${dl ? `${f.kd} KD / ${f.sl} sig` : `${sum(f.w)}-${sum(f.l)}-${f.d}, ${T('avg rival', 'rival médio')} ${Math.round(f.opp || 0)}`}</small></span><span class="rt">${dl ? f.dli : Math.round(isHist ? f.e : (f.e_eff ?? f.e))}<small>${dl ? f2(f.ks) + ' KD/100' : T('peak', 'máx') + ' ' + Math.round(f.pk)}</small></span></a>`).join('') : `<p class="empty">${T('No fighter matches these filters.', 'Nenhum lutador com esses filtros.')}</p>`;
  }
  function tDiv() {
    const D = X.d.divisions, ks = dvs(), C = ['var(--gd)', 'var(--cb)', 'var(--mu)', 'var(--ln)'], KN = ['KO/TKO', T('Sub', 'Final.'), T('Dec', 'Dec.'), T('Other', 'Outro')];
    const card = (k, d) => `<div class="card" style="padding:.8rem 1.1rem"><div style="display:flex;justify-content:space-between"><b>${k === 'ALL' ? T('All UFC', 'Toda a UFC') : esc(k)}</b><span class="mu sm">${d.n} ${T('fights', 'lutas')}</span></div>
    <div class="stk">${d.m.map((v, i) => `<i style="flex:${v};background:${C[i]}"></i>`).join('')}</div><div class="xg">${d.m.map((v, i) => `<span>${KN[i]} <b>${p0f(v)}</b></span>`).join('')}</div></div>`;
    return card('ALL', D.ALL) + ks.map(k => card(k, D[k])).join('');
  }
  function draw() {
    const el = $('#xr'); if (!el) return;
    if (X.err || !X.d) { el.innerHTML = `<p class="empty">${T('analytics.json not found.', 'analytics.json não encontrado.')}</p>`; return; }
    const tb = (k, l) => `<button data-xt="${k}" class="${X.tab === k ? 'on' : ''}">${l}</button>`;
    el.innerHTML = `<div class="seg">${tb('xray', T('X-Ray: matchup', 'Raio-X: confronto'))}${tb('rank', T('Analytic rankings', 'Rankings analíticos'))}${tb('div', T('Outcomes by division', 'Desfechos por divisão'))}</div>` + ({xray:tMatch, rank:tRank, div:tDiv}[X.tab])();
    if (X.tab === 'rank') fillRank();
    const m = $('#m');
    m.onclick = e => {
      const t = e.target.closest('[data-xt],[data-xp],[data-xc],[data-xrk]'); if (!t) return;
      const d = t.dataset;
      if (d.xt) { X.tab = d.xt; draw(); }
      else if (d.xp) { const [s, id] = d.xp.split(':'); X[s] = id; draw(); }
      else if (d.xc) { X[d.xc] = ''; draw(); }
      else if (d.xrk) { X.rk = d.xrk; draw(); }
    };
    m.oninput = e => {
      const q = e.target.closest('[data-xq]');
      if (q) {
        const s = q.dataset.xq, t = q.value.toLowerCase().trim(), r = $('#xr' + s);
        if (r) r.innerHTML = t ? [...S.F.values()].filter(f => X.d.fighters[f.id] && (f.name + ' ' + f.nick).toLowerCase().includes(t)).slice(0, 6).map(f => `<button data-xp="${s}:${f.id}"><span>${esc(f.name)}</span><span class="mu">${esc(f.record)}</span></button>`).join('') : '';
        return;
      }
      const f = e.target.closest('[data-xf]'); if (!f) return;
      const k = f.dataset.xf; X[k] = f.type === 'number' ? (+f.value || 0) : f.value;
      if (X.tab === 'rank') fillRank(); else draw();
    };
  }
  async function vXray(a, b) {
    if (a) X.a = mid(a); if (b) X.b = mid(b);
    M(`<h1>${T('Statistics Lab', 'Laboratório Estatístico')}</h1><div id="xr"><p class="mu">${T('Loading analytics…', 'Carregando análises…')}</p></div>`);
    await ld(); draw();
  }
  /* Fase 3: mesma renderização, mas dentro do #xr que já existe na página
     (aba Raio-X do Simulador) — não chama M() nem troca de tela. */
  xrayInto = async (a, b) => { if (a) X.a = mid(a); if (b) X.b = mid(b); await ld(); draw(); };
  window.XT = () => [['xray', T('X-Ray', 'Raio-X')]];
  window.XV = {xray: vXray};
})();

/* ======== MÓDULO CHECAGEM DE DECISÕES ("ROUBO?") ======== */
(function() {
  const R = {d:null, m:null, idx:null};
  const COL = ['var(--win)', 'var(--mu)', 'var(--gd)', 'var(--loss)'];
  const lbl = () => [T('Stats agree', 'Números concordam'), T('Close fight', 'Luta apertada'), T('Questionable', 'Questionável'), T('Possible robbery', 'Possível roubo')];
  const kindN = k => ({u:T('unanimous', 'unânime'), s:T('split', 'dividida'), m:T('majority', 'majoritária')})[k] || '';
  window.XLOAD = async () => {
    if (R.d) return;
    const j = await fetchJson('decisions');
    if (j) { R.d = j.fights; R.m = j.model; }
  };
  const byId = () => R.idx || (R.idx = new Map(S.fg.map(f => [f.id, f])));
  window.XB = f => {
    const d = R.d && R.d[f.id]; if (!d) return '';
    const c = d[1];
    return c >= 2 ? `<span class="tag" style="background:${COL[c]};color:#000">${lbl()[c]}</span>` : `<span class="mu sm">${c === 0 ? '✓ ' : ''}${lbl()[c]}</span>`;
  };
  window.XS = f => {
    const d = R.d && R.d[f.id]; if (!d) return '';
    const [po, c, k, sc, rs] = d, w = f.res === 'a' ? 'a' : 'b', l = w === 'a' ? 'b' : 'a', wn = name(f[w]), ln = name(f[l]);
    return `<div class="card" style="padding:.8rem 1.1rem;margin-bottom:.8rem"><div style="display:flex;justify-content:space-between;gap:.6rem;align-items:center"><b>${T('Decision check', 'Checagem da decisão')}</b><span class="tag" style="background:${COL[c]};color:#000">${lbl()[c]}</span></div>
    <p class="mu sm" style="margin:.4rem 0">${T('Decision', 'Decisão')} ${kindN(k)}${sc ? `. ${T('Judges', 'Juízes')}: ${esc(sc.replace(/,/g, ', '))}` : ''}.</p>
    <div class="pb"><i style="flex:${po};background:var(--gd)">${pc(po)}</i><i style="flex:${1 - po};background:var(--cb)">${pc(1 - po)}</i></div>
    <div class="sr"><span style="color:var(--gd)">${esc(wn)}</span><span></span><span style="color:var(--cb)">${esc(ln)}</span></div></div>`;
  };
  window.XL = () => {
    const h2 = `<h2>${T('Decision check: possible robberies', 'Checagem de decisões: possíveis roubos')}</h2>`;
    if (!R.d) return h2 + `<div class="card" style="padding:.8rem 1.1rem"><p class="mu sm">${T('decisions.json not found.', 'decisions.json não encontrado.')}</p></div>`;
    const top = Object.entries(R.d).filter(([i, d]) => d[1] === 3).sort((a, b) => a[1][0] - b[1][0]).slice(0, 15);
    return h2 + `<div class="card" style="padding:.6rem 1.1rem"><b>${T('Biggest suspected robberies (by the numbers)', 'Maiores suspeitas de roubo (pelos números)')}</b>
    ${top.map(([id, d]) => { const f = byId().get(id); if (!f) return ''; const w = f.res === 'a' ? f.a : f.b, l = f.res === 'a' ? f.b : f.a; return `<div class="h" style="grid-template-columns:1fr auto"><span><a href="#/event/${f.ev}/${id}"><b>${esc(name(w))}</b></a> ${T('beat', 'venceu')} ${esc(name(l))}<br><span class="mu sm">${fmt(f.date)}, ${esc(f.method)}</span></span><b class="dn">${pc(1 - d[0])}</b></div>`; }).join('')}</div>`;
  };
  window.XP = id => '';
})();
