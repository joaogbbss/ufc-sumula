# ufc-sumula

Súmula UFC — Códice de Combate: app estático (PWA) com eventos, lutadores,
rankings, simulador, Lutador Ideal, Lab estatístico, Raio-X, Estúdio e Jogos.

## Como rodar localmente

```bash
python -m http.server 8000
# abrir http://localhost:8000
```

O app usa **ES Modules nativos** (`type="module"`, sem build e sem frameworks)
e **não abre direto pelo arquivo (`file://`)** — o navegador bloqueia os
módulos. Use sempre um servidor local ou o GitHub Pages. Se a tela ficar
no "Módulo não carregou", é isso.

## Estrutura

- `index.html` — shell enxuto (marca `#m`, handler global de erro, módulo principal).
- `css/style.css` — temas Obsidiana e Pergaminho, responsivo.
- `js/state.js` — estado global `S`, utilidades, preferências (`localStorage`).
- `js/data.js` — carregamento: `fights_index.json`, chunks por ano sob demanda.
- `js/models.js` — WHR, Elo, OPA, DLI, Monte Carlo e agregações.
- `js/ui.js` — sheets, busca global, componentes compartilhados entre telas.
- `js/export.js` — exportação universal (`window.XEXP`): PNG, CSV, copiar.
- `js/views/` — uma tela por módulo (`home`, `events`, `fighters`, `rankings`,
  `sim`, `ideal`, `lab`, `xray`, `studio`, `games`).
- `js/router.js` — rotas hash (`#/home`, `#/events`, `#/sim/<a>/<b>`...).
- `js/legacy-bridge.js` — ponte para os scripts clássicos `extras.js` e
  `sherdog.js` (não reescritos; carregados nessa ordem, depois do boot).
- `js/main.js` — boot: carrega os legados, roda `init()` e a primeira rota.
- `data/` — base gerada pelo pipeline (`scraper.py`, `analytics.py`,
  `build_web_data.py`, `extras.py`); ver `.github/workflows/atualizar.yml`.

## Pipeline de dados

Diário (GitHub Actions, 09:00 UTC): `scraper.py` → `analytics.py` →
`build_web_data.py` → `enrich_external.py` → `extras.py` →
`tests/check_data.py` → commit de `data/`.
