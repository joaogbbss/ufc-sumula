/* js/views/ideal.js — Fase 2 (ES Modules). Tela Lutador Ideal. */
import { $, M, S, T, YR, av, esc } from '../state.js';
import { fetchJson } from '../data.js';
import { STD, divHs, divOf, dm, getE, isDivElig, lastName } from '../models.js';
import { isOnRoster } from '../ui.js';
import { XEXP } from '../export.js';

/* ======== ABA PRINCIPAL: LUTADOR IDEAL (ARQUÉTIPO ANATÔMICO INTERATIVO) ======== */
export const ID_STATE = {era: 'all', div: 'ALL', zone: 'fist'};

export const ID_ZONES = () => [
  {
    k: 'aura', icon: 'I.',
    nm: T('Aura / Brain (Clutch & Dominance)', 'Aura / Cérebro (Clutch & Dominância)'),
    short: T('Aura & IQ', 'Aura & QI'),
    desc: T('Peak WHR dominance, championship reign equity and career résumé score against elite opposition.', 'Pico de dominância WHR, vitórias em disputas de cinturão e campanha histórica contra a elite.'),
    minOk: (f, dv, minN) => f.n >= minN,
    score: (id, f, rm, dv, isHist) => {
      const tw = dv === 'ALL' ? (f.tw || 0) : (dm().get(id)?.get(dv)?.tw || 0);
      if (isHist) return (dv === 'ALL' ? (rm?.hs || 0) : divHs(rm, dv)) * 1.45 + 0.26 * ((f.whr_pk || f.pk || 1500) - 1500) + 12 * tw;
      return ((f.whr_eff ?? f.whr ?? 1500) - 1500) + 18 * tw + 0.2 * ((f.qw || 1500) - 1500);
    },
    fmt: (id, f, rm, dv, isHist) => {
      const tw = dv === 'ALL' ? (f.tw || 0) : (dm().get(id)?.get(dv)?.tw || 0);
      return isHist ? `WHR ${T('Peak', 'Pico')} ${Math.round(f.whr_pk || f.pk)} · ${tw} 🏆 · ${T('Score', 'Campanha')} ${Math.round(dv === 'ALL' ? (rm?.hs || 0) : divHs(rm, dv))}` : `WHR ${T('Current', 'Atual')} ${Math.round(f.whr_eff ?? f.whr)} · ${tw} 🏆 · ${T('Peak', 'Pico')} ${Math.round(f.whr_pk || f.pk)}`;
    },
    badge: (id, f, rm, dv, isHist) => isHist ? `${Math.round(f.whr_pk || f.pk)} PK` : `${Math.round(f.whr_eff ?? f.whr)} WHR`
  },
  {
    k: 'chin', icon: 'II.',
    nm: T('Head / Chin (Chin & Defensive IQ)', 'Cabeça / Queixo (Queixo & QI Defensivo)'),
    short: T('Chin & Def.', 'Queixo & Def.'),
    desc: T('Knockout/knockdown durability index (0–100) combined with OPA™ opponent-adjusted striking defense against elite opposition.', 'Índice de resistência de queixo (0–100) combinado à defesa de golpes significativos ajustada pelo ataque dos rivais (OPA™) contra a elite.'),
    minOk: (f, dv, minN) => f.n >= Math.max(minN, dv === 'ALL' ? 8 : 4) && (f.sa || 0) >= (dv === 'ALL' ? 280 : 100),
    score: (id, f, rm, dv, isHist) => (f.chin || 65) * 1.15 + 11 * (f.opa_d || 0) + 0.082 * (((isHist ? f.whr_pk : f.whr_eff) || 1500) - 1500) + 0.06 * ((f.opp || 1500) - 1500) + ((f.ka || 0) === 0 ? 8 : 0) + Math.min(10, (f.sa || 0) / 80),
    fmt: (id, f) => `${T('Chin', 'Queixo')} ${f.chin || 65}/100 · OPA™ Def ${f.opa_d >= 0 ? '+' : ''}${f.opa_d || 0}/m · ${f.ka || 0} KD / ${f.sa || 0} sig.`,
    badge: (id, f) => `${f.chin || 65}/100`
  },
  {
    k: 'fist', icon: 'III.',
    nm: T('Fists / Arms (Striking & KO Power)', 'Punhos / Braços (Trocação & Poder de KO)'),
    short: T('Fists & Power', 'Punhos & KO'),
    desc: T('OPA™ clean-standing striking efficiency adjusted for rival defense, combined with knockdown lethality (DLI), KOs and strength of schedule.', 'Eficiência de trocação em pé limpo ajustada pela defesa dos rivais (OPA™), combinada à letalidade de knockdown (DLI), KOs no UFC e nível de oposição.'),
    minOk: (f, dv, minN) => f.n >= minN && (f.sl || 0) >= (dv === 'ALL' ? 200 : 80) && (f.w?.[0] || 0) >= (dv === 'ALL' ? 4 : 1),
    score: (id, f, rm, dv, isHist) => 13.5 * (f.opa_s || 0) + 0.30 * (f.dli || 100) + 3.2 * (f.w?.[0] || 0) + 1.35 * (f.kd || 0) + 0.075 * (((isHist ? f.whr_pk : f.whr_eff) || 1500) - 1500) + 0.06 * ((f.opp || 1500) - 1500),
    fmt: (id, f) => `${f.w?.[0] || 0} KOs (${f.kd || 0} KDs) · DLI ${f.dli || 100} · OPA™ Str ${f.opa_s >= 0 ? '+' : ''}${f.opa_s || 0}/m`,
    badge: (id, f) => `${f.w?.[0] || 0} KOs · DLI ${f.dli || 100}`
  },
  {
    k: 'lung', icon: 'IV.',
    nm: T('Lungs / Heart (State-Free Cardio & Pace)', 'Pulmão / Coração (Cardio & Ritmo)'),
    short: T('Lungs & Pace', 'Pulmão & Cardio'),
    desc: T('Championship-round output retention free of ground-control state bias (R3–R5 vs R1), clean standing pace and distance wins.', 'Retenção de ritmo nos rounds finais livre de viés de estado no solo (R3–R5 vs R1), volume em pé limpo por minuto e vitórias em lutas longas.'),
    minOk: (f, dv, minN) => f.n >= Math.max(minN, dv === 'ALL' ? 8 : 4) && (f.w?.[2] || 0) >= (dv === 'ALL' ? 4 : 1) && (f.raw_s || 0) >= 2.5,
    score: (id, f, rm, dv, isHist) => 75 * (f.stam || 1) + 8.5 * (f.raw_s || 0) + 2.6 * (f.w?.[2] || 0) + 0.075 * (((isHist ? f.whr_pk : f.whr_eff) || 1500) - 1500) + 0.05 * ((f.opp || 1500) - 1500),
    fmt: (id, f) => `${T('Cardio R3–R5', 'Cardio R3–R5')}: ${Math.round((f.stam || 1) * 100)}% · ${T('Clean pace', 'Ritmo limpo')} ${f.raw_s || 0}/m · ${f.w?.[2] || 0} DEC`,
    badge: (id, f) => `${Math.round((f.stam || 1) * 100)}% R3+`
  },
  {
    k: 'core', icon: 'V.',
    nm: T('Core / Hips (Wrestling & Positional Control)', 'Tronco / Quadril (Wrestling & Controle)'),
    short: T('Core & Wrestling', 'Tronco & Quedas'),
    desc: T('OPA™ takedown and positional control pressure per 15 minutes adjusted for rival takedown defense and opposition strength.', 'Pressão de quedas e controle posicional por 15 minutos ajustada pela defesa de quedas e força dos adversários enfrentados (OPA™).'),
    minOk: (f, dv, minN) => f.n >= Math.max(minN, dv === 'ALL' ? 7 : 4) && (f.opa_g || 0) > 0,
    score: (id, f, rm, dv, isHist) => 14.5 * (f.opa_g || 0) + 5.5 * (f.opa_td || 0) + 0.085 * (((isHist ? f.whr_pk : f.whr_eff) || 1500) - 1500) + 0.065 * ((f.opp || 1500) - 1500) + 1.1 * Math.min(18, f.n),
    fmt: (id, f) => `OPA™ Wrestling ${f.opa_g >= 0 ? '+' : ''}${f.opa_g || 0}/15m · ${T('Grappling Def.', 'Def. Solo')} ${f.opa_td >= 0 ? '+' : ''}${f.opa_td || 0}`,
    badge: (id, f) => `+${f.opa_g || 0}/15m`
  },
  {
    k: 'joint', icon: 'VI.',
    nm: T('Joints / Grip (Submission Threat & BJJ)', 'Articulações / Pegada (Finalização & Jiu-Jitsu)'),
    short: T('Joints & Subs', 'Pegada & Subs'),
    desc: T('UFC submission finishes combined with productive ground threat per minute and submission attempts per 15 min.', 'Vitórias por finalização no UFC combinadas à ameaça produtiva por minuto de solo e tentativas de finalização a cada 15 min.'),
    minOk: (f, dv, minN) => f.n >= minN && (f.w?.[1] || 0) >= (dv === 'ALL' ? 3 : 1),
    score: (id, f, rm, dv, isHist) => 6.4 * (f.w?.[1] || 0) + 4.8 * Math.min(10, f.gt || 0) + 4.2 * (f.sub15 || 0) + 0.055 * (((isHist ? f.whr_pk : f.whr_eff) || 1500) - 1500) + 0.04 * ((f.opp || 1500) - 1500),
    fmt: (id, f) => `${f.w?.[1] || 0} ${T('UFC Submissions', 'Finalizações no UFC')} · ${T('Ground threat', 'Ameaça no solo')} ${f.gt || 0}/m (${f.sub15 || 0} sub/15m)`,
    badge: (id, f) => `${f.w?.[1] || 0} SUBs`
  },
  {
    k: 'leg', icon: 'VII.',
    nm: T('Legs / Shins (Kicking Game & Low Kicks)', 'Pernas / Canelas (Jogo de Chutes & Low Kicks)'),
    short: T('Legs & Kicks', 'Pernas & Chutes'),
    desc: T('Significant leg kicks landed per clean standing minute (Bayesian-shrunk), total landed kicks and opposition strength.', 'Chutes significativos conectados por minuto em pé limpo (com encolhimento bayesiano), volume acumulado e nível de oposição.'),
    minOk: (f, dv, minN) => f.n >= minN && (f.leg_tot || 0) >= (dv === 'ALL' ? 85 : 22),
    score: (id, f, rm, dv, isHist) => 36 * (f.leg_m || 0) + 0.16 * Math.min(450, f.leg_tot || 0) + 0.072 * (((isHist ? f.whr_pk : f.whr_eff) || 1500) - 1500) + 0.055 * ((f.opp || 1500) - 1500),
    fmt: (id, f) => `${(f.leg_m || 0).toFixed(2)} ${T('sig. leg kicks / standing min', 'chutes sig. / min em pé')} · ${f.leg_tot || 0} ${T('total landed', 'conectados')}`,
    badge: (id, f) => `${(f.leg_m || 0).toFixed(2)}/min`
  }
];

