// 볼링 점검: 점수 계산(만점·스페어·덤 대기·마지막 프레임·5프레임), 스플릿, 물리(같은 입력이면 같은 결과, 반드시 멈춤),
// 익스트림 조건(뽑는 순서, 같은 입력이면 같은 결과, 반드시 멈춤),
// AI가 난이도 순서대로 잘 치고 범위 밖 값을 내지 않는지.
// 실행: node scripts/bowling-check.mjs [난이도마다 칠 경기 수]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../bowling-core.mjs';

// ── 점수 ──
const all = (r, last, n = 10) => [...Array.from({ length: n - 1 }, () => [...r]), last];
const total = (f) => B.totals(f).at(-1);
assert.equal(total(all([10], [10, 10, 10])), 300, '모두 스트라이크');
assert.equal(total(all([9, 1], [9, 1, 9])), 190, '모두 9개 스페어');
assert.equal(total(all([9, 0], [9, 0])), 90, '스페어 없이 9개씩');
assert.equal(total(all([0, 0], [0, 0])), 0, '한 개도 못 넘어뜨림');
assert.equal(total(all([10], [10, 10, 10], 5)), 150, '5프레임 만점');
assert.deepEqual(B.totals([[10], [7, 3], [9, 0], [10], [0, 8]]), [20, 39, 48, 66, 74], '덤이 섞인 5프레임');

const f = B.newFrames(10); // 덤을 기다리는 프레임은 비워 둔다
assert.equal(f.length, 10); assert.equal(B.frameNow(f), 0);
f[0].push(10); assert.equal(B.totals(f)[0], null); assert.equal(B.frameNow(f), 1);
f[1].push(3); assert.equal(B.totals(f)[0], null);
f[1].push(4); assert.deepEqual(B.totals(f).slice(0, 3), [17, 24, null]); assert.equal(B.frameNow(f), 2);
for (const [r, ok] of [[[10], false], [[10, 10], false], [[10, 10, 10], true], [[10, 3, 4], true], [[9, 1], false], [[9, 1, 5], true], [[9, 0], true], [[4], false]]) {
  for (const n of [5, 10]) assert.equal(B.isDone(all([9, 0], r, n), n - 1), ok, `마지막 프레임 ${r}`);
}
assert.equal(B.frameNow(all([9, 0], [9, 0])), -1, '다 치면 -1');

assert.deepEqual([[0, 10], [10, 0, 10], [9, 1, 10], [10, 7, 3], [0, 0], [10, 10, 4]].map((r) => B.marks(r).join('')), ['-/', 'X-/', '9/X', 'X7/', '--', 'XX4']);
assert.deepEqual([[], [0], [10], [10, 7], [9, 1], [10, 10]].map(B.freshRack), [true, false, true, false, true, true], '핀 10개가 새로 서는 때');
for (const s of [[7, 10], [4, 6], [5, 6], [2, 7], [3, 10], [3, 9, 10], [4, 6, 7, 10], [8, 10]]) assert.ok(B.isSplit(s.map((n) => n - 1)), `${s.join('-')}은 스플릿`);
for (const s of [[10], [4, 7], [2, 8], [2, 4, 5, 8], [6, 10], [3, 6, 10], [1, 7, 10], [1, 2, 4], []]) assert.ok(!B.isSplit(s.map((n) => n - 1)), `${s.join('-')}은 스플릿 아님`);

// 던진 결과를 기록에 적기: 서버와 화면이 함께 쓴다
{
  const me = { f: B.newFrames(5), splits: [] }, stand = (...up) => B.newPins(() => 0.5).map((p) => ({ ...p, down: !up.includes(p.i + 1) }));
  assert.deepEqual(B.record(me, stand(7, 10)), { n: 8, mark: '8', split: true, done: false });
  assert.deepEqual(B.record(me, stand(7, 10).filter((p) => !p.down).map((p) => ({ ...p, down: true }))), { n: 2, mark: '/', split: false, done: true });
  assert.deepEqual(B.record(me, stand()), { n: 10, mark: 'X', split: false, done: true });
  assert.deepEqual(me, { f: [[8, 2], [10], [], [], []], splits: ['0.0'] });
}

