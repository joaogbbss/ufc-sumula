/* js/legacy-bridge.js — Fase 2 (ES Modules).
   Ponte para os scripts clássicos extras.js e sherdog.js (não reescritos na Fase 2).
   Expõe em window os globais que eles usam (lista verificada por análise AST dos
   identificadores livres dos dois arquivos, mais os handlers inline do HTML),
   além de window.__sumula, e carrega os dois scripts na ordem original:
   sherdog.js e depois extras.js.
   Também expõe os handlers inline do HTML gerado pelo app (onclick="spI(this)" etc.),
   que em ES Modules deixariam de resolver como globais.
   Obs.: 'name' NÃO é exposto — os legados não o usam e window.name coage valores
   para string, o que quebraria uma função. */
import { $, S, T, M, esc, fmt, av, photoOf, mid, num, lb, empty, ini, styLabel } from './state.js';
import { att, secs, sg, sr, league, pre, mmTog } from './models.js';
import { ensureFightDetail } from './data.js';
import { refGo } from './views/events.js';
import { spI, jmp } from './views/fighters.js';
import { ageSel } from './views/lab.js';
import './export.js'; // garante window.XEXP antes de extras.js

const globals = { $, S, T, M, esc, fmt, av, photoOf, mid, num, att, secs, lb, sg, sr, empty, ini, league, pre, styLabel, ensureFightDetail, spI, refGo, mmTog, jmp, ageSel };
Object.assign(window, globals);
window.__sumula = globals;

function loadScript(src) {
  return new Promise(resolve => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve(true);
    s.onerror = () => { console.warn('[sumula] não foi possível carregar ' + src); resolve(false); };
    document.head.appendChild(s);
  });
}

export async function loadLegacy() {
  await loadScript('sherdog.js');
  await loadScript('extras.js');
}
