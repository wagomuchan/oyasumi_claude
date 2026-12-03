"""3×3（など）に並べて描いた絵を、1つずつ切り分けて WebP にする。
使い方: python3 tools/slice_grid.py 入力.png 行数 列数 出力サイズ(512 か 960x540) 出力1.webp 出力2.webp ...
すき間（背景だけの帯）を探して切るので、多少ずれて並んでいても大丈夫。
出力は背景色で正方形に余白をつけて縮小する。"""
import sys
from PIL import Image, ImageOps

src, rows, cols = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
# 出力サイズ：512 なら正方形（余白つき）、960x540 なら横長（はみ出しを切り落とす）
size = sys.argv[4]
wide = "x" in size
if wide:
    ow, oh = (int(v) for v in size.split("x"))
else:
    size = int(size)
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

def main_run(prof, gap=10):
    """いちばんインクの多いかたまり（すき間 gap 未満はつなげる）の範囲を返す。
    となりのマスからはみ出した細い線を落とすため。"""
    runs, start, last, total = [], None, None, 0
    for i, v in enumerate(prof):
        if v:
            if start is None or i - last > gap:
                if start is not None:
                    runs.append((total, start, last))
                start, total = i, 0
            last = i
            total += v
    if start is not None:
        runs.append((total, start, last))
    if not runs:
        return 0, len(prof) - 1
    _, a, b = max(runs)
    return a, b

def main_box(cp, cw, ch):
    cols = [sum(is_ink(cp[x, y]) for y in range(0, ch, 2)) for x in range(cw)]
    x0, x1 = main_run(cols)
    rows_ = [sum(is_ink(cp[x, y]) for x in range(x0, x1 + 1, 2)) for y in range(ch)]
    y0, y1 = main_run(rows_)
    return (x0, y0, x1 + 2, y1 + 2)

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
        cell = cell.crop(main_box(cp, cw, ch))
        if wide:
            ImageOps.fit(cell, (ow, oh), Image.LANCZOS).save(outs[i], "WEBP", quality=80, method=6)
            i += 1
            continue
        side = int(max(cell.size) * 1.12)
        sq = Image.new("RGB", (side, side), bg)
        sq.paste(cell, ((side - cell.size[0]) // 2, (side - cell.size[1]) // 2))
        sq.resize((size, size), Image.LANCZOS).save(outs[i], "WEBP", quality=82, method=6)
        i += 1
print("saved", i)
