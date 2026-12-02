"""生成した PNG を WebP に縮小変換する。
使い方: python3 tools/to_webp.py 入力.png 出力.webp 幅 [高さ]
高さを省略すると正方形。縦横比が違うときは中央で切り抜く。"""
import sys
from PIL import Image, ImageOps

src, dst, w = sys.argv[1], sys.argv[2], int(sys.argv[3])
h = int(sys.argv[4]) if len(sys.argv) > 4 else w
img = Image.open(src).convert("RGB")
img = ImageOps.fit(img, (w, h), Image.LANCZOS)
img.save(dst, "WEBP", quality=80, method=6)
