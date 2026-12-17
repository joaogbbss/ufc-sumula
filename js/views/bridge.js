/* js/views/bridge.js — Ponte da Glória.
   Travessia visual da divisão: 20 portões do WHR Atual, do #20 ao #1.
   Cada portão é um card com foto grande, retrato 3x4, ameaças (derivadas
   das métricas do analytics), estilo e maiores vitórias. Com um entrante
   escolhido, cada portão mostra a chance dele de passar (logística WHR). */
import { $, M, S, T, U, YR, esc, fmt, ini, mid, photoOf, styLabel } from '../state.js';
import { getE, isDivElig, physDecay } from '../models.js';
import { isOnRoster } from '../ui.js';

const DIVS = ['Heavyweight', 'Light Heavyweight', 'Middleweight', 'Welterweight',
  'Lightweight', 'Featherweight', 'Bantamweight', 'Flyweight',
  "Women's Bantamweight", "Women's Flyweight", "Women's Strawweight"];

/* Ameaças: percentil dentro do próprio top 20 da divisão. Só entra selo
   forte (percentil >= 65); completa com os melhores disponíveis. */
function threats(an, pool) {
  if (!an) return [];
  const pct = key => {
    const vals = pool.map(x => x[key]).filter(v => v != null).sort((a, b) => a - b);
    if (!vals.length || an[key] == null) return 0;
    return vals.filter(v => v <= an[key]).length / vals.length;
  };
  const cand = [
    { p: pct('k100'), t: T('Heavy hands', 'Mão pesada'), d: `${an.kd || 0} knockdowns · DLI ${an.dli ?? '—'}` },
    { p: pct('sub15'), t: T('Submission threat', 'Ameaça de finalização'), d: `${(an.sub15 ?? 0).toFixed(2)} ${T('att/15min', 'tent./15min')} · ${an.w?.[1] || 0} ${T('subs', 'finalizações')}` },
    { p: pct('gt'), t: T('Ground danger', 'Perigo no solo'), d: `${(an.gt ?? 0).toFixed(1)}/min` },
    { p: pct('opa_s'), t: T('Adjusted striking', 'Trocação ajustada'), d: `OPA™ ${(an.opa_s ?? 0) >= 0 ? '+' : ''}${an.opa_s ?? 0}/min` },
    { p: pct('chin'), t: T('Granite chin', 'Queixo de granito'), d: `${T('Chin index', 'Índice de queixo')} ${an.chin ?? '—'}/100` },
    { p: pct('stam'), t: T('Endless cardio', 'Cardio infinito'), d: `${Math.round((an.stam ?? 0) * 100)}%` },
    { p: pct('fin'), t: T('Finisher', 'Definidor'), d: `${Math.round((an.fin ?? 0) * 100)}% ${T('of wins by finish', 'das vitórias por interrupção')}` },
    { p: pct('opa_g'), t: T('Wrestling pressure', 'Pressão de quedas'), d: `OPA™ ${(an.opa_g ?? 0) >= 0 ? '+' : ''}${an.opa_g ?? 0}/15min` },
  ].sort((a, b) => b.p - a.p);
  const strong = cand.filter(c => c.p >= .65).slice(0, 3);
  return strong.length >= 2 ? strong : cand.slice(0, 3);
}

function bestWins(E, id) {
  const N = E.N.get(id) || [], byF = new Map(N.map(n => [n.f, n])), out = [];
  for (const f of S.fg) {
    const a = mid(f.a.id) === id, b = mid(f.b.id) === id;
    if (!a && !b) continue;
    if (f.res !== (a ? 'a' : 'b')) continue;
    const n = byF.get(f.id); if (!n) continue;
    out.push({ o: a ? f.b : f.a, date: f.date, method: f.method, q: Math.round(1500 + U * n.gs[0].o.r) });
  }
  return out.sort((x, y) => y.q - x.q).slice(0, 3);
}

