const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

let now = 100000;
let nextTimer = 0;
let tones = 0;
let interrupted = 0;
const timers = new Map();
const store = new Map();
const handlers = {};

class Audio {
  constructor() {
    this.state = 'suspended';
    this.currentTime = 0;
    this.destination = {};
  }
  async resume() { this.state = 'running'; }
  createOscillator() {
    tones++;
    return { frequency: {}, connect() {}, start() {}, stop(time) { if (time === undefined) interrupted++; }, disconnect() {} };
  }
  createGain() {
    return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} };
  }
}

const ctx = {
  window: { AudioContext: Audio },
  localStorage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) },
  document: { querySelectorAll: () => [], addEventListener: (key, handler) => { handlers[key] = handler; } },
  Date: { now: () => now },
  setTimeout: (callback, delay) => {
    const id = ++nextTimer;
    timers.set(id, { callback, at: now + delay });
    return id;
  },
  clearTimeout: id => timers.delete(id),
  notify: () => {},
};

function advance(milliseconds) {
  const until = now + milliseconds;
  for (const [id, timer] of timers) {
    if (timer.at > until) continue;
    now = timer.at;
    timers.delete(id);
    timer.callback();
  }
  now = until;
}

vm.createContext(ctx);
vm.runInContext(fs.readFileSync('chat-sound.js', 'utf8'), ctx);

(async () => {
  const sound = ctx.window.ChatSound;
  sound.sync('a');
  sound.receive([{ id: 1 }]);
  assert.equal(tones, 0);
  await sound.toggle();
  assert.equal(tones, 2);
  assert.equal(sound.enabled, true);
  sound.receive([{ id: 1 }, { id: 2 }]);
  assert.equal(tones, 4);
  sound.receive([{ id: 1 }, { id: 2 }]);
  assert.equal(tones, 4);
  await sound.toggle();
  sound.receive([{ id: 3 }]);
  assert.equal(tones, 4);
  assert.equal(store.get('mycroclean.chat.sound:a'), 'off');
  sound.sync('b');
  sound.receive([{ id: 4 }]);
  assert.equal(tones, 4);
  sound.receive([{ id: 5 }]);
  assert.equal(tones, 6);
  sound.sync('a');
  assert.equal(sound.enabled, false);

  sound.startCallRing(8000);
  assert.equal(tones, 6);
  await sound.toggle();
  assert.equal(tones, 8);
  advance(2300);
  assert.equal(tones, 10);
  const stopping = interrupted;
  sound.stopCallRing();
  assert.equal(timers.size, 0);
  assert.equal(interrupted, stopping + 2);
  advance(9000);
  assert.equal(tones, 10);

  sound.startCallRing(400);
  advance(400);
  assert.equal(tones, 12);
  assert.equal(timers.size, 0);
  sound.startCallRing(8000);
  await sound.toggle();
  assert.equal(timers.size, 0);
  advance(2300);
  assert.equal(tones, 14);
  await sound.toggle();
  assert.equal(tones, 16);
  sound.sync('b');
  assert.equal(timers.size, 0);
  sound.sync(null);
  sound.receive([{ id: 6 }]);
  assert.equal(tones, 16);

  sound.sync('b');
  sound.context.state = 'suspended';
  sound.startCallRing(5000);
  assert.equal(tones, 16);
  handlers.click({ target: null });
  await new Promise(setImmediate);
  assert.equal(tones, 18);
  sound.stopCallRing();
  assert.equal(timers.size, 0);
  console.log('PASS: message audio, ringtone repetition, browser unlock, mute, call expiry, and account isolation');
})().catch(error => { console.error(error); process.exitCode = 1; });
