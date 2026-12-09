/* js/views/events.js — Fase 2 (ES Modules). Telas Eventos e Evento. */
import { $, M, S, T, av, empty, esc, fmt, lb, mid, name, num, saveMe } from '../state.js';
import { ensureFightDetail } from '../data.js';
import { ensureCards, pbest, pc, probs, lastName, rdTot } from '../models.js';
import { drawUp, scoreCtl, upRound, upxToggle } from '../ui.js';
import { liveCompFor, liveFocusIndex, liveFocusToggleText, liveMetaHtml, liveProbFromScorecard, liveSlotHtml, liveStatusFor, liveTodayStr, paintLive, paintLiveStats, preloadLiveDetails, refreshLive, slotKey, startLivePolling, toggleLiveFocus } from '../live.js';
import { valterPitacoHtml, paintValterColumn } from '../valter.js';

export const fmtOdd = o => o == null ? '' : (o > 0 ? '+' + o : String(o));

export function fightMktTag(f) {
  const m = S.mkt?.fights?.[f.id]; if (!m) return '';
  const [oa, ob, pa, rka, rkb] = m, rk = (rka != null || rkb != null) ? `<span>Rk: ${rka != null ? (rka === 0 ? 'C' : '#' + rka) : 'NR'} vs ${rkb != null ? (rkb === 0 ? 'C' : '#' + rkb) : 'NR'}</span>` : '';
  return `<span>Odds: <b>${fmtOdd(oa)}</b> / <b>${fmtOdd(ob)}</b> (${Math.round(pa * 100)}%)</span>${rk}`;
}

/* Cliques do bloco de próximos eventos: expandir Raio-X, pontuar rounds e palpites. */
export function wireUpClicks() {
  $('#m').onclick = e => {
    const ux = e.target.closest('[data-upx]'), rd = e.target.closest('[data-rd]');
    if (ux) return upxToggle(ux.dataset.upx);
    if (rd) return upRound(rd.dataset.rd);
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    const [ev, ia, ib, sd] = b.dataset.pick.split(':'), k = `${ev}:${ia}:${ib}`;
    const E = S.up.find(x => x.id === ev), L = S.me.log[k] || (S.me.log[k] = {date:E?.date, a:ia, b:ib});
    L.pick = L.pick === sd ? null : sd;
    saveMe(); drawUp();
  };
}

export function vEvents() {
  M(`<h1>${T('Events', 'Eventos')}</h1>${S.up.length ? `<div id="up"><p class="mu">${T('Computing predictions…', 'Calculando previsões…')}</p></div><h2>${T('Past events', 'Eventos passados')}</h2>` : ''}<input id="q" type="search" placeholder="${T('Search event, city or year', 'Buscar evento, cidade ou ano')}" aria-label="search"><div id="l" style="margin-top:1rem"></div>`);
  const draw = () => {
    const q = $('#q').value.toLowerCase();
    const r = S.ev.filter(e => (e.name + ' ' + e.location + ' ' + e.date).toLowerCase().includes(q));
    $('#l').innerHTML = r.length ? r.map(e => {
      const d = new Date(e.date + 'T00:00');
      return `<a class="card ev" href="#/event/${e.id}"><b class="day">${d.getDate()}</b><span class="en">${esc(e.name)}</span><span class="mu sm">${d.toLocaleDateString(S.pt ? 'pt-BR' : 'en-US', {month:'short', year:'numeric'})}, ${esc(e.location)}</span></a>`;
    }).join('') : empty();
  };
  $('#q').oninput = draw; draw();
  if (S.up.length) {
    setTimeout(drawUp, 30);
    wireUpClicks();
  }
}

/* Fase 3 — Pilar Central: Previsões. Só o bloco de próximos eventos, com as
   probabilidades dos modelos e os palpites (o mesmo #up da tela de Eventos). */
export function vPrevisoes() {
  M(`<h1>${T('Predictions', 'Previsões')}</h1>${S.up.length ? `<p class="mu sm">${T('Model probabilities for every upcoming fight — pick a winner and score the rounds live.', 'Probabilidades dos modelos para cada luta futura — escolha um vencedor e pontue os rounds ao vivo.')}</p><div id="up"><p class="mu">${T('Computing predictions…', 'Calculando previsões…')}</p></div>` : `<p class="empty">${T('No upcoming events yet.', 'Ainda não há eventos futuros.')}</p>`}`);
  if (S.up.length) {
    setTimeout(drawUp, 30);
    wireUpClicks();
  }
}

