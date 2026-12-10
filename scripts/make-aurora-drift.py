"""Generate the original CC0 AURORA wallpaper (2560x1440).

The image is intentionally generated from math/noise only; no external photo,
texture, or third-party asset is used.
"""
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
import os
import math
import random

W, H = 2560, 1440
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'src', 'assets', 'wallpapers')
os.makedirs(os.path.join(OUT, 'thumbs'), exist_ok=True)
rng = np.random.default_rng(20261210)
random.seed(20261210)


def lerp(c1, c2, t):
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3))


def vertical_gradient(top, bottom):
    arr = np.zeros((H, W, 3), dtype=np.uint8)
    for y in range(H):
        arr[y, :, :] = lerp(top, bottom, y / (H - 1))
    return Image.fromarray(arr, 'RGB')


def radial_blob(img, cx, cy, rx, ry, color, opacity=1.0, blur=160):
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    steps = 22
    for i in range(steps, 0, -1):
        t = i / steps
        alpha = int(255 * opacity * (1 - t) ** 1.8)
        draw.ellipse(
            [cx - rx * t, cy - ry * t, cx + rx * t, cy + ry * t],
            fill=color + (alpha,),
        )
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(img.convert('RGBA'), layer)


def add_stars(img, count=900):
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    for _ in range(count):
        x = random.randint(0, W - 1)
        y = random.randint(0, int(H * 0.68))
        r = random.choice([0, 0, 0, 1, 1, 2])
        alpha = random.randint(25, 210)
        draw.ellipse(
            [x - r, y - r, x + r, y + r],
            fill=(198, 230, 255, alpha),
        )
    return Image.alpha_composite(img.convert('RGBA'), layer)


def aurora_curtains(img):
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    bands = [
        (190, 0.9, 190, (80, 255, 215), 128),
        (310, 1.2, 150, (100, 215, 255), 100),
        (410, 0.7, 125, (180, 130, 255), 78),
        (240, 1.6, 110, (55, 230, 195), 70),
    ]
    for band_index, (base_y, freq, amp, color, alpha) in enumerate(bands):
        for offset in range(0, 130, 6):
            points = []
            for x in range(-80, W + 80, 12):
                y = (
                    base_y
                    + offset
                    + math.sin(x / (260 + band_index * 55) + band_index * 0.9) * amp
                    + math.sin(x / (73 + band_index * 17) + offset * 0.03) * 18
                )
                points.append((x, y))
            fade = max(0, 1 - offset / 130)
            draw.line(
                points,
                fill=color + (int(alpha * fade),),
                width=3 if offset % 12 == 0 else 1,
            )
    layer = layer.filter(ImageFilter.GaussianBlur(7))
    layer = layer.filter(ImageFilter.GaussianBlur(4))
    return Image.alpha_composite(img.convert('RGBA'), layer)


def mountain_layer(img, base, amplitude, color, snow=False, phase=0.0):
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    points = [(0, H), (0, base)]
    for x in range(0, W + 16, 16):
        y = (
            base
            - abs(math.sin(x / 380 + phase)) * amplitude
            - abs(math.sin(x / 165 + phase * 1.7)) * amplitude * 0.35
            - abs(math.sin(x / 61 + phase * 0.4)) * amplitude * 0.10
        )
        points.append((x, y))
    points += [(W, H)]
    draw.polygon(points, fill=color)
    if snow:
        snow_layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        sd = ImageDraw.Draw(snow_layer)
        for x in range(0, W + 16, 16):
            y = (
                base
                - abs(math.sin(x / 380 + phase)) * amplitude
                - abs(math.sin(x / 165 + phase * 1.7)) * amplitude * 0.35
                - abs(math.sin(x / 61 + phase * 0.4)) * amplitude * 0.10
            )
            if x % 96 < 46:
                sd.line([(x, y + 3), (x + 30, y + 2)], fill=(205, 235, 245, 70), width=2)
        snow_layer = snow_layer.filter(ImageFilter.GaussianBlur(1.2))
        layer = Image.alpha_composite(layer, snow_layer)
    return Image.alpha_composite(img.convert('RGBA'), layer)


