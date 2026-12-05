import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COMBO_MS, DURATION_MS, EXIT_MS, FALL_MS, LunchRushGame, ORDER_RANGES,
  OVERFLOW_CHARGE_MS, OVERFLOW_LOCK_MS, TRAY_HOLD_MS, VISITOR_BONUS_MS,
  SLOT_GEOMETRY, chooseStudent, sampleOrder, visitorChance,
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

function finishTrays(game, count, now = 0) {
  for (let tray = 0; tray < count; tray++) now = finishTray(game, now);
  return now;
}

test('every permitted total and split is available at each difficulty boundary', () => {
  for (const [student, [min, max]] of Object.entries(ORDER_RANGES)) {
    for (const [turn, cap] of [[1, min], [5, min], [6, min + 2], [10, min + 2], [11, max]]) {
      for (let total = min; total <= cap; total++) {
        const expected = [];
        for (let rice = 1; rice <= 5; rice++) {
          for (let soup = 1; soup <= 5; soup++) {
            const side = total - rice - soup;
            if (side >= 1 && side <= 5) expected.push([rice, soup, side]);
          }
        }
        const actual = expected.map((_, index) => {
          const values = [(total - min + 0.5) / (cap - min + 1), (index + 0.5) / expected.length];
          return sampleOrder(student, turn, () => values.shift());
        });
        assert.deepEqual(actual, expected);
      }
    }
  }
});

test('the athlete unlocks after six normal trays and the sampling weights are exact', () => {
  for (let completed = 0; completed < 6; completed++) {
    const counts = { athlete: 0, ribbon: 0, glasses: 0, green: 0 };
    for (let roll = 0; roll < 300; roll++) counts[chooseStudent(completed, () => (roll + 0.5) / 300)]++;
    assert.deepEqual(counts, { athlete: 0, ribbon: 100, glasses: 100, green: 100 });
  }
  const counts = { athlete: 0, ribbon: 0, glasses: 0, green: 0 };
  for (let roll = 0; roll < 1000; roll++) counts[chooseStudent(6, () => roll / 1000)]++;
  assert.deepEqual(counts, { athlete: 160, ribbon: 280, glasses: 280, green: 280 });
});

test('live difficulty follows normal completions even with a visitor among the early students', () => {
  const game = new LunchRushGame({ appearanceRandom: () => 0, random: () => 0.999, visitorRandom: () => 0 });
  game.start(0);
  let now = 0;
  const totals = [3, 3, 3, 3, 3, 5, 13, 13, 13, 13, 15];
  for (const [index, total] of totals.entries()) {
    if (game.order.visitor) {
      const normalCount = game.completedStudents;
      now = finishTray(game, now);
      assert.equal(game.completedStudents, normalCount);
    }
    assert.equal(game.order.student, index < 6 ? 'ribbon' : 'athlete');
    assert.equal(game.completedStudents, index);
    assert.equal(game.order.slots.reduce((sum, row) => sum + row.length, 0), total);
    now = finishTray(game, now);
  }
  game.start(now);
  assert.deepEqual([game.completedStudents, game.completedTrays, game.visitorSeen], [0, 0, false]);
});

test('all students share fixed geometry through the sixth and seventh levels', () => {
  const short = start([1, 2, 3]);
  const tall = start([5, 5, 5]);
  assert.equal(short.order.geometry, SLOT_GEOMETRY);
  assert.equal(tall.order.geometry, SLOT_GEOMETRY);
  const { height, width, bottomCenter, pitch } = SLOT_GEOMETRY;
  assert.deepEqual([height, width], [108, 175]);
  assert.deepEqual(Array.from({ length: 7 }, (_, slot) => bottomCenter - slot * pitch), [759, 645, 531, 417, 303, 189, 75]);
});

