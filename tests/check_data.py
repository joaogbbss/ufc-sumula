#!/usr/bin/env python3
"""Automated data quality gate for Súmula UFC.

Runs in CI before committing data updates so corrupted or inconsistent
scrapes/analytics never reach production.
"""
import hashlib
import json
import re
import subprocess
import sys
from collections import Counter
from datetime import date
from pathlib import Path

DATA = Path("data")
TOURN_RE = re.compile(
    r"ultimate fighter|\btuf\b|road to ufc|tournament|ultimate ultimate|ultimate japan",
    re.I,
)
ACTIVE_DIVS = [
    "Heavyweight", "Light Heavyweight", "Middleweight", "Welterweight",
    "Lightweight", "Featherweight", "Bantamweight", "Flyweight",
    "Women's Bantamweight", "Women's Flyweight", "Women's Strawweight",
]


def load(name):
    p = DATA / name
    assert p.exists(), f"Arquivo ausente: {p}"
    return json.loads(p.read_text(encoding="utf-8"))


def main():
    errors = []

    events = load("events.json")
    fights = load("fights.json")
    fighters = load("fighters.json")
    analytics = load("analytics.json")
    cards = load("cards.json")
    decisions = load("decisions.json")
    live = load("live.json")
    overrides = load("overrides.json")

    assert isinstance(events, list) and len(events) >= 798, f"events.json inválido ou incompleto ({len(events) if isinstance(events, list) else 'N/A'})"
    assert isinstance(fights, list) and len(fights) >= 9000, f"fights.json inválido ou incompleto ({len(fights) if isinstance(fights, list) else 'N/A'})"
    assert isinstance(fighters, list) and len(fighters) > 2500, "fighters.json inválido"
    assert isinstance(overrides, dict), "overrides.json inválido"

    emap = {e["id"]: e for e in events}
    fmap = {f["id"]: f for f in fighters}
    if len(emap) != len(events):
        errors.append("IDs duplicados em events.json")
    if len(fmap) != len(fighters):
        errors.append("IDs duplicados em fighters.json")
    if len({f["id"] for f in fights}) != len(fights):
        errors.append("IDs duplicados em fights.json")

    by_ev = Counter(f["ev"] for f in fights)
    for e in events:
        if by_ev[e["id"]] == 0:
            errors.append(f"Evento sem lutas em fights.json: {e['id']} ({e.get('date')} {e.get('name')})")

    # Non-regression check against HEAD in git CI so completed events never vanish
    try:
        res = subprocess.run(
            ["git", "show", "HEAD:data/events.json"],
            capture_output=True, text=True, encoding="utf-8", timeout=10
        )
        if res.returncode == 0 and res.stdout:
            prev_events = json.loads(res.stdout)
            today = date.today()
            for pe in prev_events:
                pe_age = (today - date.fromisoformat(pe["date"])).days
                if pe_age >= 3 and pe["id"] not in emap:
                    errors.append(f"Regressão: evento concluído desapareceu ({pe['date']} - {pe['name']} [{pe['id']}])")
    except Exception:
        pass

    # Referential integrity + title checks
    for f in fights:
        a, b = f["a"]["id"], f["b"]["id"]
        if a == b:
            errors.append(f"Luta contra si mesmo: {f['id']}")
        if f["ev"] not in emap:
            errors.append(f"Luta sem evento: {f['id']}")
        if a not in fmap or b not in fmap:
            errors.append(f"Lutador ausente em fighters.json na luta {f['id']}")
        tt = f.get("tt") or ""
        if f.get("title") and TOURN_RE.search(tt):
            errors.append(f"Torneio/TUF marcado como cinturão: {f['id']} ({tt})")
        if "superfight" in tt.lower() and (not f.get("title") or f.get("div") != "Open Weight"):
            errors.append(f"Superfight mal classificado: {f['id']} (title={f.get('title')}, div={f.get('div')})")

    # Duplicate espn_id check
    espn_owners = Counter()
    for p in fighters:
        eid = p.get("espn_id")
        if eid:
            espn_owners[str(eid)] += 1
    dup_espn = [k for k, v in espn_owners.items() if v > 1]
    if dup_espn:
        errors.append(f"espn_id duplicado entre lutadores distintos: {dup_espn}")

    # Validate v2 ufc_rankings.json and market.json
    ufc_rk = load("ufc_rankings.json")
    if ufc_rk.get("v") != 2 or len(ufc_rk.get("divisions", {})) < 11:
        errors.append("data/ufc_rankings.json inválido ou desatualizado")
    mkt = load("market.json")
    if mkt.get("v") != 2 or len(mkt.get("fights", {})) < 6000:
        errors.append("data/market.json inválido ou sem odds históricas")

    # Active champions check
    ch = {}
    for f in sorted(fights, key=lambda x: (x["date"], -x.get("ord", 0))):
        if not f.get("title") or f.get("res") not in ("a", "b"):
            continue
        if "interim" in (f.get("tt") or "").lower():
            continue
        ch[f["div"]] = (f[f["res"]]["name"], f["date"], f.get("tt", ""))
    for dv in ACTIVE_DIVS:
        if dv not in ch:
            errors.append(f"Divisão ativa sem campeão identificado: {dv}")
        elif TOURN_RE.search(ch[dv][2]):
            errors.append(f"Campeão atual inválido (TUF/torneio) em {dv}: {ch[dv]}")

    # ---- Fase 1: arquivos web particionados (build_web_data.py) ----
    # Se o build não rodou, falha com mensagem clara em vez de deixar o
    # app sem índice/chunks no ar.
    idx = load("fights_index.json")
    mf = load("model_features.json")
    lab = load("lab_aggregates.json")
    manifest = load("web_manifest.json")
    if idx.get("v") != 1 or idx.get("n_fights") != len(fights):
        errors.append("data/fights_index.json com versão ou contagem divergente de fights.json")
    if [x["id"] for x in idx.get("fights", [])] != [x["id"] for x in fights]:
        errors.append("data/fights_index.json com ids fora de ordem ou divergentes de fights.json")
    if any(any(k in x for k in ("totals", "sig", "rounds")) for x in idx.get("fights", [])):
        errors.append("data/fights_index.json contém campo pesado (totals/sig/rounds)")
    if len(json.dumps(idx.get("fights", []), separators=(",", ":"))) > len(json.dumps(fights, separators=(",", ":"))) // 3:
        errors.append("data/fights_index.json não está enxuto o suficiente (esperado < 1/3 de fights.json)")
    if mf.get("v") != 1 or mf.get("n_fights") != len(fights):
        errors.append("data/model_features.json com versão ou contagem divergente de fights.json")
    feats = mf.get("features", {})
    if set(feats) != {f["id"] for f in fights}:
        errors.append("data/model_features.json sem feature para todas as lutas")
    elif any(not isinstance(v, list) or len(v) != 9 for v in feats.values()):
        errors.append("data/model_features.json com feature fora do formato [sl_a,al_a,td_a,sl_b,al_b,td_b,hb_a,hb_b,pr]")
    # Paridade da liga: soma de golpes significativos do índice vs. fights.json
    def _num(v):
        try:
            return float(str(v).split(" ")[0])
        except (TypeError, ValueError):
            return 0.0
    sl_tot = sum(_num((f.get("totals") or {}).get(s, {}).get("Sig. str."))
                 for f in fights if f.get("res") not in ("draw", "nc") for s in ("a", "b"))
    if idx.get("league", {}).get("sl") != sl_tot:
        errors.append(f"data/fights_index.json league.sl divergente ({idx.get('league', {}).get('sl')} != {sl_tot})")
    # Chunks: união = fights.json, sem perda nem duplicata
    chunk_ids = []
    for year, info in (manifest.get("chunks") or {}).items():
        cp = DATA / info["file"]
        if not cp.exists():
            errors.append(f"Chunk ausente: {info['file']}")
            continue
        b = cp.read_bytes()
        if hashlib.sha256(b).hexdigest() != info.get("sha256") or len(b) != info.get("bytes"):
            errors.append(f"Chunk com hash/tamanho divergente: {info['file']}")
        chunk = json.loads(b)
        if chunk.get("n_fights") != len(chunk.get("fights", [])):
            errors.append(f"Chunk com contagem divergente: {info['file']}")
        chunk_ids.extend(x["id"] for x in chunk.get("fights", []))
    if sorted(chunk_ids) != sorted(f["id"] for f in fights):
        errors.append("data/fights_chunks: união dos chunks diverge de fights.json")
    # Manifesto: hashes dos arquivos gerados
    for name, info in (manifest.get("files") or {}).items():
        fp = DATA / name
        if not fp.exists():
            errors.append(f"Arquivo do manifesto ausente: {name}")
            continue
        b = fp.read_bytes()
        if hashlib.sha256(b).hexdigest() != info.get("sha256") or len(b) != info.get("bytes"):
            errors.append(f"Manifesto com hash/tamanho divergente: {name}")
    # Lab aggregates: judge_pool só com ids reais
    pool = (lab or {}).get("judge_pool", [])
    fids = {f["id"] for f in fights}
    if not pool or any(x not in fids for x in pool):
        errors.append("data/lab_aggregates.json judge_pool vazio ou com id inexistente")
    if not (lab or {}).get("refs") or not (lab or {}).get("apex") or not (lab or {}).get("altitude"):
        errors.append("data/lab_aggregates.json sem refs/apex/altitude")

    # Sync check with analytics & derived JSONs
    an_fighters = analytics.get("fighters", {})
    if len(an_fighters) < 2500:
        errors.append(f"analytics.json com poucos lutadores: {len(an_fighters)}")
    if not cards.get("cards"):
        errors.append("cards.json vazio")
    if not decisions.get("fights"):
        errors.append("decisions.json vazio")
    if not live.get("fights"):
        errors.append("live.json vazio")

    if errors:
        print("FALHA NA VALIDAÇÃO DE DADOS:")
        for e in errors:
            print(" -", e)
        sys.exit(1)

    print(
        f"OK: {len(events)} eventos, {len(fights)} lutas, {len(fighters)} lutadores, "
        f"{len(ACTIVE_DIVS)} campeões ativos válidos, 0 inconsistências."
    )


if __name__ == "__main__":
    main()
