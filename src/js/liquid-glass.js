const FILTER_ID = 'aurora-liquid-refraction';
const SVG_NS = 'http://www.w3.org/2000/svg';

function installRefractionFilter() {
  if (document.getElementById(`${FILTER_ID}-host`)) return;
  const host = document.createElement('div');
  host.id = `${FILTER_ID}-host`;
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  const defs = document.createElementNS(SVG_NS, 'defs');
  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', FILTER_ID);
  filter.setAttribute('x', '-20%');
  filter.setAttribute('y', '-20%');
  filter.setAttribute('width', '140%');
  filter.setAttribute('height', '140%');
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  const turbulence = document.createElementNS(SVG_NS, 'feTurbulence');
  turbulence.setAttribute('type', 'fractalNoise');
  turbulence.setAttribute('baseFrequency', '0.012 0.019');
  turbulence.setAttribute('numOctaves', '2');
  turbulence.setAttribute('seed', '17');
  turbulence.setAttribute('result', 'noise');
  const displacement = document.createElementNS(SVG_NS, 'feDisplacementMap');
  displacement.setAttribute('in', 'SourceGraphic');
  displacement.setAttribute('in2', 'noise');
  displacement.setAttribute('scale', '22');
  displacement.setAttribute('xChannelSelector', 'R');
  displacement.setAttribute('yChannelSelector', 'G');
  filter.appendChild(turbulence);
  filter.appendChild(displacement);
  defs.appendChild(filter);
  svg.appendChild(defs);
  host.appendChild(svg);
  document.body.appendChild(host);
}

function ensureLens(card) {
  if (!card || card.querySelector(':scope > .glass-refraction')) return;
  const lens = document.createElement('span');
  lens.className = 'glass-refraction';
  lens.setAttribute('aria-hidden', 'true');
  card.prepend(lens);
}

function resetCard(card) {
  if (!card) return;
  card.style.setProperty('--tilt-x', '0deg');
  card.style.setProperty('--tilt-y', '0deg');
  card.style.setProperty('--magnet-x', '0px');
  card.style.setProperty('--magnet-y', '0px');
  card.style.setProperty('--lens-shift-x', '0px');
  card.style.setProperty('--lens-shift-y', '0px');
  card.style.setProperty('--mx', '50%');
  card.style.setProperty('--my', '0%');
}

