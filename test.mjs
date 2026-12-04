import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COMBO_MS, DURATION_MS, EXIT_MS, FALL_MS, LunchRushGame, ORDER_RANGES,
  OVERFLOW_CHARGE_MS, OVERFLOW_LOCK_MS, TRAY_HOLD_MS, sampleOrder, slotGeometry,
} from './game-state.mjs';

function start(amounts) {
  const game = new LunchRushGame({ nextOrder: () => amounts, appearanceRandom: () => 0 });
  game.start(0);
  return game;
}

function finishTray(game, now) {
  for (const [column, row] of game.order.slots.entries()) {
    for (const slot of row) if (slot === 'empty') assert.equal(game.serve(column, now), 'served');
  }
  assert.equal(game.serve(0, now), null);
  game.update(now + FALL_MS);
  const next = now + FALL_MS + TRAY_HOLD_MS + EXIT_MS;
  game.update(next);
  return next;
}

test('every combination is available for each character total, including both endpoints', () => {
  for (const [student, [min, max]] of Object.entries(ORDER_RANGES)) {
    for (let total = min; total <= max; total++) {
      const expected = [];
      for (let rice = 1; rice <= 5; rice++) {
        for (let soup = 1; soup <= 5; soup++) {
          const side = total - rice - soup;
          if (side >= 1 && side <= 5) expected.push([rice, soup, side]);
        }
      }
      const actual = expected.map((_, index) => {
        const values = [(total - min + 0.5) / (max - min + 1), (index + 0.5) / expected.length];
        return sampleOrder(student, () => values.shift());
      });
      assert.deepEqual(actual, expected);
    }
  }
  const game = new LunchRushGame({ random: () => 0.999 });
  game.start(0);
  assert.deepEqual(game.order.slots.map(row => row.length), [5, 5, 5]);
});

test('each group shows four unique students, with no repeats across group boundaries', () => {
  const game = start([1, 1, 1]);
  const seen = [];
  let now = 0;
  for (let index = 0; index < 24; index++) {
    seen.push(game.order.student);
    now = finishTray(game, now);
  }
  for (let first = 0; first < seen.length; first += 4) {
    assert.equal(new Set(seen.slice(first, first + 4)).size, 4);
    if (first > 0) assert.notEqual(seen[first - 1], seen[first]);
  }
});

test('all columns share geometry and a full five-level stack has an overflow center of 442', () => {
  assert.deepEqual(slotGeometry([1, 2, 3]), { height: 108, width: 175, bottomCenter: 759, pitch: 114 });
  assert.deepEqual(slotGeometry([1, 4, 2]), { height: 78, width: 126, bottomCenter: 774, pitch: 84 });
  const { height, width, bottomCenter, pitch } = slotGeometry([1, 5, 2]);
  assert.deepEqual([height, width], [62, 100]);
  assert.deepEqual(Array.from({ length: 6 }, (_, slot) => bottomCenter - slot * pitch), [782, 714, 646, 578, 510, 442]);
});

test('clean trays award the threshold and cap, and the combo survives the next student', () => {
  const game = start([5, 5, 1]);
  let now = 0;
  for (let streak = 1; streak <= 12; streak++) {
    const before = game.score;
    now = finishTray(game, now);
    const bonus = streak < 3 ? 0 : Math.min(streak * 10, 100);
    assert.equal(game.score - before, 160 + bonus);
    assert.equal(game.combo?.bonus ?? 0, bonus);
    assert.equal(game.streak, streak);
  }
  assert.equal(game.bestStreak, 12);
  game.update(game.combo.at + COMBO_MS);
  assert.equal(game.combo, null);
});

test('overflow resets the streak right away, charges at 630 ms once, and releases at 800 ms', () => {
  const game = start([2, 1, 1]);
  const now = finishTray(game, finishTray(game, 0));
  game.serve(0, now);
  game.serve(0, now);
  assert.equal(game.serve(0, now), 'mistake');
  assert.equal(game.streak, 0);
  assert.equal(game.bestStreak, 2);
  assert.equal(game.order.clean, false);
  assert.equal(game.serve(1, now + OVERFLOW_CHARGE_MS - 1), null);
  assert.equal(game.score, 200);
  game.update(now + OVERFLOW_CHARGE_MS);
  assert.equal(game.score, 150);
  assert.equal(game.serve(2, now + OVERFLOW_LOCK_MS - 1), null);
  assert.equal(game.score, 150);
  const next = finishTray(game, now + OVERFLOW_LOCK_MS);
  assert.equal(game.score, 220);
  assert.equal(game.streak, 0);
  finishTray(game, next);
  assert.equal(game.streak, 1);
  assert.equal(game.bestStreak, 2);
});

test('a last-second overflow settles before final score and retry clears all run state', () => {
  const game = start([1, 1, 1]);
  const beforeDeadline = DURATION_MS - 50;
  game.serve(0, beforeDeadline);
  game.serve(0, beforeDeadline);
  assert.equal(game.serve(1, DURATION_MS), null);
  assert.equal(game.phase, 'settling');
  game.update(beforeDeadline + FALL_MS);
  assert.equal(game.score, 10);
  game.update(beforeDeadline + OVERFLOW_CHARGE_MS);
  assert.equal(game.phase, 'result');
  assert.equal(game.score, 0);
  assert.equal(game.order.id, 1);
  game.start(DURATION_MS + 1_000);
  assert.deepEqual([game.secondsLeft, game.score, game.completedTrays, game.streak, game.bestStreak], [60, 0, 0, 0, 0]);
  assert.deepEqual([game.combo, game.overflow, game.falls.length, game.order.clean], [null, null, 0, true]);
});

test('normal portions queued before timeout can still finish a clean tray', () => {
  const game = start([1, 1, 1]);
  for (let column = 0; column < 3; column++) game.serve(column, DURATION_MS - 50);
  assert.equal(game.serve(0, DURATION_MS), null);
  game.update(DURATION_MS + FALL_MS);
  assert.deepEqual([game.phase, game.score, game.completedTrays, game.bestStreak], ['result', 80, 1, 1]);
});
