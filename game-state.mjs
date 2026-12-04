export const DURATION_MS = 60_000;
export const FALL_MS = 165;
export const IMPACT_MS = 90;
export const HAND_MS = 150;
export const TRAY_HOLD_MS = 150;
export const EXIT_MS = 230;

const FIRST_STUDENT = 'athlete';
const FIRST_ORDER = [3, 3, 3];
const FIRST_QUEUE = ['green', 'glasses', 'ribbon'];
const STUDENTS = [FIRST_STUDENT, ...FIRST_QUEUE];

function sampleOrder(random) {
  return FIRST_ORDER.map(() => 1 + Math.floor(random() * 3));
}

function createOrder(id, student, amounts) {
  return {
    id,
    student,
    slots: amounts.map((amount) => Array(amount).fill('empty')),
    completedAt: null,
    exitAt: null,
  };
}

export class LunchRushGame {
  constructor({
    random = Math.random,
    nextOrder = sampleOrder,
    appearanceRandom = Math.random,
  } = {}) {
    this.random = random;
    this.nextOrder = nextOrder ?? sampleOrder;
    this.appearanceRandom = appearanceRandom;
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
    this.order = createOrder(orderId, FIRST_STUDENT, FIRST_ORDER);
    this.queue = [...FIRST_QUEUE];
    this.falls = [];
    this.impacts = [];
    this.hand = null;
  }

  start(now) {
    this.reset('playing', now, 1);
  }

  serve(column, now) {
    this.update(now);
    if (this.phase !== 'playing' || !this.order.slots.some((row) => row.includes('empty'))) {
      return null;
    }

    const row = this.order.slots[column];
    if (!row) return null;
    const slot = row.indexOf('empty');
    if (slot === -1) {
      this.score = Math.max(0, this.score - 10);
      return 'mistake';
    }

    row[slot] = 'reserved';
    this.falls.push({
      orderId: this.order.id,
      column,
      slot,
      startedAt: this.time,
      landsAt: this.time + FALL_MS,
    });
    this.hand = { column, at: this.time };
    return 'served';
  }

  update(now) {
    if (this.phase !== 'playing' && this.phase !== 'settling') return;
    // An animation frame's timestamp can precede a pointer event handled in that frame.
    this.time = Math.max(this.time, now - this.clockOrigin);
    if (this.time >= DURATION_MS) this.phase = 'settling';

    this.landReadyFood();
    this.impacts = this.impacts.filter(({ at }) => this.time - at < IMPACT_MS);
    if (this.hand && this.time - this.hand.at >= HAND_MS) this.hand = null;

    if (this.phase === 'settling') {
      if (this.falls.length === 0) {
        this.phase = 'result';
        this.impacts = [];
        this.hand = null;
      }
      return;
    }

    if (this.order.exitAt !== null && this.time >= this.order.exitAt + EXIT_MS) {
      this.advanceOrder();
    }
  }

  landReadyFood() {
    // Falls share one duration, so their reservation order is also their landing order.
    while (this.falls[0]?.landsAt <= this.time) {
      const { column, slot, landsAt } = this.falls.shift();
      this.order.slots[column][slot] = 'landed';
      this.score += 10;
      this.impacts.push({ column, slot, at: landsAt });

      if (this.order.slots.every((row) => row.every((state) => state === 'landed'))) {
        this.score += 50;
        this.completedTrays += 1;
        this.order.completedAt = landsAt;
        this.order.exitAt = landsAt + TRAY_HOLD_MS;
      }
    }
  }

  advanceOrder() {
    const nextStudent = this.queue.at(-1);
    const appearances = STUDENTS.filter((student) => student !== this.queue[0]);
    const lastStudent = appearances[Math.floor(this.appearanceRandom() * appearances.length)];
    this.queue = [lastStudent, ...this.queue.slice(0, -1)];
    this.order = createOrder(this.order.id + 1, nextStudent, this.nextOrder(this.random));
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
