"""3×3（など）に並べて描いた絵を、1つずつ切り分けて WebP にする。
使い方: python3 tools/slice_grid.py 入力.png 行数 列数 出力サイズ 出力1.webp 出力2.webp ...
すき間（背景だけの帯）を探して切るので、多少ずれて並んでいても大丈夫。
出力は背景色で正方形に余白をつけて縮小する。"""
import sys
from PIL import Image

src, rows, cols, size = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
outs = sys.argv[5:]
img = Image.open(src).convert("RGB")
W, H = img.size
px = img.load()
bg = px[3, 3]

def is_ink(p):
    return sum(abs(p[i] - bg[i]) for i in range(3)) > 60

def split(profile, n, length):
    """背景だけの帯の真ん中で n 個に分ける。見つからなければ等分。"""
    cuts = []
    for k in range(1, n):
        target = length * k // n
        best = None
        for d in range(0, length // (2 * n)):
            for pos in (target - d, target + d):
                if 0 <= pos < length and profile[pos] == 0:
                    best = pos
                    break
            if best is not None:
                break
        cuts.append(best if best is not None else target)
    return [0] + cuts + [length]

row_prof = [sum(is_ink(px[x, y]) for x in range(0, W, 2)) for y in range(H)]
ys = split(row_prof, rows, H)
i = 0
for r in range(rows):
    y0, y1 = ys[r], ys[r + 1]
    col_prof = [sum(is_ink(px[x, y]) for y in range(y0, y1, 2)) for x in range(W)]
    xs = split(col_prof, cols, W)
    for c in range(cols):
        if i >= len(outs):
            break
        cell = img.crop((xs[c], y0, xs[c + 1], y1))
        # 中身の範囲に詰めてから、正方形に余白をつける
        cp = cell.load()
        cw, ch = cell.size
        pts = [(x, y) for x in range(0, cw, 2) for y in range(0, ch, 2) if is_ink(cp[x, y])]
        if pts:
            bx0 = min(p[0] for p in pts); bx1 = max(p[0] for p in pts)
            by0 = min(p[1] for p in pts); by1 = max(p[1] for p in pts)
            cell = cell.crop((bx0, by0, bx1 + 2, by1 + 2))
        side = int(max(cell.size) * 1.12)
        sq = Image.new("RGB", (side, side), bg)
        sq.paste(cell, ((side - cell.size[0]) // 2, (side - cell.size[1]) // 2))
        sq.resize((size, size), Image.LANCZOS).save(outs[i], "WEBP", quality=82, method=6)
        i += 1
print("saved", i)
