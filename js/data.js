/* js/data.js — Fase 2 (ES Modules). Carregamento de dados: fetch com timeout, boot progressivo, chunks sob demanda (Fase 1). */
import { S, T, esc, mid, num } from './state.js';

/* Timeout por tamanho: arquivos grandes (>5 MB) precisam de mais tempo
   no celular. 'fights' (legado, 21 MB) tem 45 s; o índice (3,8 MB) 30 s. */
export const FETCH_TIMEOUT = {fights: 45000, fights_index: 30000, fighters: 20000, analytics: 20000};

export async function fetchPath(url, timeoutMs) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, {cache: 'no-cache', signal: ctrl.signal});
    clearTimeout(id);
    return r.ok ? await r.json() : null;
  } catch {
    clearTimeout(id);
    return null;
  }
}

export async function fetchJson(n, timeoutMs) {
  return fetchPath('data/' + n + '.json', timeoutMs || FETCH_TIMEOUT[n] || 12000);
}

/* ---------- Carregamento progressivo (Fase 1) ---------- */
export const BOOT_STEPS = [
  ['events', 'eventos', 'events'], ['fights_index', 'lutas', 'fights'],
  ['fighters', 'lutadores', 'fighters'], ['overrides', 'correções', 'overrides'],
  ['meta', 'metadados', 'metadata'], ['upcoming', 'próximos eventos', 'upcoming events'],
  ['photos', 'fotos', 'photos'], ['photos_big', 'fotos grandes', 'big photos'], ['roster', 'plantel', 'roster'],
  ['decisions', 'decisões', 'decisions'], ['ufc_rankings', 'rankings oficiais', 'official rankings'],
  ['analytics', 'análises', 'analytics'], ['model_features', 'modelo de estatísticas', 'stats model'],
  ['lab_aggregates', 'agregados do Lab', 'Lab aggregates']
];

export function setProgress(done, total, label, failed) {
  const el = document.getElementById('m'); if (!el) return;
  const pct = total ? Math.round(done / total * 100) : 0;
  el.innerHTML = `<p class="mu" style="padding:2rem 0 .5rem">${T('Loading UFC database…', 'Carregando base de dados do UFC…')}</p>`
    + `<div style="height:8px;background:var(--s2);border-radius:4px;overflow:hidden"><i style="display:block;height:100%;width:${pct}%;background:var(--gd)"></i></div>`
    + `<p class="mu sm" style="margin-top:.5rem">${esc(label)} — ${done}/${total} (${pct}%)${failed && failed.length ? ' · ' + T('failed: ', 'falhou: ') + failed.map(esc).join(', ') : ''}</p>`;
}

/* ---------- Chunks sob demanda (Fase 1) ----------
   Um chunk = um ano de lutas completas (totals/sig/rounds). Só é baixado
   quando uma tela individual precisa dele (luta expandida, ficha,
   simulador). Funções globais (league/pre/wearIdx/Lab) NUNCA chamam
   isto: elas usam os pré-agregados do boot (S.league, S.modelFeatures,
   S.labAgg). O detalhe é mesclado nas entradas do índice, só em memória. */
export async function fetchChunk(year) {
  if (!S._chunks) S._chunks = new Map();
  if (S._chunks.has(year)) return S._chunks.get(year);
  const p = (async () => {
    const c = await fetchPath('data/fights_chunks/' + year + '.json', 30000);
    if (c && c.fights) for (const f of c.fights) {
      const cur = S._fgById && S._fgById.get(f.id);
      if (cur) { cur.totals = f.totals; cur.sig = f.sig; cur.rounds = f.rounds; cur._detail = true; }
    }
    return c;
  })();
  S._chunks.set(year, p);
  return p;
}

export async function ensureFightDetail(fid) {
  const f = S._fgById ? S._fgById.get(fid) : S.fg.find(x => x.id === fid);
  if (!f || f.totals || f._detail || S.legacyFullLoad) return f || null;
  await fetchChunk(String(f.date || '').slice(0, 4));
  return f;
}

export async function ensureFighterDetail(id) {
  if (S.legacyFullLoad) return;
  const years = [...new Set(S.fg.filter(f => mid(f.a.id) === id || mid(f.b.id) === id).map(f => String(f.date || '').slice(0, 4)).filter(Boolean))];
  await Promise.all(years.map(y => fetchChunk(y)));
}

/* Ponte para os módulos clássicos (extras.js / sherdog.js). */
window.ensureFightDetail = ensureFightDetail;

window.ensureFighterDetail = ensureFighterDetail;

/* Acesso aos pré-agregados do boot (model_features.json).
   ft = [sl_a, al_a, td_a, sl_b, al_b, td_b, head_before_a, head_before_b, pr] */
export const featOf = f => S.modelFeatures && S.modelFeatures.features ? S.modelFeatures.features[f.id] : null;

export const hasStats = f => { const ft = featOf(f); return ft ? (ft[0] || ft[3] || ft[2] || ft[5]) : !!(f.totals); };

export const sigLanded = (f, side) => { const ft = featOf(f); if (ft) return ft[side === 'a' ? 0 : 3]; const t = f.totals && f.totals[side]; return t ? num(t['Sig. str.']) : 0; };
