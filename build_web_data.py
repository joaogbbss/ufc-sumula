#!/usr/bin/env python3
"""build_web_data.py: gera os arquivos web particionados do Súmula UFC.

Lê data/fights.json (completo, ~21 MB) e gera, sem tocar nele:

  - data/fights_index.json
      Versão enxuta, carregada no boot: só os campos necessários para
      Home, Eventos, Rankings, Fichas e cálculos básicos. NÃO contém
      totals / sig / rounds. Inclui, no cabeçalho, os agregados da liga
      (o que a função JS league() calculava varrendo todas as lutas).
  - data/fights_chunks/<ano>.json
      Detalhes completos round a round, um arquivo por ano (~1,4 MB
      nos anos recentes). Carregados SOB DEMANDA, só quando o usuário
      expande uma luta, abre uma ficha ou simula — nunca no boot e
      nunca em massa.
  - data/model_features.json
      Tabela compacta, por luta, com os únicos números de totals/sig/
      rounds que funções GLOBAIS e síncronas do JS precisam:
        [sl_a, al_a, td_a, sl_b, al_b, td_b, head_before_a, head_before_b, pr]
      sl/al/td alimentam pre() (modelo de estatísticas / regressão
      logística) e apexStats()/refsPanel() (ritmo e golpes antes do
      KO); head_before alimenta wearIdx() (golpes na cabeça acumulados
      ANTES da luta); pr = golpes sig. no R3 / golpes sig. no R1
      alimenta o painel de altitude do Lab. Sem ela, pre(), wearIdx()
      e os painéis do Lab teriam de baixar todos os chunks anuais —
      o que este script existe para evitar. Carregada no boot, em
      paralelo (~390 KB).
  - data/lab_aggregates.json
      Agregados que painéis GLOBAIS do Lab calculavam varrendo todas
      as lutas: refs (por árbitro), apex (Apex vs. arenas), altitude
      (alta altitude vs. nível do mar) e judge_pool (ids elegíveis
      para o jogo "Seja o Juiz"). Carregado no boot (~20 KB).
  - data/web_manifest.json
      Manifesto com contagens, anos, bytes e sha256 de cada arquivo
      gerado, para o app e o tests/check_data.py conferirem a
      integridade sem reabrir os 21 MB.

Regra de ouro: nenhuma função global (league, pre, wearIdx, refsPanel,
apexStats, homePanel/altitude, campsPanel/ageInner/homePanel via
pre().rows) pode disparar download de chunks. Chunks só entram em
telas individuais (luta expandida, ficha, simulador, Seja o Juiz,
card Sherdog de luta realizada).

Uso: python build_web_data.py
Roda depois de analytics.py e antes de tests/check_data.py no workflow.
Somente biblioteca padrão.
"""
import hashlib
import json
import math
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

DATA = Path("data")
OUT_CHUNKS = DATA / "fights_chunks"

# Campos enxutos do índice — tudo que Home/Eventos/Rankings/Fichas e
# os cálculos básicos (WHR, Elo, divisões, cinturões) precisam.
INDEX_KEYS = (
    "id", "ev", "date", "ord", "a", "b", "res", "div", "title", "tt",
    "method", "round", "time", "fmt", "ref", "detail", "bonus",
)
# Campos pesados, que ficam SÓ nos chunks.
HEAVY_KEYS = ("totals", "sig", "rounds")

ALT_RE = re.compile(
    r"mexico city|ciudad de mexico|salt lake city|denver|albuquerque|bogot[aá]",
    re.I,
)


def num(v):
    """'34 of 71' -> 34.0 ; '0' -> 0.0 ; '---' -> 0.0 (igual ao JS num())."""
    if v is None:
        return 0.0
    s = str(v).strip().split(" ")[0].rstrip("%")
    try:
        return float(s)
    except ValueError:
        return 0.0


def att(v):
    """'34 of 71' -> 71 (igual ao JS att())."""
    m = re.search(r"of\s+(\d+)", str(v or ""))
    return int(m.group(1)) if m else 0


def secs(v):
    """'3:12' -> 192 (igual ao JS secs())."""
    m = re.match(r"^\s*(\d+):(\d+)\s*$", str(v or ""))
    return int(m.group(1)) * 60 + int(m.group(2)) if m else 0


