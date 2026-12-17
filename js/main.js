/* js/main.js — Fase 2 (ES Modules). Boot do app: carrega os legados, roda init() e dispara a primeira rota. */
import { $, S, T, mid } from './state.js';
import { BOOT_STEPS, fetchJson, setProgress } from './data.js';
import { showUpdateBanner, uiInit } from './ui.js';
import { route } from './router.js';

import './views/xray.js';
import './views/studio.js';
import { initGames } from './views/games.js';

/* Atualização do Service Worker (Fase 4): o worker novo fica em "waiting"
   até o usuário tocar no banner "Nova versão disponível — Recarregar".
   O toque envia SKIP_WAITING; quando o worker assume (controllerchange),
   a página recarrega — uma única vez. Sem toque, nada recarrega. */
export function watchServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').then(reg => {
    const prompt = w => showUpdateBanner(() => w.postMessage({ type: 'SKIP_WAITING' }));
    if (reg.waiting) prompt(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) prompt(nw);
      });
    });
  }).catch(() => {});
}

export async function init() {
  // Lutador Ideal depende de analytics.json: carregar junto com o resto,
  // em paralelo, ANTES de route() — antes era buscado em segundo plano
  // (.then sem await) e a aba podia renderizar com S.an ainda vazio.
  // Carregamento progressivo: cada arquivo atualiza a barra, em vez da
  // mensagem estática "Carregando base de dados do UFC…".
  const res = {}, failed = [];
  let doneN = 0;
  setProgress(0, BOOT_STEPS.length, T('Starting…', 'Iniciando…'), failed);
  await Promise.all(BOOT_STEPS.map(async ([key, pt, en]) => {
    const v = await fetchJson(key);
    res[key] = v; doneN++;
    const label = S.pt ? pt : en;
    // 'photos' é opcional: photos.json pode não existir ainda e photoOf()
    // faz fallback para a foto do scraper — não é falha do boot.
    if (v == null && key !== 'photos' && key !== 'photos_big') failed.push(label);
    setProgress(doneN, BOOT_STEPS.length, (S.pt ? 'Carregando ' : 'Loading ') + label + '…', failed);
  }));
  // Índice enxuto (Fase 1) ou fallback para o fights.json completo.
  let fg = null;
  if (res.fights_index && res.fights_index.fights) {
    S.league = res.fights_index.league || null; S.legacyFullLoad = false;
    fg = res.fights_index.fights;
  } else {
    setProgress(doneN, BOOT_STEPS.length, T('Loading full fights file (fallback)…', 'Carregando arquivo completo de lutas (fallback)…'), failed);
    fg = await fetchJson('fights');
    S.legacyFullLoad = true; S.league = null;
  }
  S.modelFeatures = res.model_features || null;
  S.labAgg = res.lab_aggregates || null;
  const ev = res.events, fi = res.fighters, ov = res.overrides, meta = res.meta, up = res.upcoming, ph = res.photos, ros = res.roster, dd = res.decisions, urk = res.ufc_rankings, an = res.analytics;
    S.big = res.photos_big || null;   // foto grande (corpo inteiro ufc.com), diferente do retrato
    S.pu = (ph && ph.photos) || null; S.rej = ph && ph.rej ? new Set(ph.rej) : null;   // fotos verificadas pelo photos.py
    S.ros = ros || null;
    S.dd = dd || null; S.urk = urk || null; S.an = an || null;
  if (ov) S.ov = {merges:{}, div:{}, exclude:[], ...ov};
  S.ev = ev || [];
  S.meta = meta || {};
  S.up = (up && up.events) || [];
  (fi || []).forEach(f => S.F.set(f.id, f));
  // Hidrata status de Roster diretamente de data/roster.json (prioridade máxima: dispensas/aposentadorias > suspensos > plantel ativo > ex-UFC)
  if (S.ros && S.ros.by_div) {
    const actMap = new Map(), depMap = new Map(), suspSet = new Set(), upSet = new Set();
    for (const [dv, info] of Object.entries(S.ros.by_div)) for (const id of (info.ids || [])) actMap.set(mid(id), dv);
    for (const d of (S.ros.departures || [])) if (d.id) depMap.set(mid(d.id), d.kind || 'released');
    for (const s of (S.ros.suspended || [])) if (s.id) suspSet.add(mid(s.id));
    for (const e of S.up) for (const f of (e.fights || [])) { if (f.a?.id) upSet.add(mid(f.a.id)); if (f.b?.id) upSet.add(mid(f.b.id)); }
    for (const [id, f] of S.F) {
      if (depMap.has(id) && !actMap.has(id)) { f.roster = depMap.get(id); delete f.roster_div; }
      else if (suspSet.has(id)) { f.roster = 'suspended'; }
      else if (actMap.has(id) || upSet.has(id)) { f.roster = 'active'; if (actMap.has(id)) f.roster_div = actMap.get(id); }
      else { f.roster = 'former'; delete f.roster_div; }
    }
  }
  S.fg = (fg || []).filter(f => !S.ov.exclude.includes(f.id)).map(f => ({...f, div: S.ov.div[f.id] || f.div}));
  S._fgById = new Map(S.fg.map(f => [f.id, f]));
  $('#lg').onclick = () => {
    S.pt = !S.pt;
    try { localStorage.sumulaLang = S.pt ? 'pt' : 'en'; } catch {}
    route();
  };
  const applyTheme = t => {
    const isP = t === 'parchment';
    document.documentElement.dataset.theme = isP ? 'parchment' : 'dark';
    const mc = document.querySelector('meta[name="theme-color"]');
    if (mc) mc.content = isP ? '#e9dec7' : '#100d0a';
    const tb = $('#th');
    if (tb) {
      tb.title = isP ? T('Switch to Obsidian & Bronze', 'Alternar para Obsidiana & Bronze') : T('Switch to KCD Parchment', 'Alternar para Pergaminho KCD');
      tb.innerHTML = isP
        ? '<svg class="ico" viewBox="0 0 24 24"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/></svg>'
        : '<svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>';
    }
  };
  try { applyTheme(localStorage.sumulaTheme || 'dark'); } catch { applyTheme('dark'); }
  const thBtn = $('#th');
  if (thBtn) thBtn.onclick = () => {
    const nx = document.documentElement.dataset.theme === 'parchment' ? 'dark' : 'parchment';
    try { localStorage.sumulaTheme = nx; } catch {}
    applyTheme(nx);
  };
  uiInit(route);
  if (window.XLOAD) await window.XLOAD();
  watchServiceWorker();
  addEventListener('hashchange', route);
  route();
}

window.__sumulaLoaded = true;
try { await initGames(); } catch (e) { console.warn('[sumula] jogos/legado indisponível:', e); }
init();
