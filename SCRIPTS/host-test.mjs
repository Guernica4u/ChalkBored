// The lessons address picker in subjects.js, with made-up networks. node SCRIPTS/host-test.mjs
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const code = fs.readFileSync(new URL('../subjects.js', import.meta.url), 'utf8');
const WD = 'https://chalkbored-lessons.guernica4u.workers.dev/', WIN = 'https://lessons.chalkbored.win/';
const GOOD = 'chalkbored ok\n', STAND_IN = '<h1>Not available</h1>';   // a stand-in page: the network's own page, sent as if it were ours
async function run({ site = 'chalkboredforall.vercel.app', saved = null, wd, win }) {
  const store = saved ? { 'lesson-host': saved } : {}, opened = [];
  const page = vm.createContext({
    location: { hostname: site },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    Image: class { set src(u) { setTimeout(() => this.onload && this.onload()); } },   // pictures always load
    fetch: (u) => { const a = u.startsWith(WD) ? wd : win; return a === 'hangs' ? new Promise(() => {}) : a ? Promise.resolve({ ok: true, text: async () => a }) : Promise.reject(new TypeError('Failed to fetch')); },
    setTimeout: (f, ms, ...a) => setTimeout(f, ms / 100, ...a),
    open: (u) => opened.push(u),
  });
  vm.runInContext(code, page);
  const start = vm.runInContext('LESSON_HOST', page);
  vm.runInContext("withLessonHost(LESSON_HOST + 'LESSONS/x', open)", page);   // opened before the check is done
  assert.equal(opened.length, 0, 'waits for the check');
  await vm.runInContext('lessonHostCheck', page);
  await new Promise((ok) => setTimeout(ok));
  vm.runInContext("withLessonHost(LESSON_HOST + 'LESSONS/y', open)", page);
  return { start, saved: store['lesson-host'] ?? null, opened: opened.join(' ') };
}
const on = (h) => `${h}LESSONS/x ${h}LESSONS/y`;
const cases = [
  ['saved workers.dev, its picture loads but its page does not: moves', { saved: WD, win: GOOD }, { start: WD, saved: WIN, opened: on(WIN) }],
  ['a stand-in page does not count as ours', { saved: WD, wd: STAND_IN, win: GOOD }, { start: WD, saved: WIN, opened: on(WIN) }],
  ['an address that never answers: moves', { saved: WD, wd: 'hangs', win: GOOD }, { start: WD, saved: WIN, opened: on(WIN) }],
  ['saved .win stops working: moves back', { saved: WIN, wd: GOOD }, { start: WIN, saved: WD, opened: on(WD) }],
  ['a saved address that works stays', { site: 'chalkbored.win', saved: WD, wd: GOOD, win: GOOD }, { start: WD, saved: WD, opened: on(WD) }],
  ['nothing saved, on chalkbored.win: starts on .win', { site: 'chalkbored.win', wd: GOOD, win: GOOD }, { start: WIN, saved: WIN, opened: on(WIN) }],
  ['nothing saved, elsewhere: starts on workers.dev', { wd: GOOD, win: GOOD }, { start: WD, saved: WD, opened: on(WD) }],
  ['neither answers: stays, saves nothing', {}, { start: WD, saved: null, opened: on(WD) }],
];
for (const [name, net, want] of cases) { assert.deepEqual(await run(net), want, name); console.log('PASS', name); }
