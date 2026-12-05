#!/usr/bin/env python3
"""Coluna Pós-Card do Valter Analista — workflow diário (Gemini).

Depois da rodada diária (scraper + analytics), pega o ÚLTIMO evento
da base (data/fights.json) e gera data/valter_pos_card.json chamando
a API gratuita do Gemini. O app só lê esse JSON e exibe a coluna —
nenhuma chave vai para o front-end.

Gate: se o event_id do último evento já é o registrado no JSON
existente, sai com código 0 sem fazer nada e sem commit (o workflow
só age quando entra um evento novo). --force ignora o gate (teste
manual via workflow_dispatch).

Segurança:
- A chave vem SEMPRE do ambiente GEMINI_API_KEY (GitHub Secret) —
  nunca hardcode, nunca em arquivo, nunca no log. A autenticação vai
  no header `x-goog-api-key`, nunca na URL; em caso de erro, o log
  mostra só o status HTTP, nunca o corpo da resposta.
- Sem a chave: sai com código 2 e mensagem clara (o passo do YAML
  tem continue-on-error, então a rodada diária não quebra).
- Se a API falhar (timeout, 429, 5xx, resposta inválida): NÃO escreve
  JSON parcial e NÃO quebra o workflow — loga e sai com código 0,
  mantendo a coluna anterior. Uma nova tentativa na rodada seguinte.

Uso: python valter_pos_card.py [--force] [--event <id>] [--date YYYY-MM-DD]
     [--model gemini-2.5-flash]
Modelo padrão: GEMINI_MODEL ou "gemini-2.5-flash" (tier gratuito do
AI Studio; se o modelo mudar, passe --model).
"""
import argparse
import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

OUT_NAME = "valter_pos_card.json"
DATA = Path("data")


def load(name, default):
    """Lê data/<name> (JSON) ou devolve default — stdlib, sem depender
    do scraper (que exige bs4/playwright só para importar)."""
    try:
        return json.loads((DATA / name).read_text("utf-8"))
    except Exception:
        return default


def save(name, obj):
    DATA.mkdir(parents=True, exist_ok=True)
    (DATA / name).write_text(
        json.dumps(obj, ensure_ascii=False, separators=(",", ":")), "utf-8")
DEFAULT_MODEL = "gemini-2.5-flash"
API_TIMEOUT = 90
RETRY_AFTER = 20


def last_event():
    """Último evento da base (o de maior data em events.json)."""
    evs = load("events.json", []) or []
    if not evs:
        return None
    return max(evs, key=lambda e: e.get("date", ""))


def event_fights(event_id):
    """Lutas do evento em fights.json, da principal à primeira."""
    fg = load("fights.json", []) or []
    fs = [f for f in fg if f.get("ev") == event_id]
    return sorted(fs, key=lambda f: -(f.get("ord") or 0))


def num(v):
    try:
        return float(str(v or "").split(" of ")[0])
    except (TypeError, ValueError):
        return 0.0


def card_summary(ev, fights, analytics, rankings):
    """Resumo compacto do card para o prompt — só números da base."""
    an_f = (analytics or {}).get("fighters", {}) or {}
    divs = (rankings or {}).get("divisions", {}) or {}

    def rank_of(fid, div):
        d = divs.get(div, {})
        if d.get("champ", {}).get("id") == fid:
            return 0
        for r in d.get("ranks", []):
            if r.get("id") == fid:
                return r.get("rank")
        return None

    lines = []
    for f in fights:
        w = f.get("res")
        if w not in ("a", "b"):
            continue
        l = "b" if w == "a" else "a"
        wn, ln = f[w]["name"], f[l]["name"]
        rk = lambda fid: rank_of(fid, f.get("div", ""))
        rk_w, rk_l = rk(f[w]["id"]), rk(f[l]["id"])
        elo = lambda fid: (an_f.get(fid) or {}).get("e")
        fmt_elo = lambda e: f"{e:.0f}" if e is not None else "—"
        fmt_rk = lambda r: f"#{r}" if r is not None else "sem ranking"
        tot_w, tot_l = (f.get("totals") or {}).get(w, {}), (f.get("totals") or {}).get(l, {})
        sig_w, sig_l = num(tot_w.get("Sig. str.")), num(tot_l.get("Sig. str."))
        lines.append(
            f"- {wn} (Elo {fmt_elo(elo(f[w]['id']))}, rank {fmt_rk(rk_w)}) venceu {ln} "
            f"(Elo {fmt_elo(elo(f[l]['id']))}, rank {fmt_rk(rk_l)}) por {f.get('method', '?')} "
            f"R{f.get('round', '?')} {f.get('time', '')} [{f.get('div', '?')}]. "
            f"Golpes sig.: {sig_w:.0f} x {sig_l:.0f}; quedas: "
            f"{tot_w.get('Td', '?')} x {tot_l.get('Td', '?')}; "
            f"controle: {tot_w.get('Ctrl', '?')} x {tot_l.get('Ctrl', '?')}."
        )
    return "\n".join(lines)


