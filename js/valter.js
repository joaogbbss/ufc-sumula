/* js/valter.js — Valter Analista, Parte 1: Pitaco pós-luta.
 *
 * Motor 100% DETERMINÍSTICO, custo zero, sem chamada externa: usa SÓ
 * os dados que o app já tem no boot — base (S.fg, S.F), Elo/ranking
 * (S.an, S.urk), idade (DOB), sequência, método e categoria.
 * Nada é inventado: os adversários sugeridos existem na base, estão
 * na MESMA categoria e não têm luta marcada (S.up). Sem candidato
 * válido, a linha é omitida — nunca se inventa lutador.
 *
 * Regras (tom direto, pragmático, estilo Valter Walker):
 * a) Próximo adversário — venceu bem (nocaute/finalização cedo, ou
 *    decisão dominante nos números): alguém 3 a 5 degraus acima no
 *    ranking/Elo; venceu sem brilho: 1 a 2 acima. Perdeu: luta de
 *    recuperação contra alguém abaixo. Campeão que vence: os 2
 *    primeiros do ranking (defesa). Sem candidato, sem linha.
 * b) Alerta de facão — 3+ derrotas seguidas, ou 2 seguidas por
 *    nocaute/finalização sem apelo de ranking (fora do top 10).
 * c) Mudança de peso — empacado no limbo da categoria (5+ lutas,
 *    aproveitamento entre 35% e 55%, fora do top 10) ou perdendo por
 *    desvantagem física/grappling nesta luta (tomou 40+ golpes
 *    significativos a mais, ficou 5+ min por baixo ou sofreu 3+
 *    quedas sem derrubar).
 * Sem dado para uma regra, só aquela linha some — o bloco não quebra.
 * O pitaco aparece SÓ em luta encerrada (res 'a'/'b').
 */
import { S, T, esc, mid, num } from './state.js';

const ACTIVE_YEARS = 2;   // "ativo" = lutou nos últimos 2 anos
const LIMBO_MIN = 5;      // mínimo de lutas na categoria p/ falar em limbo
const SIG_GAP = 40;       // golpes significativos a mais sofridos
const CTRL_SUF_MIN = 5;   // minutos por baixo sofridos
const TD_SUF = 3;         // quedas sofridas sem derrubar

export const isFinish = m => /ko|tko|sub/i.test(m || '');

/* "M:SS" -> segundos; "--"/ausente -> 0. (Mesma ideia de seconds() no Python.) */
const mmssSec = v => {
  if (!v || String(v).indexOf(':') < 0) return 0;
  const [m, s] = String(v).trim().split(':');
  const n = (+m || 0) * 60 + (+s || 0);
  return Number.isFinite(n) ? n : 0;
};

/* Lutas do lutador na base, da mais antiga à mais recente. */
export function fighterFights(id) {
  const k = mid(id);
  return S.fg.filter(f => mid(f.a.id) === k || mid(f.b.id) === k)
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (b.ord || 0) - (a.ord || 0));
}

/* Sequência ATUAL: vitórias seguidas (w), derrotas seguidas (l) e
   derrotas seguidas por nocaute/finalização (koSub — só conta a
   sequência de finishes a partir da luta mais recente; empate
   quebra as duas, NC não conta nem quebra). */
export function streakInfo(id) {
  const fs = fighterFights(id);
  let w = 0, l = 0, koSub = 0, finRun = true;
  for (let i = fs.length - 1; i >= 0; i--) {
    const f = fs[i];
    if (f.res === 'nc') continue;
    if (f.res === 'draw') break;
    const side = mid(f.a.id) === mid(id) ? 'a' : 'b';
    if (f.res === side) { if (l) break; w++; }
    else {
      if (w) break;
      l++;
      if (isFinish(f.method)) { if (finRun) koSub++; } else finRun = false;
    }
  }
  return {w, l, koSub};
}

/* Ranking oficial da categoria (S.urk): {rank, champ}. rank 0 =
   campeão; null = fora do ranking. */
export function divRank(id, div) {
  const D = S.urk?.divisions?.[div];
  if (!D) return {rank: null, champ: null};
  const champ = D.champ?.id ? mid(D.champ.id) : null;
  if (champ === mid(id)) return {rank: 0, champ};
  const hit = (D.ranks || []).find(r => mid(r.id) === mid(id));
  return {rank: hit ? hit.rank : null, champ};
}