export function computeIdeal(era, dv) {
  const isHist = era === 'all', E = getE('ALL'), anF = S.an?.fighters || {};
  const cut18 = new Date(Date.now() - 1.5 * YR).toISOString().slice(0, 10);
  const minN = dv === "Women's Featherweight" ? 3 : (dv === 'ALL' ? 5 : 4);
  const pool = [];
  for (const [id, f] of Object.entries(anF)) {
    if (!isDivElig(id, dv, isHist, f.n)) continue;
    if (!isHist) {
      if (S.ros && !isOnRoster(id)) continue;
      const offRanked = S.urk?.fighters?.[id]?.cur_rank != null;
      if (f.last < cut18 && !offRanked) continue;
      if ((f.phys_pen || 0) > 85) continue;
    }
    const rm = E.RM.get(id);
    if (!rm) continue;
    pool.push({id, f, rm});
  }
  const out = {};
  for (const z of ID_ZONES()) {
    const cands = pool.filter(x => z.minOk(x.f, dv, minN)).map(x => ({
      ...x,
      sc: z.score(x.id, x.f, x.rm, dv, isHist),
      metric: z.fmt(x.id, x.f, x.rm, dv, isHist),
      badge: z.badge(x.id, x.f, x.rm, dv, isHist)
    })).sort((a, b) => b.sc - a.sc).slice(0, 5);
    out[z.k] = {z, top: cands};
  }
  return out;
}