/* Placar do usuário conjugado com o ao vivo: mostra o placar dele
   (scorecard manual, S.me.log) e a probabilidade PELO PLACAR DELE —
   separada e rotulada, nunca misturada com a probabilidade pré-luta
   dos modelos nem apresentada como oficial (fórmula em
   liveProbFromScorecard, js/live.js). Sem rounds pontuados, nada
   aparece. Com o resultado oficial confirmado (Encerrada), o placar
   fica só como registro, sem a probabilidade ao vivo. */
export function userScoreHtml(e, f, i, ia, ib, k, pr) {
  const L = S.me.log[k], rds = L?.rds;
  const t = rdTot(rds || []);
  if (!t.n) return '';
  const la = lastName(f.a.name), lb = lastName(f.b.name);
  const head = `<p style="margin:.6rem 0 .1rem"><b>${esc(T('Your scorecard', 'Seu placar'))}: ${esc(la)} ${t.a} – ${t.b} ${esc(lb)}</b> <span class="mu sm">(${t.n}/${f.title || i === 0 ? 5 : 3} ${T('rounds', 'rounds')})</span></p>`;
  const st = liveStatusFor(f, liveCompFor(i));
  if (st?.state === 'post') return head + `<p class="mu sm" style="margin:0">${esc(T('kept as a record — the official result above stands', 'fica como registro — vale o resultado oficial acima'))}</p>`;
  const lv = pr ? liveProbFromScorecard(pr.pB, rds) : null;
  if (!lv) return head;
  const pA = lv.p;
  return head + `<div class="fav" role="img" aria-label="${pc(pA)} / ${pc(1 - pA)}"><i style="width:${(pA * 100).toFixed(1)}%"></i></div><div class="fvl"><b style="color:var(--gd)">${pc(pA)}</b><span class="mu">${esc(T('Live odds by your scorecard (not official)', 'Probabilidade pelo seu placar (não oficial)'))}</span><b style="color:var(--cb)">${pc(1 - pA)}</b></div>`;
}

/* Fase 3 — Pilar Central: Probabilidade ao vivo. O próximo evento, luta a
   luta, com a probabilidade dos modelos e o scorecard round a round.
   Ao Vivo de verdade (js/live.js): o selo de status de cada luta traz o
   resultado oficial da ESPN (polling de 30 s só com a tela aberta) —
   o scorecard manual e as probabilidades não mudam. Em dia de evento,
   foco estilo Tapology: só a luta atual em destaque (ao vivo, ou a
   próxima a acontecer, ou a principal se todas terminaram); o resto
   do card fica escondido atrás de "Ver card completo" (os nós
   continuam existindo — o polling e o scorecard não param). O botão
   "Atualizar agora" existe no topo E fixo no canto inferior esquerdo
   (o "↑" fica no direito) — os dois chamam refreshLive(e), sem
   re-renderizar e sem apagar o placar. */
