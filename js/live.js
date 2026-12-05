/* js/live.js — Ao Vivo de verdade (ESPN Scoreboard).
 *
 * A tela Central > Probabilidade ao vivo (#/central/ao-vivo) já tinha
 * scorecard manual (o usuário pontua os rounds) e probabilidades dos
 * modelos — mas nenhum resultado oficial chegava de fora. Este módulo
 * busca o resultado oficial no scoreboard público da ESPN
 * (site.web.api.espn.com, CORS liberado) e pinta só o selo de status
 * de cada luta, sem re-renderizar a tela e sem tocar no scorecard.
 *
 * Fonte: API pública não-oficial da ESPN — pode mudar de formato ou
 * ficar fora do ar; qualquer falha só desliga o selo ("resultado ao
 * vivo indisponível no momento") e o resto da tela continua igual.
 * O polling é só leitura de dados (fetch a cada 30 s, só com a tela
 * aberta) — nunca recarrega a página. O timer é limpo ao sair da
 * rota (js/router.js chama stopLivePolling() em route()).
 *
 * Casamento de nomes (ESPN vs data/upcoming.json): UMA função só,
 * normLiveName(), aplicada aos dois lados — minúsculo, sem acento
 * (NRM), trim, espaços múltiplos colapsados, hífens/pontuação
 * removidos. Primeiro pelo nome completo ("Letho Duclos" vs
 * "Letho-Duclos", "Marco Túlio" vs "Marco Tulio"), depois por
 * sobrenome + inicial do primeiro nome (cobre "Mehemmedeli Osmanli"
 * vs "Mahammadali Osmanli"). Sem match, a luta fica "Aguardando"
 * sem quebrar as outras.
 *
 * O polling NUNCA re-renderiza a tela: paintLive() atualiza só os
 * nós [data-live] e #live-meta, in-place. O scorecard manual
 * (S.me.log, salvo em localStorage) e qualquer detalhe aberto
 * sobrevivem a cada ciclo de 30 s.
 *
 * Segundo plano: document.visibilitychange pausa o intervalo quando
 * document.hidden e, ao voltar, busca imediatamente e retoma o
 * intervalo — nada rodando em background, nada desatualizado.
 *
 * Apresentação: o selo é o topo do card (primeira coisa que o olho
 * vê) — AO VIVO com ponto pulsando + round/relógio, Encerrada com o
 * vencedor em destaque + placar dos juízes, Aguardando discreto.
 *
 * Pré-carregamento: as lutas de hoje NÃO estão em fights_index (só
 * em data/upcoming.json), então ensureFightDetail() seria no-op para
 * elas. O que o Raio-X e as fichas aguardam é ensureFighterDetail()
 * por lutador (chunks por ano do histórico) — é isso que o preload
 * dispara em segundo plano, com prioridade para a luta em andamento.
 *
 * Placar do usuário: liveProbFromScorecard() — ver o comentário da
 * fórmula lá embaixo. É só o placar dele, nunca o modelo nem oficial.
 */
import { NRM, S, T, esc, lb, mid, num } from './state.js';
import { ensureFighterDetail } from './data.js';
import { valterPitacoHtml } from './valter.js';

export const ESPN_SCOREBOARD = 'https://site.web.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard';
export const LIVE_POLL_MS = 30000;
export const LIVE_TIMEOUT_MS = 10000;

/* ---------- Casamento de nomes (puro, testável em Node) ---------- */

/* Normalização ÚNICA, aplicada aos dois lados (ESPN e app): minúsculo
   e sem acento (NRM), trim, espaços múltiplos colapsados, hífens e
   pontuação removidos. "Marco Túlio", "Marco Tulio" e "  Marco
   Túlio " viram "marco tulio"; "Matthieu Letho-Duclos" e "Matthieu
   Letho Duclos" viram "matthieu letho duclos". */
export const normLiveName = n => NRM(n).trim().replace(/[^a-z0-9]+/g, ' ').trim();

/* Chave sem espaços, para comparar o nome completo: "matthieulethoduclos". */
export const liveKey = n => normLiveName(n).replace(/ /g, '');

/* Sobrenome + inicial do primeiro nome: "Mehemmedeli Osmanli" e
   "Mahammadali Osmanli" viram o mesmo "osmanlim". */
export const liveShortKey = n => {
  const t = normLiveName(n).split(' ').filter(Boolean);
  return t.length ? t.at(-1) + t[0][0] : '';
};

const compNames = c => (c.competitors || []).map(x => x.athlete?.displayName || x.athlete?.fullName || '');

/* Devolve, por luta do app, {comp, how}: 'exact' (nome completo),
   'short' (sobrenome + inicial), 'surname' (só sobrenome) ou null
   (sem match — fica "Aguardando", sem quebrar as outras). Casamento
   por par de lutadores, nunca por posição no card — a ESPN lista da
   primeira à última luta, o app lista da luta principal à primeira. */
