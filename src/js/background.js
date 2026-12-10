import { hexToRgb } from './format.js';
import { resolveWallpaperRef } from './wallpapers.js';

const DEFAULT_WALLPAPER = 'builtin:sunflower-field';

export function resolveBackground(config, displayId) {
  const base = config.theme || {};
  let customBg = base.customBg || DEFAULT_WALLPAPER;
  let bgDim = Number(base.bgDim ?? 0.12);
  const overrides = (config.screen && config.screen.backgrounds) || {};
  const override = displayId ? overrides[String(displayId)] : null;
  if (override && override.preset && override.preset !== 'inherit') {
    customBg = override.customBg || customBg;
    bgDim = Number(override.bgDim ?? bgDim);
  }
  return {
    preset: 'custom',
    customBg,
    bgDim,
    bgBlur: Number(base.bgBlur ?? 0)
  };
}

export function applyTheme(el, config, displayId) {
  if (!el) return null;
  const theme = config.theme || {};
  const bg = resolveBackground(config, displayId);
  const accent = theme.accent || '#66e3ff';
  const accent2 = theme.accent2 || '#a78bfa';
  const [ar, ag, ab] = hexToRgb(accent);
  const [br, bgc, bb] = hexToRgb(accent2);
  const root = el.style;
  root.setProperty('--accent', accent);
  root.setProperty('--accent-2', accent2);
  root.setProperty('--accent-rgb', `${ar}, ${ag}, ${ab}`);
  root.setProperty('--accent2-rgb', `${br}, ${bgc}, ${bb}`);
  root.setProperty('--glass-alpha', String(theme.glassOpacity ?? 0.26));
  root.setProperty('--glass-blur', `${theme.glassBlur ?? 26}px`);
  root.setProperty('--glass-border-alpha', String(theme.border ?? 0.5));
  root.setProperty('--radius', `${theme.radius ?? 26}px`);
  root.setProperty('--light', String(theme.light ?? 1));
  root.setProperty('--noise-opacity', String(theme.noise ?? 0.035));
  root.setProperty('--font-scale', String(theme.fontScale ?? 1));
  root.setProperty('--bg-dim', String(bg.bgDim));
  root.setProperty('--bg-blur', `${bg.bgBlur}px`);
  const imageUrl = resolveWallpaperRef(bg.customBg);
  root.setProperty('--bg-image', imageUrl ? `url("${imageUrl}")` : 'none');
  el.dataset.preset = bg.preset;
  el.classList.toggle('no-animations', theme.animations === false);
  el.classList.toggle('no-specular', theme.specular === false);
  el.classList.toggle('has-custom-bg', Boolean(imageUrl));
  el.classList.toggle('has-bg-blur', Number(bg.bgBlur) > 0);
  const directScene = el.querySelector(':scope > .scene');
  if (directScene) {
    directScene.dataset.preset = bg.preset;
    directScene.classList.toggle('no-animations', theme.animations === false);
    directScene.classList.toggle('no-specular', theme.specular === false);
    directScene.classList.toggle('has-custom-bg', Boolean(imageUrl));
    directScene.classList.toggle('has-bg-blur', Number(bg.bgBlur) > 0);
  }
  return { ...bg, accent, accent2 };
}

export function sceneMarkup() {
  return `
    <div class="scene" aria-hidden="true">
      <div class="scene-base"></div>
      <div class="scene-photo"></div>
      <div class="aurora aurora-a"></div>
      <div class="aurora aurora-b"></div>
      <div class="aurora aurora-c"></div>
      <div class="scene-mesh"></div>
      <div class="scene-grid"></div>
      <div class="scene-glow"></div>
      <div class="scene-noise"></div>
      <div class="scene-vignette"></div>
      <div class="scene-sheen"></div>
    </div>`;
}

export function mountScene(container, config, displayId) {
  if (!container) return { scene: null, theme: null };
  container.innerHTML = sceneMarkup();
  const theme = applyTheme(container, config, displayId);
  return { scene: container.querySelector('.scene'), theme };
}

export function setParallax(scene, x, y) {
  if (!scene) return;
  scene.style.setProperty('--par-x', `${(x * 12).toFixed(2)}px`);
  scene.style.setProperty('--par-y', `${(y * 9).toFixed(2)}px`);
}

