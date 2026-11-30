# 生成「支撑体系重做三版」预览页：以已定的两层页 A 版快照为底，只换支撑体系那一块。
import re, sys, pathlib

SRC = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(sys.argv[2])
s = SRC.read_text(encoding="utf-8")

shell_style = re.search(r'<style[^>]*>.*?</style>', s, re.S).group(0)          # 外壳样式
app_style = re.search(r'<style id="dw-app">.*?</style>', s, re.S).group(0)      # 数码世界全站样式快照
a0 = s.index('<div class="board" id="va"'); a1 = s.index('<div class="board" id="vb"')
board = s[a0:a1].rstrip()
script = re.search(r'<script>.*?</script>', s, re.S).group(0)

# 去掉档案屏（只看两层卡墙）；选中态挪到支撑体系
c0 = board.index('<section class="g5-screen"'); c1 = board.index('</div><footer class="g5-foot">')
board = board[:c0] + board[c1:]
board = board.replace('aria-pressed="true"', 'aria-pressed="false"')

h0 = board.index('<h2 class="ps-tier-h" id="ps-tier-support">')
r0 = board.index('<div class="ps-rails"', h0)
# 找 ps-rails 的结束位置（按 div 深度）
depth, i = 0, r0
for m in re.finditer(r'<(/?)div\b[^>]*>', board[r0:]):
    depth += -1 if m.group(1) else 1
    if depth == 0:
        r1 = r0 + m.end(); break
head_h2 = board[h0:r0]

# ---------- 像素图标（12×12，每格一个像素） ----------
G = {
 "rule": [  # 卷轴：规则
  ".##########.",
  "#..........#",
  ".##########.",
  "..#......#..",
  "..#.####.#..",
  "..#......#..",
  "..#.###..#..",
  "..#......#..",
  "..#.####.#..",
  ".##########.",
  "#..........#",
  ".##########."],
 "skill": [  # 闪电：技能
  "......####..",
  ".....####...",
  "....####....",
  "...####.....",
  "..########..",
  "...######...",
  ".....###....",
  "....###.....",
  "...###......",
  "..###.......",
  "..##........",
  ".#.........."],
 "exec": [  # 齿轮：执行
  ".....##.....",
  "..#.####.#..",
  ".##########.",
  "..###..###..",
  ".###....###.",
  "####....####",
  "####....####",
  ".###....###.",
  "..###..###..",
  ".##########.",
  "..#.####.#..",
  ".....##....."],
 "know": [  # 翻开的书：知识
  "............",
  ".####..####.",
  "#....##....#",
  "#.##.##.##.#",
  "#....##....#",
  "#.##.##.##.#",
  "#....##....#",
  "#.##.##.##.#",
  "#....##....#",
  "#####..#####",
  ".....##.....",
  "............"],
 "spec": [  # 三角尺：规范
  "#...........",
  "##..........",
  "#.#.........",
  "##.#........",
  "#...#.......",
  "##...#......",
  "#..#..#.....",
  "##.##..#....",
  "#.......#...",
  "##.......#..",
  "#.#.#.#.#.#.",
  "############"],
 "index": [  # 索引：附属件 GET Index
  "............",
  ".##.#######.",
  ".##.#######.",
  "............",
  ".##.#####...",
  ".##.#####...",
  "............",
  ".##.#######.",
  ".##.#######.",
  "............",
  ".##.####....",
  ".##.####...."],
}

def glyph(name, px):
    d = []
    for y, row in enumerate(G[name]):
        x = 0
        while x < 12:
            if row[x] == "#":
                x0 = x
                while x < 12 and row[x] == "#": x += 1
                d.append(f"M{x0} {y}h{x-x0}v1h-{x-x0}z")
            else:
                x += 1
    n = 12 * px
    return (f'<svg class="px" viewBox="0 0 12 12" width="{n}" height="{n}" shape-rendering="crispEdges" aria-hidden="true">'
            f'<path fill="currentColor" d="{"".join(d)}"/></svg>')