export function matchLiveFightsDetailed(appFights, competitions) {
  const comps = (competitions || []).map(c => {
    const names = compNames(c);
    return {c, full: names.map(liveKey), short: names.map(liveShortKey),
      sur: names.map(n => normLiveName(n).split(' ').filter(Boolean).at(-1) || '')};
  });
  const pair = (keys, get) => {
    const w = comps.find(x => {
      const ks = get(x);
      return ks.includes(keys[0]) && ks.includes(keys[1]);
    });
    return w ? w.c : null;
  };
  return (appFights || []).map((f, i) => {
    const a = f.a.name, b = f.b.name;
    const hit = pair([liveKey(a), liveKey(b)], ({full}) => full);
    if (hit) return {index: i, comp: hit, how: 'exact'};
    const hitS = pair([liveShortKey(a), liveShortKey(b)], ({short}) => short);
    if (hitS) return {index: i, comp: hitS, how: 'short'};
    const sur = n => normLiveName(n).split(' ').filter(Boolean).at(-1);
    const hitU = pair([sur(a), sur(b)], ({sur: s}) => s);
    if (hitU) return {index: i, comp: hitU, how: 'surname'};
    return {index: i, comp: null, how: null};
  });
}

/* Versão simples: índice da luta no card do app -> competition da ESPN. */
export function matchLiveFights(appFights, competitions) {
  return new Map(matchLiveFightsDetailed(appFights, competitions).map(({index, comp}) => [index, comp]));
}

/* ---------- Leitura do status de uma luta (puro) ---------- */

/* Placar dos juízes: cada competidor traz linescores[0].linescores com
   a nota de cada juiz. Pares "vencedor-perdedor" por juiz. */
export function judgeScores(comp) {
  const cs = comp.competitors || [];
  const w = cs.find(x => x.winner), l = cs.find(x => !x.winner);
  const wi = w?.linescores?.[0]?.linescores, li = l?.linescores?.[0]?.linescores;
  if (!wi || !li || wi.length !== li.length || !wi.length) return null;
  return wi.map((s, j) => `${s.displayValue}-${li[j].displayValue}`);
}

function methodFromDetails(comp) {
  const texts = (comp.details || []).map(d => d.type?.text || '').join(' ');
  if (/technical knockout/i.test(texts)) return 'TKO';
  if (/knockout/i.test(texts)) return 'KO';
  if (/submission/i.test(texts)) return T('Submission', 'Finalização');
  if (/decision/i.test(texts)) return T('Decision', 'Decisão');
  return null;
}

/* Estado oficial de uma luta do app, casada com a competition da ESPN.
   Retorna null sem casamento. `appNames` são os nomes do app (a/b),
   para o selo usar o nome que o usuário já vê na tela. */
export function liveStatusFor(fight, comp) {
  if (!comp) return null;
  const st = comp.status?.type?.state || 'pre';
  const winnerEspn = (comp.competitors || []).find(x => x.winner)?.athlete?.displayName;
  const winnerApp = !winnerEspn ? null
    : (liveKey(winnerEspn) === liveKey(fight.a.name) || liveShortKey(winnerEspn) === liveShortKey(fight.a.name)) ? fight.a.name
    : (liveKey(winnerEspn) === liveKey(fight.b.name) || liveShortKey(winnerEspn) === liveShortKey(fight.b.name)) ? fight.b.name
    : null;
  if (st === 'in') {
    return {state: 'in', cls: 'live', period: comp.status.period || null, clock: comp.status.displayClock || null,
      label: `${T('LIVE', 'AO VIVO')} · R${comp.status.period || '?'} · ${comp.status.displayClock || ''}`.trim()};
  }
  if (st === 'post') {
    const scores = judgeScores(comp);
    const method = scores ? `${T('Decision', 'Decisão')} ${scores.join(', ')}` : (methodFromDetails(comp) || comp.status?.type?.detail || 'Final');
    return {state: 'post', cls: 'done', winner: winnerApp, scores, method,
      label: winnerApp
        ? `${T('Finished', 'Encerrada')} — ${T('Winner', 'Venceu')} ${winnerApp} · ${method}`
        : `${T('Finished', 'Encerrada')} · ${method}`};
  }
  return {state: 'pre', cls: 'wait', label: T('Waiting', 'Aguardando')};
}

/* Probabilidade ao vivo PELO PLACAR DO USUÁRIO — não oficial, não é o
 * modelo. Fórmula transparente (documentada para o usuário ver):
 * parte do Blend pré-luta p (prob. do lutador A, probs().pB) e soma a
 * evidência de cada round pontuado no scorecard manual:
 *   p_ao_vivo = sigmoid(logit(p) + 0.55 * soma(diffs))
 * onde diff é o código do round em RD_OPTS (models.js): +2 (A 10-8),
 * +1 (A 10-9), 0 (10-10), -1 (B 10-9), -2 (B 10-8). 0.55 ≈ um round
 * 10-9 move ~13 p.p. a partir de 50/50 (0,50 -> 0,63). Não ajusta por
 * rounds restantes nem por método de vitória — é só o placar dele.
 * Retorna null sem Blend ou sem rounds pontuados. */
