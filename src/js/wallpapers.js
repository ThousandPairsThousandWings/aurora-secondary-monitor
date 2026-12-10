export const WALLPAPERS = [
  {
    id: 'sunflower-field',
    name: '向日葵花海',
    note: '暖阳花海 · 夏日微风',
    file: 'sunflower-field.jpg'
  },
  {
    id: 'aurora-veil',
    name: '极光帷幕',
    note: '青绿极光 · 深空星尘',
    file: 'aurora-veil.jpg'
  },
  {
    id: 'violet-nebula',
    name: '紫罗兰星云',
    note: '紫色云气 · 银河微光',
    file: 'violet-nebula.jpg'
  },
  {
    id: 'deep-current',
    name: '幽蓝暗流',
    note: '深海蓝调 · 流体光痕',
    file: 'deep-current.jpg'
  },
  {
    id: 'ember-dunes',
    name: '余烬沙丘',
    note: '落日琥珀 · 沙丘层次',
    file: 'ember-dunes.jpg'
  },
  {
    id: 'graphite-silk',
    name: '石墨丝绸',
    note: '极简银灰 · 柔光丝带',
    file: 'graphite-silk.jpg'
  },
  {
    id: 'neon-horizon',
    name: '霓虹地平线',
    note: '合成波 · 霓虹地平线',
    file: 'neon-horizon.jpg'
  }
];

const byId = new Map(WALLPAPERS.map((item) => [item.id, item]));

export function wallpaperById(id) {
  return byId.get(String(id).replace(/^builtin:/, '')) || null;
}

export function builtinWallpaperRef(id) {
  return `builtin:${id}`;
}

export function wallpaperAssetUrl(file) {
  return new URL(`assets/wallpapers/${file}`, document.baseURI).href;
}

export function wallpaperThumbUrl(wallpaper) {
  return new URL(`assets/wallpapers/thumbs/${wallpaper.file}`, document.baseURI).href;
}

export function resolveWallpaperRef(ref) {
  if (!ref) return null;
  if (String(ref).startsWith('builtin:')) {
    const wallpaper = wallpaperById(ref);
    return wallpaper ? wallpaperAssetUrl(wallpaper.file) : null;
  }
  return String(ref);
}
