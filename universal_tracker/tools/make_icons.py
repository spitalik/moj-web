"""Vygeneruje ikony Spitalik Universal Tracker (mapový špendlík s hríbikom). Spusti: python tools/make_icons.py
   S parametrom --native aj ikony a úvodné obrazovky Androidu (po npx cap add android)."""
import math
import os
import sys
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
HERE = os.path.join(ROOT, 'icons')
BG = (16, 23, 15, 255)
ACCENT = (156, 204, 101, 255)
CAP = (201, 138, 75, 255)
STEM = (240, 230, 210, 255)

def draw(size, maskable=False):
    k = 4  # kreslí sa vo väčšom rozlíšení a zmenší (vyhladené hrany)
    S = size * k
    img = Image.new('RGBA', (S, S), BG)
    d = ImageDraw.Draw(img)
    sc = 0.78 if maskable else 1.0
    cx, cy = S / 2, S * 0.42
    r = S * 0.27 * sc
    # špendlík: kruh + špička
    tip = (cx, cy + r * 1.75)
    ang = math.asin(r / (tip[1] - cy))  # dotyčnice zo špičky ku kruhu
    d.polygon([tip] + [(cx + r * math.cos(t), cy + r * math.sin(t)) for t in [math.pi / 2 + ang + (2 * math.pi - 2 * ang) * i / 200 for i in range(201)]], fill=ACCENT)
    # hríbik vo vnútri
    rr = r * 0.72
    sw = rr * 0.46
    d.rounded_rectangle([cx - sw / 2, cy - rr * 0.6, cx + sw / 2, cy + rr * 0.7], radius=sw / 2, fill=STEM)
    d.pieslice([cx - rr, cy - rr * 0.95, cx + rr, cy + rr * 0.25], 180, 360, fill=CAP)
    return img.resize((size, size), Image.LANCZOS)

def make_native(res_dir):
    import glob
    sizes = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
    for dens, s in sizes.items():
        folder = os.path.join(res_dir, 'mipmap-' + dens)
        if not os.path.isdir(folder):
            continue
        draw(s).convert('RGB').save(os.path.join(folder, 'ic_launcher.png'))
        draw(s).convert('RGB').save(os.path.join(folder, 'ic_launcher_round.png'))
        fg = Image.new('RGBA', (int(s * 2.25), int(s * 2.25)), (0, 0, 0, 0))
        logo = draw(int(s * 1.5), maskable=True)
        fg.paste(logo, ((fg.width - logo.width) // 2, (fg.height - logo.height) // 2))
        fg.save(os.path.join(folder, 'ic_launcher_foreground.png'))
    for f in glob.glob(os.path.join(res_dir, 'drawable*', 'splash.png')):
        w, h = Image.open(f).size
        img = Image.new('RGB', (w, h), BG[:3])
        s = int(min(w, h) * 0.42)
        logo = draw(s).convert('RGBA')
        img.paste(logo, ((w - s) // 2, (h - s) // 2), logo)
        img.save(f)
    print('Natívne ikony a úvodné obrazovky v', res_dir)

if __name__ == '__main__':
    os.makedirs(HERE, exist_ok=True)
    draw(192).convert('RGB').save(os.path.join(HERE, 'icon-192.png'))
    draw(512).convert('RGB').save(os.path.join(HERE, 'icon-512.png'))
    draw(512, maskable=True).convert('RGB').save(os.path.join(HERE, 'icon-maskable-512.png'))
    draw(180).convert('RGB').save(os.path.join(HERE, 'apple-touch-icon.png'))
    print('Ikony vygenerované v', os.path.abspath(HERE))
    if '--native' in sys.argv:
        make_native(os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res'))