// ── 물리 ──
// 온라인에서 서버와 브라우저가 같은 답을 내려면 사칙연산과 제곱근만 써야 한다(나머지는 엔진마다 끝자리가 다를 수 있다)
const code = readFileSync(new URL('../bowling-core.mjs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
assert.deepEqual([...new Set(code.match(/Math\.\w+/g))].filter((m) => !/\.(sqrt|abs|min|max|sign|random)$/.test(m)), [], '허용하지 않은 계산');
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const down = (pins) => pins.filter((p) => p.down).length;
let most = 0, worst = 0;
for (let i = 0; i < 400; i++) {
  const shot = { x: (rnd() - 0.5) * 34, to: (rnd() - 0.5) * 60, v: B.VMIN + rnd() * (B.VMAX - B.VMIN), spin: rnd() * 2 - 1 };
  const pins = B.newPins(rnd), again = structuredClone(pins);
  const b = B.roll(shot, pins); B.roll(shot, again);
  assert.deepEqual(again, pins, '같은 입력에 다른 결과');
  assert.ok(pins.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), '핀이 숫자가 아닌 곳에 있음');
  const alone = B.launch(shot.x, shot.to, shot.v, shot.spin); while (alone.y < B.FAR - 12) B.step(alone, []);
  if (alone.gutter) assert.equal(down(pins), 0, '거터에 빠진 공이 핀을 넘어뜨림');
  most = Math.max(most, down(pins)); worst = Math.max(worst, b.t);
}
assert.equal(most, 10, '400번 던져 스트라이크가 한 번도 없음');
assert.ok(worst <= B.TMAX + B.DT, `멈추지 않음 ${worst}초`);
{ // 회전을 줘도 겨눈 곳에 닿는다
  for (const spin of [-1, -0.4, 0, 0.7]) { const b = B.launch(-8, 5, 260, spin); while (b.y < B.FAR - 4) B.step(b, []); assert.ok(Math.abs(b.x - 5) < 0.5, `회전 ${spin}: 5를 겨눴는데 ${b.x.toFixed(2)}`); }
}

// ── 익스트림 조건 ──
for (let i = 0; i < 300; i++) {
  const cs = B.newConds(10, rnd).map((c) => c.kind);
  for (const half of [cs.slice(0, 5), cs.slice(5)]) assert.deepEqual([...half].sort(), [...B.KINDS].sort(), '다섯 조건이 한 번씩 나오지 않음');
  assert.ok(cs.every((k, j) => k !== cs[j - 1]), '같은 조건이 잇달아 나옴');
}
{
  let fell = 0;
  for (const kind of B.KINDS) for (let i = 0; i < 200; i++) {
    const cond = B.newCond(kind, rnd), sent = structuredClone(cond), pins = B.newPins(rnd), again = structuredClone(pins);
    const shot = { x: (rnd() - 0.5) * 34, to: (rnd() - 0.5) * 60, v: B.VMIN + rnd() * (B.VMAX - B.VMIN), spin: rnd() * 2 - 1 };
    const b = B.roll(shot, pins, cond); B.roll(shot, again, JSON.parse(JSON.stringify(cond)));
    assert.deepEqual(again, pins, `${kind}: 같은 입력에 다른 결과`);
    assert.deepEqual(cond, sent, `${kind}: 던지면 조건 자체가 바뀜(다음 공과 상대에게 남는다)`);
    assert.ok(b.t <= B.TMAX + B.DT && pins.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), `${kind}: 멈추지 않거나 핀이 숫자가 아닌 곳에 있음`);
    if (b.fell) { fell++; assert.equal(down(pins), 0, '함정에 빠진 공이 핀을 넘어뜨림'); }
  }
  assert.ok(fell > 10, `함정에 빠진 공이 거의 없음(${fell})`);
}

// ── AI ──
const games = Number(process.argv[2]) || 60, mean = {};
for (const extreme of [false, true]) for (const level of ['easy', 'normal', 'hard']) {
  const n = extreme ? Math.ceil(games / 2) : games; // 익스트림 AI는 공마다 훨씬 많이 던져 본다
  let sum = 0;
  for (let g = 0; g < n; g++) {
    const fr = B.newFrames(extreme ? 5 : 10), conds = extreme ? B.newConds(5, rnd) : [];
    for (let i = 0, pins; (i = B.frameNow(fr)) >= 0;) {
      if (B.freshRack(fr[i])) pins = B.newPins(rnd); else pins = pins.filter((p) => !p.down);
      const s = B.aim(level, pins, rnd, conds[i]);
      assert.ok(Math.abs(s.x) <= B.SIDE && Math.abs(s.spin) <= 1 && s.v >= B.VMIN && s.v <= B.VMAX && Number.isFinite(s.to), `${level}: 범위 밖 ${JSON.stringify(s)}`);
      B.roll(s, pins, conds[i]); fr[i].push(down(pins));
    }
    sum += total(fr);
  }
  mean[level] = sum / n;
  if (level !== 'hard') continue;
  console.log(`${extreme ? '익스트림 5프레임' : '10프레임'} AI 평균 점수(${n}경기): 쉬움 ${mean.easy.toFixed(0)}, 보통 ${mean.normal.toFixed(0)}, 어려움 ${mean.hard.toFixed(0)}`);
  assert.ok(mean.normal - mean.easy > 10 && mean.hard - mean.normal > 10, '난이도 사이 점수 차이가 작음');
}
console.log('OK');