export const eloOf = id => S.an?.fighters?.[mid(id)]?.e ?? null;

export function ageAt(id, dateStr) {
  const dob = S.F.get(mid(id))?.DOB;
  if (!dob || !dateStr) return null;
  const d = new Date(dob), t = new Date(dateStr + 'T00:00');
  if (isNaN(d) || isNaN(t)) return null;
  let a = t.getFullYear() - d.getFullYear();
  if (t < new Date(t.getFullYear(), d.getMonth(), d.getDate())) a--;
  return a;
}

/* Cartel na categoria: {n, w, l} (empate conta em n, não em w/l). */
export function divRecord(id, div) {
  let n = 0, w = 0, l = 0;
  for (const f of S.fg) {
    if (f.div !== div) continue;
    const side = mid(f.a.id) === mid(id) ? 'a' : mid(f.b.id) === mid(id) ? 'b' : null;
    if (!side || f.res === 'nc') continue;
    n++;
    if (f.res === 'draw') continue;
    if (f.res === side) w++; else l++;
  }
  return {n, w, l};
}

export function lastFightDate(id) {
  const fs = fighterFights(id);
  return fs.length ? fs[fs.length - 1].date : null;
}

const isActive = id => {
  const last = lastFightDate(id);
  if (!last) return false;
  const cut = new Date(Date.now() - ACTIVE_YEARS * 365.25 * 864e5).toISOString().slice(0, 10);
  return last >= cut;
};

/* Ids com luta marcada (S.up) — não podem ser o "próximo adversário". */
export function bookedIds() {
  const out = new Set();
  for (const e of S.up || []) for (const f of e.fights || []) { out.add(mid(f.a.id)); out.add(mid(f.b.id)); }
  return out;
}

/* Candidatos da categoria ordenados por Elo — SÓ quem lutou nela nos
   últimos 2 anos (sem isso o pool enche de aposentados com Elo base
   1474, que nunca decaí). Cache por divisão, invalidado se a base
   mudar (S.fg.length); a base não muda durante a sessão. Retorna
   [[id, elo], ...] do maior para o menor Elo. */
let poolCache = {n: -1, m: new Map()};
function eloPool(div) {
  if (poolCache.n !== S.fg.length) poolCache = {n: S.fg.length, m: new Map()};
  if (poolCache.m.has(div)) return poolCache.m.get(div);
  const last = new Map();
  for (const f of S.fg) {
    if (f.div !== div) continue;
    for (const s of ['a', 'b']) {
      const cid = mid(f[s].id);
      if (!last.has(cid) || f.date > last.get(cid)) last.set(cid, f.date);
    }
  }
  const cut = new Date(Date.now() - ACTIVE_YEARS * 365.25 * 864e5).toISOString().slice(0, 10);
  const pool = [...last.entries()]
    .filter(([, d]) => d >= cut)
    .map(([cid]) => [cid, eloOf(cid)])
    .filter(([, e]) => e != null)
    .sort((a, b) => b[1] - a[1]);
  poolCache.m.set(div, pool);
  return pool;
}

const nameOf = id => S.F.get(mid(id))?.name || '';

/* Próximo adversário na mesma categoria, ou [] sem candidato válido.
   dir 'up': 3 a 5 degraus acima (campeão -> os 2 primeiros do
   ranking; sem ranking -> 3º a 5º acima no Elo, ou a porta do
   ranking, #13-15). dir 'down': 3 a 5 abaixo (ex-campeão -> top 3;
   sem ranking -> 3º a 5º abaixo no Elo). Filtros: existe na base,
   ativo, sem luta marcada, não é o próprio nem o adversário desta
   luta. Devolve até 2, o mais próximo primeiro. */
