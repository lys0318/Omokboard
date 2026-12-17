// 도깨비 윷 멍석 튕기기 분포 실측. 고정 씨앗이라 매번 같은 표가 나온다.
// 실행: node scripts/yut-flick-stats.mjs [시행 수=20000]
//       node scripts/yut-flick-stats.mjs --golden   (기준 입력의 결과 출력)
//       node scripts/yut-flick-stats.mjs --ai       (AI 난이도별 구역 적중률 = yut.js의 AI_HIT)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as F from '../yut-dokkaebi.mjs';

const arg = process.argv[2];
const N = arg && !arg.startsWith('--') ? Number(arg) : 20000;

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GOLDEN = [[0, -2], [0, -9], [-8, -12], [8.4, -12.8], [-9.3, -22], [9.1, -22.8], [-2, -27], [0, -36]];
if (arg === '--golden') {
  for (const [vx, vy] of GOLDEN) {
    const r = F.simulate(vx, vy);
    console.log(JSON.stringify({ vx, vy, x: r.x, y: r.y, frames: r.frames, name: r.result?.name ?? null }));
  }
  process.exit(0);
}

// AI 적중률: 실제 yut.js의 aiAim(조준 오차 + 손떨림)을 고정 씨앗으로 돌려 잰다
import * as rules from '../yut-rules.mjs';
if (arg === '--ai') {
  const rand = mulberry32(7);
  const ctx = vm.createContext({ ...rules, Math: Object.assign(Object.create(Math), { random: rand }), console, window: {}, YutFlick: F });
  const src = readFileSync(new URL('../yut.js', import.meta.url), 'utf8').replace(/^import .*;$/m, '').replace('export const YUT_COLORS','const YUT_COLORS').replace(/window\.yutGame\s*=\s*new YutGame\(\);?/, '');
  vm.runInContext(`${src}\nglobalThis.__C = YutGame;`, ctx);
  const M = 5000, out = {};
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const g = Object.assign(Object.create(ctx.__C.prototype), { difficulty });
    out[difficulty] = {};
    for (const name of ['도', '개', '걸', '윷', '모']) {
      let hit = 0;
      for (let i = 0; i < M; i++) { const w = g.aiAim(name); if (F.simulate(w.vx, w.vy).result?.name === name) hit++; }
      out[difficulty][name] = Math.round((hit / M) * 100) / 100;
    }
    console.log(`    ${difficulty.padEnd(7)} { ${Object.entries(out[difficulty]).map(([k, v]) => `${k}: ${v}`).join(', ')} },`);
  }
  // 모는 손떨림이 커서 난이도별 차이가 거의 없다. 개로 비교한다
  const ok = out.hard['개'] > out.normal['개'] && out.normal['개'] > out.easy['개'];
  console.log(ok ? 'OK: 개 적중률 어려움 > 보통 > 쉬움' : 'FAIL: 개 적중률 순서');
  process.exit(ok ? 0 : 1);
}

const NAMES = ['빽도', '도', '개', '걸', '윷', '모', '낙'];
function tally(make) {
  const rand = mulberry32(20261212);
  const c = Object.fromEntries(NAMES.map((n) => [n, 0]));
  for (let i = 0; i < N; i++) {
    const [vx, vy] = make(rand);
    const w = F.wobble(vx, vy, rand(), rand());
    c[F.simulate(w.vx, w.vy).result?.name ?? '낙']++;
  }
  return Object.fromEntries(NAMES.map((n) => [n, c[n] / N]));
}

// 흔들림 없이 target에 멈추는 튕기기(방향은 곧게, 세기는 이분 탐색)
function aimAt(tx, ty) {
  const dx = tx - F.START.x, dy = ty - F.START.y, d = Math.hypot(dx, dy);
  const dist = (s) => { const r = F.simulate((dx / d) * s, (dy / d) * s); return Math.hypot(r.x - F.START.x, r.y - F.START.y); };
  let lo = F.VMIN, hi = F.VMAX;
  for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (dist(m) < d) lo = m; else hi = m; }
  return [(dx / d) * lo, (dy / d) * lo];
}

const random = tally((rand) => {
  const th = (rand() * 2 - 1) * (Math.PI / 3), s = F.VMIN + rand() * (F.VMAX - F.VMIN);
  return [Math.sin(th) * s, -Math.cos(th) * s];
});
// 칸 가운데를 정확히 노렸을 때. 목표 범위는 설계 문서(2026-12-13) 값의 ±5%p쯤
const GOAL = { 개: [0.75, 0.85], 걸: [0.58, 0.68], 윷: [0.17, 0.27], 빽도: [0.13, 0.23], 모: [0.08, 0.16] };
const aimed = Object.keys(GOAL).map((name) => {
  const p = F.aimPoint(name), v = aimAt(p.x, p.y);
  return [name, tally(() => v)];
});

const pct = (x) => (x * 100).toFixed(1).padStart(5) + '%';
console.log(`시행 ${N}번씩 (흔들림 방향 ±${F.WOBBLE_ANGLE}, 세기 ±${F.WOBBLE_POWER * 100}%)`);
console.log('         ' + NAMES.map((n) => n.padStart(5)).join(' '));
for (const [label, t] of [['무작위', random], ...aimed.map(([n, t]) => [`${n} 겨냥`, t])]) {
  console.log(label.padEnd(7) + NAMES.map((n) => pct(t[n]).padStart(6)).join(' '));
}

const most = NAMES.reduce((a, b) => (random[a] >= random[b] ? a : b));
const checks = [
  ['무작위: 도가 가장 많다', most === '도'],
  ['무작위: 낙 ≤ 22%', random['낙'] <= 0.22],
  ...aimed.map(([n, t]) => [`${n} 겨냥: ${n} ${GOAL[n].map((x) => Math.round(x * 100)).join('~')}%`, t[n] >= GOAL[n][0] && t[n] <= GOAL[n][1]]),
];
const bad = checks.filter(([, ok]) => !ok);
for (const [m] of bad) console.error('FAIL', m);
if (bad.length) process.exit(1);
console.log('OK: 튕기기 분포 목표 충족');
