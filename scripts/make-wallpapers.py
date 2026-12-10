from PIL import Image, ImageDraw, ImageFilter
import numpy as np, os, math, random

W, H = 1920, 1080
out = r'C:\Users\32534\Desktop\副屏\src\assets\wallpapers'
os.makedirs(out, exist_ok=True)
os.makedirs(os.path.join(out, 'thumbs'), exist_ok=True)
rng = np.random.default_rng(20261209)

def lerp(c1, c2, t):
    return tuple(int(c1[i] + (c2[i]-c1[i])*t) for i in range(3))

def vertical_gradient(top, bottom):
    arr = np.zeros((H, W, 3), dtype=np.uint8)
    for y in range(H):
        c = lerp(top, bottom, y/(H-1))
        arr[y, :, :] = c
    return Image.fromarray(arr, 'RGB')

def radial_blob(img, cx, cy, rx, ry, color, opacity=1.0, blur=150):
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    steps = 18
    for i in range(steps, 0, -1):
        t = i / steps
        alpha = int(255 * opacity * (1-t)**1.7)
        d.ellipse([cx-rx*t, cy-ry*t, cx+rx*t, cy+ry*t], fill=color + (alpha,))
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(img.convert('RGBA'), layer)

def add_stars(img, count=650, bright=180):
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for _ in range(count):
        x = random.randint(0, W-1); y = random.randint(0, int(H*0.75))
        r = random.choice([0, 0, 0, 1, 1, 2])
        a = random.randint(30, bright)
        d.ellipse([x-r, y-r, x+r, y+r], fill=(190, 228, 255, a))
    return Image.alpha_composite(img.convert('RGBA'), layer)

def grain(img, amount=8):
    arr = np.array(img.convert('RGB')).astype(np.int16)
    noise = rng.normal(0, amount, (H, W, 1)).astype(np.int16)
    arr = np.clip(arr + noise, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, 'RGB')

def vignette(img, strength=0.55):
    y, x = np.mgrid[0:H, 0:W]
    cx, cy = W/2, H/2
    r = np.sqrt(((x-cx)/(W*0.62))**2 + ((y-cy)/(H*0.62))**2)
    mask = np.clip((r-0.35)/(0.9-0.35), 0, 1) ** 2
    arr = np.array(img.convert('RGB')).astype(np.float32)
    arr *= (1 - mask[..., None]*strength)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGB')

def save(img, name):
    img = img.convert('RGB')
    img.save(os.path.join(out, name + '.jpg'), quality=90, optimize=True, subsampling=1)
    img.resize((480, 270), Image.LANCZOS).save(os.path.join(out, 'thumbs', name + '.jpg'), quality=84, optimize=True)
    print(name, os.path.getsize(os.path.join(out, name + '.jpg')))

# 1. Aurora veil
img = vertical_gradient((2, 7, 14), (3, 19, 28))
for cx, cy, rx, ry, col, op in [
    (280, 300, 900, 440, (20, 184, 166), .46),
    (1450, 250, 850, 420, (59, 130, 246), .40),
    (900, 900, 1100, 430, (76, 29, 149), .32),
]:
    img = radial_blob(img, cx, cy, rx, ry, col, op, 160)
# curtains
layer = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
for band in range(7):
    base_y = 120 + band*80
    pts = []
    for x in range(0, W+20, 20):
        y = base_y + math.sin(x/210 + band*0.7)*90 + math.sin(x/67 + band)*20
        pts.append((x, y))
    for off in range(0, 90, 12):
        alpha = int(72 * (1-off/90))
        d.line([(x, y+off) for x, y in pts], fill=(80, 240, 210, alpha), width=2)
layer = layer.filter(ImageFilter.GaussianBlur(3))
img = Image.alpha_composite(img, layer)
img = add_stars(img)
img = grain(img, 5)
img = vignette(img, 0.55)
save(img, 'aurora-veil')

# 2. Violet nebula
img = vertical_gradient((12, 4, 26), (4, 2, 12))
for cx, cy, rx, ry, col, op in [
    (500, 300, 700, 520, (168, 85, 247), .34),
    (1350, 450, 780, 550, (236, 72, 153), .26),
    (900, 800, 1000, 380, (79, 70, 229), .20),
    (1100, 180, 400, 300, (255, 196, 255), .12),
]:
    img = radial_blob(img, cx, cy, rx, ry, col, op, 170)
# nebula wisps
layer = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
for i in range(52):
    x0 = random.randint(-200, W); y0 = random.randint(80, 800)
    pts = []
    for j in range(30):
        x = x0 + j*random.randint(18, 40)
        y = y0 + math.sin(j*0.5 + i)*random.randint(20, 70)
        pts.append((x, y))
    d.line(pts, fill=(220, 160, 255, random.randint(6, 18)), width=random.randint(10, 40))
layer = layer.filter(ImageFilter.GaussianBlur(20))
img = Image.alpha_composite(img, layer)
img = add_stars(img, 900, 220)
img = grain(img, 6)
img = vignette(img, 0.6)
save(img, 'violet-nebula')

