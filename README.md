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
- `js/router.js` — navegação em 4 pilares + `LEGACY_ROUTES` (ver abaixo).
- `js/legacy-bridge.js` — ponte para os scripts clássicos `extras.js` e
  `sherdog.js` (não reescritos; carregados nessa ordem, depois do boot).
- `js/main.js` — boot: carrega os legados, roda `init()` e a primeira rota.
- `data/` — base gerada pelo pipeline (`scraper.py`, `analytics.py`,
  `build_web_data.py`, `extras.py`); ver `.github/workflows/atualizar.yml`.

## Navegação em 4 pilares (Fase 3)

Menu principal com 4 pilares; cada pilar tem sua sub-navegação (chips sob o
topo). No celular, os pilares ficam na barra inferior fixa; no desktop, no
topo. O Raio-X vive dentro do Simulador como aba, e o Laboratório tem a aba
Sobre / Metodologia (WHR, OPA™, DLI e os números reais de validação).

| Pilar | Itens |
|---|---|
| **Central** | Início (`#/central`), Eventos (`#/central/eventos`), Previsões (`#/central/previsoes`), Probabilidade ao vivo (`#/central/ao-vivo`), Compartilhar (`#/central/sherdog`) |
| **Lutadores** | Fichas (`#/lutadores`), Rankings (`#/lutadores/rankings`), Roster UFC (`#/lutadores/roster`), Radar & Prospectos (`#/lutadores/radar`), Academias (`#/lutadores/academias`) |
| **Laboratório** | Simulador (`#/lab/sim`, com aba Raio-X em `#/lab/sim/<a>/<b>/xray`), Lutador Ideal (`#/lab/ideal`), Cards Científicos (`#/lab/cards`), Cruzador (`#/lab/cruzador`), Máquina do Tempo (`#/lab/tempo`), Juízes e árbitros (`#/lab/juizes`), Lab Estatístico (`#/lab`), Sobre / Metodologia (`#/lab/sobre`) |
| **Jogos** | DNA Secreto (`#/jogos/dna`), Seja o Juiz (`#/jogos/juiz`), Matchmaker (`#/jogos/matchmaker`), Card dos Sonhos (`#/jogos/sonhos`) |

Detalhes de evento e de lutador continuam em `#/event/<id>` e `#/fighter/<id>`.

### Rotas antigas (`LEGACY_ROUTES`, em `js/router.js`)

Todas as rotas antigas continuam funcionando e são reescritas de forma
transparente para a canônica (sem entrada extra no histórico):

| Antiga | Canônica |
|---|---|
| `#/home` | `#/central` |
| `#/events` | `#/central/eventos` |
| `#/ranking` | `#/lutadores/rankings` |
| `#/fighters` | `#/lutadores` |
| `#/sim/<a>/<b>` | `#/lab/sim/<a>/<b>` |
| `#/ideal` | `#/lab/ideal` |
| `#/xray/<a>/<b>` | `#/lab/sim/<a>/<b>/xray` |
| `#/studio[/<id>]` | `#/lab/cards[/<id>]` |
| `#/extras` | `#/jogos` |
| `#/sherdog[/f/<id>]` | `#/central/sherdog[/f/<id>]` |

## Pipeline de dados

Diário (GitHub Actions, 09:00 UTC): `scraper.py` → `analytics.py` →
`build_web_data.py` → `enrich_external.py` → `extras.py` →
`tests/check_data.py` → commit de `data/`.
