# /// script
# dependencies = ["fonttools[woff]"]
# ///
"""按页面实际用字生成字体子集：uv run scripts/fonts.py

从 Google Fonts 仓库下载 OFL 原字体（缓存在 .cache/fonts），扫描 index.html 与 src/ 里的字符，
输出到 public/fonts/。改了页面文案之后重跑一次；漏掉的字会退回系统字体，不会缺字。
"""
import pathlib, urllib.request
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / ".cache/fonts", ROOT / "public/fonts"
BASE = "https://github.com/google/fonts/raw/main/ofl/"
ASCII = {chr(c) for c in range(0x20, 0x7F)}
text = "".join(p.read_text("utf8") for p in [ROOT / "index.html", *(ROOT / "src").rglob("*.ts"), *(ROOT / "src/styles").glob("*.css")])
PUNCT = set("，。、；：？！“”‘’（）《》「」…·")
FONTS = [
    ("sans-sc", "notosanssc/NotoSansSC%5Bwght%5D.ttf", {"wght": (300, 700)}, {c for c in text if ord(c) > 0x2E7F} | PUNCT),
    ("latin", "monasans/MonaSans%5Bwdth,wght%5D.ttf", {"wght": (300, 700), "wdth": 100}, ASCII),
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
    opt.layout_features = ["kern", "liga", "calt", "tnum", "locl", "ccmp", "mark", "palt"] if name != "mono" else ["kern", "ccmp", "mark"]
    sub = Subsetter(opt)
    sub.populate(unicodes=[ord(c) for c in chars])
    sub.subset(font)
    font = instantiateVariableFont(font, axes)
    font.flavor = "woff2"
    font.save(OUT / f"{name}.woff2")
    print(name, len(chars), "字", (OUT / f"{name}.woff2").stat().st_size // 1024, "KB")