# 3. Deep current
img = vertical_gradient((1, 9, 22), (2, 29, 48))
for cx, cy, rx, ry, col, op in [
    (380, 180, 700, 450, (14, 165, 233), .36),
    (1500, 850, 900, 400, (20, 184, 166), .30),
    (900, 500, 800, 500, (30, 64, 175), .30),
]:
    img = radial_blob(img, cx, cy, rx, ry, col, op, 180)
layer = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
for i in range(20):
    pts = []
    for x in range(0, W+30, 24):
        y = H*0.55 + i*8 + math.sin(x/240 + i*0.35)*45 + math.sin(x/73 + i)*10
        pts.append((x, y))
    d.line(pts, fill=(80, 220, 255, 46), width=2)
layer = layer.filter(ImageFilter.GaussianBlur(4))
img = Image.alpha_composite(img, layer)
img = add_stars(img, 350, 120)
img = grain(img, 5)
img = vignette(img, 0.6)
save(img, 'deep-current')

# 4. Ember dunes
img = vertical_gradient((35, 8, 8), (9, 3, 7))
for cx, cy, rx, ry, col, op in [
    (1450, 220, 520, 420, (251, 146, 60), .36),
    (520, 720, 900, 420, (190, 24, 93), .22),
    (1600, 900, 700, 300, (120, 20, 30), .28),
]:
    img = radial_blob(img, cx, cy, rx, ry, col, op, 160)
# sun
sun = Image.new('RGBA', (W, H), (0, 0, 0, 0)); sd = ImageDraw.Draw(sun)
sd.ellipse([1280, 120, 1630, 470], fill=(255, 184, 108, 190))
sun = sun.filter(ImageFilter.GaussianBlur(28))
img = Image.alpha_composite(img, sun)
# dunes
layer = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
for i in range(9):
    ybase = 560 + i*58
    pts = [(0, H), (0, ybase)]
    for x in range(0, W+20, 30):
        y = ybase + math.sin(x/320 + i*0.8)*70 + math.sin(x/115 + i)*18
        pts.append((x, y))
    pts += [(W, H)]
    col = (40 + i*8, 12 + i*3, 18 + i*2, 230)
    d.polygon(pts, fill=col)
    d.line([(x, y) for x, y in pts[2:-1]], fill=(255, 150, 100, 18), width=2)
layer = layer.filter(ImageFilter.GaussianBlur(1))
img = Image.alpha_composite(img, layer)
img = grain(img, 7)
img = vignette(img, 0.5)
save(img, 'ember-dunes')

# 5. Graphite silk
img = vertical_gradient((34, 37, 44), (7, 8, 12))
for cx, cy, rx, ry, col, op in [
    (420, 260, 880, 500, (188, 200, 216), .36),
    (1430, 720, 740, 520, (238, 244, 252), .25),
]:
    img = radial_blob(img, cx, cy, rx, ry, col, op, 190)
layer = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
for i in range(64):
    base = 400 + i*9
    pts = []
    for x in range(0, W+30, 24):
        y = base + math.sin(x/260 + i*0.12)*90 + math.sin(x/90 + i*0.5)*14
        pts.append((x, y))
    a = max(12, 42 - int(i/4))
    d.line(pts, fill=(220, 230, 240, a), width=1)
layer = layer.filter(ImageFilter.GaussianBlur(2))
img = Image.alpha_composite(img, layer)
img = add_stars(img, 160, 80)
img = grain(img, 5)
img = vignette(img, 0.55)
save(img, 'graphite-silk')

# 6. Neon horizon
img = vertical_gradient((3, 5, 16), (18, 3, 28))
img = radial_blob(img, 960, 520, 950, 300, (236, 72, 153), .22, 160)
img = radial_blob(img, 960, 360, 500, 330, (56, 189, 248), .12, 140)
layer = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
# sun
sd = ImageDraw.Draw(layer)
sd.ellipse([760, 260, 1160, 660], fill=(255, 112, 170, 110))
layer = layer.filter(ImageFilter.GaussianBlur(18))
img = Image.alpha_composite(img, layer)
# horizon line
d = ImageDraw.Draw(img)
d.line([(0, 720), (W, 720)], fill=(80, 230, 255, 120), width=2)
# perspective grid
layer = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
for x in range(-1400, W+1400, 110):
    d.line([(960, 720), (x, H)], fill=(80, 220, 255, 55), width=2)
for i in range(1, 16):
    y = 720 + (i/15)**2 * (H-720)
    d.line([(0, y), (W, y)], fill=(255, 110, 200, 40), width=1)
layer = layer.filter(ImageFilter.GaussianBlur(1))
img = Image.alpha_composite(img.convert('RGBA'), layer)
img = add_stars(img, 480, 160)
img = grain(img, 6)
img = vignette(img, 0.45)
save(img, 'neon-horizon')
print('done')
