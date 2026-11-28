#!/usr/bin/env python3
"""assets/ の中身から assets/manifest.json を作り直す。

人は手で書かない。画像を assets/案件のid/ に入れるだけ。
  - push の前：  python3 scripts/build_manifest.py   （コミットのときにも自動で走る＝.githooks/pre-commit）
  - push のあと：GitHub Actions（.github/workflows/manifest.yml）が必ず作り直す

種類はファイル名の頭で決める： bg_＝背景 / person_＝人物 / deco_＝飾り
頭が無いファイルは、縦横比と、透明・緑の有無から推定する（Pillow が要る。無ければ背景あつかい）。
"""
import json
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
EXTS = {".jpg", ".jpeg", ".png", ".webp"}
PREFIX = {"bg_": "bg", "person_": "person", "deco_": "deco"}
DEFAULT_COLORS = {"main": "#2b4c9b", "accent": "#d1a54f", "text": "#1d2333", "em": "#2b4c9b"}

try:
    from PIL import Image
except Exception:  # Pillow が無い環境でも止めない
    Image = None


def nfc(s):
    return unicodedata.normalize("NFC", s)


def guess_kind(path):
    """頭の無いファイルの種類を推定する。"""
    if Image is None:
        return "bg"
    try:
        with Image.open(path) as im:
            w, h = im.size
            small = im.convert("RGBA").resize((64, 64))
    except Exception:
        return "bg"
    px = list(small.getdata())
    clear = sum(1 for p in px if p[3] < 200) / len(px)
    edge = [small.getpixel((x, y)) for x in range(64) for y in range(64) if x < 2 or y < 2 or x > 61 or y > 61]
    green = sum(1 for (r, g, b, a) in edge if g > 90 and g > r * 1.35 and g > b * 1.35) / len(edge)
    if green > 0.3:
        return "person"
    if clear > 0.05:
        return "person" if h >= w * 1.1 and max(w, h) >= 500 else "deco"
    if max(w, h) < 500:
        return "deco"
    return "bg"


def kind_of(path):
    low = path.name.lower()
    for pre, kind in PREFIX.items():
        if low.startswith(pre):
            return kind
    return guess_kind(path)


def build():
    projects = []
    if ASSETS.is_dir():
        for d in sorted(ASSETS.iterdir(), key=lambda p: nfc(p.name)):
            if not d.is_dir() or d.name.startswith((".", "_")):
                continue
            meta = {}
            pj = d / "project.json"
            if pj.exists():
                try:
                    meta = json.loads(pj.read_text(encoding="utf-8"))
                except Exception as e:
                    print(f"注意: {pj} が読めません（既定の色で続けます）: {e}", file=sys.stderr)
            colors = dict(DEFAULT_COLORS)
            colors.update({k: v for k, v in (meta.get("colors") or {}).items() if k in DEFAULT_COLORS})
            files = sorted((f for f in d.iterdir() if f.is_file() and f.suffix.lower() in EXTS and not f.name.startswith(".")),
                           key=lambda p: nfc(p.name))
            assets = [{"file": nfc(f.name), "kind": kind_of(f)} for f in files]
            order = {"bg": 0, "person": 1, "deco": 2}
            assets.sort(key=lambda a: (order[a["kind"]], a["file"]))
            projects.append({"id": nfc(d.name), "name": meta.get("name") or nfc(d.name), "colors": colors, "assets": assets})
    return {"projects": projects}


def main():
    out = ASSETS / "manifest.json"
    text = json.dumps(build(), ensure_ascii=False, indent=2) + "\n"
    old = out.read_text(encoding="utf-8") if out.exists() else ""
    if text != old:
        out.write_text(text, encoding="utf-8")
        print("assets/manifest.json を作り直しました")
    else:
        print("assets/manifest.json は最新です")


if __name__ == "__main__":
    main()