def grain(img, amount=7):
    arr = np.array(img.convert('RGB')).astype(np.int16)
    noise = rng.normal(0, amount, (H, W, 1)).astype(np.int16)
    arr = np.clip(arr + noise, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, 'RGB')


def vignette(img, strength=0.5):
    y, x = np.mgrid[0:H, 0:W]
    r = np.sqrt(((x - W / 2) / (W * 0.62)) ** 2 + ((y - H / 2) / (H * 0.62)) ** 2)
    mask = np.clip((r - 0.34) / (0.92 - 0.34), 0, 1) ** 2
    arr = np.array(img.convert('RGB')).astype(np.float32)
    arr *= (1 - mask[..., None] * strength)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGB')


def save(img, name):
    img = img.convert('RGB')
    img.save(os.path.join(OUT, name + '.jpg'), quality=92, optimize=True, subsampling=1)
    img.resize((480, 270), Image.LANCZOS).save(
        os.path.join(OUT, 'thumbs', name + '.jpg'), quality=86, optimize=True
    )
    print(name, os.path.getsize(os.path.join(OUT, name + '.jpg')))


# Night sky
img = vertical_gradient((1, 4, 12), (4, 18, 30))
for cx, cy, rx, ry, color, opacity in [
    (430, 300, 1150, 620, (25, 200, 190), 0.24),
    (1920, 250, 1000, 560, (70, 90, 255), 0.22),
    (1260, 390, 1200, 520, (150, 70, 220), 0.12),
    (2200, 1000, 900, 460, (16, 150, 170), 0.14),
]:
    img = radial_blob(img, cx, cy, rx, ry, color, opacity, 190)

# Low horizon glow
img = radial_blob(img, 1300, 780, 1500, 240, (80, 210, 210), 0.10, 150)
img = aurora_curtains(img)
img = add_stars(img, 900)

# Moon and its atmospheric glow
moon = Image.new('RGBA', (W, H), (0, 0, 0, 0))
md = ImageDraw.Draw(moon)
md.ellipse([1970, 210, 2230, 470], fill=(225, 245, 255, 34))
moon = moon.filter(ImageFilter.GaussianBlur(90))
img = Image.alpha_composite(img.convert('RGBA'), moon)
moon = Image.new('RGBA', (W, H), (0, 0, 0, 0))
md = ImageDraw.Draw(moon)
md.ellipse([2040, 280, 2160, 400], fill=(238, 250, 255, 235))
md.ellipse([2028, 268, 2172, 412], outline=(180, 230, 245, 65), width=3)
moon = moon.filter(ImageFilter.GaussianBlur(2.2))
img = Image.alpha_composite(img.convert('RGBA'), moon)

# Distant and near ridges
img = mountain_layer(img, 930, 300, (6, 17, 28, 235), snow=True, phase=1.2)
img = mountain_layer(img, 1080, 340, (3, 10, 19, 245), snow=True, phase=2.7)
img = mountain_layer(img, 1200, 280, (1, 5, 12, 255), snow=False, phase=0.4)

# Snowy lake foreground
lake = Image.new('RGBA', (W, H), (0, 0, 0, 0))
ld = ImageDraw.Draw(lake)
ld.polygon([(0, H), (0, 1260), (420, 1290), (900, 1320), (1300, 1390), (W, 1360), (W, H)],
           fill=(2, 9, 17, 245))
# Moon reflection and a smooth, faint frozen-lake sheen.
for i in range(46):
    y = 1270 + i * 3.4
    alpha = max(4, 44 - i)
    spread = 120 + i * 14
    ld.line([(2070 - spread, y), (2130 + spread, y)], fill=(160, 230, 245, alpha), width=1)
for i in range(16):
    y = 1260 + i * 5
    alpha = max(8, 32 - i * 2)
    ld.line([(0, y), (W, y + math.sin(i * 0.8) * 8)], fill=(70, 155, 180, alpha), width=1)
lake = lake.filter(ImageFilter.GaussianBlur(0.8))
img = Image.alpha_composite(img.convert('RGBA'), lake)

img = grain(img, 6)
img = vignette(img, 0.48)
save(img, 'aurora-drift')
print('done')