def mins(f):
    """Minutos de luta, igual ao JS mins() (round/time/fmt)."""
    try:
        r = int(f.get("round") or 0)
    except (TypeError, ValueError):
        r = 0
    m = re.match(r"^(\d+):(\d+)$", str(f.get("time") or ""))
    if not r or not m:
        return 0.0
    fm = re.search(r"\((\d+(?:-\d+)+)\)", str(f.get("fmt") or ""))
    if fm:
        ls = [int(x) for x in fm.group(1).split("-")]
        prev = sum(ls[: r - 1]) if r - 1 <= len(ls) else (r - 1) * 5
    else:
        prev = (r - 1) * 5
    return prev + int(m.group(1)) + int(m.group(2)) / 60.0


def klass(method):
    m = str(method or "")
    if re.match(r"^(ko|tko)", m, re.I):
        return "KO"
    if re.match(r"^sub", m, re.I):
        return "SUB"
    if re.match(r"decision", m, re.I):
        return "DEC"
    return "OTH"


def r1(x):
    return round(x, 1)


def mean_var(values):
    n = len(values)
    if not n:
        return 0.0, 0.0, 0
    mean = sum(values) / n
    var = sum((x - mean) ** 2 for x in values) / max(n - 1, 1)
    return round(mean, 4), round(var, 4), n


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def main():
    fights_p = DATA / "fights.json"
    if not fights_p.exists():
        raise SystemExit("data/fights.json não encontrado — rode o scraper.py antes.")
    fights = json.loads(fights_p.read_text(encoding="utf-8"))
    events = json.loads((DATA / "events.json").read_text(encoding="utf-8")) \
        if (DATA / "events.json").exists() else []
    decisions = json.loads((DATA / "decisions.json").read_text(encoding="utf-8")) \
        if (DATA / "decisions.json").exists() else {"fights": {}}
    overrides = json.loads((DATA / "overrides.json").read_text(encoding="utf-8")) \
        if (DATA / "overrides.json").exists() else {}
    merges = (overrides or {}).get("merges", {}) or {}
    div_overrides = (overrides or {}).get("div", {}) or {}
    for f in fights:  # ex.: BMF segue a categoria dos lutadores envolvidos
        if f.get("id") in div_overrides:
            f["div"] = div_overrides[f["id"]]

    def mid(fid):
        return merges.get(fid, fid)

    generated = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # ---------- 1. Índice enxuto ----------
    index_fights = [{k: f.get(k) for k in INDEX_KEYS} for f in fights]
    for f in index_fights:
        assert not any(k in f for k in HEAVY_KEYS), "índice com campo pesado"

    # ---------- 2. Agregados da liga (JS league()) ----------
    lg = {"min": 0.0, "sl": 0, "sa": 0, "tdl": 0, "tda": 0, "sub": 0,
          "kd": 0, "ct": 0, "W": {"KO": 0, "SUB": 0, "DEC": 0, "OTH": 0}, "w": 0}
    for f in fights:
        if f.get("res") in ("draw", "nc"):
            continue
        m = mins(f)
        tot = f.get("totals")
        if tot and m:
            lg["min"] += 2 * m
            for s in ("a", "b"):
                A = tot.get(s) or {}
                lg["sl"] += num(A.get("Sig. str."))
                lg["sa"] += att(A.get("Sig. str."))
                lg["tdl"] += num(A.get("Td"))
                lg["tda"] += att(A.get("Td"))
                lg["sub"] += num(A.get("Sub. att"))
                lg["kd"] += num(A.get("KD"))
                lg["ct"] += secs(A.get("Ctrl"))
        lg["W"][klass(f.get("method"))] += 1
        lg["w"] += 1
    lg["min"] = round(lg["min"], 2)

    index = {
        "v": 1,
        "generated": generated,
        "n_fights": len(fights),
        "league": lg,
        "fights": index_fights,
    }
    index_b = dump(index)
    (DATA / "fights_index.json").write_bytes(index_b)

    # ---------- 3. Chunks por ano ----------
    OUT_CHUNKS.mkdir(exist_ok=True)
    by_year = defaultdict(list)
    for f in fights:
        by_year[str(f.get("date", "")[:4])].append(f)
    chunk_info = {}
    for year in sorted(by_year):
        chunk = {"v": 1, "year": int(year), "n_fights": len(by_year[year]),
                 "fights": by_year[year]}
        b = dump(chunk)
        p = OUT_CHUNKS / f"{year}.json"
        p.write_bytes(b)
        chunk_info[year] = {"file": f"fights_chunks/{year}.json",
                            "n_fights": len(by_year[year]),
                            "bytes": len(b), "sha256": sha256_bytes(b)}
    # Remove chunks de anos que não existem mais (ex.: base recriada).
    for p in OUT_CHUNKS.glob("*.json"):
        if p.stem not in chunk_info:
            p.unlink()

    # ---------- 4. model_features: pre() + wearIdx() ----------
    # Ordem cronológica igual à do JS (data asc, ord desc) para o
    # acumulado de golpes na cabeça ANTES da luta.
    ordered = sorted(fights, key=lambda f: (f.get("date") or "", -(f.get("ord") or 0)))
    cum_head = {}
    features = {}
    for f in ordered:
        ia, ib = mid(f["a"]["id"]), mid(f["b"]["id"])
        hb_a = cum_head.get(ia, 0)
        hb_b = cum_head.get(ib, 0)
        tot = f.get("totals") or {}
        ta, tb = tot.get("a") or {}, tot.get("b") or {}
        # Ritmo R3/R1 (JS homePanel/altitude): golpes sig. totais no R3
        # divididos pelos do R1; null quando não há rounds ou R1 = 0.
        rt = (f.get("rounds") or {}).get("totals") or []
        pr = None
        if rt and len(rt) >= 3:
            def _L(i):
                return num((rt[i].get("a") or {}).get("Sig. str.")) \
                    + num((rt[i].get("b") or {}).get("Sig. str."))
            if _L(0) > 0:
                pr = round(_L(2) / _L(0), 4)
        # [sl_a, al_a, td_a, sl_b, al_b, td_b, head_before_a, head_before_b, pr]
        # sl_a = golpes acertados por A; al_a = golpes acertados por B
        # (absorvidos por A); td_a = quedas de A. Idem para B.
        features[f["id"]] = [
            int(num(ta.get("Sig. str."))), int(num(tb.get("Sig. str."))),
            int(num(ta.get("Td"))),
            int(num(tb.get("Sig. str."))), int(num(ta.get("Sig. str."))),
            int(num(tb.get("Td"))),
            int(hb_a), int(hb_b), pr,
        ]
        sig = f.get("sig") or {}
        cum_head[ia] = cum_head.get(ia, 0) + int(num((sig.get("b") or {}).get("Head")))
        cum_head[ib] = cum_head.get(ib, 0) + int(num((sig.get("a") or {}).get("Head")))
    model_features = {"v": 1, "generated": generated,
                      "n_fights": len(fights), "features": features}
    mf_b = dump(model_features)
    (DATA / "model_features.json").write_bytes(mf_b)

    # ---------- 5. lab_aggregates: refs, apex, altitude, judge_pool ----------
    # Árbitros (JS refsPanel()).
    refs = {}
    ab = abn = 0
    for f in fights:
        if not f.get("ref") or f.get("res") == "nc":
            continue
        k = klass(f.get("method"))
        r = refs.setdefault(f["ref"], {"n": 0, "KO": 0, "SUB": 0, "DEC": 0,
                                       "OTH": 0, "ab": 0, "abn": 0})
        r["n"] += 1
        r[k] += 1
        if k == "KO" and f.get("res") in ("a", "b"):
            tot = f.get("totals") or {}
            winner = tot.get(f["res"]) or {}
            if winner:
                v = num(winner.get("Sig. str."))
                r["ab"] += v
                r["abn"] += 1
                ab += v
                abn += 1
    refs_out = {name: [r["n"], r["KO"], r["SUB"], r["DEC"], r["OTH"],
                       r1(r["ab"]), r["abn"]] for name, r in refs.items()}

    # Apex vs. arenas (JS apexStats()).
    evs = {e["id"]: e for e in events}
    def is_apex(e):
        return bool(e and re.search(r"las vegas", e.get("location") or "", re.I)
                    and (e.get("date") or "") >= "2020-05-01"
                    and re.search(r"fight night|on espn|on abc|ufc vegas",
                                  e.get("name") or "", re.I)
                    and not re.match(r"^ufc\s*\d+", e.get("name") or "", re.I))
    def is_crowd(e):
        return bool(e and not is_apex(e) and (e.get("date") or "") >= "2018-01-01"
                    and not ("2020-03-01" <= (e.get("date") or "") <= "2021-06-30"))
    apex = {"ap": {"n": 0, "ko": 0, "dec": 0, "spl": 0, "pace": []},
            "cr": {"n": 0, "ko": 0, "dec": 0, "spl": 0, "pace": []}}
    for f in fights:
        if f.get("res") == "nc":
            continue
        e = evs.get(f.get("ev"))
        g = apex["ap"] if is_apex(e) else apex["cr"] if is_crowd(e) else None
        if not g:
            continue
        g["n"] += 1
        if klass(f.get("method")) == "KO":
            g["ko"] += 1
        if re.search(r"decision", f.get("method") or "", re.I):
            g["dec"] += 1
            if re.search(r"split|majority", f.get("method") or "", re.I):
                g["spl"] += 1
        m = mins(f)
        tot = f.get("totals") or {}
        if tot.get("a") and tot.get("b") and m > 0:
            g["pace"].append((num(tot["a"].get("Sig. str."))
                              + num(tot["b"].get("Sig. str."))) / m)
    apex_out = {}
    for k, g in apex.items():
        pm, pv, pn = mean_var(g["pace"])
        apex_out[k] = {"n": g["n"], "ko": g["ko"], "dec": g["dec"],
                       "spl": g["spl"], "pace_mean": pm, "pace_var": pv,
                       "pace_n": pn}

    # Altitude (JS homePanel(), segunda varredura).
    alt = {"hi": {"n": 0, "late": 0, "pr": []},
           "lo": {"n": 0, "late": 0, "pr": []}}
    for f in fights:
        if f.get("res") == "nc":
            continue
        loc = (evs.get(f.get("ev")) or {}).get("location") or ""
        g = alt["hi"] if ALT_RE.search(loc) else alt["lo"]
        g["n"] += 1
        try:
            r = int(f.get("round") or 0)
        except (TypeError, ValueError):
            r = 0
        if klass(f.get("method")) in ("KO", "SUB") and r >= 3:
            g["late"] += 1
        t = (f.get("rounds") or {}).get("totals") or []
        if t and len(t) >= 3:
            def L(i):
                return num((t[i].get("a") or {}).get("Sig. str.")) \
                    + num((t[i].get("b") or {}).get("Sig. str."))
            if L(0) > 0:
                g["pr"].append(L(2) / L(0))
    alt_out = {}
    for k, g in alt.items():
        pm, pv, pn = mean_var(g["pr"])
        alt_out[k] = {"n": g["n"], "late": g["late"],
                      "pr_mean": pm, "pr_var": pv, "pr_n": pn}

    # Seja o Juiz (JS extras.js jNew()): lutas com decisão, >=3 rounds
    # e com o mesmo nº de rounds no modelo de decisões.
    dec_fights = (decisions or {}).get("fights") or {}
    judge_pool = []
    for f in fights:
        if f["id"] not in dec_fights or f.get("res") not in ("a", "b"):
            continue
        rt = (f.get("rounds") or {}).get("totals") or []
        if len(rt) >= 3 and len(dec_fights[f["id"]][4]) == len(rt):
            judge_pool.append(f["id"])

    lab = {"v": 1, "generated": generated,
           "refs": refs_out, "apex": apex_out, "altitude": alt_out,
           "judge_pool": judge_pool}
    lab_b = dump(lab)
    (DATA / "lab_aggregates.json").write_bytes(lab_b)

    # ---------- 6. Manifesto ----------
    manifest = {
        "v": 1,
        "generated": generated,
        "n_fights": len(fights),
        "n_events": len(events),
        "years": sorted(chunk_info),
        "chunks": chunk_info,
        "files": {
            "fights_index.json": {"bytes": len(index_b),
                                  "sha256": sha256_bytes(index_b),
                                  "n_fights": len(fights)},
            "model_features.json": {"bytes": len(mf_b),
                                    "sha256": sha256_bytes(mf_b),
                                    "n_fights": len(fights)},
            "lab_aggregates.json": {"bytes": len(lab_b),
                                    "sha256": sha256_bytes(lab_b),
                                    "judge_pool": len(judge_pool)},
        },
    }
    (DATA / "web_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")

    print(f"OK: {len(fights)} lutas, {len(events)} eventos")
    print(f"  fights_index.json: {len(index_b)/1e6:.2f} MB "
          f"(fights.json: {fights_p.stat().st_size/1e6:.2f} MB)")
    print(f"  chunks: {len(chunk_info)} anos, "
          f"{sum(c['bytes'] for c in chunk_info.values())/1e6:.2f} MB no total")
    print(f"  model_features.json: {len(mf_b)/1e3:.0f} KB, "
          f"lab_aggregates.json: {len(lab_b)/1e3:.0f} KB, "
          f"judge_pool: {len(judge_pool)} lutas")


if __name__ == "__main__":
    main()