export function liveProbFromScorecard(pBlend, rds) {
  const diffs = (rds || []).filter(x => x != null);
  if (pBlend == null || !diffs.length) return null;
  const p0 = Math.min(.99, Math.max(.01, pBlend));
  const logit = Math.log(p0 / (1 - p0));
  const sum = diffs.reduce((a, x) => a + x, 0);
  const p = 1 / (1 + Math.exp(-(logit + 0.55 * sum)));
  return {p, sum, n: diffs.length};
}

export const parseScoreboard = j => (j && Array.isArray(j.events) && j.events[0]?.competitions) || [];

/* ---------- Checagem de decisão AO VIVO ("roubo?") ----------
 * Porte do run_decisions (analytics.py) para o JS, com os MESMOS
 * coeficientes do data/decisions.json já carregado no boot (S.dd).
 * Fórmula — espelho exato do Python:
 *   x = soma, round a round, de round_vec(a, b) [abaixo]; sem
 *   intercepto (fit_lr não tem termo constante) e SEM padronizar
 *   aqui: o "b" gravado em decisions.json JÁ é full_b/sd
 *   (analytics.py: "b": [round(full["b"][j]/full["sd"][j], 4)]),
 *   então logit = soma(b[j] * x[j]) e p = sigmoid(logit) é a
 *   probabilidade de o lutador A (ordem do app) ter vencido.
 *   po = p se o vencedor oficial foi A, 1-p se foi B.
 *   classe pelos cortes do modelo: po>=0.60 coerente, >=0.35
 *   apertada, >=0.15 questionável, abaixo disso possível roubo.
 * O selo é ESTIMATIVA do modelo completo — o po gravado no
 * decisions.json usa os modelos por fold (validação cruzada), por
 * isso o número ao vivo pode diferir alguns pontos do oficial que
 * entra na rodada diária. Nunca é fato nem veredito: é só o que
 * os números dizem. Só vale para decisão por pontos (kind dec);
 * KO/TKO/finalização não têm checagem. Sem rounds.totals ou sem
 * decisão, não há selo. */
export const DEC_NAMES = ['sig', 'tot', 'td', 'kd', 'ctrl', 'sub', 'led_sig', 'led_ctrl'];
export const DEC_CUTS = [0.6, 0.35, 0.15];
export const DEC_LABELS = () => [T('Stats agree', 'Números concordam'), T('Close fight', 'Luta apertada'), T('Questionable', 'Questionável'), T('Possible robbery', 'Possível roubo')];
export const DEC_COL = ['var(--win)', 'var(--mu)', 'var(--gd)', 'var(--loss)'];

/* "M:SS" -> segundos; "--"/ausente -> 0. Espelho de seconds() em analytics.py. */
export const ctrlSeconds = v => {
  if (!v || String(v).indexOf(':') < 0) return 0;
  const [m, s] = String(v).trim().split(':');
  const n = (+m || 0) * 60 + (+s || 0);
  return Number.isFinite(n) ? n : 0;
};

const sgn = x => (x > 0) - (x < 0);

/* Diferenças A menos B de UM round — espelho de round_vec() em
   analytics.py: sig/10, tot/10, td, kd, ctrl em minutos, sub att,
   led_sig (quem levou o round em sig) e led_ctrl (idem, só se a
   diferença de controle for >= 0,5 min). num() já trata "31 of 40"
   e ausente como 0, como num() no Python. */
export function decisionRoundVec(a, b) {
  const sig = num(a?.['Sig. str.']) - num(b?.['Sig. str.']);
  const ctl = (ctrlSeconds(a?.['Ctrl']) - ctrlSeconds(b?.['Ctrl'])) / 60;
  return [sig / 10, (num(a?.['Total str.']) - num(b?.['Total str.'])) / 10,
    num(a?.['Td']) - num(b?.['Td']), num(a?.['KD']) - num(b?.['KD']), ctl,
    num(a?.['Sub. att']) - num(b?.['Sub. att']), sgn(sig), Math.abs(ctl) >= 0.5 ? sgn(ctl) : 0];
}

/* Checagem de decisão para uma luta do live_stats.json (já na ordem
   A/B do app — matchLiveStats faz o flip). `st` = {res, rounds};
   `model` = {b:[8 números], cuts:[0.6, 0.35, 0.15]} (S.dd.model).
   Retorna {po, cls} ou null (sem rounds, sem vencedor definido,
   empate/sem resultado, ou sem modelo). A soma por round é a
   mesma do Python: x = soma dos vetores de cada round. */
