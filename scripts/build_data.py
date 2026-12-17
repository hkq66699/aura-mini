# -*- coding: utf-8 -*-
"""从 AURA 主项目生成小程序版数据包：Top 1000 热门香水 + 压缩真图。

用法（在 aura-mini 目录）：
    python scripts/build_data.py
输出：
    src/data/perfumes.json
    public/images/<key>.webp
"""
import json
import math
import os
import shutil
import sys
import time
from pathlib import Path

import pandas as pd
from PIL import Image

MAIN = Path(r"C:\Users\huangkengqiao\Doubao\chats\2026-12-16\new-chat-1\perfume-rec-nosetime")
HERE = Path(__file__).resolve().parents[1]
TOP_N = 1000
IMG_W = 360
IMG_Q = 76

sys.path.insert(0, str(MAIN / "src"))
import i18n  # noqa: E402
from purchase_links import purchase_for  # noqa: E402

ACCORD_ZH = {}


def clean(v):
    if v is None:
        return ""
    if isinstance(v, float) and math.isnan(v):
        return ""
    s = str(v).strip()
    return "" if s.lower() == "nan" else s


def accord_zh(en):
    if not en:
        return ""
    key = en.strip().title()
    zh = i18n.note_zh(key)
    return zh if zh and zh != key else en.strip()


def resize_webp(src: Path, dst: Path):
    with Image.open(src) as im:
        im = im.convert("RGB")
        w, h = im.size
        if w > IMG_W:
            nh = max(1, round(h * IMG_W / w))
            im = im.resize((IMG_W, nh), Image.LANCZOS)
        elif max(w, h) > 520:
            scale = 520 / max(w, h)
            im = im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
        im.save(dst, "WEBP", quality=IMG_Q, method=4)


def main():
    t0 = time.time()
    df = pd.read_csv(MAIN / "data" / "processed" / "perfumes_clean.csv")
    img_df = pd.read_csv(MAIN / "data" / "processed" / "perfume_images.csv")
    img_map = dict(zip(img_df["key"], img_df["local_path"]))
    df["_rc"] = pd.to_numeric(df["Rating Count"], errors="coerce").fillna(0)
    df = df.sort_values("_rc", ascending=False).reset_index(drop=True)

    out_dir = HERE / "public" / "images"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    items, missing_img = [], 0
    for _, r in df.head(TOP_N).iterrows():
        key = clean(r["slug"])
        local = img_map.get(key, "")
        src = MAIN / local.lstrip("/").replace("/", os.sep) if local else None
        img_rel = ""
        if src and src.exists():
            dst = out_dir / f"{key}.webp"
            try:
                resize_webp(src, dst)
                img_rel = f"images/{key}.webp"
            except Exception as e:
                missing_img += 1
                print("img fail", key, e)
        else:
            missing_img += 1

        accords_en = []
        accords_zh = []
        for i in range(1, 6):
            a = clean(r.get(f"mainaccord{i}"))
            if a and a.lower() not in [x.lower() for x in accords_en]:
                accords_en.append(a.lower())
                accords_zh.append(accord_zh(a))

        name_zh = clean(r.get("name_zh")) or i18n.perfume_zh(clean(r["Perfume"]), clean(r["Brand"]), key)
        brand_zh = clean(r.get("brand_zh")) or i18n.brand_zh(clean(r["Brand"]))
        g = clean(r.get("Gender")).lower()
        purchase = purchase_for(key, clean(r["Perfume"]), clean(r["Brand"]), name_zh, brand_zh)
        intro = clean(r.get("intro"))
        if len(intro) > 260:
            intro = intro[:260].rstrip() + "…"
        items.append({
            "k": key,
            "n": name_zh,
            "e": clean(r["Perfume"]),
            "b": brand_zh,
            "be": clean(r["Brand"]),
            "g": g,
            "r": round(float(r["Rating Value"]), 2) if pd.notna(r["Rating Value"]) and float(r["Rating Value"]) > 0 else 0,
            "rc": int(r["_rc"]),
            "y": int(r["Year"]) if pd.notna(r.get("Year")) else 0,
            "a": accords_zh,
            "ae": accords_en,
            "t": clean(r.get("Top")),
            "m": clean(r.get("Middle")),
            "ba": clean(r.get("Base")),
            "f": clean(r.get("fragrance")),
            "i": intro,
            "img": img_rel,
            "p": {
                "u": purchase["url"],
                "v": 1 if purchase.get("verified") else 0,
                "l": purchase.get("label") or "京东搜同款",
            },
        })

    # 全局热度归一（供前端打分）
    max_rc = max((x["rc"] for x in items), default=1)
    max_rv = max((x["r"] for x in items), default=10)
    payload = {
        "generated": time.strftime("%Y-%m-%d %H:%M"),
        "source": "香水时代中文库 · Top 1000 热门带真图",
        "total_library": int(len(df)),
        "max_rc": max_rc,
        "max_rv": max_rv,
        "items": items,
    }
    out_json = HERE / "src" / "data" / "perfumes.json"
    out_json.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    img_files = list(out_dir.glob("*.webp"))
    img_size = sum(f.stat().st_size for f in img_files)
    print(f"items={len(items)} imgs={len(img_files)} missing_img={missing_img}")
    print(f"json={out_json.stat().st_size/1024:.0f}KB images_total={img_size/1048576:.1f}MB avg={img_size/max(1,len(img_files))/1024:.1f}KB")
    print(f"elapsed={time.time()-t0:.1f}s")


if __name__ == "__main__":
    main()