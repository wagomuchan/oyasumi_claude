"""白背景の絵1枚の背景を透過して、物の範囲で切り抜いた WebP にする。
使い方: python3 tools/cutout_one.py 絵.png 出力.webp 幅
外側からつながっている白だけを透明にする（物の中の白は残る）。"""
import sys
from collections import deque
from PIL import Image, ImageFilter

src, dst, W = sys.argv[1], sys.argv[2], int(sys.argv[3])
img = Image.open(src).convert("RGB")
w, h = img.size
px = img.load()
seen = bytearray(w * h)
q = deque((x, y) for x in range(w) for y in (0, h - 1))
q.extend((x, y) for y in range(h) for x in (0, w - 1))
def white(x, y):
    r, g, b = px[x, y]
    return min(r, g, b) > 232 and max(r, g, b) - min(r, g, b) < 16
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
alpha = Image.new("L", (w, h), 255)
ap = alpha.load()
for y in range(h):
    for x in range(w):
        if seen[y * w + x]:
            ap[x, y] = 0
alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
out = img.convert("RGBA"); out.putalpha(alpha)
bbox = alpha.point(lambda v: 255 if v > 8 else 0).getbbox()
pad = 6
bbox = (max(0, bbox[0]-pad), max(0, bbox[1]-pad), min(w, bbox[2]+pad), min(h, bbox[3]+pad))
out = out.crop(bbox)
H = round(out.height * W / out.width)
out = out.resize((W, H), Image.LANCZOS)
out.save(dst, "WEBP", quality=88, method=6)
print(dst, out.size, "bbox", bbox)