export function vBridge(divArg, entrantArg) {
  const dv = DIVS.includes(divArg) ? divArg : (DIVS.includes(S.div) ? S.div : 'Lightweight');
  const E = getE('ALL'), P = S.P;
  const cut = P.act ? new Date(Date.now() - P.act * YR).toISOString().slice(0, 10) : '';
  const pool = E.rows
    .filter(x => x.n >= P.min && (!cut || x.last >= cut) && isDivElig(x.id, dv, false, x.n) && (!S.ros || isOnRoster(x.id)))
    .map(x => ({ ...x, v: x.cur - physDecay(x.id).pen }))
    .sort((a, b) => b.v - a.v);
  /* O campeão oficial é sempre o último portão (o trono), mesmo que o WHR
     de outro seja maior: 19 portões do WHR Atual + o campeão no fim. */
  const champId = S.urk?.divisions?.[dv]?.champ?.id;
  const champRow = champId ? (pool.find(x => x.id === champId)
    || (E.RM.get(champId) ? { ...E.RM.get(champId), v: E.RM.get(champId).cur - physDecay(champId).pen } : null)) : null;
  const contenders = pool.filter(x => x.id !== champId).slice(0, champRow ? 19 : 20);
  const top = champRow ? [champRow, ...contenders] : contenders; // trono + desafiantes
  const gates = [...contenders].reverse().concat(champRow ? [champRow] : []); // #20..#2 -> campeão
  const ans = top.map(x => S.an?.fighters?.[x.id]).filter(Boolean);
  const entrants = pool.filter(x => x.id !== champId).slice(19, 70);
  const entrant = entrants.find(x => x.id === entrantArg) || null;

  /* Foto grande só quando existe OUTRA foto além do retrato 3x4 (headshot):
     foto verificada (S.pu) diferente da img da ficha. Sem outra, o lutador
     aparece só no retrato 3x4 dentro do portão — nada de duplicar a mesma. */
  const photos = id => {
    const p = S.F.get(id) || {}, alt = S.pu?.[mid(id)] || null;
    const portrait = p.img || alt || null;
    const big = alt && portrait && alt !== portrait ? alt : null;
    return { portrait, big };
  };

  const gateHtml = (x, gi) => {
    const pos = gi === 19 ? 1 : 20 - gi, p = S.F.get(x.id) || {}, rk = S.urk?.fighters?.[x.id];
    const tier = pos === 1 ? 'throne' : pos <= 5 ? 'marble' : pos <= 10 ? 'torch' : 'stone';
    const { portrait, big } = photos(x.id);
    return `<div class="fp-gate ${tier}" data-gi="${gi}">
      <div class="fp-frame">
        <div class="fp-arch">${pos === 1 ? '👑 ' + T('The Throne', 'O Trono') : T('Gate', 'Portão') + ' ' + (gi + 1) + ' · #' + pos}</div>
        <div class="fp-figure">${big
          ? `<img class="big" src="${esc(big)}" alt="${esc(p.name || '')}" loading="lazy" onerror="this.remove()">`
          : portrait
            ? `<img class="portrait" src="${esc(portrait)}" alt="${esc(p.name || '')}" loading="lazy" onerror="this.remove()">`
            : `<span class="fp-ini">${esc(ini(p.name || '?'))}</span>`}</div>
        <div class="fp-name"><h2>${esc(p.name || x.id)}</h2>
        <p>${p.nick ? '“' + esc(p.nick) + '” · ' : ''}${x.w}-${x.l}-${x.d} UFC · WHR <b>${Math.round(x.v)}</b>${rk?.cur_rank != null ? ` · ${T('Official', 'Oficial')} ${rk.cur_rank === 0 ? '👑' : '#' + rk.cur_rank}` : ''}</p></div>
      </div>
    </div>`;
  };

  M(`<div class="bridge-head">
      <h1>${T('Bridge of Glory', 'Ponte da Glória')}</h1>
      <p class="mu">${T('First person: scroll to walk the bridge, gate by gate, from #20 to the throne — WHR Current.', 'Primeira pessoa: role pra andar pela ponte, portão por portão, do #20 ao trono — WHR Atual.')}</p>
      <div class="ctl">
        <label>${T('Division', 'Divisão')}<select id="bdv">${DIVS.map(d => `<option${d === dv ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
        <label>${T('Entrant', 'Entrante')}<select id="bent"><option value="">${T('— just walk the bridge —', '— só atravessar —')}</option>${entrants.map(x => `<option value="${x.id}"${entrant && x.id === entrant.id ? ' selected' : ''}>${esc(S.F.get(x.id)?.name || x.id)} (${Math.round(x.v)})</option>`).join('')}</select></label>
      </div>
    </div>
    <div class="fp-wrap" id="fpwrap">
      <div class="fp-stage" id="fpstage">
        <div class="fp-glow"></div><div class="fp-deck"></div>
        <div class="fp-rail l"></div><div class="fp-rail r"></div>
        ${gates.map(gateHtml).join('')}
        <div class="fp-hud"><span id="fplabel">${T('Entrance', 'Entrada')}</span><div class="fp-bar"><i id="fpbar"></i></div><span id="fpcount">0/20</span></div>
        <div class="fp-nav"><button id="fpnext" title="${T('Next gate', 'Próximo portão')}">↑</button><button id="fpprev" title="${T('Previous gate', 'Portão anterior')}">↓</button></div>
        <div class="fp-panel" id="fppanel"></div>
      </div>
    </div>`);

  const go = () => { location.hash = '#/lutadores/ponte/' + encodeURIComponent($('#bdv').value) + ($('#bent').value ? '/' + $('#bent').value : ''); };
  $('#bdv').onchange = () => { $('#bent').value = ''; go(); };
  $('#bent').onchange = go;

  const wrap = $('#fpwrap'), panel = $('#fppanel'), bar = $('#fpbar'),
    label = $('#fplabel'), count = $('#fpcount'),
    els = [...document.querySelectorAll('.fp-gate')];
  let cur = -1, ticking = false;

  const panelHtml = gi => {
    const x = gates[gi], pos = gi === 19 ? 1 : 20 - gi, p = S.F.get(x.id) || {}, an = S.an?.fighters?.[x.id];
    const th = threats(an, ans), bw = bestWins(E, x.id);
    const wp = entrant ? 1 / (1 + Math.exp(-(entrant.v - x.v) / U)) : null;
    const next = gates[gi + 1];
    return `${an?.sty ? `<p class="gate-style">${esc(styLabel(an.sty))}${p.team ? ' · ' + esc(p.team) : ''}${p.country ? ' · ' + esc(p.country) : ''}</p>` : ''}
      <div class="gate-threats">${th.map(t => `<span class="threat"><b>${esc(t.t)}</b><small>${esc(t.d)}</small></span>`).join('')}</div>
      ${bw.length ? `<p class="fp-wins">${T('Greatest wins', 'Maiores vitórias')}: ${bw.map(w => `<b>${esc(S.F.get(mid(w.o.id))?.name || w.o.name)}</b> (${fmt(w.date)})`).join(' · ')}</p>` : ''}
      <div class="fp-foot">
        ${wp != null ? `<span class="gate-odds ${wp >= .5 ? 'up' : 'dn'}">${esc(S.F.get(entrant.id)?.name || '')}: <b>${Math.round(wp * 100)}%</b> ${T('to pass this gate', 'pra passar deste portão')}</span>` : `<span class="mu sm">${T('Last fight', 'Última luta')} ${fmt(x.last)}</span>`}
        ${next ? `<span class="mu sm">${T('Next gate', 'Próximo portão')}: +${Math.max(0, Math.round(next.v - x.v))} WHR</span>` : `<span class="mu sm">🏆 ${T('Glory.', 'Glória.')}</span>`}
        <a class="btn" href="#/fighter/${x.id}">${T('Profile', 'Ficha')}</a>
      </div>`;
  };

  const render = () => {
    ticking = false;
    const r = wrap.getBoundingClientRect();
    const total = wrap.offsetHeight - innerHeight;
    const prog = Math.min(1, Math.max(0, -r.top / Math.max(1, total))); // 0..1 da travessia
    const at = prog * 19; // posição contínua entre portões
    els.forEach((el, gi) => {
      const d = gi - at; // >0 à frente, <0 já passou
      if (d < -0.9 || d > 5) { el.style.opacity = '0'; el.style.visibility = 'hidden'; return; }
      const scale = d >= 0 ? 1 / (1 + d * 0.85) : 1 + (-d) * 1.6;
      const y = d >= 0 ? -d * 46 : (-d) * 130;
      el.style.visibility = 'visible';
      el.style.transform = `translate(-50%, ${y}px) scale(${scale})`;
      el.style.opacity = String(d >= 0 ? Math.max(.12, 1 - d * .24) : Math.max(0, 1 + d * 1.5));
      el.style.zIndex = String(20 - Math.abs(Math.round(d)));
      el.style.filter = d > 1.6 ? `blur(${Math.min(3, (d - 1.6) * 1.4)}px)` : '';
    });
    const gi = Math.min(19, Math.max(0, Math.round(at)));
    bar.style.width = (prog * 100) + '%';
    if (gi !== cur) {
      cur = gi;
      const pos = gi === 19 ? 1 : 20 - gi;
      label.textContent = pos === 1 ? T('The Throne', 'O Trono') : `${T('Gate', 'Portão')} ${gi + 1} · #${pos}`;
      count.textContent = `${gi + 1}/20`;
      panel.innerHTML = panelHtml(gi);
    }
  };
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(render); } };
  addEventListener('scroll', onScroll, { passive: true });
  const jump = dir => {
    const total = wrap.offsetHeight - innerHeight;
    const target = wrap.offsetTop + total * (Math.min(19, Math.max(0, cur + dir)) / 19);
    scrollTo({ top: target, behavior: 'smooth' });
  };
  $('#fpnext').onclick = () => jump(1);
  $('#fpprev').onclick = () => jump(-1);
  render();
}
