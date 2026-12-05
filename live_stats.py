#!/usr/bin/env python3
"""Stats ao vivo do evento de hoje — workflow suplementar.

Raspa SÓ a página do evento de hoje no UFCStats (a mesma fonte do
scraper principal) e salva um JSON pequeno e separado em
data/live_stats.json, que a tela Ao Vivo lê a cada refresh de 30 s.

Diferenças para o scraper.py principal (de propósito):
- NÃO roda analytics.py, build_web_data.py, enrich_external.py nem
  extras.py;
- NÃO toca em data/fights.json, events.json nem fighters.json — o
  evento de hoje continua só em upcoming.json até a rodada diária;
- NÃO marca o evento como concluído: guarda só as lutas que JÁ têm
  resultado no UFCStats (parse_fight devolve None sem resultado) e
  reescreve o arquivo a cada rodada, acumulando as lutas encerradas;
- NÃO escreve o arquivo se o conteúdo (as lutas) não mudou — sem
  isso o workflow faria commit vazio a cada 10 min.
- INCREMENTAL: lê o data/live_stats.json existente e pula as lutas
  que já têm stats completos gravados (totals com Sig. str. dos
  dois lados), raspando só as lutas novas/incompletas; as já
  gravadas entram no arquivo de saída iguais às salvas, na ordem
  do card. O ganho cresce ao longo do evento: no começo raspa
  tudo (nada salvo), no fim raspa só a última luta. O casamento é
  pelo uid do fight-details (campo "id" salvo junto); entradas
  antigas sem "id" são raspadas de novo uma vez só, e o dedupe por
  dupla de lutadores evita duplicar no arquivo.
- Gate barato ANTES do Playwright: consulta o scoreboard da ESPN e
  só raspa se houver pelo menos uma luta encerrada a mais do que o
  arquivo já tem (sem luta nova, sai com código 0 sem fazer nada).
  Detalhe honesto: a ESPN pode marcar a luta como encerrada alguns
  minutos antes do UFCStats publicar os stats dela — nesse caso o
  scrape roda, o parse_fight não encontra resultado para aquela
  luta, o arquivo não muda e não há commit.

Uso: python live_stats.py [--max-minutes 8] [--date YYYY-MM-DD]
     [--event <id-do-evento-no-upcoming.json>]
Sem evento hoje, sai com código 0 sem fazer nada.
Se não houver evento na data pedida, tenta o dia anterior (card de
sábado à noite no Brasil que termina na madrugada de domingo em UTC);
--date explícito não usa esse fallback.
"""
import argparse
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import scraper  # noqa: E402 — reaproveita get/event_fight_urls/parse_fight

OUT_NAME = "live_stats.json"
ESPN_SCOREBOARD = "https://site.web.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard"


def espn_finished_count(day):
    """Quantas lutas a ESPN já marca como encerradas no dia (state 'post').

    Devolve None se a ESPN não responder — nesse caso o gate deixa
    passar (o scrape é inofensivo: sem luta nova, o arquivo não muda
    e não há commit). Não usa Playwright: é só um GET no scoreboard.
    """
    url = f"{ESPN_SCOREBOARD}?dates={day.replace('-', '')}"
    try:
        r = scraper.S.get(url, timeout=20)
        data = r.json()
    except Exception as ex:
        print(f"Gate ESPN indisponível ({ex}); seguindo para o scrape.")
        return None
    n = 0
    for ev in data.get("events", []):
        for c in ev.get("competitions", []):
            if c.get("status", {}).get("type", {}).get("state") == "post":
                n += 1
    return n


def existing_fight_count():
    existing = scraper.load(OUT_NAME, None)
    return len(existing.get("fights", [])) if isinstance(existing, dict) else 0


def gate_allows(day):
    """Gate barato, antes do Playwright: só vale raspar o UFCStats se
    a ESPN mostrar pelo menos uma luta encerrada a mais do que o
    arquivo já tem. Devolve (permitido, motivo)."""
    finished = espn_finished_count(day)
    if finished is None:
        return True, "ESPN indisponível"
    have = existing_fight_count()
    if finished <= have:
        return False, f"ESPN: {finished} encerradas, arquivo já tem {have}"
    return True, f"ESPN: {finished} encerradas, arquivo tem {have}"


