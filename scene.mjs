import { EXIT_MS, HAND_MS, IMPACT_MS } from './game-state.mjs';

const assets = new URL('./assets/', import.meta.url);
const RESULT_COOK = 'ending/cook_tired.png';
const toolsByColumn = ['paddle', 'ladle', 'tongs'];
const hudFont = '700 34px Arial, sans-serif';
const numberFormat = new Intl.NumberFormat('ko-KR');

function assetUrl(path) {
  return new URL(path, assets).href;
}

async function loadJson(path) {
  const response = await fetch(assetUrl(path));
  if (!response.ok) throw new Error(`Unable to load ${path} (${response.status})`);
  return response.json();
}

async function loadImage(path) {
  const sprite = new Image();
  sprite.src = assetUrl(path);
  await sprite.decode();
  return sprite;
}

export async function loadScene(canvas) {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Canvas 2D is unavailable');

  const [layout, atlas, resultLayout] = await Promise.all([
    loadJson('layout.json'),
    loadJson('atlas.json'),
    loadJson('ending/result_layout.json'),
  ]);
  const sheetPaths = [...new Set(Object.values(atlas.frames).map(frame => frame.sheet))];
  const [background, , loadedSheets] = await Promise.all([
    loadImage(layout.background),
    loadImage(RESULT_COOK),
    Promise.all(sheetPaths.map(async path => [path, await loadImage(path)])),
  ]);
  const sheets = new Map(loadedSheets);
  const [width, height] = layout.canvas;
  const { slotWidth, slotHeight, columnCentersX, slotCenterYBottomFirst } = layout;

  function frame(name, left, top, destWidth, destHeight) {
    const { sheet, x, y, w, h } = atlas.frames[name];
    context.drawImage(sheets.get(sheet), x, y, w, h, left, top, destWidth, destHeight);
  }

  function anchoredFrame(name, x, y, destWidth, destHeight) {
    const [pivotX, pivotY] = atlas.frames[name].pivot;
    frame(name, x - destWidth * pivotX, y - destHeight * pivotY, destWidth, destHeight);
  }

  function slotFrame(name, column, slot) {
    anchoredFrame(name, columnCentersX[column], slotCenterYBottomFirst[slot], slotWidth, slotHeight);
  }

  function drawHud(secondsLeft, score) {
    frame('timer_hud', ...layout.hudRects[0]);
    frame('score_hud', ...layout.hudRects[1]);
    context.fillStyle = '#fff';
    context.font = hudFont;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const minutes = Math.floor(secondsLeft / 60);
    const seconds = String(secondsLeft % 60).padStart(2, '0');
    const labels = [`${minutes}:${seconds}`, numberFormat.format(score)];
    layout.hudRects.forEach(([x, y, w, h], index) => {
      context.fillText(labels[index], x + w * 0.625, y + h * 0.5, w - 72);
    });
  }

  function drawOrder(game, reducedMotion) {
    const { order, time } = game;
    if (!order) return;

    context.save();
    if (order.exitAt != null && time >= order.exitAt) {
      const progress = Math.min((time - order.exitAt) / EXIT_MS, 1);
      if (reducedMotion) context.globalAlpha = 1 - progress;
      else context.translate(width * progress * (2 - progress), 0);
    }
    frame(order.student, ...layout.studentRect);

    for (const [column, food] of layout.columns.entries()) {
      order.slots[column].forEach((state, slot) => {
        if (state !== 'landed') slotFrame(`${food}_target`, column, slot);
      });
    }
    for (const [column, food] of layout.columns.entries()) {
      order.slots[column].forEach((state, slot) => {
        if (state === 'landed') slotFrame(`${food}_land`, column, slot);
      });
    }

    for (const fall of game.falls) {
      if (fall.orderId !== order.id) continue;
      const progress = Math.max(0, Math.min((time - fall.startedAt) / (fall.landsAt - fall.startedAt), 1));
      const x = columnCentersX[fall.column];
      const y = layout.spawnCenterY + (slotCenterYBottomFirst[fall.slot] - layout.spawnCenterY) * progress ** 2;
      if (!reducedMotion) {
        const trail = atlas.animations.fallTrail[Math.min(2, Math.floor(progress * 3))];
        anchoredFrame(trail, x, y - 83, slotWidth, slotHeight);
      }
      anchoredFrame(`${layout.columns[fall.column]}_fall`, x, y, slotWidth, slotHeight);
    }

    for (const impact of game.impacts) {
      const age = time - impact.at;
      const duration = reducedMotion ? IMPACT_MS / 3 : IMPACT_MS;
      if (age >= 0 && age < duration) {
        const effect = atlas.animations.impact[Math.floor(age * 3 / IMPACT_MS)];
        slotFrame(effect, impact.column, impact.slot);
      }
    }
    context.restore();
  }

  function drawHand(hand, time) {
    if (!hand) return;
    const age = time - hand.at;
    if (age < 0 || age >= HAND_MS) return;
    const animation = atlas.animations[toolsByColumn[hand.column]];
    const step = Math.floor(age * animation.length / HAND_MS);
    const [x, panTop, panWidth] = layout.panRects[hand.column];
    anchoredFrame(animation[step], x + panWidth * 0.54, panTop + 65, 176, 176);
  }

  function draw(game, { pressed = [], reducedMotion = false } = {}) {
    const box = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.max(1, Math.round((box.width || width) * dpr));
    const pixelHeight = Math.max(1, Math.round((box.height || height) * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

    context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    context.imageSmoothingEnabled = true;
    context.drawImage(background, 0, 0, width, height);
    game.queue.forEach((student, index) => frame(`line_${student}`, ...layout.queueRects[index]));
    drawOrder(game, reducedMotion);
    layout.columns.forEach((food, index) => frame(`pan_${food}`, ...layout.panRects[index]));
    drawHand(game.hand, game.time);
    layout.columns.forEach((food, index) => {
      const state = pressed[index] ? 'down' : 'idle';
      frame(`${food}_${state}`, ...layout.buttonRects[index]);
    });
    drawHud(game.secondsLeft, game.score);
  }

  return { layout, resultLayout, cookUrl: assetUrl(RESULT_COOK), draw };
}
