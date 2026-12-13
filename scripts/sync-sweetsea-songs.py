#!/usr/bin/env python3
"""Sync SweetSea's song database into the repo.

SweetSea (pjsk-music-player) keeps a hand-checked song list: titles in every
server's language, community aliases, the original release date, the original
MVs and the VocaDB / UtaiteDB entry of each version. They shared it with
Moesekai on 2026-12-13; their site serves the current file.

Writes two files, each only when its content changed:

  data/sweetsea-songs.json         the upstream file as served (fixed format)
  web/public/data/music-extra.json what the site reads (aliases, original date,
                                   original MVs, VocaDB / UtaiteDB ids)

usage: sync-sweetsea-songs.py [--source PATH_OR_URL]

Runs from the Watch Master Data workflow. It refuses anything that is not the
song list (the site answers unknown paths with its HTML page and status 200)
or that lost more than a tenth of its songs, and exits non-zero without
touching the files.
"""

import argparse
import json
import os
import sys
import urllib.request

URL = "https://pjsk-music-player.sweetsea.workers.dev/data/songs.json"
SITE = "https://pjsk-music-player.sweetsea.workers.dev/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "sweetsea-songs.json")
SLIM = os.path.join(ROOT, "web", "public", "data", "music-extra.json")

# SweetSea: "if you see a song that has ID on CN server is 7000001 - just ignore"
PLACEHOLDER_IDS = {7000001}
REGIONS = ("jp", "en", "tw", "kr", "cn")
VIDEO_PROVIDERS = {"youtube", "niconico", "bilibili"}
# the game's own audio and auto-generated music channels are not MVs
NOT_MV_AUTHORS = {"SEGA / Official Game Source"}
VERSION_ORDER = ("virtual", "sekai", "anotherVocal", "cd", "fool")


def load(source):
    if source.startswith("http://") or source.startswith("https://"):
        req = urllib.request.Request(source, headers={"User-Agent": "Moesekai data sync (+https://pjsk.moe)"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = resp.read()
    else:
        with open(source, "rb") as f:
            body = f.read()
    try:
        return json.loads(body)
    except ValueError as exc:
        raise SystemExit(f"not JSON ({len(body)} bytes, starts {body[:40]!r}): {exc}")


def check(songs, previous):
    if not isinstance(songs, list):
        raise SystemExit(f"expected a list of songs, got {type(songs).__name__}")
    for i, s in enumerate(songs):
        if not isinstance(s, dict) or not isinstance(s.get("uid"), str) or not isinstance(s.get("title"), dict) or not isinstance(s.get("sekaiIds"), dict):
            raise SystemExit(f"song {i} lacks uid / title / sekaiIds")
    floor = max(500, int(len(previous) * 0.9)) if previous else 500
    if len(songs) < floor:
        raise SystemExit(f"only {len(songs)} songs (had {len(previous) if previous else 'none'}; need at least {floor})")


def ids_of(song):
    out = []
    for region in REGIONS:
        v = song["sekaiIds"].get(region)
        if isinstance(v, int) and v > 0 and v not in PLACEHOLDER_IDS and v not in out:
            out.append(v)
    return out


def mvs_of(song):
    media = ((song.get("versions") or {}).get("virtual") or {}).get("media") or []
    out = []
    for m in media:
        author = (m.get("author") or "").strip()
        if m.get("pvType") != "Original" or m.get("provider") not in VIDEO_PROVIDERS or not m.get("url"):
            continue
        if author in NOT_MV_AUTHORS or author.endswith(" - Topic"):
            continue
        item = {"provider": m["provider"], "url": m["url"]}
        if author:
            item["author"] = author
        if (m.get("title") or "").strip():
            item["title"] = m["title"].strip()
        out.append(item)
    return out


def dbs_of(song):
    versions = song.get("versions") or {}
    out = []
    for name in VERSION_ORDER + tuple(k for k in versions if k not in VERSION_ORDER):
        db = (versions.get(name) or {}).get("dbIds") or {}
        item = {"version": name}
        for key in ("vocadb", "utaitedb"):
            if isinstance(db.get(key), int) and db[key] > 0:
                item[key] = db[key]
        if len(item) > 1:
            out.append(item)
    return out


def slim(songs):
    out = []
    for s in songs:
        ids = ids_of(s)
        if not ids:
            continue
        title = (s["title"].get("jp") or "").strip()
        names = []
        for text in [*(s["title"].get(r) for r in ("en", "tw", "cn", "kr", "romaji")), *(s.get("aliases") or [])]:
            text = (text or "").strip()
            if text and text != title and text not in names:
                names.append(text)
        item = {"ids": ids, "title": title}
        if names:
            item["aliases"] = names
        original = (s.get("dates") or {}).get("original")
        if isinstance(original, int) and original > 0:
            item["original"] = original
        mv = mvs_of(s)
        if mv:
            item["mv"] = mv
        db = dbs_of(s)
        if db:
            item["db"] = db
        out.append(item)
    out.sort(key=lambda x: x["ids"][0])
    return {"source": SITE, "songs": out}


def read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return None


def write_if_changed(path, data, text):
    if read_json(path) == data:
        return False
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default=URL)
    args = ap.parse_args()
    songs = load(args.source)
    previous = read_json(RAW)
    check(songs, previous)
    raw_changed = write_if_changed(RAW, songs, json.dumps(songs, ensure_ascii=False, indent=1) + "\n")
    extra = slim(songs)
    slim_changed = write_if_changed(SLIM, extra, json.dumps(extra, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{len(songs)} songs, {len(extra['songs'])} with game ids; "
          f"{os.path.relpath(RAW, ROOT)} {'updated' if raw_changed else 'unchanged'}, "
          f"{os.path.relpath(SLIM, ROOT)} {'updated' if slim_changed else 'unchanged'}")


if __name__ == "__main__":
    sys.exit(main())
