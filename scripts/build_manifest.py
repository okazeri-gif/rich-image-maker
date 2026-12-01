#!/usr/bin/env python3
"""assets/ の中身から assets/manifest.json を作り直す。

人は手で書かない。画像を assets/案件のid/ に入れるだけ。
  - push の前：  python3 scripts/build_manifest.py   （コミットのときにも自動で走る＝.githooks/pre-commit）
  - push のあと：GitHub Actions（.github/workflows/manifest.yml）が必ず作り直す

種類はファイル名の頭で決める： bg_＝背景 / person_＝人物 / deco_＝飾り / logo_＝ロゴ
頭が無いファイルは、縦横比と、透明・緑の有無から推定する（Pillow が要る。無ければ背景あつかい）。SVGはロゴあつかい。

画面から保存したもの（ブランドキット・素材・文言セット・書体）も同じ場所に入る。
一覧には「中身の印」（sha・rev＝gitのblobの印）も入れる。画面は、これを見て「公開ページが追いついたか」を知る。

文言セット（assets/案件のid/presets/名前.json）の一覧も入れる。

選ぶ画面に出す小さな画像（サムネイル）も作る： assets/案件のid/_thumbs/
  人物・飾りは、緑の背景を抜いたあとの見た目にする。Pillow が無ければ作らない
  （そのときはブラウザがその場で作る。push のあと GitHub Actions が必ず作る）。
"""
import hashlib
import json
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
EXTS = {".jpg", ".jpeg", ".png", ".webp", ".svg"}
PREFIX = {"bg_": "bg", "person_": "person", "deco_": "deco", "logo_": "logo"}
FONT_EXTS = {".ttf", ".otf", ".woff", ".woff2"}
DEFAULT_COLORS = {"main": "#2b4c9b", "accent": "#d1a54f", "text": "#1d2333", "em": "#2b4c9b"}

try:
    from PIL import Image
except Exception:  # Pillow が無い環境でも止めない
    Image = None


def nfc(s):
    return unicodedata.normalize("NFC", s)


def blob_sha(path):
    """gitのblobの印（GitHubが返す sha と同じ）。"""
    data = path.read_bytes()
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def guess_kind(path):
    """頭の無いファイルの種類を推定する。"""
    if path.suffix.lower() == ".svg":
        return "logo"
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


THUMB = 220  # サムネイルの長い辺（画面では66×82で出す。高精細の画面ぶん大きめ）


def key_green(im):
    """緑の背景を透明にする（app/images.js の簡易版。サムネイル用）。緑でなければそのまま返す。"""
    w, h = im.size
    px = im.load()
    ring = max(2, round(min(w, h) * 0.02))
    n = g = sr = sg = sb = 0
    for y in range(0, h, 2):
        for x in range(0, w, 2):
            if ring <= x < w - ring and ring <= y < h - ring:
                continue
            r, gg, b, a = px[x, y]
            n += 1
            if a >= 250 and gg > 90 and gg > r * 1.35 and gg > b * 1.35:
                g += 1; sr += r; sg += gg; sb += b
    if not n or g / n < 0.3:
        return im
    kr, kg, kb = sr / g, sg / g, sb / g
    kd = max(40, kg - max(kr, kb))
    lo, hi = 0.22, 0.68
    for y in range(h):
        for x in range(w):
            r, gg, b, a = px[x, y]
            m = max(r, b)
            t = (gg - m) / kd
            if t <= 0:
                continue
            al = 1 if t <= lo else 0 if t >= hi else 1 - (t - lo) / (hi - lo)
            if al <= 0:
                px[x, y] = (0, 0, 0, 0)
                continue
            if al < 1:
                k = 1 - al
                r = min(255, max(0, (r - k * kr) / al))
                b = min(255, max(0, (b - k * kb) / al))
            gg = min(gg, (r + b) / 2 if al < 1 else max(r, b))
            px[x, y] = (int(r), int(gg), int(b), int(al * a))
    return im