def pick_fight(f):
    """Só os campos que o Ao Vivo mostra — nada de id interno a mais,
    salvo o "id" (uid do fight-details), que o modo incremental usa
    para casar a luta salva com a URL sem precisar raspá-la."""
    return {
        "id": f.get("id", ""),
        "a_id": f["a"]["id"],
        "b_id": f["b"]["id"],
        "a_name": f["a"]["name"],
        "b_name": f["b"]["name"],
        "res": f["res"],
        "method": f.get("method", ""),
        "round": f.get("round", ""),
        "time": f.get("time", ""),
        "totals": f.get("totals"),
        "sig": f.get("sig"),
        "rounds": f.get("rounds"),
    }


def fight_complete(f):
    """Stats completos? totals com Sig. str. dos dois lados."""
    t = (f or {}).get("totals") or {}
    a, b = t.get("a") or {}, t.get("b") or {}
    return bool(a.get("Sig. str.") and b.get("Sig. str."))


def merge_saved(urls, saved_fights):
    """Divide o card em (reaproveitar, raspar).

    Casa por uid do fight-details (campo "id" da luta salva).
    Entradas antigas sem "id" não casam e voltam para a fila —
    são raspadas de novo uma vez só; o dedupe por dupla de
    lutadores na montagem do arquivo evita duplicar.
    Devolve (reuse, todo): reuse na ordem do card, todo = URLs
    a raspar. As reaproveitadas entram no arquivo final iguais
    às gravadas, sem tocar na rede.
    """
    by_id = {}
    for f in saved_fights or []:
        if f.get("id"):
            by_id[f["id"]] = f
    reuse, todo = [], []
    for u in urls:
        f = by_id.get(scraper.uid(u))
        if f is not None and fight_complete(f):
            reuse.append(f)
        else:
            todo.append(u)
    return reuse, todo


def assemble_fights(urls, reuse, fresh, saved_fights, eid, saved_eid):
    """Arquivo final na ordem do card: salvas reaproveitadas + novas.
    Sobras salvas do MESMO evento fora do card atual entram no fim,
    sem duplicar por dupla de lutadores (luta incompleta que ficou
    sem tempo nesta rodada, por exemplo)."""
    reuse_by_id = {f["id"]: f for f in reuse if f.get("id")}
    fresh_by_id = {f["id"]: f for f in fresh if f.get("id")}
    fights = []
    for u in urls:
        uid = scraper.uid(u)
        if uid in reuse_by_id:
            fights.append(reuse_by_id[uid])
        elif uid in fresh_by_id:
            fights.append(fresh_by_id[uid])
    if saved_eid == eid:
        seen = {frozenset((f.get("a_id"), f.get("b_id"))) for f in fights}
        for f in saved_fights or []:
            key = frozenset((f.get("a_id"), f.get("b_id")))
            if key not in seen:
                fights.append(f)
                seen.add(key)
    return fights
    events = (upcoming or {}).get("events", [])
    if event_id:
        for e in events:
            if e["id"] == event_id:
                return e
        return {"id": event_id, "name": "", "date": day}
    for e in events:
        if e.get("date") == day:
            return e
    return None


