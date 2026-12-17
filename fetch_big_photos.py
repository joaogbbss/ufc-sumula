#!/usr/bin/env python3
"""Foto grande dos lutadores do roster: PNG de corpo inteiro (fundo
transparente, pose de luta) da página do atleta no ufc.com — estilo
athlete_bio_full_body. É foto DIFERENTE do retrato 3x4 (headshot ESPN),
usada na Ponte da Glória. Gera data/photos_big.json {fighter_id: url}.
Incremental: pula quem já tem foto salva (use --force pra refazer)."""
import json, re, sys, unicodedata, urllib.request
from concurrent.futures import ThreadPoolExecutor

UA = {"User-Agent": "Mozilla/5.0 (compatible; SumulaUFC/1.0)"}
FULL = re.compile(r'https://ufc\.com/images/styles/athlete_bio_full_body/s3/[^"?]+(?:\?itok=[^"]+)?')


def slug(name):
    n = unicodedata.normalize("NFD", name.lower())
    n = "".join(c for c in n if unicodedata.category(c) != "Mn")
    return "-".join(re.sub(r"[^a-z0-9 ]", " ", n).split())


def fetch(f):
    url = f"https://www.ufc.com/athlete/{f.get('ufc_slug') or slug(f['name'])}"
    try:
        req = urllib.request.Request(url, headers=UA)
        html = urllib.request.urlopen(req, timeout=20).read().decode("utf-8", "replace")
    except Exception:
        return f["id"], None
    ttl = re.search(r'property="og:title"\s+content="([^"]+)"', html)
    if ttl and not all(t in slug(ttl.group(1)).split("-") for t in slug(f["name"]).split("-")):
        return f["id"], None  # página de outro atleta (slug genérico)
    m = FULL.search(html)
    if not m or "default" in m.group(0).lower():
        return f["id"], None
    return f["id"], m.group(0).replace("&amp;", "&")


def main():
    fighters = json.load(open("data/fighters.json"))
    try:
        out = json.load(open("data/photos_big.json"))
    except Exception:
        out = {}
    force = "--force" in sys.argv
    todo = [f for f in fighters if f.get("roster") == "active" and (force or f["id"] not in out)]
    print(f"roster ativo sem foto grande: {len(todo)} (já salvas: {len(out)})")
    with ThreadPoolExecutor(max_workers=8) as ex:
        for i, (fid, url) in enumerate(ex.map(fetch, todo), 1):
            if url:
                out[fid] = url
            if i % 100 == 0:
                print(f"{i}/{len(todo)} · com foto: {len(out)}")
    json.dump(out, open("data/photos_big.json", "w"), ensure_ascii=False, sort_keys=True)
    print(f"salvo data/photos_big.json: {len(out)} fotos grandes")


if __name__ == "__main__":
    main()