export async function vIdeal() {
  // Defesa em profundidade: se analytics.json ainda não chegou (ex.: abriu
  // direto em #/ideal, ou o fetch de 12s falhou), espera por ele em vez de
  // renderizar o esqueleto vazio — computeIdeal() precisa de S.an.fighters.
  if (!S.an) {
    M(`<h1>${T('Ideal Fighter — Anatomical Codex', 'Lutador Ideal — Códice Anatômico')}</h1><p class="mu" style="padding:1rem 0">${T('Loading analytics…', 'Carregando análises…')}</p>`);
    S.an = await fetchJson('analytics');
    if (!S.an) {
      M(`<h1>${T('Ideal Fighter — Anatomical Codex', 'Lutador Ideal — Códice Anatômico')}</h1><p class="empty">${T('analytics.json not found.', 'analytics.json não encontrado.')}</p>`);
      return;
    }
    if ((location.hash.split('/')[1] || 'home') !== 'ideal') return;
  }
  const divs = STD;
  M(`<h1>${T('Ideal Fighter — Anatomical Codex', 'Lutador Ideal — Códice Anatômico')}<span class="xbar" data-xk="ideal"></span></h1>
  <div class="ctl">
    <label>${T('Era / Roster', 'Era / Plantel')}<select id="id-era"><option value="all">${T('All-Time (UFC History)', 'Todos os Tempos (All-Time)')}</option><option value="cur">${T('Current Era (Active Roster)', 'Era Atual (Ativos)')}</option></select></label>
    <label>${T('Division', 'Divisão')}<select id="id-div"><option value="ALL">${T('General (Pound-for-Pound)', 'Geral (Peso-por-Peso)')}</option>${divs.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('')}</select></label>
  </div>
  <div class="seg" id="id-tabs"></div>
  <div class="idl-wrap"><div class="card idl-stage" id="id-svg-box"></div><div id="id-panel"></div></div>
  <h2>${T('Complete 7-Zone Anatomical Blueprint', 'Códice Completo do Lutador Perfeito (I–VII)')}</h2>
  <div class="idl-sum" id="id-sum"></div>`);

  $('#id-era').value = ID_STATE.era;
  $('#id-div').value = ID_STATE.div;

  const render = () => {
    const res = computeIdeal(ID_STATE.era, ID_STATE.div), zones = ID_ZONES();
    if (!res[ID_STATE.zone]) ID_STATE.zone = 'fist';
    const curZ = res[ID_STATE.zone], w1 = id => { const h = res[id]?.top?.[0]; return h ? lastName(S.F.get(h.id)?.name || '') : '—'; };
    const b1 = id => res[id]?.top?.[0]?.badge || '';

    $('#id-tabs').innerHTML = zones.map(z => `<button type="button" data-idz="${z.k}" class="${ID_STATE.zone === z.k ? 'on' : ''}">${z.icon} ${z.short}</button>`).join('');

    const zCls = k => `idl-z${ID_STATE.zone === k ? ' on' : ''}`;
    $('#id-svg-box').innerHTML = `<svg class="idl-svg" viewBox="0 0 420 550" role="img" aria-label="Anatomical Fighter Blueprint">
      <defs>
        <radialGradient id="auraGrad" cx="50%" cy="17%" r="22%">
          <stop offset="0%" stop-color="#f5c518" stop-opacity="0.45"/>
          <stop offset="65%" stop-color="#6c8cff" stop-opacity="0.12"/>
          <stop offset="100%" stop-color="#090a0d" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="torsoGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#2a2e38" stop-opacity="0.55"/>
          <stop offset="100%" stop-color="#13151a" stop-opacity="0.85"/>
        </linearGradient>
      </defs>
      <!-- Vitruvian Codex Compass & Geometry -->
      <polygon points="145,14 275,14 395,134 395,416 275,536 145,536 25,416 25,134" fill="none" stroke="var(--ln2)" stroke-opacity="0.38" stroke-width="1.2" stroke-dasharray="6 4"/>
      <circle cx="210" cy="260" r="188" fill="none" stroke="var(--gd)" stroke-opacity="0.22" stroke-width="1"/>
      <circle cx="210" cy="260" r="146" fill="none" stroke="var(--ln2)" stroke-opacity="0.25" stroke-width="0.9" stroke-dasharray="2 4"/>
      <line x1="210" y1="12" x2="210" y2="538" stroke="var(--ln2)" stroke-opacity="0.22" stroke-width="1"/>
      <line x1="25" y1="260" x2="395" y2="260" stroke="var(--ln2)" stroke-opacity="0.22" stroke-width="1"/>
      <circle cx="210" cy="92" r="76" fill="url(#auraGrad)"/>

      <!-- Base Fighter Silhouette Shadow -->
      <path d="M188,68 C188,48 232,48 232,68 C232,85 226,98 223,108 L242,118 L278,132 L306,184 L315,244 L292,250 L276,195 L260,168 L256,225 L262,285 L278,378 L286,472 L294,504 L262,508 L252,468 L238,382 L218,302 L202,302 L182,382 L168,468 L158,508 L126,504 L134,472 L142,378 L158,285 L164,225 L160,168 L144,195 L128,250 L105,244 L114,184 L142,132 L178,118 L197,108 C194,98 188,85 188,68 Z" fill="url(#torsoGrad)" stroke="var(--ln2)" stroke-opacity="0.55" stroke-width="1.4"/>

      <!-- 1. AURA / CÉREBRO (Halo & Crown) -->
      <g class="${zCls('aura')}" data-idz="aura">
        <path class="z-body" d="M156,64 A56,52 0 1,1 264,64 A44,38 0 1,0 156,64 Z"/>
        <ellipse class="z-body" cx="210" cy="62" rx="18" ry="11"/>
        <line class="z-line" x1="242" y1="42" x2="310" y2="30"/>
        <circle class="z-node" cx="210" cy="44" r="5.5"/>
        <text class="z-lbl" x="314" y="26">I · AURA / IQ</text>
        <text class="z-sub" x="314" y="40">${esc(w1('aura'))} · ${esc(b1('aura'))}</text>
      </g>

      <!-- 2. CABEÇA / QUEIXO (Jaw & Cranium) -->
      <g class="${zCls('chin')}" data-idz="chin">
        <path class="z-body" d="M190,72 C190,56 230,56 230,72 C230,90 223,106 210,110 C197,106 190,90 190,72 Z"/>
        <line class="z-line" x1="190" y1="90" x2="108" y2="74"/>
        <circle class="z-node" cx="210" cy="96" r="5.5"/>
        <text class="z-lbl" x="104" y="70" text-anchor="end">II · ${T('CHIN & DEF', 'QUEIXO & DEF')}</text>
        <text class="z-sub" x="104" y="84" text-anchor="end">${esc(w1('chin'))} · ${esc(b1('chin'))}</text>
      </g>

      <!-- 3. PULMÃO / CORAÇÃO (Chest / Cardiopulmonary) -->
      <g class="${zCls('lung')}" data-idz="lung">
        <path class="z-body" d="M172,130 L206,126 L206,192 L168,184 Z M214,126 L248,130 L252,184 L214,192 Z"/>
        <line class="z-line" x1="248" y1="154" x2="312" y2="122"/>
        <circle class="z-node" cx="210" cy="158" r="5.5"/>
        <text class="z-lbl" x="316" y="118">IV · ${T('CARDIO', 'PULMÃO')}</text>
        <text class="z-sub" x="316" y="132">${esc(w1('lung'))} · ${esc(b1('lung'))}</text>
      </g>

      <!-- 4. PUNHOS / BRAÇOS (Shoulders, Biceps & Gloves) -->
      <g class="${zCls('fist')}" data-idz="fist">
        <path class="z-body" d="M168,124 L138,136 L112,184 L104,242 L130,248 L146,194 L164,166 Z M252,124 L282,136 L308,184 L316,242 L290,248 L274,194 L256,166 Z"/>
        <line class="z-line" x1="112" y1="184" x2="96" y2="152"/>
        <circle class="z-node" cx="116" cy="222" r="5.5"/>
        <circle class="z-node" cx="304" cy="222" r="5.5"/>
        <text class="z-lbl" x="92" y="146" text-anchor="end">III · ${T('FISTS & KO', 'PUNHOS & KO')}</text>
        <text class="z-sub" x="92" y="160" text-anchor="end">${esc(w1('fist'))} · ${esc(b1('fist'))}</text>
      </g>

      <!-- 5. TRONCO / QUADRIL (Core, Abs & Hips — Wrestling) -->
      <g class="${zCls('core')}" data-idz="core">
        <path class="z-body" d="M166,196 L254,196 L262,286 L222,304 L198,304 L158,286 Z"/>
        <line class="z-line" x1="258" y1="242" x2="312" y2="226"/>
        <circle class="z-node" cx="210" cy="244" r="5.5"/>
        <text class="z-lbl" x="316" y="222">V · WRESTLING</text>
        <text class="z-sub" x="316" y="236">${esc(w1('core'))} · ${esc(b1('core'))}</text>
      </g>

      <!-- 6. ARTICULAÇÕES / PEGADA (Wrists, Forearms & Grappling Hooks) -->
      <g class="${zCls('joint')}" data-idz="joint">
        <path class="z-body" d="M100,236 L134,242 L130,276 L96,268 Z M286,242 L320,236 L324,268 L290,276 Z"/>
        <line class="z-line" x1="100" y1="258" x2="96" y2="294"/>
        <circle class="z-node" cx="114" cy="256" r="5.5"/>
        <circle class="z-node" cx="306" cy="256" r="5.5"/>
        <text class="z-lbl" x="92" y="290" text-anchor="end">VI · ${T('JOINTS & SUB', 'PEGADA & SUB')}</text>
        <text class="z-sub" x="92" y="304" text-anchor="end">${esc(w1('joint'))} · ${esc(b1('joint'))}</text>
      </g>

      <!-- 7. PERNAS / CHUTES (Quads, Calves & Shins) -->
      <g class="${zCls('leg')}" data-idz="leg">
        <path class="z-body" d="M158,292 L200,304 L182,390 L168,488 L130,488 L142,384 Z M220,304 L262,292 L278,384 L290,488 L252,488 L238,390 Z"/>
        <line class="z-line" x1="274" y1="392" x2="314" y2="378"/>
        <circle class="z-node" cx="164" cy="395" r="5.5"/>
        <circle class="z-node" cx="256" cy="395" r="5.5"/>
        <text class="z-lbl" x="318" y="374">VII · ${T('LEGS & KICKS', 'CHUTES')}</text>
        <text class="z-sub" x="318" y="388">${esc(w1('leg'))} · ${esc(b1('leg'))}</text>
      </g>
    </svg>
    <p class="mu sm" style="text-align:center;margin:.4rem 0 0">${T('Tap or hover any body part to inspect its #1 holder and Top 5.', 'Toque ou passe o mouse em qualquer região do corpo para inspecionar o #1 e o Top 5.')}</p>`;

    // Painel lateral de detalhes da zona selecionada
    if (!curZ || !curZ.top.length) {
      $('#id-panel').innerHTML = `<div class="card" style="padding:1.2rem"><p class="empty">${T('Not enough qualified fighters in this division/era.', 'Sem lutadores qualificados suficientes nesta divisão/era.')}</p></div>`;
    } else {
      const h1 = curZ.top[0], p1 = S.F.get(h1.id) || {}, dv1 = ID_STATE.div === 'ALL' ? divOf(h1.id, ID_STATE.era === 'all') : ID_STATE.div;
      const hiSc = curZ.top[0].sc, loSc = curZ.top.at(-1).sc;
      $('#id-panel').innerHTML = `<div class="card" style="padding:1.1rem 1.2rem;border-top:3px solid var(--gd)">
        <div class="mu sm" style="text-transform:uppercase;letter-spacing:.08em;color:var(--gd);font-weight:800">${curZ.z.icon} ${curZ.z.nm}</div>
        <p class="mu sm" style="margin:.25rem 0 .8rem">${curZ.z.desc}</p>
        <div class="hero" style="margin:.4rem 0 .9rem">
          ${av(h1.id, p1.name, 'big')}
          <div style="min-width:0;flex:1">
            <span class="tag">#1 ${ID_STATE.era === 'all' ? 'ALL-TIME' : T('CURRENT', 'ATUAL')} · ${esc(dv1)}</span>
            <h2 style="margin:.3rem 0 .15rem;font-size:2rem;color:var(--tx)"><a href="#/fighter/${h1.id}">${esc(p1.name || h1.id)}</a></h2>
            <div class="mu sm">${esc(p1.nick ? '“' + p1.nick + '” · ' : '')}${esc(p1.record || '')}${p1.country ? ' • 🌍 ' + esc(p1.country) : ''}</div>
            <div style="margin-top:.45rem;font-weight:700;color:var(--gd);font-size:.95rem">${h1.metric}</div>
          </div>
        </div>
        <div class="acts" style="margin-bottom:.9rem">
          <a class="btn" href="#/fighter/${h1.id}">👤 ${T('Open Profile', 'Abrir Ficha')}</a>
          <a class="btn" href="#/lab/sim/${h1.id}">⚔️ ${T('Simulate Fight', 'Simular Luta')}</a>
          <a class="btn" href="#/lab/cards/${h1.id}">🃏 ${T('View Card', 'Ver Card')}</a>
        </div>
        <div style="border-top:1px solid var(--ln);padding-top:.7rem">
          <b class="sm" style="text-transform:uppercase;letter-spacing:.06em;color:var(--mu)">${T('Top 5 Leaderboard — ', 'Top 5 Especialistas — ')}${curZ.z.short}</b>
          ${curZ.top.map((x, idx) => {
            const pf = S.F.get(x.id) || {}, dvf = ID_STATE.div === 'ALL' ? divOf(x.id, ID_STATE.era === 'all') : ID_STATE.div;
            const pct = hiSc === loSc ? 100 : Math.max(12, ((x.sc - loSc) / (hiSc - loSc)) * 100);
            return `<a class="card rk" href="#/fighter/${x.id}" style="margin:.45rem 0 0;padding:.55rem .85rem"><span class="ring sm" style="${idx === 0 ? '--rc:var(--gd)' : ''}"><span>${idx + 1}</span></span><span class="nm">${esc(pf.name || x.id)} <span class="mu sm">(${esc(dvf)}${pf.country ? ' · ' + esc(pf.country) : ''})</span><small>${x.metric}</small><i class="mb"><b style="width:${pct}%"></b></i></span><span class="rt" style="font-size:1.35rem">${esc(x.badge)}</span></a>`;
          }).join('')}
        </div>
      </div>`;
    }

    // Resumo completo das 7 zonas (#1 de cada parte do corpo)
    $('#id-sum').innerHTML = zones.map(z => {
      const top1 = res[z.k]?.top?.[0];
      if (!top1) return '';
      const pf = S.F.get(top1.id) || {}, dvf = ID_STATE.div === 'ALL' ? divOf(top1.id, ID_STATE.era === 'all') : ID_STATE.div;
      return `<div class="card idl-sc${ID_STATE.zone === z.k ? ' on' : ''}" data-idz="${z.k}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.35rem">
          <span style="font:800 .85rem var(--d);letter-spacing:.07em;text-transform:uppercase;color:var(--gd)">${z.icon} ${z.short}</span>
          <span class="tag">${esc(top1.badge)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:.65rem">
          ${av(top1.id, pf.name, 'sm')}
          <div style="min-width:0;flex:1">
            <div style="font:800 1.15rem/1.1 var(--d);text-transform:uppercase">${esc(pf.name || top1.id)}</div>
            <div class="mu sm" style="font-size:.76rem">${esc(dvf)}${pf.country ? ' · ' + esc(pf.country) : ''}</div>
            <div class="mu sm" style="font-size:.75rem;color:var(--tx);margin-top:.15rem">${top1.metric}</div>
          </div>
        </div>
      </div>`;
    }).join('');

    XEXP.reg('ideal', () => ({
      kind: 'table',
      title: T('Ideal Fighter Blueprint', 'Arquétipo do Lutador Ideal') + ` (${ID_STATE.era === 'all' ? 'All-Time' : T('Current Era', 'Era Atual')} · ${ID_STATE.div === 'ALL' ? 'P4P' : ID_STATE.div})`,
      file: 'lutador-ideal-' + ID_STATE.era + '-' + ID_STATE.div.toLowerCase(),
      sub: T('The 7 statistical #1 body-zone holders in the UFC', 'Os 7 detentores #1 por zona anatômica no UFC'),
      cols: [T('Body Zone', 'Zona Anatômica'), T('#1 Fighter', 'Lutador #1'), T('Division', 'Divisão'), T('Key Metric', 'Métrica Principal')],
      rows: zones.map(z => {
        const t1 = res[z.k]?.top?.[0], pf = t1 ? S.F.get(t1.id) : null;
        return [z.short, pf ? pf.name : '—', t1 ? divOf(t1.id, ID_STATE.era === 'all') : '—', t1 ? t1.metric : '—'];
      })
    }));
  };

  $('#id-era').onchange = e => { ID_STATE.era = e.target.value; render(); };
  $('#id-div').onchange = e => { ID_STATE.div = e.target.value; render(); };
  $('#m').onclick = e => {
    const zEl = e.target.closest('[data-idz]');
    if (zEl) {
      ID_STATE.zone = zEl.dataset.idz;
      render();
    }
  };
  const svgBox = $('#id-svg-box');
  if (svgBox) {
    svgBox.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse') return;
      const zEl = e.target.closest('[data-idz]');
      if (zEl && zEl.dataset.idz !== ID_STATE.zone) {
        ID_STATE.zone = zEl.dataset.idz;
        render();
      }
    });
  }
  render();
}