def resolve_event(upcoming, day, event_id=None, explicit_date=False):
    """Resolve o evento a raspar e a data dele.

    Devolve (evento, data_resolvida) ou (None, day).
    - --event explícito: só ele (mesmo comportamento de antes).
    - --date explícito: só essa data, sem fallback.
    - Padrão: tenta a data pedida; se não houver evento nela, tenta o
      dia anterior — card de sábado à noite no Brasil que termina
      depois da meia-noite em UTC (ex.: principal acaba 4h de domingo
      BRT = 07h UTC de domingo). Nas rodadas de domingo de madrugada
      o evento ainda é o de sábado, e é a data DELE que o gate e o
      scrape devem usar — senão o gate consulta o dia errado na ESPN
      e fecha.
    """
    if event_id:
        ev = find_today_event(upcoming, day, event_id)
        return ev, ev.get("date", day)
    ev = find_today_event(upcoming, day)
    if ev:
        return ev, ev.get("date", day)
    if explicit_date:
        return None, day
    prev = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
    ev = find_today_event(upcoming, prev)
    if ev:
        return ev, ev.get("date", prev)
    return None, day


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-minutes", type=float, default=8,
                    help="tempo máximo de scrape (o resto fica para a próxima rodada)")
    ap.add_argument("--date", default=None,
                    help="data do evento (padrão: hoje; explícita não usa o fallback do dia anterior)")
    ap.add_argument("--event", default=None,
                    help="id do evento no upcoming.json (padrão: o evento da data)")
    ap.add_argument("--no-gate", action="store_true",
                    help="pula o gate da ESPN e raspa direto (ex.: rodada manual forçada)")
    args = ap.parse_args()
    t0 = time.time()

    def has_time():
        return (time.time() - t0) / 60 < args.max_minutes

    requested_day = args.date or date.today().isoformat()
    explicit_date = args.date is not None
    upcoming = scraper.load("upcoming.json", {})
    ev, ev_day = resolve_event(upcoming, requested_day, args.event, explicit_date)
    if not ev:
        print(f"Sem evento em {requested_day}"
              + ("" if explicit_date else " nem no dia anterior")
              + "; nada a fazer.")
        return 0

    eid = ev["id"]
    print(f"Evento: {ev.get('date')} {ev.get('name')} ({eid}) — data resolvida: {ev_day}")
    if not args.no_gate:
        allowed, why = gate_allows(ev_day)
        print(f"Gate: {why}.")
        if not allowed:
            print("Sem luta nova encerrada; nada a fazer.")
            return 0
    try:
        urls = scraper.event_fight_urls(eid)
    except Exception as ex:
        print(f"ERRO ao listar as lutas do evento: {ex}")
        return 0
    print(f"{len(urls)} lutas no card.")

    # Incremental: pula as lutas que já têm stats completos gravados.
    saved = scraper.load(OUT_NAME, None)
    saved_fights = saved.get("fights", []) if isinstance(saved, dict) else []
    reuse, todo = merge_saved(urls, saved_fights)
    print(f"Incremental: {len(reuse)} luta(s) já com stats completos, raspando {len(todo)}/{len(urls)}.")

    fresh = []
    for i, u in enumerate(todo):
        if not has_time():
            print("Tempo esgotado; o restante continua na próxima rodada.")
            break
        try:
            f = scraper.parse_fight(u, ev, i)
        except Exception as ex:
            print(f"ERRO na luta {i} ({u}): {ex}")
            continue
        if f:
            fresh.append(pick_fight(f))
    print(f"{len(fresh)}/{len(todo)} lutas novas com resultado no UFCStats.")

    # Arquivo final na ordem do card: salvas reaproveitadas + novas.
    fights = assemble_fights(urls, reuse, fresh, saved_fights, eid,
                             saved.get("event_id") if isinstance(saved, dict) else None)
    print(f"{len(fights)}/{len(urls)} lutas com resultado no UFCStats.")

    if not fights:
        print("Nenhuma luta encerrada ainda; arquivo não criado/alterado.")
        return 0

    payload = {
        "event_id": eid,
        "event_name": ev.get("name", ""),
        "date": ev.get("date", ev_day),
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "fights": fights,
    }
    # Só escreve se as lutas mudaram — o carimbo `updated` sozinho não
    # conta como mudança, senão toda rodada geraria um commit vazio.
    existing = scraper.load(OUT_NAME, None)
    if isinstance(existing, dict) and existing.get("fights") == fights \
            and existing.get("event_id") == eid:
        print("Sem mudanças nas lutas; arquivo mantido.")
        return 0
    scraper.save(OUT_NAME, payload)
    print(f"Salvo data/{OUT_NAME}: {len(fights)} lutas.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
