import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COMBO_MS, DURATION_MS, EXIT_MS, FALL_MS, LunchRushGame, ORDER_RANGES,
  OVERFLOW_CHARGE_MS, OVERFLOW_LOCK_MS, TRAY_HOLD_MS, VISITOR_BONUS_MS, VISITOR_HOLD_MS,
  sampleOrder, slotGeometry, visibleSlotCount,
} from './game-state.mjs';

function start(amounts, visitorRandom = () => 0.5) {
  const game = new LunchRushGame({ nextOrder: () => amounts, appearanceRandom: () => 0, visitorRandom });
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

test('the visitor rolls on new orders, once per round, and preserves the queue', () => {
  let rolls = 0;
  const game = start([1, 1, 1], () => { rolls++; return 0; });
  const initialQueue = [...game.queue];
  assert.equal(rolls, 0);
  assert.equal(game.order.student, 'athlete');
  const arrival = finishTray(game, 0);
  assert.equal(rolls, 1);
  assert.equal(game.order.visitor, true);
  assert.equal(game.visitorSeen, true);
  assert.deepEqual(game.queue, initialQueue);
  let now = arrival + 10;
  for (let column = 0; column < 3; column++) {
    for (let portion = 0; portion < 5; portion++) game.serve(column, now);
  }
  now += FALL_MS + VISITOR_HOLD_MS;
  game.update(now);
  assert.equal(game.order.student, initialQueue.at(-1));
  finishTray(game, now);
  assert.equal(rolls, 1);
  game.start(3_000);
  assert.equal(game.visitorSeen, false);
  assert.equal(game.visitorBonusAt, null);
  assert.equal(rolls, 1);
  finishTray(game, 3_000);
  assert.equal(rolls, 2);
  assert.equal(game.order.visitor, true);
});

test('the visitor chance excludes exactly 2% and failed rolls remain eligible', () => {
  const rolls = [0.02, 0.019999];
  const game = start([1, 1, 1], () => rolls.shift());
  const now = finishTray(game, 0);
  assert.equal(game.order.visitor, undefined);
  finishTray(game, now);
  assert.equal(game.order.visitor, true);
  assert.equal(rolls.length, 0);
});

test('22 rice taps maintain separate visible and offscreen totals without penalties', () => {
  const game = start([1, 1, 1], () => 0);
  const now = finishTray(game, 0);
  const { geometry, slots } = game.order;
  assert.deepEqual(geometry, {height: 46, width: 75, pitch: 52, bottomCenter: 790});
  assert.deepEqual(Array.from({ length: 6 }, (_, slot) => geometry.bottomCenter - slot * geometry.pitch), [790, 738, 686, 634, 582, 530]);
  for (let portion = 0; portion < 22; portion++) assert.equal(game.serve(0, now), 'served');
  assert.equal(game.serve(1, now), 'served');
  assert.equal(game.serve(2, now), 'served');
  assert.deepEqual(game.order.extrasTaken, [17, 0, 0]);
  assert.deepEqual(game.falls.filter(fall => fall.column === 0).map(fall => fall.slot), Array.from({ length: visibleSlotCount(geometry) }, (_, slot) => slot));
  game.update(now + FALL_MS);
  assert.equal(game.score, 150);
  assert.equal(game.streak, 1);
  assert.equal(game.overflow, null);
  assert.equal(game.order.clean, true);
  assert.deepEqual(game.order.visibleExtrasLanded, [11, 0, 0]);
  assert.equal(slots[0].filter(slot => slot === 'landed').length, 5);
  assert.equal(game.secondsLeft, 60);
});

test('the third clean visitor tray earns 330 once and settles offscreen food after cutoff', () => {
  const rolls = [0.5, 0];
  const game = start([4, 4, 3], () => rolls.shift());
  const now = finishTray(game, finishTray(game, 0));
  const { order } = game;
  const nextStudent = game.queue.at(-1);
  const before = game.score;
  for (let index = 0; index < 22; index++) game.serve(0, now);
  for (const column of [1, 2]) {
    for (let index = 0; index < 5; index++) game.serve(column, now);
  }
  const landedAt = now + FALL_MS;
  game.update(landedAt);
  assert.deepEqual([game.score - before, game.completedTrays, game.streak, game.bestStreak], [330, 3, 3, 3]);
  assert.equal(game.visitorBonusAt, landedAt);
  assert.deepEqual(game.combo, { at: landedAt, streak: 3, bonus: 30 });
  const cutoff = landedAt + VISITOR_HOLD_MS;
  assert.equal(game.serve(0, cutoff - 1), 'served');
  assert.equal(game.serve(0, cutoff), null);
  assert.equal(game.order, order);
  assert.equal(order.extrasTaken[0], 18);
  assert.equal(game.falls.length, 0);
  game.update(cutoff - 1 + FALL_MS);
  assert.equal(game.order.student, nextStudent);
  assert.equal(game.score - before, 330);
  assert.equal(game.visitorBonusAt, landedAt);
  game.update(landedAt + VISITOR_BONUS_MS);
  assert.equal(game.visitorBonusAt, null);
});

test('time-up settles a final visitor tray without rolling or opening another order', () => {
  const game = start([1, 1, 1], () => 0);
  finishTray(game, 0);
  const id = game.order.id;
  for (let column = 0; column < 3; column++) {
    for (let portion = 0; portion < 5; portion++) game.serve(column, DURATION_MS - 50);
  }
  assert.equal(game.serve(0, DURATION_MS - 50), 'served');
  assert.equal(game.serve(0, DURATION_MS), null);
  game.update(DURATION_MS + FALL_MS);
  assert.deepEqual([game.phase, game.score, game.completedTrays, game.streak, game.order.id], ['result', 380, 2, 2, id]);
});
