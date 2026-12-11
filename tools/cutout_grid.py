"""白背景の 2x2 グリッド画像を切り分けて、背景を透過した WebP にする。
使い方: python3 tools/cutout_grid.py 絵.png 出力フォルダ id1 id2 id3 id4   （- は飛ばす）
外側からつながっている白だけを透明にする（物の中の白は残る）。"""
import sys, os
from collections import deque
from PIL import Image, ImageFilter

src, outdir, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
img = Image.open(src).convert("RGB")
W, H = img.size
os.makedirs(outdir, exist_ok=True)

def cut(tile):
    w, h = tile.size
    px = tile.load()
    seen = bytearray(w * h)
    q = deque()
    def white(x, y):
        r, g, b = px[x, y]
        return min(r, g, b) > 228 and max(r, g, b) - min(r, g, b) < 18
    for x in range(w):
        for y in (0, h - 1):
            q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            q.append((x, y))
    while q:
        x, y = q.popleft()
        i = y * w + x
        if seen[i] or not white(x, y):
            continue
        seen[i] = 1
        if x > 0: q.append((x - 1, y))
        if x < w - 1: q.append((x + 1, y))
        if y > 0: q.append((x, y - 1))
        if y < h - 1: q.append((x, y + 1))
    mask = Image.new("L", (w, h), 255)
    mp = mask.load()
    for y in range(h):
        for x in range(w):
            if seen[y * w + x]:
                mp[x, y] = 0
    # ふちを少しだけやわらかく
    mask = mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    rgba = tile.convert("RGBA")
    rgba.putalpha(mask)
    bbox = mask.point(lambda v: 255 if v > 40 else 0).getbbox()
    if not bbox:
        return None
    rgba = rgba.crop(bbox)
    side = max(rgba.size)
    pad = int(side * 0.06)
    canvas = Image.new("RGBA", (side + pad * 2, side + pad * 2), (0, 0, 0, 0))
    canvas.paste(rgba, ((canvas.width - rgba.width) // 2, canvas.height - pad - rgba.height))
    canvas.thumbnail((480, 480), Image.LANCZOS)
    return canvas

for n, id_ in enumerate(ids):
    if id_ == "-":
        continue
    cx, cy = n % 2, n // 2
    tile = img.crop((cx * W // 2, cy * H // 2, (cx + 1) * W // 2, (cy + 1) * H // 2))
    out = cut(tile)
    if out is None:
        print("empty", id_)
        continue
    out.save(os.path.join(outdir, id_ + ".webp"), "WEBP", quality=82, method=6)
    print("ok", id_, out.size)
