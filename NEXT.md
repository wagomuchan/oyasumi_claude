# つづき（47マッチ）

## 残っていること
- デート背景 49か所がまだ絵になっていない（代わりの図形で表示中）
  - 画像生成の1週間の枠を使い切ったため（12/3 19時ごろ。約6日後に戻る）
  - 割り当て表：s24〜s35（2×2 に4景ずつ）と s36（秋田のゴジラ岩、怪獣は描かない）
  - 描き方：`specs/night01-assets.md` と `specs/night01-style.md`、例は `specs/night01-ref/`
  - 切り分け：`python3 tools/slice_grid.py 絵.png 2 2 960x540 nights/01-47match/img/spot/{id}-{n}.webp ...`
  - まだの id は `nights/01-47match/img/spot/` に無いもの（data/prefs-*.js の spots と見比べる）