test('clean trays award the threshold and cap, and the combo survives the next student', () => {
  const game = start([5, 5, 1]);
  let now = 0;
  for (let streak = 1; streak <= 12; streak++) {
    const before = game.score;
    const basePoints = game.order.student === 'athlete' ? 176 : 160;
    now = finishTray(game, now);
    const bonus = streak < 3 ? 0 : Math.min(streak * 10, 100);
    assert.equal(game.score - before, basePoints + bonus);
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
  assert.equal(game.completedStudents, 3);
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
  const fifth = finishTrays(game, 4);
  const initialQueue = [...game.queue];
  assert.equal(rolls, 0);
  assert.equal(game.order.id, 5);
  assert.equal(game.order.visitor, undefined);
  const arrival = finishTray(game, fifth);
  assert.equal(game.order.id, 6);
  assert.equal(rolls, 1);
  assert.equal(game.order.visitor, true);
  assert.equal(game.visitorSeen, true);
  assert.deepEqual(game.queue, initialQueue);
  const now = finishTray(game, arrival + 10);
  assert.equal(game.order.student, initialQueue.at(-1));
  finishTray(game, now);
  assert.equal(rolls, 1);
  game.start(10_000);
  assert.equal(game.visitorSeen, false);
  assert.equal(game.visitorBonusAt, null);
  assert.equal(rolls, 1);
  finishTrays(game, 5, 10_000);
  assert.equal(rolls, 2);
  assert.equal(game.order.visitor, true);
});

test('visitor chance starts at stage six and caps at 100 percent', () => {
  assert.deepEqual([0, 1, 5, 6, 7, 8, 11, 71, 72, 100].map(stage => visitorChance(stage, false)), [0, 0, 0, 0.015, 0.03, 0.045, 0.09, 0.99, 1, 1]);
  assert.equal(visitorChance(100, true), 0);
  const rolls = [0.015, 0.03, 0.044999];
  const game = new LunchRushGame({ nextOrder: () => [1, 1, 1], visitorRandom: () => rolls.shift() });
  assert.equal(rolls.length, 3);
  game.start(0);
  let now = finishTrays(game, 4);
  assert.equal(rolls.length, 3);
  for (const stage of [6, 7]) {
    now = finishTray(game, now);
    assert.equal(game.order.id, stage);
    assert.equal(game.order.visitor, undefined);
  }
  finishTray(game, now);
  assert.equal(game.order.id, 8);
  assert.equal(game.order.visitor, true);
  assert.equal(rolls.length, 0);
});

test('the seventh visitor portion resets the combo and charges the normal overflow penalty', () => {
  const game = start([1, 1, 1], () => 0);
  const now = finishTrays(game, 5);
  const priorScore = game.score;
  const { geometry, slots } = game.order;
  assert.equal(geometry, SLOT_GEOMETRY);
  assert.deepEqual(slots.map(row => row.length), [6, 6, 6]);
  for (let portion = 0; portion < 6; portion++) assert.equal(game.serve(0, now), 'served');
  assert.equal(game.serve(0, now), 'mistake');
  assert.equal(game.streak, 0);
  assert.equal(game.overflow.slot, 6);
  assert.equal(geometry.bottomCenter - game.overflow.slot * geometry.pitch, 75);
  assert.equal(game.falls.length, 6);
  assert.equal(game.serve(1, now + OVERFLOW_LOCK_MS - 1), null);
  assert.equal(game.score, priorScore + 10);
  const before = game.score;
  finishTray(game, now + OVERFLOW_LOCK_MS);
  assert.equal(game.score - before, 270);
  assert.equal(game.streak, 0);
  assert.equal(game.completedStudents, 5);
});

test('visitor earns 330 plus combo once and the success animation takes 410 ms', () => {
  const game = start([4, 4, 3], () => 0);
  const now = finishTrays(game, 5);
  const { order } = game;
  const nextStudent = game.queue.at(-1);
  const before = game.score;
  for (const column of [0, 1, 2]) {
    for (let index = 0; index < 6; index++) game.serve(column, now);
  }
  const landedAt = now + FALL_MS;
  game.update(landedAt);
  assert.deepEqual([game.score - before, game.completedTrays, game.streak, game.bestStreak], [390, 6, 6, 6]);
  assert.equal(game.visitorBonusAt, landedAt);
  assert.deepEqual(game.combo, { at: landedAt, streak: 6, bonus: 60 });
  const cutoff = landedAt + 410;
  assert.equal(order.exitAt, landedAt + 125);
  assert.equal(game.serve(0, cutoff - 1), null);
  assert.equal(game.order, order);
  assert.equal(game.falls.length, 0);
  game.update(cutoff);
  assert.equal(game.order.student, nextStudent);
  assert.equal(game.score - before, 390);
  assert.equal(game.visitorBonusAt, landedAt);
  game.update(landedAt + VISITOR_BONUS_MS);
  assert.equal(game.visitorBonusAt, null);
});

test('time-up settles a final visitor tray without rolling or opening another order', () => {
  const game = start([1, 1, 1], () => 0);
  finishTrays(game, 5);
  const priorScore = game.score;
  const id = game.order.id;
  for (let column = 0; column < 3; column++) {
    for (let portion = 0; portion < 6; portion++) game.serve(column, DURATION_MS - 50);
  }
  assert.equal(game.serve(0, DURATION_MS - 50), null);
  assert.equal(game.serve(0, DURATION_MS), null);
  game.update(DURATION_MS + FALL_MS);
  assert.deepEqual([game.phase, game.score, game.completedTrays, game.streak, game.order.id], ['result', priorScore + 390, 6, 6, id]);
});

test('athlete completion pays the 10% base multiplier only once and excludes the combo bonus', () => {
  const game = start([5, 5, 5], () => 0.99);
  let now = 0;
  for (let normal = 0; normal < 6; normal++) now = finishTray(game, now);
  assert.equal(game.order.student, 'athlete');
  const before = game.score;
  for (const column of [0, 1, 2]) {
    for (let portion = 0; portion < (column === 2 ? 4 : 5); portion++) game.serve(column, now);
  }
  game.update(now + FALL_MS);
  assert.equal(game.score - before, 140);
  game.serve(2, now + FALL_MS);
  game.update(now + 2 * FALL_MS);
  assert.equal(game.score - before, 220 + 70);
  game.update(now + 2 * FALL_MS + 410);
  assert.equal(game.score - before, 220 + 70);
});

test('sound events are emitted once on landing, tray completion and visitor arrival', () => {
  const effects = [];
  const game = new LunchRushGame({ nextOrder: () => [1, 1, 1], visitorRandom: () => 0, onEffect: name => effects.push(name) });
  game.start(0);
  game.serve(0, 0);
  game.serve(1, 0);
  game.serve(2, 0);
  game.update(FALL_MS - 1);
  assert.deepEqual(effects, []);
  game.update(FALL_MS);
  game.update(FALL_MS + 1);
  assert.deepEqual(effects, ['land', 'land', 'tray']);
  game.update(FALL_MS + TRAY_HOLD_MS + EXIT_MS);
  game.update(FALL_MS + TRAY_HOLD_MS + EXIT_MS + 1);
  assert.deepEqual(effects, ['land', 'land', 'tray']);
  const beforeSixth = finishTrays(game, 3, FALL_MS + TRAY_HOLD_MS + EXIT_MS + 1);
  effects.length = 0;
  const sixth = finishTray(game, beforeSixth);
  game.update(sixth + 1);
  assert.deepEqual(effects, ['land', 'land', 'combo', 'visitor']);
});