export function initLiquidGlass(options = {}) {
  const container = options.container;
  if (!container) return { refreshMerges() {}, scan() {} };
  const artboard = options.artboard || container;
  const itemSelector = options.itemSelector || '.widget-slot';
  const mode = options.mode || 'display';
  const mergeThreshold = Number(options.mergeThreshold ?? (mode === 'editor' ? 14 : 8));
  const interactiveCards = mode === 'display';

  installRefractionFilter();

  const mergeLayer = document.createElement('div');
  mergeLayer.className = 'liquid-merge-layer';
  mergeLayer.setAttribute('aria-hidden', 'true');
  artboard.appendChild(mergeLayer);

  const bridges = new Map();
  let mergeQueued = false;
  let pressedCard = null;

  function scan() {
    container.querySelectorAll('.widget').forEach(ensureLens);
  }

  function scheduleMerges() {
    if (mergeQueued) return;
    mergeQueued = true;
    requestAnimationFrame(() => {
      mergeQueued = false;
      refreshMerges();
    });
  }

  function clearFuseClasses() {
    container.querySelectorAll('.liquid-fuse-left, .liquid-fuse-right, .liquid-fuse-up, .liquid-fuse-down').forEach((node) => {
      node.classList.remove('liquid-fuse-left', 'liquid-fuse-right', 'liquid-fuse-up', 'liquid-fuse-down');
    });
  }

  function refreshMerges() {
    scan();
    clearFuseClasses();
    const items = [...container.querySelectorAll(itemSelector)]
      .filter((node) => !node.classList.contains('is-hidden-widget'))
      .filter((node) => getComputedStyle(node).display !== 'none')
      .map((node, index) => ({
        node,
        id: node.dataset.id || node.dataset.widgetId || String(index),
        x: node.offsetLeft,
        y: node.offsetTop,
        w: node.offsetWidth,
        h: node.offsetHeight
      }))
      .filter((item) => item.w > 0 && item.h > 0);

    const wanted = new Map();
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        const left = a.x <= b.x ? a : b;
        const right = a.x <= b.x ? b : a;
        const hGap = right.x - (left.x + left.w);
        const top = Math.max(a.y, b.y);
        const bottom = Math.min(a.y + a.h, b.y + b.h);
        const hOverlap = bottom - top;
        if (hGap >= -3 && hGap <= mergeThreshold && hOverlap > Math.min(a.h, b.h) * 0.32) {
          const bridgeH = Math.max(22, Math.min(58, hOverlap * 0.34));
          wanted.set(`${left.id}--${right.id}--h`, {
            a: left, b: right, orientation: 'horizontal',
            x: left.x + left.w - 8,
            y: top + hOverlap / 2 - bridgeH / 2,
            w: Math.max(10, hGap + 16),
            h: bridgeH
          });
          left.node.classList.add('liquid-fuse-right');
          right.node.classList.add('liquid-fuse-left');
          continue;
        }
        const upper = a.y <= b.y ? a : b;
        const lower = a.y <= b.y ? b : a;
        const vGap = lower.y - (upper.y + upper.h);
        const overlapLeft = Math.max(a.x, b.x);
        const overlapRight = Math.min(a.x + a.w, b.x + b.w);
        const vOverlap = overlapRight - overlapLeft;
        if (vGap >= -3 && vGap <= mergeThreshold && vOverlap > Math.min(a.w, b.w) * 0.32) {
          const bridgeW = Math.max(22, Math.min(58, vOverlap * 0.34));
          wanted.set(`${upper.id}--${lower.id}--v`, {
            a: upper, b: lower, orientation: 'vertical',
            x: overlapLeft + vOverlap / 2 - bridgeW / 2,
            y: upper.y + upper.h - 8,
            w: bridgeW,
            h: Math.max(10, vGap + 16)
          });
          upper.node.classList.add('liquid-fuse-down');
          lower.node.classList.add('liquid-fuse-up');
        }
      }
    }

    for (const [key, entry] of bridges) {
      if (!entry.node.isConnected) {
        bridges.delete(key);
        continue;
      }
      if (!wanted.has(key) && !entry.timer) {
        entry.node.classList.remove('is-visible');
        entry.timer = setTimeout(() => {
          entry.timer = null;
          if (!bridges.has(key)) return;
          entry.node.remove();
          bridges.delete(key);
        }, 340);
      }
    }

    for (const [key, geometry] of wanted) {
      let entry = bridges.get(key);
      if (!entry) {
        const node = document.createElement('span');
        node.className = `liquid-bridge ${geometry.orientation === 'vertical' ? 'is-vertical' : ''}`;
        mergeLayer.appendChild(node);
        entry = { node, timer: null };
        bridges.set(key, entry);
        requestAnimationFrame(() => node.classList.add('is-visible'));
      } else if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
        entry.node.classList.add('is-visible');
      }
      entry.node.style.left = `${geometry.x}px`;
      entry.node.style.top = `${geometry.y}px`;
      entry.node.style.width = `${geometry.w}px`;
      entry.node.style.height = `${geometry.h}px`;
    }
  }

  let lightFrame = 0;
  let lastLightEvent = null;
  function queueLight(event) {
    lastLightEvent = event;
    if (lightFrame) return;
    lightFrame = requestAnimationFrame(() => {
      lightFrame = 0;
      const e = lastLightEvent;
      if (!e) return;
      const px = Math.max(0, Math.min(1, e.clientX / window.innerWidth));
      const py = Math.max(0, Math.min(1, e.clientY / window.innerHeight));
      const angle = Math.atan2(e.clientY - window.innerHeight / 2, e.clientX - window.innerWidth / 2) * 180 / Math.PI + 90;
      document.documentElement.style.setProperty('--light-x', `${(px * 100).toFixed(1)}%`);
      document.documentElement.style.setProperty('--light-y', `${(py * 100).toFixed(1)}%`);
      document.documentElement.style.setProperty('--light-angle', `${angle.toFixed(1)}deg`);
    });
  }

  let cardFrame = 0;
  let lastCardEvent = null;
  function queueCard(event) {
    lastCardEvent = event;
    if (cardFrame) return;
    cardFrame = requestAnimationFrame(() => {
      cardFrame = 0;
      const e = lastCardEvent;
      if (!e) return;
      const card = e.target.closest && e.target.closest('.widget');
      if (!card) return;
      const rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
      card.style.setProperty('--lens-shift-x', `${((px - 0.5) * 14).toFixed(1)}px`);
      card.style.setProperty('--lens-shift-y', `${((py - 0.5) * 12).toFixed(1)}px`);
      if (interactiveCards) {
        card.classList.add('is-liquid-tracking');
        card.style.setProperty('--tilt-x', `${((0.5 - py) * 3.2).toFixed(2)}deg`);
        card.style.setProperty('--tilt-y', `${((px - 0.5) * 4.2).toFixed(2)}deg`);
        card.style.setProperty('--magnet-x', `${((px - 0.5) * 5).toFixed(2)}px`);
        card.style.setProperty('--magnet-y', `${((py - 0.5) * 3).toFixed(2)}px`);
      }
    });
  }

  function onPointerOut(event) {
    const card = event.target.closest && event.target.closest('.widget');
    if (!card) return;
    if (event.relatedTarget && card.contains(event.relatedTarget)) return;
    card.classList.remove('is-liquid-tracking');
    resetCard(card);
  }

  function onPointerDown(event) {
    if (event.button !== 0) return;
    const button = event.target.closest && event.target.closest('button:not(:disabled)');
    if (button) {
      button.classList.add('is-liquid-pressed');
      button._liquidPressed = true;
    }
    if (!interactiveCards) return;
    const card = event.target.closest && event.target.closest('.widget');
    if (!card || (event.target.closest && event.target.closest('button'))) return;
    card.classList.add('is-pressing');
    pressedCard = card;
  }

  function releasePressed() {
    document.querySelectorAll('button.is-liquid-pressed').forEach((button) => {
      button.classList.remove('is-liquid-pressed');
      button._liquidPressed = false;
    });
    document.querySelectorAll('.widget.is-liquid-tracking').forEach((card) => card.classList.remove('is-liquid-tracking'));
    if (pressedCard) {
      pressedCard.classList.remove('is-pressing');
      pressedCard = null;
    }
  }

  document.addEventListener('pointermove', queueLight, { passive: true });
  container.addEventListener('pointermove', queueCard, { passive: true });
  container.addEventListener('pointerout', onPointerOut, { passive: true });
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('pointerup', releasePressed, true);
  document.addEventListener('pointercancel', releasePressed, true);
  window.addEventListener('blur', releasePressed);

  const observer = new MutationObserver((mutations) => {
    let needsScan = false;
    let needsMerge = false;
    for (const mutation of mutations) {
      if (mutation.type === 'childList') {
        const changed = [...mutation.addedNodes, ...mutation.removedNodes].some((node) => (
          node.nodeType === 1 && !node.classList.contains('liquid-bridge')
        ));
        if (changed) {
          needsScan = true;
          needsMerge = true;
        }
      } else if (mutation.target.matches && mutation.target.matches(itemSelector)) {
        needsMerge = true;
      }
    }
    if (needsScan) scan();
    if (needsMerge) scheduleMerges();
  });
  observer.observe(container, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style']
  });

  scan();
  scheduleMerges();
  window.addEventListener('resize', scheduleMerges, { passive: true });

  return {
    scan,
    refreshMerges,
    resetAll() {
      container.querySelectorAll('.widget').forEach(resetCard);
      releasePressed();
    }
  };
}