# ---------- 真实数据（名册 + 2026-11-30 读数） ----------
ITEMS = [
 dict(id="agent-kit", en="Agent Kit", zh="协作底座", hue="#a6e36e", g="rule", st="PR 待合并 4 个", frozen=False),
 dict(id="my-skills", en="My Skills", zh="自建技能库", hue="#b4bfda", g="skill", st="PR 待合并 6 个", frozen=False),
 dict(id="agent-autoloop", en="Agent Autoloop", zh="执行中台", hue="#a891ff", g="exec", st="PR 待合并 1 个", frozen=False),
 dict(id="obsidian-kb", en="Obsidian KB", zh="知识库", hue="#4de3ff", g="know", st="最近提交 11-30", frozen=True,
      kid=dict(id="get-index", en="GET Index", zh="索引维护", g="index", st="最近提交 11-30", frozen=True)),
 dict(id="ui-system", en="UI System", zh="设计体系", hue="#ff8fb8", g="spec", st="最近提交 11-28", frozen=True),
]
SEL = "agent-kit"

def attrs(it, cls):
    on = it["id"] == SEL
    fz = it["frozen"]
    label = f'{it["en"]} {it["zh"]}{"（冻结）" if fz else ""}：{it["st"]}'
    return (f'type="button" class="{cls}{" frozen" if fz else ""}" data-ps-cart="{it["id"]}" aria-pressed="{str(on).lower()}" '
            f'aria-label="{label}" style="--hue: {it.get("hue", "#4de3ff")};"')

FZ = '<span class="fz">冻结</span>'

# ---------- 修订版图标：14×14 双色像素（# 主色描边、= 半透明填充、* 高光） ----------
G2 = {
 "rule": [  # 卷轴：规则
  "..##########..",
  ".#**=======##.",
  ".############.",
  "..#========#..",
  "..#=######=#..",
  "..#========#..",
  "..#=####===#..",
  "..#========#..",
  "..#=#####==#..",
  "..#========#..",
  ".############.",
  ".#**=======##.",
  "..##########..",
  ".............."],
 "skill": [  # 闪电：技能
  ".......#####..",
  "......#***#...",
  ".....#***#....",
  "....#***#.....",
  "...#***######.",
  "..#*******==#.",
  "..#######==#..",
  "......#==#....",
  ".....#==#.....",
  "....#==#......",
  "...#==#.......",
  "...#=#........",
  "...##.........",
  ".............."],
 "exec": [  # 齿轮：执行
  ".....####.....",
  "..##.#==#.##..",
  ".#==##==##==#.",
  ".#**========#.",
  "..#==####==#..",
  "###=#....#=###",
  "#*==#....#===#",
  "#*==#....#===#",
  "###=#....#=###",
  "..#==####==#..",
  ".#==========#.",
  ".#==##==##==#.",
  "..##.#==#.##..",
  ".....####....."],
 "know": [  # 翻开的书：知识
  "..............",
  ".###......###.",
  "#***##..##===#",
  "#*****##=====#",
  "#*###*##=###=#",
  "#*****##=====#",
  "#*###*##=###=#",
  "#*****##=====#",
  "#*##**##==##=#",
  "#*****##=====#",
  "#####*##=#####",
  ".....####.....",
  "..............",
  ".............."],
 "spec": [  # 三角尺：规范
  "##............",
  "#*#...........",
  "#*=#..........",
  "#*==#.........",
  "#*===#........",
  "#*====#.......",
  "#*=====#......",
  "#*======#.....",
  "#*=======#....",
  "#*========#...",
  "#*=========#..",
  "##############",
  "#.#.#.#.#.#.#.",
  ".............."],
 "index": [  # 索引：GET Index
  "..............",
  ".##.########..",
  ".##.========..",
  "..............",
  ".##.######....",
  ".##.======....",
  "..............",
  ".##.#########.",
  ".##.=========.",
  "..............",
  ".##.#######...",
  ".##.=======...",
  "..............",
  ".............."],
}

def runs(rows, ch):
    d = []
    for y, row in enumerate(rows):
        x = 0
        while x < len(row):
            if row[x] == ch:
                x0 = x
                while x < len(row) and row[x] == ch: x += 1
                d.append(f"M{x0} {y}h{x-x0}v1h-{x-x0}z")
            else:
                x += 1
    return "".join(d)