export function decisionCheckLive(st, model) {
  const rounds = st?.rounds?.totals || [];
  if (!rounds.length || (st?.res !== 'a' && st?.res !== 'b')) return null;
  const b = model?.b;
  if (!Array.isArray(b) || b.length !== DEC_NAMES.length) return null;
  const x = new Array(DEC_NAMES.length).fill(0);
  for (const r of rounds) {
    const v = decisionRoundVec(r.a || {}, r.b || {});
    for (let j = 0; j < x.length; j++) x[j] += v[j];
  }
  const z = Math.max(-30, Math.min(30, b.reduce((s, bj, j) => s + bj * x[j], 0)));
  const p = 1 / (1 + Math.exp(-z));
  const po = st.res === 'a' ? p : 1 - p;
  const cuts = Array.isArray(model?.cuts) && model.cuts.length === 3 ? model.cuts : DEC_CUTS;
  const cls = po >= cuts[0] ? 0 : po >= cuts[1] ? 1 : po >= cuts[2] ? 2 : 3;
  return {po, cls, p};
}

/* Selo da luta i do card ao vivo, ou null: decisão por pontos
   (placar dos juízes na ESPN ou method "Decision" do UFCStats)
   com rounds.totals e modelo carregado. O modelo vem de S.dd
   (decisions.json do boot); sem ele, sem selo. `comp` é a
   competition da ESPN da luta (liveMap por padrão). */
export function liveDecisionCheckFor(i, comp = liveMap.get(i)) {
  const st = liveStatsMap.get(i);
  if (!st) return null;
  const isDec = !!judgeScores(comp || {}) || /decision/i.test(st.method || '');
  if (!isDec) return null;
  return decisionCheckLive(st, S.dd?.model || null);
}

/* ---------- Polling + pintura na tela (DOM) ---------- */

let liveTimer = null;
let liveEventId = null;
let liveMap = new Map();       // índice da luta -> competition da ESPN
let liveUpdatedAt = null;
let liveError = false;

export const livePollingActive = () => liveTimer != null;
export const liveState = () => ({eventId: liveEventId, updatedAt: liveUpdatedAt, error: liveError, matched: liveMap.size});

export const slotKey = (e, f) => `${e.id}:${mid(f.a.id)}:${mid(f.b.id)}`;

export const liveCompFor = i => liveMap.get(i) || null;

/* ---------- Foco na luta atual (estilo Tapology) ----------
 * Em dia de evento, a tela abre destacando SÓ a luta atual — a que
 * está ao vivo ('in'); sem nenhuma ao vivo, a próxima a acontecer
 * (a 'pre' de maior índice: o card do app vai da luta principal à
 * primeira, e as lutas acontecem da última à primeira); com todas
 * encerradas, a luta principal (a última a terminar). As demais
 * lutas ficam ESCONDIDAS (classe CSS, display:none) atrás do botão
 * "Ver card completo" — os nós continuam existindo, então o
 * paintLive, o scorecard e o slot de stats continuam funcionando.
 * Em dia sem evento hoje, sem foco: card completo, como antes.
 * O foco acompanha o polling: a cada paintLive() ele é reaplicado,
 * então quando a luta em destaque termina e outra começa, a tela
 * troca sozinha para a nova luta ao vivo — salvo se o usuário
 * expandiu o card completo (aí fica expandido). O estado expandido
 * é da tela (módulo), não da luta: sobrevive ao re-render do
 * scorecard e zera quando o evento muda. */
export const liveTodayStr = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/* Índice da luta em destaque, ou -1 sem dados da ESPN ainda (map
   vazio) ou sem lutas. `map` é o mapa índice -> competition da ESPN
   (o interno liveMap por padrão — testável passando um mapa). */
export function liveFocusIndex(e, map = liveMap) {
  if (!e?.fights?.length) return -1;
  let nextPre = -1, known = false;
  for (let i = 0; i < e.fights.length; i++) {
    const st = liveStatusFor(e.fights[i], map.get(i))?.state;
    if (st) known = true;
    if (st === 'in') return i;
    if (st === 'pre') nextPre = i;
  }
  if (!known) return -1;
  if (nextPre >= 0) return nextPre;
  return 0; // todas encerradas -> luta principal
}

let liveFocusEventId = null;
let liveFocusExpanded = false;

export const isLiveFocusExpanded = () => liveFocusExpanded;

/* Texto do botão de expandir/recolher o card. */
export function liveFocusToggleText(e) {
  const n = e?.fights?.length || 0;
  return liveFocusExpanded
    ? T('Collapse card', 'Recolher card')
    : `${T('Show full card', 'Ver card completo')} (${n} ${T('fights', 'lutas')})`;
}

