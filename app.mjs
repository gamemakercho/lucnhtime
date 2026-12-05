import { LunchRushGame } from './game-state.mjs';
import { loadScene } from './scene.mjs';
import { LunchAudio } from './audio.js';

const byId = (id) => document.getElementById(id);
const stage = byId('stage');
const canvas = byId('scene');
const controls = byId('food-controls');
const foodButtons = [...controls.querySelectorAll('button')];
const soundButtons = [byId('menu-sound'), byId('game-sound')];
const retryDialog = byId('retry-dialog');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const scoreFormat = new Intl.NumberFormat('ko-KR');
const arrows = ['ArrowLeft', 'ArrowDown', 'ArrowRight'];
const servingSounds = ['rice', 'soup', 'side'];
const pointers = new Map();
const flashes = [null, null, null];
const pressDuration = 75;
const recordKey = 'lunchrush-personal-best-v1';
const victoryThreshold = 5_000;
const sound = new LunchAudio(new URL('./assets/lunch_rush_loop.wav', import.meta.url));

export const game = new LunchRushGame({ onEffect: name => sound.effect(name) });
let scene;
let animationFrame = null;
let displayedOrder;
let personalBest = readPersonalBest();

function readPersonalBest() {
  try {
    const value = Number(localStorage.getItem(recordKey));
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function showPersonalBest() {
  const label = `${scoreFormat.format(personalBest)}점`;
  byId('menu-record').textContent = label;
  byId('result-record').textContent = label;
}

function recordCompletedGame() {
  personalBest = Math.max(personalBest, readPersonalBest());
  const newRecord = game.score > personalBest;
  if (newRecord) {
    personalBest = game.score;
    try {
      localStorage.setItem(recordKey, String(personalBest));
    } catch {
      // Keep the record in this page when browser storage is unavailable.
    }
  }
  showPersonalBest();
  byId('new-record').hidden = !newRecord;
}

function place(element, [x, y, width, height]) {
  const [logicalWidth, logicalHeight] = scene.layout.canvas;
  element.style.left = `${x / logicalWidth * 100}%`;
  element.style.top = `${y / logicalHeight * 100}%`;
  if (width !== undefined) element.style.width = `${width / logicalWidth * 100}%`;
  if (height !== undefined) element.style.height = `${height / logicalHeight * 100}%`;
}

function positionInterface() {
  const { layout, resultLayout } = scene;
  const colors = resultLayout.colors;
  stage.style.setProperty('--paper', colors.paper);
  stage.style.setProperty('--ink', colors.ink);
  stage.style.setProperty('--action', colors.button);
  stage.style.setProperty('--rule', colors.rule);
  foodButtons.forEach((button, index) => place(button, layout.buttonRects[index]));
  place(byId('result-title'), resultLayout.titleAnchor);
  place(byId('score-label'), resultLayout.scoreLabelAnchor);
  place(byId('new-record'), resultLayout.recordBadgeAnchor);
  place(byId('score-row'), resultLayout.scoreAnchor);
  place(byId('victory-label'), resultLayout.victoryLabelAnchor);
  place(byId('best-label'), resultLayout.bestLabelAnchor);
  place(byId('best-row'), resultLayout.bestValueAnchor);
  place(byId('tray-label'), resultLayout.trayLabelAnchor);
  place(byId('tray-row'), resultLayout.trayCountAnchor);
  place(byId('streak-label'), resultLayout.streakLabelAnchor);
  place(byId('streak-row'), resultLayout.streakCountAnchor);
  place(byId('retry-button'), resultLayout.retryRect);
  byId('result-title').textContent = resultLayout.title;
  byId('score-unit').textContent = resultLayout.scoreUnit;
  byId('retry-button').textContent = resultLayout.retryLabel;
}

function showResultArtwork(victory) {
  byId('result-screen').classList.toggle('special-result', victory);
  byId('victory-label').hidden = !victory;
  const image = byId('result-cook');
  image.alt = victory ? '국자를 번쩍 들고 가득 찬 식판을 내미는 조리사' : '의자에 앉아 수건으로 땀을 닦으며 국자를 든 조리사';
  image.src = victory ? scene.victoryUrl : scene.cookUrl;
  place(image, victory ? scene.resultLayout.victoryCookRect : scene.resultLayout.cookRect);
}

function fitScore() {
  const row = byId('score-row');
  const value = byId('result-score');
  value.style.removeProperty('--score-size');
  const unit = byId('score-unit');
  const gap = parseFloat(getComputedStyle(row).columnGap);
  const available = row.clientWidth - unit.getBoundingClientRect().width - gap;
  const width = value.getBoundingClientRect().width;
  if (available > 0 && width > available) {
    const baseSize = parseFloat(getComputedStyle(value).fontSize);
    value.style.setProperty('--score-size', `${Math.floor(baseSize * available / width * 10) / 10}px`);
  }
}

function cancelPresses() {
  pointers.clear();
  flashes.fill(null);
}

function syncInterface() {
  if (displayedOrder !== game.order?.id) {
    displayedOrder = game.order?.id;
    cancelPresses();
  }
  if (stage.dataset.phase === game.phase) return;
  stage.dataset.phase = game.phase;
  cancelPresses();

  byId('loading-screen').hidden = true;
  byId('ready-screen').hidden = game.phase !== 'ready';
  byId('guide-screen').hidden = true;
  byId('pause-screen').hidden = game.phase !== 'paused';
  byId('result-screen').hidden = game.phase !== 'result';
  byId('game-sound').hidden = game.phase !== 'playing';
  controls.hidden = game.phase !== 'playing';
  canvas.hidden = game.phase === 'result';

  if (game.phase === 'result') {
    const victory = game.score >= victoryThreshold;
    sound.stop();
    if (!document.hidden) sound.effect(victory ? 'victory' : 'finish');
    showResultArtwork(victory);
    recordCompletedGame();
    byId('result-score').textContent = scoreFormat.format(game.score);
    byId('result-trays').textContent = scoreFormat.format(game.completedTrays);
    byId('result-streak').textContent = scoreFormat.format(game.bestStreak);
    fitScore();
    byId('result-title').focus({ preventScroll: true });
  } else if (game.phase === 'paused' && !document.hidden) {
    byId('continue-button').focus({ preventScroll: true });
  }
}

function draw() {
  syncInterface();
  if (game.phase !== 'result') {
    const now = performance.now();
    const pressed = flashes.map((flash) => Boolean(flash && flash.until > now));
    scene.draw(game, { pressed, reducedMotion: reduceMotion.matches });
  }
}

function scheduleFrame() {
  if (animationFrame === null && (game.phase === 'playing' || game.phase === 'settling')) {
    animationFrame = requestAnimationFrame(() => {
      animationFrame = null;
      game.update(performance.now());
      draw();
      scheduleFrame();
    });
  }
}

function serve(column, source) {
  if (!scene || document.hidden || game.phase !== 'playing') return;
  const now = performance.now();
  const outcome = game.serve(column, now);
  syncInterface();
  if (outcome === 'served' || outcome === 'mistake') {
    flashes[column] = { source, until: now + pressDuration };
    sound.effect(outcome === 'mistake' ? 'overflow' : servingSounds[column]);
  }
  draw();
  scheduleFrame();
}

function begin() {
  if (!scene || document.hidden || (game.phase !== 'ready' && game.phase !== 'result')) return;
  cancelPresses();
  game.start(performance.now());
  sound.start(true);
  draw();
  stage.focus({ preventScroll: true });
  scheduleFrame();
}

function showGuide(open) {
  if (game.phase !== 'ready' || !scene) return;
  byId('ready-screen').hidden = open;
  byId('guide-screen').hidden = !open;
  byId(open ? 'guide-title' : 'guide-button').focus({ preventScroll: true });
}

function pauseIfRunning() {
  if (!scene) return;
  game.pause(performance.now());
  sound.stop(game.phase === 'paused');
  if (animationFrame !== null) {
    cancelAnimationFrame(animationFrame);
    animationFrame = null;
  }
  draw();
}

function finishPointer(event) {
  const column = pointers.get(event.pointerId);
  pointers.delete(event.pointerId);
  if (event.type !== 'pointerup' && flashes[column]?.source === event.pointerId) {
    flashes[column] = null;
    draw();
  }
}

foodButtons.forEach((button, column) => {
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || pointers.has(event.pointerId) || game.phase !== 'playing') return;
    event.preventDefault();
    pointers.set(event.pointerId, column);
    button.setPointerCapture(event.pointerId);
    serve(column, event.pointerId);
  });
  button.addEventListener('lostpointercapture', finishPointer);
  button.addEventListener('click', (event) => {
    if (event.detail === 0 && !event.pointerType) serve(column, 'activation');
  });
});