export function vAoVivo() {
  const e = S.up[0];
  if (!e) return M(`<h1>${T('Live probabilities', 'Probabilidade ao vivo')}</h1><p class="empty">${T('No upcoming events yet.', 'Ainda não há eventos futuros.')}</p>`);
  if (S.cdj === undefined) { S.cdj = null; ensureCards().then(() => { if (location.hash.includes('ao-vivo')) vAoVivo(); }).catch(() => {}); }
  const isDay = e.date === liveTodayStr();
  const focus = isDay ? liveFocusIndex(e) : -1;
  const rows = e.fights.map((f, i) => {
    const ia = mid(f.a.id), ib = mid(f.b.id), k = `${e.id}:${ia}:${ib}`, pr = probs(ia, ib, f.div), pb = pr ? pbest(pr) : 0;
    const hidden = isDay && focus >= 0 && e.fights.length > 1 && i !== focus;
    return `<div class="card fight${hidden ? ' live-hidden' : ''}"><div class="live-slot" data-live="${slotKey(e, f)}">${liveSlotHtml(e, f, i)}</div><div class="fx"><a class="fa" href="#/fighter/${ia}">${av(ia, f.a.name, 'sm')}<span>${esc(f.a.name)}</span></a><span class="ring"><span>VS</span></span><a class="fa" href="#/fighter/${ib}"><span>${esc(f.b.name)}</span>${av(ib, f.b.name, 'sm')}</a></div>
    ${pr ? `<div class="fav" role="img" aria-label="${pc(pb)} / ${pc(1 - pb)}"><i style="width:${(pb * 100).toFixed(1)}%"></i></div><div class="fvl"><b style="color:var(--gd)">${pc(pb)}</b><span class="mu">★ ${pr.best}${pr.prov ? ` · ${T('debut est.', 'est. estreante')}` : ''}</span><b style="color:var(--cb)">${pc(1 - pb)}</b></div>` : `<p class="mu sm">${T('no rating yet', 'sem nota ainda')}</p>`}
    <div class="fi"><span>${esc(f.div)}</span>${f.title ? `<span class="tag">${T('Title', 'Cinturão')}</span>` : ''}<a class="btn sm" href="#/xray/${ia}/${ib}">${T('Stats', 'Estatísticas')}</a></div><div class="live-stats-slot" data-live-stats="${slotKey(e, f)}"></div><div class="valter-slot" data-valter="${slotKey(e, f)}"></div>${scoreCtl(e, f, i, ia, ib, k)}${userScoreHtml(e, f, i, ia, ib, k, pr)}</div>`;
  }).join('');
  M(`<h1>${T('Live probabilities', 'Probabilidade ao vivo')}</h1><p class="mu sm">${esc(e.name)} · ${fmt(e.date)}${e.location ? ', ' + esc(e.location) : ''} · ${T('score each round as the fight happens; the card is saved on this device', 'pontue cada round enquanto a luta acontece; o placar fica salvo neste aparelho')}</p><p id="live-meta">${liveMetaHtml()}</p><p><button class="btn sm" data-live-refresh>${T('Refresh now', 'Atualizar agora')}</button></p>${isDay && e.fights.length > 1 ? `<p style="margin:.2rem 0"><button class="btn sm" data-live-toggle>${esc(liveFocusToggleText(e))}</button></p>` : ''}${rows}<button class="btn live-refresh-fab" data-live-refresh>↻ ${esc(T('Refresh now', 'Atualizar agora'))}</button><div class="acts"><a class="btn" href="#/central/eventos">${T('Full upcoming card', 'Card completo dos próximos eventos')}</a></div>`);
  $('#m').onclick = ev => {
    const tg = ev.target.closest('[data-live-toggle]');
    if (tg) { toggleLiveFocus(e); return; }
    const rf = ev.target.closest('[data-live-refresh]');
    if (rf) { refreshLive(e); return; }
    const rd = ev.target.closest('[data-rd]');
    if (rd) { upRound(rd.dataset.rd); vAoVivo(); }
  };
  paintLive(e);
  paintLiveStats(e);
  preloadLiveDetails(e);
  startLivePolling(e);
}

export function statRows(f) {
  if (!f.totals && !f.sig) return `<p class="mu">${T('No detailed stats for this fight.', 'Sem estatísticas detalhadas para esta luta.')}</p>`;
  const tone = s => f.res === 'draw' || f.res === 'nc' ? 'var(--mu)' : f.res === s ? 'var(--win)' : 'var(--loss)';
  const row = (l, a, b) => {
    const x = num(a), y = num(b), t = x + y || 1;
    return `<div class="sr"><span>${esc(a)}</span><span class="lb">${l}</span><span>${esc(b)}</span><div class="bar"><i style="--w:${x / t * 100}%;--c:${tone('a')}"></i><i style="--w:${y / t * 100}%;--c:${tone('b')}"></i></div></div>`;
  };
  let h = '';
  for (const [src, keys] of [[f.totals, ['KD', 'Sig. str.', 'Total str.', 'Td', 'Sub. att', 'Rev.', 'Ctrl']], [f.sig, ['Head', 'Body', 'Leg', 'Distance', 'Clinch', 'Ground']]]) {
    if (src) for (const k of keys) if (src.a?.[k] !== undefined) h += row(lb(k), src.a[k], src.b[k]);
  }
  const rt = f.rounds?.totals || [];
  if (rt.length) h += `<h2>${T('Significant strikes by round', 'Golpes significativos por round')}</h2>` + rt.map((r, i) => row('Round ' + (i + 1), r.a?.['Sig. str.'] ?? '-', r.b?.['Sig. str.'] ?? '-')).join('');
  return (window.XS ? window.XS(f) : '') + h + (f.detail ? `<p class="mu sm">${esc(f.detail)}</p>` : '');
}