/* Esconde (display:none) os cards fora do foco e ajusta o botão de
   expandir. Não remove nós, não toca no scorecard, não mexe no
   polling. Chamada no fim de paintLive() — a cada ciclo de 30 s. */
export function applyLiveFocus(e) {
  if (typeof document === 'undefined' || !e) return;
  if (liveFocusEventId !== e.id) { liveFocusEventId = e.id; liveFocusExpanded = false; }
  const cards = document.querySelectorAll('#m .card.fight');
  if (!cards.length) return;
  const focus = liveFocusIndex(e);
  const collapse = e.date === liveTodayStr() && !liveFocusExpanded && focus >= 0 && cards.length > 1;
  cards.forEach((c, i) => c.classList.toggle('live-hidden', collapse && i !== focus));
  const btn = document.querySelector('[data-live-toggle]');
  if (btn) {
    const showBtn = collapse || liveFocusExpanded;
    if (btn.parentElement) btn.parentElement.classList.toggle('live-hidden', !showBtn);
    if (showBtn) btn.textContent = liveFocusToggleText(e);
  }
}

/* Inverte expandir/recolher (só DOM, sem re-render — o placar e o
   polling ficam intactos) e devolve o novo estado. */
export function toggleLiveFocus(e) {
  liveFocusExpanded = !liveFocusExpanded;
  applyLiveFocus(e);
  return liveFocusExpanded;
}

/* Stats DA LUTA no UFCStats — só para lutas encerradas.
 * Limite real da fonte: o scoreboard da ESPN para MMA NÃO traz
 * estatísticas da luta (competitors[].statistics é [] e o summary
 * dá 404) e o play-by-play dela (details[]) só diz o tipo do
 * evento, sem dizer quem fez e sem golpes — por isso NÃO usamos
 * details[] para stats. O UFCStats já tem KD/STR/TD/SUB por luta
 * minutos após ela acabar (é a fonte do scraper do app), mas o
 * site exige JavaScript/prova de trabalho e não libera CORS — o
 * app não consegue buscar de lá direto. O que funciona é abrir a
 * página numa aba nova: o id do evento no app JÁ É o slug do
 * UFCStats (scraper.py upcoming(): e["id"] = uid(href) da página
 * de eventos futuros), então o link é
 * https://ufcstats.com/event-details/{e.id}. Os stats completos
 * DENTRO do app (totals/sig/por round, no mesmo nível dos scrapes
 * antigos) chegam pelo workflow suplementar "Atualizar stats ao
 * vivo" (data/live_stats.json, a cada 10 min em dia de evento) —
 * ver liveStatsHtmlFor() e o selo de decisão ao vivo abaixo. */
export function liveFightStatsLinkHtml(e) {
  if (!e?.id) return '';
  return `<div class="live-ufcstats"><a href="https://ufcstats.com/event-details/${esc(e.id)}" target="_blank" rel="noopener">${esc(T('Fight stats on UFCStats', 'Stats da luta no UFCStats'))} ↗</a></div>`;
}

/* ---------- Stats da luta vindos do workflow suplementar ----------
 * O workflow .github/workflows/atualizar-ao-vivo.yml raspa SÓ o
 * evento de hoje no UFCStats a cada 10 min aos sábados e salva
 * data/live_stats.json — pequeno, separado, SEM tocar em
 * fights.json e sem rodar analytics. O Ao Vivo lê esse arquivo no
 * mesmo refresh de 30 s do placar da ESPN (network-first para
 * /data/ no sw.js, então o arquivo chega fresco; 404/falha é
 * silenciosa e nada aparece). Casamento por ID DE LUTADOR (os ids
 * do upcoming.json JÁ SÃO os slugs do UFCStats), nunca por posição
 * no card e nunca por nome — o UFCStats publica a luta minutos
 * após ela acabar, então só há dados para lutas encerradas; sem
 * dados, o bloco não existe (nem vazio, sem buraco no layout).
 * Os valores vêm crus como no fights.json ("31 of 40") e num()
 * extrai o número para a barra — mesmo visual dos statRows, com
 * o detalhe completo (totals + sig + por round). */
export const LIVE_STATS_URL = 'data/live_stats.json';

let liveStatsData = null;
let liveStatsMap = new Map();  // índice da luta no card -> stats em ordem do app

export const liveStatsState = () => ({eventId: liveStatsData?.event_id || null, updated: liveStatsData?.updated || null, fights: liveStatsMap.size});

/* Normaliza uma luta do live_stats.json para a ordem A/B do app:
   o UFCStats lista os lutadores na ordem da página, que pode ser a
   inversa da do card — se a_id for o lutador B do app, troca os
   lados de totals/sig/rounds. Retorna null sem casamento. */