export function nextOpponent(id, div, dir, excludeId) {
  const me = mid(id), booked = bookedIds();
  const {rank: myRank} = divRank(me, div);
  const D = S.urk?.divisions?.[div];
  const ranks = D?.ranks || [];
  const champId = D?.champ?.id ? mid(D.champ.id) : null;
  const ok = cid => cid !== me && cid !== mid(excludeId) && !booked.has(cid) && S.F.get(cid) && isActive(cid);
  const fmt = list => list.filter(c => ok(c.id)).slice(0, 2)
    .map(c => ({id: c.id, name: nameOf(c.id) || c.name, rank: c.rank ?? null}));
  if (dir === 'up') {
    if (myRank === 0) return fmt(ranks.filter(r => r.rank <= 2).map(r => ({id: mid(r.id), name: r.name, rank: r.rank})));
    if (myRank != null && myRank > 0) {
      let lo = Math.max(0, myRank - 5), hi = myRank - 3;
      if (hi < 0) { hi = myRank - 1; lo = 0; }
      const band = [];
      if (champId && lo === 0) band.push({id: champId, name: nameOf(champId) || D.champ.name, rank: 0});
      for (const r of ranks) if (r.rank >= lo && r.rank <= hi) band.push({id: mid(r.id), name: r.name, rank: r.rank});
      band.sort((a, b) => b.rank - a.rank);
      const got = fmt(band);
      if (got.length) return got;
    }
    const pool = eloPool(div);
    const myElo = eloOf(me);
    if (myElo != null && pool.length) {
      const pos = pool.findIndex(([cid]) => cid === me);
      const above = (pos >= 0 ? pool.slice(Math.max(0, pos - 5), pos) : pool.slice(0, 5)).reverse();
      const picks = above.length >= 3 ? above.slice(2, 5) : above.slice(0, 2);
      const got = fmt(picks.map(([cid]) => ({id: cid, name: nameOf(cid), rank: divRank(cid, div).rank})));
      if (got.length) return got;
    }
    return fmt(ranks.filter(r => r.rank >= 13).map(r => ({id: mid(r.id), name: r.name, rank: r.rank})));
  }
  // dir 'down': recuperação
  if (myRank === 0) return fmt(ranks.filter(r => r.rank >= 1 && r.rank <= 3).map(r => ({id: mid(r.id), name: r.name, rank: r.rank})));
  if (myRank != null && myRank > 0) {
    const band = ranks.filter(r => r.rank >= myRank + 3 && r.rank <= myRank + 5)
      .map(r => ({id: mid(r.id), name: r.name, rank: r.rank}));
    const got = fmt(band);
    if (got.length) return got;
  }
  const pool = eloPool(div);
  const myElo = eloOf(me);
  if (myElo != null && pool.length) {
    const pos = pool.findIndex(([cid]) => cid === me);
    const below = pos >= 0 ? pool.slice(pos + 1) : [];
    const picks = below.length >= 3 ? below.slice(2, 5) : below.slice(0, 2);
    const got = fmt(picks.map(([cid]) => ({id: cid, name: nameOf(cid), rank: divRank(cid, div).rank})));
    if (got.length) return got;
  }
  return [];
}

/* Vitória dominante? Nocaute/finalização até o round 2, ou decisão
   com 30+ golpes significativos de diferença, 2+ knockdowns ou 8+
   minutos de controle. `totals` é o {a, b} da luta (ordem do app). */
export function isDominantWin(f, totals) {
  if (isFinish(f.method) && +f.round <= 2) return true;
  const t = totals?.[f.res], o = totals?.[f.res === 'a' ? 'b' : 'a'];
  if (!t || !o) return false;
  if (num(t['Sig. str.']) - num(o['Sig. str.']) >= 30) return true;
  if (num(t.KD) >= 2) return true;
  if (mmssSec(t.Ctrl) >= 480) return true;
  return false;
}

const rankTag = r => r === 0 ? T('champion', 'campeão') : r == null ? T('unranked', 'sem ranking') : '#' + r;
const oppTxt = o => o.rank === 0 ? `${o.name} (${T('champion', 'campeão')})` : o.rank != null ? `${o.name} (#${o.rank})` : o.name;
const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/* O pitaco de UMA luta encerrada: {winner, loser, lines:[{kind, text}]}
   ou null (luta não encerrada, ou nenhuma linha com os dados que há).
   f = {a:{id,name}, b:{id,name}, res, method, round, time, div, date,
   totals?, sig?} — totals na ordem A/B do app (o live já faz o flip). */
