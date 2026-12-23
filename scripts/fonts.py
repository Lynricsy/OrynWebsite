# /// script
# dependencies = ["fonttools[woff]"]
# ///
"""按页面实际用字生成字体子集：uv run scripts/fonts.py

从 Google Fonts 仓库下载 OFL 原字体（缓存在 .cache/fonts），扫描 index.html 与 src/ 里的字符，
输出到 public/fonts/。改了页面文案之后重跑一次；漏掉的字会退回系统字体，不会缺字。
"""
import pathlib, re, urllib.request
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / ".cache/fonts", ROOT / "public/fonts"
BASE = "https://github.com/google/fonts/raw/main/ofl/"
ASCII = {chr(c) for c in range(0x20, 0x7F)}
html = (ROOT / "index.html").read_text("utf8")
text = html + "".join(p.read_text("utf8") for p in [*(ROOT / "src").rglob("*.ts"), *(ROOT / "src/styles").glob("*.css")])
# 宋体只用在标题、场景字幕与功能分组名上，单独取字，文件才小
groups = (ROOT / "src/ui/index-data.ts").read_text("utf8")
titles = "".join(re.findall(r'<h[123]>.*?</h[123]>|<p class="line".*?</p>', html, re.S) + re.findall(r"title: '[^']+'", groups))
PUNCT = set("，。、；：？！“”‘’（）《》「」…·")
han = lambda s: {c for c in s if ord(c) > 0x2E7F} | PUNCT
FONTS = [
    ("sans-sc", "notosanssc/NotoSansSC%5Bwght%5D.ttf", {"wght": (300, 700)}, han(text)),
    ("serif-sc", "notoserifsc/NotoSerifSC%5Bwght%5D.ttf", {"wght": (400, 700)}, han(titles)),
    ("latin", "monasans/MonaSans%5Bwdth,wght%5D.ttf", {"wght": (300, 700), "wdth": 100}, ASCII),
    # Oryn 字标的规定字体：显示光学尺寸 72、字重 500
    ("fraunces", "fraunces/Fraunces%5BSOFT,WONK,opsz,wght%5D.ttf", {"opsz": 72, "SOFT": 0, "WONK": 0, "wght": (300, 600)}, ASCII),
    ("mono", "jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf", {"wght": (400, 600)}, ASCII | set("›×•")),
]
CACHE.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)
for name, src, axes, chars in FONTS:
    raw = CACHE / f"{name}.ttf"
    if not raw.exists():
        urllib.request.urlretrieve(BASE + src, raw)
    font = TTFont(raw)
    opt = Options()
    opt.layout_features = ["kern", "liga", "calt", "tnum", "lnum", "locl", "ccmp", "mark", "palt"] if name != "mono" else ["kern", "ccmp", "mark"]
    sub = Subsetter(opt)
    sub.populate(unicodes=[ord(c) for c in chars])
    sub.subset(font)
    font = instantiateVariableFont(font, axes)
    font.flavor = "woff2"
    font.save(OUT / f"{name}.woff2")
    print(name, len(chars), "字", (OUT / f"{name}.woff2").stat().st_size // 1024, "KB")