export function matchLiveStats(e, data) {
  const out = new Map();
  if (!e || !data || data.event_id !== e.id || !Array.isArray(data.fights)) return out;
  e.fights.forEach((f, i) => {
    const ia = mid(f.a.id), ib = mid(f.b.id);
    const hit = data.fights.find(x => (x.a_id === ia && x.b_id === ib) || (x.a_id === ib && x.b_id === ia));
    if (!hit) return;
    const flip = hit.a_id !== ia;
    const side = o => flip && o ? {a: o.b, b: o.a} : o;
    out.set(i, {res: flip ? (hit.res === 'a' ? 'b' : hit.res === 'b' ? 'a' : hit.res) : hit.res,
      method: hit.method || '', round: hit.round || '', time: hit.time || '',
      totals: side(hit.totals), sig: side(hit.sig),
      rounds: hit.rounds ? {totals: (hit.rounds.totals || []).map(side), sig: (hit.rounds.sig || []).map(side)} : null});
  });
  return out;
}

export const liveStatsForFight = i => liveStatsMap.get(i) || null;

/* Bloco "Stats da luta" — o MESMO nível de detalhe dos scrapes
   antigos (statRows em js/views/events.js): totals [KD, Sig. str.,
   Total str., Td, Sub. att, Rev., Ctrl], sig [Head, Body, Leg,
   Distance, Clinch, Ground] e golpes significativos por round
   (rounds.totals) — mesmo visual de barras (.sr/.bar) e mesmos
   rótulos (lb). O live_stats.py JÁ salva totals/sig/rounds crus
   (pick_fight); o que era raso era só esta renderização. Sem
   sig/rounds, mostra só o que houver (totals) — sem buraco no
   layout. Sem stats, string vazia (o bloco não existe). */
export function liveStatsHtmlFor(i) {
  const st = liveStatsMap.get(i);
  if (!st?.totals) return '';
  const tone = s => st.res === 'draw' || st.res === 'nc' ? 'var(--mu)' : st.res === s ? 'var(--win)' : 'var(--loss)';
  const rowLb = (label, a, b) => {
    if (a === undefined || b === undefined) return '';
    const x = num(a), y = num(b), t = x + y || 1;
    return `<div class="sr"><span>${esc(a)}</span><span class="lb">${esc(label)}</span><span>${esc(b)}</span><div class="bar"><i style="--w:${x / t * 100}%;--c:${tone('a')}"></i><i style="--w:${y / t * 100}%;--c:${tone('b')}"></i></div></div>`;
  };
  const row = (k, a, b) => rowLb(lb(k), a, b);
  let h = '';
  for (const [src, keys] of [[st.totals, ['KD', 'Sig. str.', 'Total str.', 'Td', 'Sub. att', 'Rev.', 'Ctrl']], [st.sig, ['Head', 'Body', 'Leg', 'Distance', 'Clinch', 'Ground']]]) {
    if (src) for (const k of keys) if (src.a?.[k] !== undefined) h += row(k, src.a[k], src.b[k]);
  }
  const rt = st.rounds?.totals || [];
  if (rt.length) h += `<h2>${esc(T('Significant strikes by round', 'Golpes significativos por round'))}</h2>` + rt.map((r, j) => rowLb('Round ' + (j + 1), r.a?.['Sig. str.'] ?? '-', r.b?.['Sig. str.'] ?? '-')).join('');
  if (!h) return '';
  const when = liveStatsData?.updated ? new Date(liveStatsData.updated) : null;
  const whenTxt = when && !isNaN(when) ? when.toLocaleTimeString(S.pt ? 'pt-BR' : 'en-US', {hour: '2-digit', minute: '2-digit'}) : '';
  return `<div class="live-stats"><p class="live-stats-head"><b>${esc(T('Fight stats', 'Stats da luta'))}</b> <span class="mu sm">UFCStats${whenTxt ? ` · ${esc(whenTxt)}` : ''}</span></p>${h}</div>`;
}

/* Aplica um live_stats.json já baixado ao mapa da tela (e guarda o
   carimbo de atualização). Extraído de refreshLive() para o selo e
   o smoke poderem alimentar o mapa sem fetch. */
export function applyLiveStats(e, stats) {
  if (!stats) return;
  liveStatsData = stats;
  liveStatsMap = matchLiveStats(e, stats);
}

/* ---------- Pitaco do Valter (js/valter.js) ----------
 * O pitaco aparece SÓ em luta encerrada, num slot próprio
 * [data-valter] do card — pintado in-place, como os selos e os
 * stats: nunca re-renderiza a tela, nunca toca no scorecard, no
 * foco nem no polling. A luta é montada a partir do status oficial
 * da ESPN (vencedor/método) + os stats do live_stats.json (totals
 * na ordem do app, já com o flip do matchLiveStats). Sem vencedor
 * identificado, sem pitaco. */