export function valterPitaco(f) {
  if (!f || (f.res !== 'a' && f.res !== 'b')) return null;
  const wSide = f.res, lSide = f.res === 'a' ? 'b' : 'a';
  const W = f[wSide], L = f[lSide];
  const wId = mid(W.id), lId = mid(L.id);
  const div = f.div || '';
  const lines = [];

  // a) Próximo adversário
  const dom = isDominantWin(f, f.totals);
  const up = nextOpponent(wId, div, 'up', lId);
  if (up.length) {
    lines.push({kind: 'next', text: dom
      ? `${T('Next opponent', 'Próximo adversário')} — ${W.name}: ${up.map(oppTxt).join(' ou ')}. ${T('Won well — now he takes someone 3 to 5 rungs above. No easy fight.', 'Venceu bem; agora pega alguém 3 a 5 degraus acima. Sem luta fácil.')}`
      : `${T('Next opponent', 'Próximo adversário')} — ${W.name}: ${up.map(oppTxt).join(' ou ')}. ${T('Won, but without shine — one rung up, no skipping the line.', 'Venceu, mas sem brilho; um degrau acima, sem pular fila.')}`});
  }
  const down = nextOpponent(lId, div, 'down', wId);
  if (down.length) {
    lines.push({kind: 'next', text: `${T('Next opponent', 'Próximo adversário')} — ${L.name}: ${down.map(oppTxt).join(' ou ')}. ${T('Recovery fight, against someone below. Lose this one and the conversation changes.', 'Luta de recuperação, contra alguém abaixo. Perdeu essa, a conversa muda.')}`});
  }

  // b) Alerta de facão (vencedor e perdedor)
  for (const [fid, nm] of [[wId, W.name], [lId, L.name]]) {
    const st = streakInfo(fid);
    const {rank} = divRank(fid, div);
    const age = ageAt(fid, f.date);
    const ageTxt = age != null && age >= 35 ? `, ${T('at', 'com')} ${age} ${T('years old', 'anos')}` : '';
    if (st.l >= 3) {
      lines.push({kind: 'facão', text: `⚠ ${T('CUT ALERT', 'ALERTA DE FACÃO')} — ${nm}: ${st.l} ${T('straight losses', 'derrotas seguidas')}${ageTxt}. ${T('In the UFC, that is a one-way ticket to the door. The next one is all or nothing.', 'No UFC, isso é bilhete só de ida para a porta. A próxima é tudo ou nada.')}`});
    } else if (st.l === 2 && st.koSub >= 2 && (rank == null || rank > 10)) {
      lines.push({kind: 'facão', text: `⚠ ${T('CUT ALERT', 'ALERTA DE FACÃO')} — ${nm}: 2 ${T('straight losses by knockout/submission, with no ranking appeal. The UFC waits for no one.', 'derrotas seguidas por nocaute/finalização e sem apelo de ranking. O UFC não espera ninguém.')}`});
    }
  }

  // c) Mudança de peso — limbo (os dois) e desvantagem física/grappling (o perdedor)
  for (const [fid, nm, side] of [[wId, W.name, wSide], [lId, L.name, lSide]]) {
    const rec = divRecord(fid, div);
    const {rank} = divRank(fid, div);
    const wr = rec.n ? rec.w / rec.n : 0;
    if (rec.n >= LIMBO_MIN && wr >= 0.35 && wr <= 0.55 && (rank == null || rank > 10)) {
      lines.push({kind: 'peso', text: `${T('WEIGHT CHANGE?', 'MUDANÇA DE PESO?')} — ${nm} ${T('is stuck in', 'está empacado no')} ${div || T('division', 'limbo')}: ${rec.n} ${T('fights in the division', 'lutas na categoria')}, ${rec.w} ${T('wins', 'vitórias')}. ${T('Not going up, not going down — limbo. Either change weight, or accept being the division gatekeeper.', 'Não sobe, não desce — limbo. Ou muda de peso, ou aceita ser porteiro da divisão.')}`});
    }
  }
  {
    const t = f.totals?.[lSide], o = f.totals?.[wSide];
    if (t && o) {
      const sigGap = num(o['Sig. str.']) - num(t['Sig. str.']);
      const ctrlSuf = mmssSec(o.Ctrl);
      const tdSuf = num(o.Td), tdLan = num(t.Td);
      let why = '';
      if (sigGap >= SIG_GAP) why = `${T('took', 'tomou')} ${Math.round(sigGap)} ${T('more significant strikes', 'golpes significativos a mais')}`;
      else if (ctrlSuf >= CTRL_SUF_MIN * 60) why = `${T('spent', 'ficou')} ${mmss(ctrlSuf)} ${T('on the bottom', 'por baixo')}`;
      else if (tdSuf >= TD_SUF && tdLan === 0) why = `${T('suffered', 'sofreu')} ${tdSuf} ${T('takedowns without landing one', 'quedas sem derrubar nenhuma')}`;
      if (why) {
        lines.push({kind: 'peso', text: `${T('WEIGHT CHANGE?', 'MUDANÇA DE PESO?')} — ${L.name} ${why}. ${T('The body is not keeping up with the division. Either change weight, or change the game — as it is, the movie repeats itself.', 'O corpo não acompanha a categoria. Ou muda de peso, ou muda o jogo — do jeito que está, o filme se repete.')}`});
      }
    }
  }

  if (!lines.length) return null;
  return {winner: wId, loser: lId, lines};
}

