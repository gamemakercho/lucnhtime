import {
  EXIT_MS, HAND_MS, IMPACT_MS, OVERFLOW_CHARGE_MS, OVERFLOW_FALL_MS, VISITOR_ARRIVAL_MS, VISITOR_BONUS,
} from './game-state.mjs';

const assets = new URL('./assets/', import.meta.url);
const RESULT_COOK = 'ending/cook_tired.png';
const RESULT_VICTORY = 'cook_victory.png';
const toolsByColumn = ['paddle', 'ladle', 'tongs'];
const hudFont = '700 34px Arial, sans-serif';
const numberFormat = new Intl.NumberFormat('ko-KR');
const happyImages = {
  athlete: 'athlete_happy.png', ribbon: 'ribbon_happy.png', glasses: 'glasses_happy.png',
  green: 'green_happy.png', nureongi: 'dog_happy.png',
};
const arrivalOutline = [
  [126, 109], [156, 102], [148, 83], [183, 95], [198, 78], [219, 96],
  [282, 89], [316, 96], [387, 89], [423, 96], [497, 92], [521, 79], [534, 95],
  [573, 83], [565, 104], [598, 112], [577, 127], [589, 146], [549, 142],
  [524, 153], [472, 146], [399, 153], [368, 169], [366, 149], [309, 153],
  [255, 146], [213, 154], [183, 144], [142, 149], [151, 132],
];

function assetUrl(path) {
  return new URL(path, assets).href;
}