export function liveValterFight(e, f, i) {
  const comp = liveMap.get(i);
  const st = liveStatusFor(f, comp);
  if (st?.state !== 'post') return null;
  const ls = liveStatsMap.get(i);
  let res = null;
  if (st.winner === f.a.name) res = 'a';
  else if (st.winner === f.b.name) res = 'b';
  else if (ls?.res === 'a' || ls?.res === 'b') res = ls.res;
  if (!res) return null;
  return {a: {id: f.a.id, name: f.a.name}, b: {id: f.b.id, name: f.b.name},
    res, method: ls?.method || st.method || '', round: ls?.round || '', time: ls?.time || '',
    div: f.div || '', date: e.date || '', totals: ls?.totals || null, sig: ls?.sig || null};
}

/* Pinta só os slots [data-valter], in-place — o pitaco some
   sozinho se a luta ainda não terminou (string vazia). */
export function paintValter(e) {
  if (typeof document === 'undefined' || !e) return;
  e.fights.forEach((f, i) => {
    const slot = document.querySelector(`[data-valter="${slotKey(e, f)}"]`);
    if (!slot) return;
    const vf = liveValterFight(e, f, i);
    slot.innerHTML = vf ? valterPitacoHtml(vf) : '';
  });
}

/* Pinta só os slots [data-live-stats], in-place — nunca
   re-renderiza a tela, nunca toca no scorecard. */
export function paintLiveStats(e) {
  if (typeof document === 'undefined' || !e) return;
  e.fights.forEach((f, i) => {
    const slot = document.querySelector(`[data-live-stats="${slotKey(e, f)}"]`);
    if (slot) slot.innerHTML = liveStatsHtmlFor(i);
  });
  paintValter(e);
}

async function fetchLiveStats() {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), LIVE_TIMEOUT_MS);
  try {
    const r = await globalThis.fetch(LIVE_STATS_URL, {cache: 'no-cache', signal: ctrl.signal});
    clearTimeout(id);
    if (!r.ok) return null;
    return await r.json();
  } catch {
    clearTimeout(id);
    return null;
  }
}

export function liveSlotHtml(e, f, i, comp = liveMap.get(i)) {
  const s = liveStatusFor(f, comp);
  if (!s) return `<div class="live-head wait"><span>${esc(T('Fetching live results…', 'Buscando resultado ao vivo…'))}</span></div>`;
  if (s.state === 'in') {
    return `<div class="live-head live"><span class="live-dot"></span><b>${esc(T('LIVE', 'AO VIVO'))}</b><span class="live-clock">R${esc(s.period ?? '?')}${s.clock ? ` · ${esc(s.clock)}` : ''}</span></div>`;
  }
  if (s.state === 'post') {
    const chk = liveDecisionCheckFor(i, comp);
    const chkHtml = chk
      ? `<div class="live-check"><span class="tag" style="background:${DEC_COL[chk.cls]};color:#000">${esc(DEC_LABELS()[chk.cls])}</span> <span class="mu sm">${esc(T('model', 'modelo'))}: ${(chk.po * 100).toFixed(0)}% · ${esc(T('model estimate, not a verdict', 'estimativa do modelo, não um veredito'))}</span></div>`
      : '';
    return `<div class="live-head done"><b>${esc(T('Finished', 'Encerrada'))}</b>${s.winner ? `<span class="live-winner">${esc(T('Winner', 'Venceu'))} <b>${esc(s.winner)}</b></span>` : ''}</div>`
      + (s.scores ? `<div class="live-judges">${esc(T('Judges', 'Juízes'))} · ${s.scores.map(x => esc(x)).join(' · ')}</div>`
        : `<div class="live-judges">${esc(s.method)}</div>`)
      + chkHtml
      + liveFightStatsLinkHtml(e);
  }
  return `<div class="live-head wait"><span>${esc(s.label)}</span></div>`;
}

export function liveMetaHtml() {
  if (liveError && !liveUpdatedAt) return `<span class="mu sm">${esc(T('Live results unavailable right now.', 'Resultado ao vivo indisponível no momento.'))}</span>`;
  const when = liveUpdatedAt ? liveUpdatedAt.toLocaleTimeString(S.pt ? 'pt-BR' : 'en-US', {hour: '2-digit', minute: '2-digit', second: '2-digit'}) : '—';
  return `<span class="mu sm">${esc(T('Official result (ESPN)', 'Resultado oficial (ESPN)'))} · ${esc(T('updated at', 'atualizado às'))} <b>${esc(when)}</b></span>`;
}

/* Pinta só os selos e a linha de "atualizado às" — não re-renderiza a
   tela, para não apagar o scorecard manual nem rolar a página. */
export function paintLive(e) {
  if (typeof document === 'undefined' || !e) return;
  e.fights.forEach((f, i) => {
    const slot = document.querySelector(`[data-live="${slotKey(e, f)}"]`);
    if (slot) slot.innerHTML = liveSlotHtml(e, f, i);
  });
  const meta = document.getElementById('live-meta');
  if (meta) meta.innerHTML = liveMetaHtml();
  applyLiveFocus(e);
  paintValter(e);
}

