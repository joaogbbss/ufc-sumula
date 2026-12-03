/* js/router.js — Fase 2 (ES Modules). Roteador hash (#/home, #/events, ...) e navegação. */
import { $, S, T } from './state.js';
import { closeAll, icoOf } from './ui.js';
import { vEvent, vEvents } from './views/events.js';
import { vFighter, vFighters } from './views/fighters.js';
import { vHome } from './views/home.js';
import { vIdeal } from './views/ideal.js';
import { vLab } from './views/lab.js';
import { vRank } from './views/rankings.js';
import { vSim } from './views/sim.js';

export function route() {
  const [, p, id, fid] = location.hash.split('/'), k = p || 'home';
  document.documentElement.lang = S.pt ? 'pt-BR' : 'en';
  $('#lg').textContent = S.pt ? 'EN' : 'PT';
  const NAVS = [
    ['home', T('Home', 'Início')],
    ['events', T('Events', 'Eventos')],
    ['ranking', 'Rankings'],
    ['fighters', T('Fighters', 'Lutadores')],
    ['sim', T('Simulator', 'Simulador')],
    ['ideal', T('Ideal Fighter', 'Lutador Ideal')],
    ['lab', 'Lab'],
    ...(window.XT ? window.XT() : [])
  ], cur = k === 'event' ? 'events' : k === 'fighter' ? 'fighters' : k;
  S.nav = {more: NAVS.slice(5)};
  $('#nv').innerHTML = NAVS.map(([x, l], i) => `<a href="#/${x}" data-p="${x}"${i >= 5 ? ' class="mo"' : ''}>${icoOf(x)}<span>${l}</span></a>`).join('') + `<button type="button" class="more${S.nav.more.some(([x]) => x === cur) ? ' on' : ''}" id="mo" aria-haspopup="dialog">${icoOf('more')}<span>${T('More', 'Mais')}</span></button>`;
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.p === cur));
  closeAll();
  $('#ft').textContent = (S.meta.updated ? T('Data updated ', 'Base atualizada em ') + new Date(S.meta.updated).toLocaleString(S.pt ? 'pt-BR' : 'en-US') + '. ' : '') + T('Source: ufcstats.com', 'Fonte: ufcstats.com');
  const run = () => {
    $('#m').onclick = null; $('#m').oninput = null; scrollTo(0, 0);
    ({home:vHome, events:vEvents, event:vEvent, ranking:vRank, fighters:vFighters, fighter:vFighter, sim:vSim, ideal:vIdeal, lab:vLab, ...(window.XV || {})}[k] || vHome)(decodeURIComponent(id || ''), fid && decodeURIComponent(fid));
  };
  document.startViewTransition && !matchMedia('(prefers-reduced-motion:reduce)').matches ? document.startViewTransition(run) : run();
}
