export const DURATION_MS = 60_000;
export const FALL_MS = 165;
export const IMPACT_MS = 90;
export const HAND_MS = 150;
export const TRAY_HOLD_MS = 150;
export const EXIT_MS = 230;
export const OVERFLOW_FALL_MS = 150;
export const OVERFLOW_CHARGE_MS = 630;
export const OVERFLOW_LOCK_MS = 800;
export const COMBO_MS = 950;
export const VISITOR_ARRIVAL_MS = 1_550;
export const VISITOR_BONUS_MS = 1_100;
export const VISITOR_HOLD_MS = 360;
export const VISITOR_RATE = 0.02;
export const VISITOR_BONUS = 100;

const FIRST_STUDENT = 'athlete';
const VISITOR = 'nureongi';
export const ORDER_RANGES = { ribbon: [3, 8], glasses: [6, 11], green: [5, 11], athlete: [11, 15] };
const STUDENTS = Object.keys(ORDER_RANGES);
const splitsByTotal = Array.from({ length: 16 }, () => []);
for (let rice = 1; rice <= 5; rice++) {
  for (let soup = 1; soup <= 5; soup++) {
    for (let omelet = 1; omelet <= 5; omelet++) {
      splitsByTotal[rice + soup + omelet].push([rice, soup, omelet]);
    }
  }
}

export function sampleOrder(student, random = Math.random) {
  const [min, max] = ORDER_RANGES[student];
  const total = min + Math.floor(random() * (max - min + 1));
  const splits = splitsByTotal[total];
  return [...splits[Math.floor(random() * splits.length)]];
}

export function slotGeometry(amounts, visitor = false) {
  const highest = Math.max(...amounts);
  const height = visitor ? 46 : highest <= 3 ? 108 : highest === 4 ? 78 : 62;
  return { height, width: Math.round(height * 175 / 108), pitch: height + 6, bottomCenter: 813 - height / 2 };
}

export function visibleSlotCount({ bottomCenter, height, pitch }) {
  return Math.ceil((bottomCenter + height / 2) / pitch);
}

function shuffle(students, random) {
  const bag = [...students];
  for (let index = bag.length - 1; index > 0; index--) {
    const pick = Math.floor(random() * (index + 1));
    [bag[index], bag[pick]] = [bag[pick], bag[index]];
  }
  return bag;
}

function createOrder(id, student, amounts) {
  return {
    id,
    student,
    slots: amounts.map((amount) => Array(amount).fill('empty')),
    geometry: slotGeometry(amounts, student === VISITOR),
    clean: true,
    completedAt: null,
    exitAt: null,
  };
}

function createVisitorOrder(id, enteredAt) {
  return {
    ...createOrder(id, VISITOR, [5, 5, 5]),
    visitor: true,
    enteredAt,
    extrasTaken: [0, 0, 0],
    visibleExtrasLanded: [0, 0, 0],
    lastOffscreenLandingAt: null,
  };
}

export class LunchRushGame {
  constructor({
    random = Math.random,
    nextOrder = sampleOrder,
    appearanceRandom = Math.random,
    visitorRandom = Math.random,
  } = {}) {
    this.random = random;
    this.nextOrder = nextOrder ?? sampleOrder;
    this.appearanceRandom = appearanceRandom;
    this.visitorRandom = visitorRandom;
    this.reset('ready', 0, 0);
  }

  get elapsed() {
    return Math.min(this.time, DURATION_MS);
  }

  get secondsLeft() {
    return Math.ceil((DURATION_MS - this.elapsed) / 1000);
  }

  reset(phase, clockOrigin, orderId) {
    this.phase = phase;
    this.clockOrigin = clockOrigin;
    this.pausedFrom = null;
    this.time = 0;
    this.score = 0;
    this.completedTrays = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.combo = null;
    this.overflow = null;
    this.visitorSeen = false;
    this.visitorBonusAt = null;
    this.order = createOrder(orderId, FIRST_STUDENT, this.nextOrder(FIRST_STUDENT, this.random));
    this.bag = shuffle(STUDENTS.filter((student) => student !== FIRST_STUDENT), this.appearanceRandom);
    this.lastQueuedStudent = FIRST_STUDENT;
    this.queue = Array.from({ length: 3 }, () => this.takeStudent()).reverse();
    this.falls = [];
    this.impacts = [];
    this.hand = null;
  }

  start(now) {
    this.reset('playing', now, 1);
  }

  serve(column, now) {
    this.update(now);
    const { order } = this;
    if (this.phase !== 'playing' || this.overflow || (order.completedAt !== null && this.time >= order.exitAt)) return null;
    if (!order.visitor && !order.slots.some((row) => row.includes('empty'))) return null;

    const row = order.slots[column];
    if (!row) return null;
    const slot = row.indexOf('empty');
    if (slot === -1 && order.visitor) {
      this.dropFood(column, row.length + order.extrasTaken[column]++, true);
      return 'served';
    }
    if (slot === -1) {
      order.clean = false;
      this.streak = 0;
      this.overflow = { column, slot: row.length, startedAt: this.time, loss: null };
      this.hand = null;
      return 'mistake';
    }

    row[slot] = 'reserved';
    this.dropFood(column, slot, false);
    return 'served';
  }