async function fetchLive(dateStr) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), LIVE_TIMEOUT_MS);
  try {
    const r = await globalThis.fetch(`${ESPN_SCOREBOARD}?dates=${dateStr.replaceAll('-', '')}`, {cache: 'no-cache', signal: ctrl.signal});
    clearTimeout(id);
    if (!r.ok) return null;
    return parseScoreboard(await r.json());
  } catch {
    clearTimeout(id);
    return null;
  }
}

/* Busca o scoreboard e pinta. Falha de rede/ESPN: marca erro, mantém
   os selos anteriores e o scorecard intactos. */
export async function refreshLive(e) {
  if (!e) return false;
  const [comps, stats] = await Promise.all([fetchLive(e.date), fetchLiveStats()]);
  if (stats) { // 404/erro mantém os stats anteriores; evento diferente zera o mapa
    applyLiveStats(e, stats);
  }
  if (!comps) { liveError = true; paintLive(e); paintLiveStats(e); return false; }
  liveError = false;
  liveUpdatedAt = new Date();
  liveMap = matchLiveFights(e.fights, comps);
  paintLive(e);
  paintLiveStats(e);
  preloadLiveDetails(e);
  // Card encerrado: não há mais o que atualizar.
  if (e.fights.every((f, i) => liveStatusFor(f, liveMap.get(i))?.state === 'post')) stopLivePolling();
  return true;
}

/* ---------- Pré-carregamento das estatísticas (segundo plano) ----------
 * Dispara ensureFighterDetail() por lutador do evento — é o que o
 * Raio-X (Simulador) e as fichas aguardam antes de renderizar, e o
 * que hoje demora no celular. Fire-and-forget: não bloqueia a
 * renderização da tela e qualquer falha é ignorada (tudo continua
 * funcionando como hoje, carregando sob demanda). Prioridade: a luta
 * em andamento primeiro, depois o resto do card; no máximo 3
 * downloads de chunks em paralelo (os chunks são por ano e
 * compartilhados entre lutadores — S._chunks deduplica). Lutadores
 * já iniciados não repetem (dedupe por evento). */
let preloadEventId = null;
let preloadStarted = new Set();

export function preloadLiveDetails(e) {
  if (!e) return;
  if (preloadEventId !== e.id) { preloadEventId = e.id; preloadStarted = new Set(); }
  const order = [...e.fights.keys()].sort((a, b) => {
    const sa = liveStatusFor(e.fights[a], liveMap.get(a))?.state, sb = liveStatusFor(e.fights[b], liveMap.get(b))?.state;
    return (sa === 'in' ? 0 : 1) - (sb === 'in' ? 0 : 1);
  });
  const queue = [];
  for (const i of order) for (const side of ['a', 'b']) {
    const id = mid(e.fights[i][side].id);
    if (!preloadStarted.has(id)) { preloadStarted.add(id); queue.push(id); }
  }
  if (!queue.length) return;
  let active = 0, next = 0;
  const step = () => {
    while (active < 3 && next < queue.length) {
      const id = queue[next++];
      active++;
      Promise.resolve().then(() => ensureFighterDetail(id)).catch(() => {}).finally(() => { active--; step(); });
    }
  };
  step();
}

export function startLivePolling(e) {
  if (!e) return;
  if (liveTimer && liveEventId === e.id) return; // já rodando: vAoVivo re-renderiza no clique do scorecard
  stopLivePolling();
  liveEventId = e.id;
  liveEvent = e;
  attachVisibility();
  refreshLive(e);
  liveTimer = setInterval(() => { refreshLive(e); }, LIVE_POLL_MS);
}

export function stopLivePolling() {
  if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
  liveEventId = null;
  liveEvent = null;
  detachVisibility();
}

/* ---------- Pausa em segundo plano ----------
 * document.visibilitychange: com a aba escondida o intervalo para
 * (nada de bateria/dados em background); ao voltar a visible, busca
 * imediatamente (sem esperar os 30 s) e retoma o intervalo. */
let liveEvent = null;
let visAttached = false;

function onVisibility() {
  if (!liveEvent || typeof document === 'undefined') return;
  if (document.hidden) {
    if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
  } else {
    refreshLive(liveEvent);
    if (!liveTimer) liveTimer = setInterval(() => { refreshLive(liveEvent); }, LIVE_POLL_MS);
  }
}

function attachVisibility() {
  if (visAttached || typeof document === 'undefined' || !document.addEventListener) return;
  document.addEventListener('visibilitychange', onVisibility);
  visAttached = true;
}

function detachVisibility() {
  if (!visAttached || typeof document === 'undefined' || !document.removeEventListener) return;
  document.removeEventListener('visibilitychange', onVisibility);
  visAttached = false;
}