window.addEventListener('pointerup', finishPointer);
window.addEventListener('pointercancel', finishPointer);
window.addEventListener('keydown', (event) => {
  let column = arrows.indexOf(event.key);
  if (column < 0 && (event.key === 'Enter' || event.key === ' ')) {
    column = foodButtons.indexOf(event.target);
  }
  if (column < 0) return;
  event.preventDefault();
  if (!event.repeat) serve(column, event.code);
});
window.addEventListener('blur', () => {
  if (!scene) return;
  cancelPresses();
  draw();
});
window.addEventListener('pagehide', pauseIfRunning);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pauseIfRunning();
  } else if (scene && game.phase === 'paused') {
    byId('continue-button').focus({ preventScroll: true });
    draw();
  }
});

function redrawLayout() {
  if (!scene) return;
  if (game.phase === 'result') fitScore();
  else draw();
}

new ResizeObserver(redrawLayout).observe(stage);
reduceMotion.addEventListener('change', redrawLayout);
function showSoundSetting() {
  for (const button of soundButtons) {
    button.textContent = sound.muted ? '소리 끔' : '소리 켬';
    button.setAttribute('aria-pressed', String(!sound.muted));
  }
}

soundButtons.forEach(button => button.addEventListener('click', () => {
  sound.setMuted(!sound.muted);
  showSoundSetting();
  if (!sound.muted && game.phase === 'playing' && !document.hidden) sound.start();
}));
showSoundSetting();