PROMPT_TEMPLATE = """Você é o Professor Valter Walker, analista de MMA pragmático e direto, sem enrolação, falando em português brasileiro. Analise o card abaixo (resultados e números reais do UFC) e devolva SOMENTE um JSON válido, sem markdown, sem texto fora do JSON, com exatamente estas chaves:

{{"vencedores": [{{"lutador": "nome", "frase": "1-2 frases"}}], "facao": [{{"lutador": "nome", "frase": "1-2 frases"}}], "peso": [{{"lutador": "nome", "frase": "1-2 frases"}}], "proximas": [{{"luta": "A x B", "motivo": "1-2 frases"}}]}}

Regras:
- vencedores: até 5, os grandes vencedores da noite (quem mais subiu na carreira com essa vitória).
- facao: quem corre risco real de demissão (derrotas seguidas, sem apelo de ranking, idade avançada). Se ninguém, lista vazia.
- peso: quem deve mudar de categoria (empacado no limbo ou perdendo por desvantagem física/grappling). Se ninguém, lista vazia.
- proximas: até 5 casamentos para as próximas lutas principais do card — SÓ lutadores que aparecem neste card, com o motivo em 1-2 frases.
- Use SÓ os nomes e números do card abaixo. Não invente lutador, resultado ou número. Tom direto, de quem entende de matchmaking e gestão de carreira.

CARD — {event_name} ({date}):
{summary}
"""


def call_gemini(api_key, model, prompt):
    """Chama o Gemini e devolve o texto da resposta, ou None em falha."""
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.7,
            "maxOutputTokens": 4096,
            "responseMimeType": "application/json",
        },
    }).encode("utf-8")
    for attempt in (1, 2):
        req = urllib.request.Request(url, data=body, method="POST", headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        })
        try:
            with urllib.request.urlopen(req, timeout=API_TIMEOUT) as r:
                data = json.loads(r.read().decode("utf-8"))
            parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            text = "".join(p.get("text", "") for p in parts).strip()
            return text or None
        except urllib.error.HTTPError as ex:
            # Só o status vai para o log — nunca o corpo, nunca a chave.
            print(f"Gemini HTTP {ex.code} (tentativa {attempt}/2).")
            if ex.code in (429, 500, 502, 503) and attempt == 1:
                time.sleep(RETRY_AFTER)
                continue
            return None
        except Exception as ex:
            print(f"Gemini falhou (tentativa {attempt}/2): {type(ex).__name__}.")
            if attempt == 1:
                time.sleep(RETRY_AFTER)
                continue
            return None
    return None


def parse_column(text):
    """Valida o JSON da coluna: 4 chaves, listas de dicts com texto."""
    if not text:
        return None
    try:
        col = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end <= start:
            return None
        try:
            col = json.loads(text[start:end + 1])
        except json.JSONDecodeError:
            return None
    if not isinstance(col, dict):
        return None
    want = {"vencedores": ("lutador", "frase"), "facao": ("lutador", "frase"),
            "peso": ("lutador", "frase"), "proximas": ("luta", "motivo")}
    out = {}
    for key, fields in want.items():
        items = col.get(key)
        if not isinstance(items, list):
            return None
        clean = []
        for it in items:
            if not isinstance(it, dict):
                return None
            row = {k: str(it.get(k, "")).strip() for k in fields}
            if not all(row.values()):
                return None
            clean.append(row)
        out[key] = clean
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="ignora o gate (teste manual)")
    ap.add_argument("--event", help="id do evento (padrão: o último da base)")
    ap.add_argument("--date", help="data do evento YYYY-MM-DD (padrão: a do último evento)")
    ap.add_argument("--model", default=os.environ.get("GEMINI_MODEL", DEFAULT_MODEL))
    args = ap.parse_args()

    api_key = os.environ.get("GEMINI_API_KEY", "")
    if not api_key:
        print("GEMINI_API_KEY não configurado — configure o Secret no repositório.")
        return 2

    ev = None
    if args.event:
        evs = load("events.json", []) or []
        ev = next((e for e in evs if e.get("id") == args.event), None)
        if not ev:
            print(f"Evento {args.event} não encontrado em events.json.")
            return 2
    else:
        ev = last_event()
    if not ev:
        print("Nenhum evento na base; nada a fazer.")
        return 0
    date = args.date or ev.get("date", "")

    existing = load(OUT_NAME, None)
    if isinstance(existing, dict) and existing.get("event_id") == ev.get("id") and not args.force:
        print(f"Coluna já gerada para {ev.get('id')} ({ev.get('name')}); nada a fazer.")
        return 0

    fights = event_fights(ev.get("id"))
    if not fights:
        print(f"Evento {ev.get('id')} sem lutas em fights.json; nada a fazer.")
        return 0
    finished = [f for f in fights if f.get("res") in ("a", "b")]
    if not finished:
        print(f"Evento {ev.get('id')} sem lutas encerradas; nada a fazer.")
        return 0

    analytics = load("analytics.json", {}) or {}
    rankings = load("ufc_rankings.json", {}) or {}
    summary = card_summary(ev, finished, analytics, rankings)
    prompt = PROMPT_TEMPLATE.format(event_name=ev.get("name", ""), date=date, summary=summary)

    text = call_gemini(api_key, args.model, prompt)
    if text is None:
        print("Gemini indisponível; coluna anterior mantida, sem escrever nada.")
        return 0
    column = parse_column(text)
    if column is None:
        print("Resposta do Gemini inválida (não é o JSON esperado); nada escrito.")
        return 0

    payload = {
        "v": 1,
        "event_id": ev.get("id"),
        "event_name": ev.get("name", ""),
        "date": date,
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "model": args.model,
        "column": column,
    }
    save(OUT_NAME, payload)
    print(f"Salvo data/{OUT_NAME}: {ev.get('name')} ({len(finished)} lutas).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