function shrinkCharacter([x, y, width, height]) {
  return [x + width * 0.1, y + height * 0.2, width * 0.8, height * 0.8];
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

  const [layout, atlas, resultLayout, reactions] = await Promise.all([
    loadJson('layout.json'),
    loadJson('atlas.json'),
    loadJson('ending/result_layout.json'),
    loadJson('reactions/frames.json'),
  ]);
  const frames = { ...atlas.frames };
  for (const [name, bounds] of Object.entries(reactions.frames)) {
    frames[name] = { ...bounds, sheet: `reactions/${reactions.sheet}` };
  }
  const sheetPaths = [...new Set(Object.values(frames).map(frame => frame.sheet))];
  const [background, overflowCross, visitor, loadedSheets, happySprites] = await Promise.all([
    loadImage(layout.background),
    loadImage('reactions/overflow_x.png'),
    loadImage('visitors/kkaman_nureongi.png'),
    Promise.all(sheetPaths.map(async path => [path, await loadImage(path)])),
    Promise.all(Object.entries(happyImages).map(async ([name, path]) => [name, await loadImage(path)])),
    loadImage(RESULT_COOK),
    loadImage(RESULT_VICTORY),
  ]);
  const sheets = new Map(loadedSheets);
  const happy = new Map(happySprites);
  const [width, height] = layout.canvas;
  const { columnCentersX, spawnCenterY } = layout;
  const studentRect = shrinkCharacter(layout.studentRect);
  const visitorRect = shrinkCharacter([48, 172, 624, 724]);
  const queueRects = layout.queueRects.map(shrinkCharacter);
  const hudBottom = Math.max(...layout.hudRects.map(rect => rect[1] + rect[3]));

  function frame(name, left, top, destWidth, destHeight) {
    const { sheet, x, y, w, h } = frames[name];
    context.drawImage(sheets.get(sheet), x, y, w, h, left, top, destWidth, destHeight);
  }

  function anchoredFrame(name, x, y, destWidth, destHeight) {
    const [pivotX, pivotY] = frames[name].pivot;
    frame(name, x - destWidth * pivotX, y - destHeight * pivotY, destWidth, destHeight);
  }

  function centerY(geometry, slot) {
    return geometry.bottomCenter - slot * geometry.pitch;
  }

  function slotFrame(name, geometry, column, slot) {
    anchoredFrame(name, columnCentersX[column], centerY(geometry, slot), geometry.width, geometry.height);
  }

  function drawOverflow(overflow, age, geometry, reducedMotion) {
    const { column, slot, loss } = overflow;
    const x = columnCentersX[column];
    const y = centerY(geometry, slot);
    if (age < OVERFLOW_CHARGE_MS) {
      const progress = Math.min(age / OVERFLOW_FALL_MS, 1);
      const fallY = spawnCenterY + (y - spawnCenterY) * progress ** 2;
      const pulsing = progress === 1 && !reducedMotion;
      const pulsePhase = (age - OVERFLOW_FALL_MS) / (OVERFLOW_CHARGE_MS - OVERFLOW_FALL_MS);
      context.save();
      if (pulsing) context.globalAlpha *= 0.72 + 0.28 * Math.cos(4 * Math.PI * pulsePhase);
      anchoredFrame(`${layout.columns[column]}_fall`, x, fallY, geometry.width, geometry.height);
      context.restore();
      if (progress === 1) context.drawImage(overflowCross, x - 29, Math.max(hudBottom + 4, y - 29), 58, 58);
    } else if (loss !== null) {
      const label = loss === 0 ? '0점' : `−${loss}`;
      context.font = '800 34px "Malgun Gothic", system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.strokeStyle = '#23322f';
      context.lineWidth = 6;
      context.lineJoin = 'round';
      const labelY = Math.max(hudBottom + 37, y - 8);
      context.strokeText(label, x, labelY);
      context.fillStyle = '#ff8b82';
      context.fillText(label, x, labelY);
    }
  }

  function drawCombo({ streak, combo }) {
    context.fillStyle = '#183b34';
    context.fillRect(219, 836, 282, 62);
    for (let mark = 0; mark < 3; mark++) {
      context.fillStyle = mark < streak ? '#ffc94b' : '#66847a';
      context.fillRect(236 + mark * 16, 860, 11, 13);
    }
    const label = combo ? `연속 ${combo.streak}판! +${combo.bonus}` : streak >= 3 ? `연속 ${streak}판` : `콤보 ${streak}/3`;
    context.fillStyle = '#fff3b4';
    context.font = '800 25px "Malgun Gothic", "Apple SD Gothic Neo", system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(label, 382, 867, 196);
  }

  function drawVisitorMessage(game) {
    const showBonus = game.visitorBonusAt !== null;
    if (!showBonus && (!game.order.visitor || game.overflow || game.time - game.order.enteredAt >= VISITOR_ARRIVAL_MS)) return;

    context.fillStyle = '#fff1b9';
    if (showBonus) {
      context.fillRect(193, 91, 334, 68);
    } else {
      context.beginPath();
      context.moveTo(...arrivalOutline[0]);
      for (const point of arrivalOutline.slice(1)) context.lineTo(...point);
      context.closePath();
      context.fill();
      context.lineJoin = 'round';
      context.lineWidth = 7;
      context.strokeStyle = '#34252a';
      context.stroke();
    }
    context.fillStyle = '#34252a';
    context.font = `800 ${showBonus ? 38 : 32}px "Malgun Gothic", "Apple SD Gothic Neo", system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(showBonus ? `보너스 ${VISITOR_BONUS}점!` : '까만 누렁이가 나타났다!', 360, showBonus ? 127 : 119, 400);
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
    const { order, time, overflow } = game;
    if (!order) return;
    const { geometry } = order;
    const overflowAge = overflow ? time - overflow.startedAt : -1;

    if (order.completedAt !== null) {
      const sprite = happy.get(order.student);
      const [left, top, areaWidth, areaHeight] = order.visitor ? visitorRect : studentRect;
      const scale = Math.min(areaWidth / sprite.naturalWidth, areaHeight / sprite.naturalHeight);
      const spriteWidth = sprite.naturalWidth * scale;
      const spriteHeight = sprite.naturalHeight * scale;
      const progress = reducedMotion ? 0 : Math.min(Math.max((time - order.exitAt) / EXIT_MS, 0), 1);
      const x = left + (areaWidth - spriteWidth) / 2 + width * progress ** 2;
      context.drawImage(sprite, x, top + areaHeight - spriteHeight, spriteWidth, spriteHeight);
      return;
    }

    context.save();
    const disappointed = overflowAge >= OVERFLOW_FALL_MS && overflowAge < OVERFLOW_CHARGE_MS;
    if (order.visitor) context.drawImage(visitor, ...visitorRect);
    else frame(disappointed ? `${order.student}_disappointed` : order.student, ...studentRect);

    for (const [column, food] of layout.columns.entries()) {
      order.slots[column].forEach((state, slot) => {
        if (state !== 'landed') slotFrame(`${food}_target`, geometry, column, slot);
      });
    }
    for (const [column, food] of layout.columns.entries()) {
      order.slots[column].forEach((state, slot) => {
        if (state === 'landed') slotFrame(`${food}_land`, geometry, column, slot);
      });
    }

    for (const fall of game.falls) {
      if (fall.orderId !== order.id) continue;
      const progress = Math.max(0, Math.min((time - fall.startedAt) / (fall.landsAt - fall.startedAt), 1));
      const x = columnCentersX[fall.column];
      const y = spawnCenterY + (centerY(geometry, fall.slot) - spawnCenterY) * progress ** 2;
      if (!reducedMotion) {
        const trail = atlas.animations.fallTrail[Math.min(2, Math.floor(progress * 3))];
        anchoredFrame(trail, x, y - geometry.height * 0.77, geometry.width, geometry.height);
      }
      anchoredFrame(`${layout.columns[fall.column]}_fall`, x, y, geometry.width, geometry.height);
    }

    for (const impact of game.impacts) {
      const age = time - impact.at;
      const duration = reducedMotion ? IMPACT_MS / 3 : IMPACT_MS;
      if (age >= 0 && age < duration) {
        const effect = atlas.animations.impact[Math.floor(age * 3 / IMPACT_MS)];
        slotFrame(effect, geometry, impact.column, impact.slot);
      }
    }
    if (overflow) drawOverflow(overflow, overflowAge, geometry, reducedMotion);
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
    game.queue.forEach((student, index) => frame(`line_${student}`, ...queueRects[index]));
    drawOrder(game, reducedMotion);
    layout.columns.forEach((food, index) => frame(`pan_${food}`, ...layout.panRects[index]));
    drawHand(game.hand, game.time);
    layout.columns.forEach((food, index) => {
      const state = pressed[index] ? 'down' : 'idle';
      frame(`${food}_${state}`, ...layout.buttonRects[index]);
      if (game.overflow) {
        context.fillStyle = '#34413f66';
        context.fillRect(...layout.buttonRects[index]);
      }
    });
    drawHud(game.secondsLeft, game.score);
    drawVisitorMessage(game);
    drawCombo(game);
  }

  return { layout, resultLayout, cookUrl: assetUrl(RESULT_COOK), victoryUrl: assetUrl(RESULT_VICTORY), draw };
}