export function refGo(a) { S.refSel = a.dataset.ref; }

export function fightRow(f) {
  const w = s => f.res === 'draw' || f.res === 'nc' ? '' : (f.res === s ? 'w' : 'l');
  const side = s => `<a class="fa ${w(s)}" href="#/fighter/${mid(f[s].id)}">${s === 'a' ? av(mid(f[s].id), name(f[s]), 'sm') + ' ' : ''}${esc(name(f[s]))}${s === 'b' ? ' ' + av(mid(f[s].id), name(f[s]), 'sm') : ''}</a>`;
  const out = f.res === 'draw' ? T('Draw', 'Empate') : f.res === 'nc' ? T('No contest', 'Sem resultado') : esc(f.method);
  return `<article class="card fight" id="f${f.id}"><div class="fx">${side('a')}<span class="ring"><span>VS</span></span>${side('b')}</div>
  <div class="fi"><span>${out}</span>${f.round ? `<span>R${esc(f.round)} ${esc(f.time)}</span>` : ''}<span>${esc(f.div)}</span>${f.title ? `<span class="tag">${T('Title', 'Cinturão')}</span>` : ''}${fightMktTag(f)}${f.ref ? `<span>Ref: <a href="#/lab" data-ref="${esc(f.ref)}" onclick="refGo(this)" style="text-decoration:underline">${esc(f.ref)}</a></span>` : ''}${window.XB ? window.XB(f) : ''}<button data-f="${f.id}">${T('Stats', 'Estatísticas')}</button><button data-v="${f.id}">🎙️ ${T("Valter's take", 'Pitaco do Valter')}</button></div><div class="st"></div><div class="vt"></div></article>`;
}

export async function vEvent(id, fid) {
  const e = S.ev.find(x => x.id === id);
  if (!e) return M(empty());
  const fs = S.fg.filter(f => f.ev === id).sort((a, b) => a.ord - b.ord);
  M(`<a class="mu" href="#/events">${T('All events', 'Todos os eventos')}</a><h1>${esc(e.name)}</h1><p class="mu" style="margin-top:-.6rem">${fmt(e.date)}, ${esc(e.location)}</p><div id="valter-col"></div>${fs.map(fightRow).join('') || empty()}`);
  paintValterColumn($('#valter-col'), id); // coluna pós-card, só se for deste evento
  $('#m').onclick = async ev => {
    const vb = ev.target.closest('button[data-v]');
    if (vb) {
      const a = vb.closest('.fight'), f = fs.find(x => x.id === vb.dataset.v), vt = a.querySelector('.vt');
      if (!vt.innerHTML) {
        vt.innerHTML = `<p class="mu">${T('Loading…', 'Carregando…')}</p>`;
        await ensureFightDetail(f.id);
        vt.innerHTML = valterPitacoHtml(f) || `<p class="mu sm">${T('No take for this fight — not enough data in the database.', 'Sem pitaco para essa luta — faltam dados na base.')}</p>`;
      }
      a.classList.toggle('vopen');
      return;
    }
    const b = ev.target.closest('button[data-f]');
    if (!b) return;
    const a = b.closest('.fight'), f = fs.find(x => x.id === b.dataset.f), st = a.querySelector('.st');
    if (!st.innerHTML) {
      st.innerHTML = `<p class="mu">${T('Loading fight stats…', 'Carregando estatísticas da luta…')}</p>`;
      await ensureFightDetail(f.id);
      st.innerHTML = statRows(f);
    }
    a.classList.toggle('open');
  };
  if (fid) {
    const a = document.getElementById('f' + fid), f = fs.find(x => x.id === fid);
    if (a && f) { await ensureFightDetail(f.id); a.querySelector('.st').innerHTML = statRows(f); a.classList.add('open', 'hl'); a.scrollIntoView({block:'center'}); }
  }
}