byId('start-button').addEventListener('click', begin);
byId('guide-start').addEventListener('click', begin);
byId('guide-button').addEventListener('click', () => showGuide(true));
byId('guide-back').addEventListener('click', () => showGuide(false));
byId('retry-button').addEventListener('click', () => {
  if (game.phase === 'result' && !retryDialog.open) retryDialog.showModal();
});
byId('retry-no').addEventListener('click', () => retryDialog.close());
byId('retry-yes').addEventListener('click', () => {
  if (game.phase !== 'result' || !retryDialog.open) return;
  retryDialog.close();
  begin();
});
byId('continue-button').addEventListener('click', () => {
  if (!scene || document.hidden || game.phase !== 'paused') return;
  game.resume(performance.now());
  sound.start();
  draw();
  stage.focus({ preventScroll: true });
  scheduleFrame();
});

async function prepare() {
  stage.dataset.phase = 'loading';
  byId('load-status').textContent = '급식실을 준비하는 중…';
  byId('load-retry').hidden = true;
  try {
    const [loadedScene] = await Promise.all([loadScene(canvas), byId('start-art').decode(), byId('guide-shot').decode()]);
    scene = loadedScene;
    positionInterface();
    showPersonalBest();
    draw();
  } catch (error) {
    scene = undefined;
    console.error(error);
    byId('loading-screen').hidden = false;
    stage.dataset.phase = 'error';
    byId('load-status').textContent = '급식실을 불러오지 못했어요.';
    byId('load-retry').hidden = false;
  }
}

byId('load-retry').addEventListener('click', prepare);
prepare();