  dropFood(column, slot, extra) {
    const { order, time } = this;
    const landsAt = time + FALL_MS;
    if (extra && slot >= visibleSlotCount(order.geometry)) {
      // Offscreen portions share a deadline for transition, and never need sprites or individual flights.
      order.lastOffscreenLandingAt = landsAt;
    } else {
      this.falls.push({ orderId: order.id, column, slot, startedAt: time, landsAt, extra });
    }
    this.hand = { column, at: this.time };
  }

  update(now) {
    if (this.phase !== 'playing' && this.phase !== 'settling') return;
    // An animation frame's timestamp can precede a pointer event handled in that frame.
    this.time = Math.max(this.time, now - this.clockOrigin);
    if (this.time >= DURATION_MS) this.phase = 'settling';

    this.landReadyFood();
    // All pending normal portions precede the overflow and land before its charge.
    this.updateOverflow();
    this.impacts = this.impacts.filter(({ at }) => this.time - at < IMPACT_MS);
    if (this.hand && this.time - this.hand.at >= HAND_MS) this.hand = null;
    if (this.combo && this.time - this.combo.at >= COMBO_MS) this.combo = null;
    if (this.visitorBonusAt !== null && this.time - this.visitorBonusAt >= VISITOR_BONUS_MS) this.visitorBonusAt = null;

    const { order } = this;
    const pendingFood = this.falls.length > 0 || (order.lastOffscreenLandingAt ?? -Infinity) > this.time;

    if (this.phase === 'settling') {
      if (!pendingFood && (!this.overflow || this.overflow.loss !== null)) {
        this.phase = 'result';
        this.impacts = [];
        this.hand = null;
        this.overflow = null;
        this.combo = null;
        this.visitorBonusAt = null;
      }
      return;
    }

    if (order.exitAt !== null && this.time >= order.exitAt + (order.visitor ? 0 : EXIT_MS) && !pendingFood) {
      this.advanceOrder();
    }
  }

  updateOverflow() {
    if (!this.overflow) return;
    const age = this.time - this.overflow.startedAt;
    if (age >= OVERFLOW_CHARGE_MS && this.overflow.loss === null) {
      this.overflow.loss = Math.min(50, this.score);
      this.score -= this.overflow.loss;
    }
    if (age >= OVERFLOW_LOCK_MS) this.overflow = null;
  }

  landReadyFood() {
    // Falls share one duration, so their reservation order is also their landing order.
    while (this.falls[0]?.landsAt <= this.time) {
      const { column, slot, landsAt, extra } = this.falls.shift();
      if (extra) {
        this.order.visibleExtrasLanded[column]++;
        continue;
      }
      this.order.slots[column][slot] = 'landed';
      this.score += 10;
      this.impacts.push({ column, slot, at: landsAt });

      if (this.order.slots.every((row) => row.every((state) => state === 'landed'))) {
        this.streak = this.order.clean ? this.streak + 1 : 0;
        this.bestStreak = Math.max(this.bestStreak, this.streak);
        const bonus = this.streak >= 3 ? Math.min(this.streak * 10, 100) : 0;
        this.score += 50 + bonus;
        if (this.order.visitor) {
          this.score += VISITOR_BONUS;
          this.visitorBonusAt = landsAt;
        }
        if (bonus > 0) this.combo = { streak: this.streak, bonus, at: landsAt };
        this.completedTrays += 1;
        this.order.completedAt = landsAt;
        this.order.exitAt = landsAt + (this.order.visitor ? VISITOR_HOLD_MS : TRAY_HOLD_MS);
      }
    }
  }

  takeStudent() {
    if (this.bag.length === 0) {
      this.bag = shuffle(STUDENTS, this.appearanceRandom);
      if (this.bag[0] === this.lastQueuedStudent) {
        const pick = 1 + Math.floor(this.appearanceRandom() * (STUDENTS.length - 1));
        [this.bag[0], this.bag[pick]] = [this.bag[pick], this.bag[0]];
      }
    }
    this.lastQueuedStudent = this.bag.shift();
    return this.lastQueuedStudent;
  }

  advanceOrder() {
    const id = this.order.id + 1;
    if (!this.visitorSeen && this.visitorRandom() < VISITOR_RATE) {
      this.visitorSeen = true;
      this.order = createVisitorOrder(id, this.time);
    } else {
      const nextStudent = this.queue.at(-1);
      this.queue = [this.takeStudent(), ...this.queue.slice(0, -1)];
      this.order = createOrder(id, nextStudent, this.nextOrder(nextStudent, this.random));
    }
    this.impacts = [];
    this.hand = null;
  }

  pause(now) {
    this.update(now);
    if (this.phase === 'playing' || this.phase === 'settling') {
      this.pausedFrom = this.phase;
      this.phase = 'paused';
    }
  }

  resume(now) {
    if (this.phase !== 'paused') return;
    this.clockOrigin = now - this.time;
    this.phase = this.pausedFrom;
    this.pausedFrom = null;
  }
}