def make_thumb(src, kind, tdir):
    """サムネイルを作って、案件のフォルダから見た相対の場所を返す。作れなければ None。"""
    if src.suffix.lower() == ".svg":  # SVGはそのまま小さく出せるので作らない
        return None
    ext = ".jpg" if kind == "bg" else ".png"
    # 名前に元の画像の中身の印（ハッシュ）を入れる。同じ名前で画像を差し替えても、作り直しが要るかが分かる
    mark = hashlib.sha1(src.read_bytes()).hexdigest()[:8]
    out = tdir / f"{nfc(src.stem)}.{mark}{ext}"
    rel = f"_thumbs/{out.name}"
    if out.exists():
        return rel
    if Image is None:
        return None
    try:
        with Image.open(src) as im:
            if kind == "bg":
                im = im.convert("RGB")
                im.thumbnail((THUMB, THUMB))
                tdir.mkdir(exist_ok=True)
                im.save(out, "JPEG", quality=80, optimize=True)
            else:
                im = im.convert("RGBA")
                im.thumbnail((THUMB * 2, THUMB * 2))  # 2倍で抜いてから縮める（ふちがなめらかになる）
                im = key_green(im)
                box = im.getchannel("A").point(lambda v: 255 if v > 10 else 0).getbbox()
                if box:
                    im = im.crop(box)
                im.thumbnail((THUMB, THUMB))
                tdir.mkdir(exist_ok=True)
                im.save(out, "PNG", optimize=True)
    except Exception as e:
        print(f"注意: {src} のサムネイルが作れません: {e}", file=sys.stderr)
        return None
    return rel


def kind_of(path):
    low = path.name.lower()
    for pre, kind in PREFIX.items():
        if low.startswith(pre):
            return kind
    return guess_kind(path)


def list_presets(d):
    """文言セット（assets/案件のid/presets/名前.json）の一覧。書き方は docs/文言セットの作り方.md"""
    out = []
    pdir = d / "presets"
    if not pdir.is_dir():
        return out
    for f in sorted(pdir.glob("*.json"), key=lambda p: nfc(p.name)):
        if f.name.startswith("."):
            continue
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
            if not isinstance(data, dict) or not data.get("template"):
                raise ValueError("template（型のid）がありません")
        except Exception as e:
            print(f"注意: {f} が読めません（一覧に入れません）: {e}", file=sys.stderr)
            continue
        item = {"id": nfc(f.stem), "template": data["template"], "sha": blob_sha(f)}
        if data.get("title"):
            item["title"] = str(data["title"])
        out.append(item)
    return out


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
            # トンマナ（色・文字の飾り・帯・カード・ボタン・札・背景の飾り）。書き方は docs/トンマナの作り方.md
            # tone が無い案件は、colors の4色だけで既定の見た目になる
            tone = meta.get("tone") if isinstance(meta.get("tone"), dict) else None
            colors = dict(DEFAULT_COLORS)
            colors.update({k: v for k, v in (meta.get("colors") or {}).items() if k in DEFAULT_COLORS})
            if tone:
                colors.update({k: v for k, v in (tone.get("colors") or {}).items() if k in DEFAULT_COLORS})
            files = sorted((f for f in d.iterdir() if f.is_file() and f.suffix.lower() in EXTS and not f.name.startswith(".")),
                           key=lambda p: nfc(p.name))
            assets = []
            tdir = d / "_thumbs"
            keep = set()
            for f in files:
                a = {"file": nfc(f.name), "kind": kind_of(f), "sha": blob_sha(f)}
                th = make_thumb(f, a["kind"], tdir)
                if th:
                    a["thumb"] = th
                    keep.add(th.split("/", 1)[1])
                assets.append(a)
            if tdir.is_dir():  # 元の画像が消えたサムネイルは片づける
                for t in tdir.iterdir():
                    if t.is_file() and nfc(t.name) not in keep:
                        t.unlink()
                if not any(tdir.iterdir()):
                    tdir.rmdir()
            order = {"bg": 0, "person": 1, "deco": 2, "logo": 3}
            assets.sort(key=lambda a: (order[a["kind"]], a["file"]))
            pj_out = {"id": nfc(d.name), "name": meta.get("name") or nfc(d.name), "colors": colors}
            if pj.exists():
                pj_out["rev"] = blob_sha(pj)
            if tone:
                pj_out["tone"] = tone
            # ブランドキットの残り（いつも使うロゴ・絵柄の説明・自分で入れた書体）。書き方は docs/トンマナの作り方.md
            kit = meta.get("kit") if isinstance(meta.get("kit"), dict) else None
            if kit:
                kit = dict(kit)
                fonts = []
                for ft in kit.get("fonts") or []:
                    if not isinstance(ft, dict) or not ft.get("file") or not ft.get("family"):
                        continue
                    fp = d / str(ft["file"])
                    if fp.suffix.lower() not in FONT_EXTS or not fp.is_file():
                        print(f"注意: 書体のファイルがありません: {fp}", file=sys.stderr)
                        continue
                    fonts.append({"family": str(ft["family"]), "file": str(ft["file"]), "sha": blob_sha(fp)})
                kit["fonts"] = fonts
                pj_out["kit"] = kit
            pj_out.update({"assets": assets, "presets": list_presets(d)})
            projects.append(pj_out)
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