/* Bloco recolhível "Pitaco do Valter" — '' sem pitaco (nunca vazio). */
export function valterPitacoHtml(f) {
  const p = valterPitaco(f);
  if (!p) return '';
  const items = p.lines.map(l => `<li>${esc(l.text)}</li>`).join('');
  return `<details class="valter"><summary>🎙️ ${esc(T("Valter's take", 'Pitaco do Valter'))}</summary><ul>${items}</ul><p class="mu sm">${esc(T('Deterministic take from the database — no AI, no guesswork.', 'Pitaco determinístico da base — sem IA, sem achismo.'))}</p></details>`;
}

/* ---------- Parte 2: Coluna Pós-Card (data/valter_pos_card.json) ----------
 * O JSON é gerado pelo workflow diário (valter_pos_card.py + Gemini)
 * e lido aqui sob demanda, como os stats ao vivo: 404 some em
 * silêncio, sem quebrar a página. A coluna é SEMPRE do último
 * evento processado — na página do evento, só aparece se o
 * event_id do JSON for o da página; na Central, aparece sempre
 * que o arquivo existir. Texto gerado por IA: tudo passa por esc(). */
export const VALTER_COLUMN_URL = 'data/valter_pos_card.json';

export async function fetchValterColumn() {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await globalThis.fetch(VALTER_COLUMN_URL, {cache: 'no-cache', signal: ctrl.signal});
    clearTimeout(id);
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.event_id && j.column ? j : null;
  } catch {
    clearTimeout(id);
    return null;
  }
}

export function valterColumnHtml(col) {
  const c = col?.column;
  if (!c) return '';
  const secs = [
    ['vencedores', T('Big winners', 'Grandes vencedores'), 'lutador', 'frase'],
    ['facao', T('Cut risk', 'Risco de demissão'), 'lutador', 'frase'],
    ['peso', T('Weight change?', 'Mudança de peso?'), 'lutador', 'frase'],
    ['proximas', T('Next fights', 'Próximas lutas'), 'luta', 'motivo'],
  ];
  let h = '';
  for (const [key, label, who, why] of secs) {
    const items = c[key] || [];
    if (!items.length) continue;
    h += `<p style="margin:.6rem 0 .1rem"><b>${esc(label)}</b></p><ul class="valter-col-list">`
      + items.map(it => `<li><b>${esc(it[who])}:</b> ${esc(it[why])}</li>`).join('') + '</ul>';
  }
  if (!h) return '';
  return `<div class="card valter-col"><div style="display:flex;justify-content:space-between;align-items:center;gap:.6rem;flex-wrap:wrap"><b>📰 ${esc(T('Post-Card Column — Valter Analyst', 'Coluna Pós-Card — Valter Analista'))}</b><span class="tag">${esc(T('AI-generated (Gemini)', 'gerado por IA (Gemini)'))}</span></div>`
    + `<p class="mu sm" style="margin:.25rem 0 0">${esc(col.event_name || '')}${col.date ? ' · ' + esc(col.date) : ''}</p>${h}</div>`;
}

/* Preenche o slot (elemento) com a coluna, se o arquivo existir e
   for do evento certo (eventId null = qualquer evento, p/ a
   Central). Sem arquivo ou evento diferente, o slot fica vazio. */
export async function paintValterColumn(el, eventId) {
  if (!el || typeof document === 'undefined') return;
  const col = await fetchValterColumn();
  if (!col) return;
  if (eventId && col.event_id !== eventId) return;
  el.innerHTML = valterColumnHtml(col);
}