def glyph2(name, px):
    rows = G2[name]; n = len(rows) * px
    return (f'<svg class="px" viewBox="0 0 14 14" width="{n}" height="{n}" shape-rendering="crispEdges" aria-hidden="true">'
            f'<path fill="currentColor" fill-opacity=".34" d="{runs(rows, "=")}"/>'
            f'<path fill="currentColor" d="{runs(rows, "#")}{runs(rows, "*")}"/>'
            f'<path fill="#fff" fill-opacity=".5" d="{runs(rows, "*")}"/></svg>')

# ---------- A 主板底座（mode：badge 角标 / hang 挂件 / old 原 A） ----------
def mod(it, g):
    return (f'<button {attrs(it, "sa-mod")}><span class="sa-wire" aria-hidden="true"></span><span class="sa-chip">{g(it["g"])}</span>'
            f'<span class="sa-tx"><b>{it["en"]}</b><span class="zh">{it["zh"]}{FZ if it["frozen"] else ""}</span><em>{it["st"]}</em></span></button>')

def ver_a(mode):
    g = (lambda n: glyph(n, 2)) if mode == "old" else (lambda n: glyph2(n, 2))
    out = []
    for it in ITEMS:
        if "kid" not in it:
            out.append(mod(it, g)); continue
        k = dict(it["kid"], hue=it["hue"])
        if mode == "old":
            out.append(mod(it, g))
            out.append(f'<button {attrs(k, "sa-kid")}><span class="sa-chip">{g(k["g"])}</span>'
                       f'<span class="sa-tx"><b><i>含</i>{k["en"]}</b><span class="zh">{k["zh"]}</span></span></button>')
        elif mode == "badge":
            out.append(f'<div class="sa-cell">{mod(it, g)}'
                       f'<button {attrs(k, "sa-badge")}><span class="sa-mini">{glyph2(k["g"], 1)}</span><i>含</i>{k["en"]}</button></div>')
        else:  # hang
            out.append(f'<div class="sa-cell hang">{mod(it, g)}'
                       f'<button {attrs(k, "sa-hang")}><span class="sa-mini">{glyph2(k["g"], 1)}</span><b>{k["en"]}</b><span class="zh">{k["zh"]}</span></button></div>')
    return (head_h2 + f'<div class="sa-plane{" is-hang" if mode == "hang" else ""}" role="group" aria-labelledby="ps-tier-support">'
            '<span class="sa-edge" aria-hidden="true"></span>'
            '<div class="sa-row">' + "".join(out) + '</div></div>')

def mk(v, inner):
    b = board[:h0] + inner + board[r1:]
    b = b.replace('id="va" data-v="a" data-h="2634"', f'id="v{v}" data-v="{v}" data-h="{{H{v}}}"' + ("" if v == "a" else " hidden"), 1)
    return b

CSS = pathlib.Path(sys.argv[3]).read_text(encoding="utf-8")
TOP = pathlib.Path(sys.argv[4]).read_text(encoding="utf-8")
BOTTOM = pathlib.Path(sys.argv[5]).read_text(encoding="utf-8")
H = dict(a=sys.argv[6], b=sys.argv[7], c=sys.argv[8])

boards = "\n".join(mk(v, ver_a(m)) for v, m in (("a", "badge"), ("b", "hang"), ("c", "old")))
for v in "abc":
    boards = boards.replace("{H%s}" % v, H[v])

pick = """<script>
document.addEventListener("click",function(e){var t=e.target.closest("[data-ps-cart]");if(!t)return;var b=t.closest(".board");
b.querySelectorAll("[data-ps-cart]").forEach(function(x){x.setAttribute("aria-pressed","false");x.removeAttribute("aria-selected");});t.setAttribute("aria-pressed","true");});
</script>"""

html = ('<meta charset="utf-8">\n<title>支撑体系重做三版方案</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n'
        + shell_style + "\n" + app_style + "\n<style id=\"sp-versions\">\n" + CSS + "\n</style>\n</head>\n"
        + TOP + boards + BOTTOM + "\n" + script + "\n" + pick + "\n")
OUT.write_text(html, encoding="utf-8")
print("ok", len(html))
