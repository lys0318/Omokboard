// 볼링의 물리·점수·AI. 화면과 관계없는 계산만 둔다. 점검: scripts/bowling-check.mjs
// 단위는 인치쯤: 레인 폭 42, 앞핀까지 400. x는 오른쪽, y는 핀 쪽.
// 온라인에서 서버와 두 브라우저가 같은 답을 내도록 사칙연산과 제곱근만 쓴다.
export const LANE = 21, FAR = 400, END = 460, DT = 1 / 240, TMAX = 6;
export const BALL_R = 4.3, SIDE = 17; // SIDE: 가운데에서 좌우로 설 수 있는 거리
export const VMIN = 175, VMAX = 345;
const PIN_R = 2.4, BALL_M = 4.4, HOOK = 60; // HOOK: 회전 1일 때 옆으로 끄는 힘
const FALL_R = 1.5, E_BALL = 0.55, E_PIN = 0.7; // FALL_R: 누운 핀이 더 차지하는 넓이, E: 튕기는 정도
const SPOTS = [[0, 0], [-6, 1], [6, 1], [-12, 2], [0, 2], [12, 2], [-18, 3], [-6, 3], [6, 3], [18, 3]].map(([x, r]) => ({ x, y: FAR + r * 10.4 }));

const len = (x, y) => Math.sqrt(x * x + y * y);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// 앞쪽 레인은 기름이 있어 미끄러지고, 뒤로 갈수록 회전이 먹는다
const grip = (y) => { const t = clamp((y / FAR - 0.2) / 0.55, 0, 1); return t * t * (3 - 2 * t); };

// ─── 익스트림 조건 ───
// 프레임마다 하나. 두 사람이 같은 조건으로 친다
export const KINDS = ['cones', 'tilt', 'hole', 'small', 'ice'];
export const CONE_R = 2.6;
const CONE_M = 3, ICE_SPIN = 0.12, ICE_SLIDE = 30; // ICE_SPIN: 얼음에서 남는 회전, ICE_SLIDE: 얼음에서 핀이 느려지는 정도

export function newCond(kind, rnd = Math.random) {
    const side = rnd() < 0.5 ? -1 : 1, from = (a, b) => a + rnd() * (b - a);
    if (kind === 'cones') return { kind, at: [{ x: side * from(1, 8), y: from(170, 210) }, { x: -side * from(1, 8), y: from(270, 310) }] };
    if (kind === 'tilt') return { kind, slope: side * from(8, 14) };
    if (kind === 'hole') return { kind, x: from(-6, 8), y: from(210, 300), r: 7 };
    return { kind };
}

// n프레임의 조건. 다섯 가지를 한 번씩 섞어 쓰고, 같은 조건이 잇달아 나오지 않는다
export function newConds(n, rnd = Math.random) {
    const out = [];
    while (out.length < n) {
        const bag = KINDS.map((k) => [rnd(), k]).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
        if (bag[0] === out.at(-1)?.kind) bag.push(bag.shift());
        out.push(...bag.map((k) => newCond(k, rnd)));
    }
    return out.slice(0, n);
}

// ─── 물리 ───
export const newPins = (rnd = Math.random) => SPOTS.map((s, i) => ({ i, x: s.x + (rnd() - 0.5) * 0.5, y: s.y + (rnd() - 0.5) * 0.5, vx: 0, vy: 0, down: false, t: 0 }));

// x에 서서 앞핀 줄의 to를 겨눠 던진 공. 회전으로 밀릴 만큼 미리 반대쪽으로 보낸다.
// 익스트림 조건(cond)이 공을 밀거나 회전을 막는 만큼은 봐주지 않는다. 던지는 사람이 읽고 맞춰야 한다
export function launch(x, to, v, spin, cond = null) {
    let side = 0, vx = 0, t = 0;
    for (let y = 0; y < FAR - 4; y += v * DT, t += DT) { vx += spin * HOOK * grip(y) * DT; side += vx * DT; }
    return { x, y: 0, vx: (clamp(to, -34, 34) - x - side) / t, vy: v, spin, gutter: 0, hit: false, t: 0, cond, fell: 0,
        r: cond?.kind === 'small' ? 2.9 : BALL_R, m: cond?.kind === 'small' ? 2 : BALL_M, cones: cond?.at?.map((c) => ({ ...c, vx: 0, vy: 0 })) ?? [] };
}

function moveBall(b) {
    const c = b.cond;
    if (b.fell) return;
    if (!b.gutter) {
        if (!b.hit) b.vx += b.spin * HOOK * grip(b.y) * DT * (c?.kind === 'ice' ? ICE_SPIN : 1);
        if (c?.kind === 'tilt') b.vx += c.slope * DT;
        if (c?.kind === 'hole' && len(b.x - c.x, b.y - c.y) < c.r - 1) { b.fell = b.t; return; }
        if (Math.abs(b.x) > LANE) { b.gutter = Math.sign(b.x); b.vx = 0; }
    } else b.x += (b.gutter * (LANE + 4.6) - b.x) * 0.06;
    b.x += b.vx * DT;
    b.y += b.vy * DT;
}

const radius = (p) => PIN_R + (p.down ? FALL_R * Math.min(1, p.t / 0.1) : 0);

// 두 원의 충돌. 부딪힌 세기를 돌려준다
function bump(a, ma, b, mb, e, ra, rb) {
    const dx = b.x - a.x, dy = b.y - a.y, d = len(dx, dy) || 0.001, over = ra + rb - d;
    if (over <= 0) return 0;
    const nx = dx / d, ny = dy / d, rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    a.x -= nx * over * mb / (ma + mb); a.y -= ny * over * mb / (ma + mb);
    b.x += nx * over * ma / (ma + mb); b.y += ny * over * ma / (ma + mb);
    if (rel <= 0) return 0;
    const j = (1 + e) * rel / (1 / ma + 1 / mb);
    a.vx -= j * nx / ma; a.vy -= j * ny / ma;
    b.vx += j * nx / mb; b.vy += j * ny / mb;
    return rel;
}

// DT만큼 한 걸음. onHit(핀, 세기)은 소리와 넘어지는 모양에 쓴다
export function step(b, pins, onHit) {
    b.t += DT;
    if (b.y < END + 20) moveBall(b);
    const live = pins.filter((p) => p.y < END + 14);
    const push = (p, power) => { if (power > 6) { onHit?.(p, power); p.down = true; } };
    for (const c of b.cones) {
        if (!b.gutter) { const w = bump(b, b.m, c, CONE_M, 0.4, b.r, CONE_R); if (w) onHit?.(c, w); }
        const s = len(c.vx, c.vy), cut = Math.max(0, s - 420 * DT) / (s || 1);
        c.vx *= cut; c.vy *= cut;
        c.x += c.vx * DT; c.y += c.vy * DT;
    }
    if (!b.gutter && b.y > FAR - 12 && b.y < END + 20) for (const p of live) {
        const w = bump(b, b.m, p, 1, E_BALL, b.r, radius(p));
        if (w) { b.hit = true; push(p, w); }
    }
    for (let i = 0; i < live.length; i++) for (let k = i + 1; k < live.length; k++) {
        const p = live[i], q = live[k];
        if (!p.down && !q.down) continue;
        const w = bump(p, 1, q, 1, E_PIN, radius(p), radius(q));
        if (w) { push(p, w); push(q, w); }
    }
    for (const p of live) {
        if (!p.down) { p.vx = p.vy = 0; continue; }
        p.t += DT;
        const s = len(p.vx, p.vy), cut = Math.max(0, s - (b.cond?.kind === 'ice' ? ICE_SLIDE : 70) * DT) / (s || 1); // 바닥에 쓸려 느려진다
        p.vx *= cut; p.vy *= cut;
        p.x += p.vx * DT; p.y += p.vy * DT;
        if (Math.abs(p.x) > LANE + 9 && p.x * p.vx > 0) p.vx *= -0.55; // 옆벽에 맞고 되튄다
    }
}

export const settled = (b, pins) => b.t > TMAX || (b.fell && b.t > b.fell + 0.7) || ((b.y > END || b.vy < 8) && pins.every((p) => !p.down || p.y >= END + 14 || len(p.vx, p.vy) < 4));

// 한 번 던진 결과를 끝까지 계산한다. pins가 바뀐다
export function roll(shot, pins, cond) {
    const b = launch(shot.x, shot.to, shot.v, shot.spin, cond);
    while (!settled(b, pins)) step(b, pins);
    return b;
}

// ─── 점수 ───
// 한 사람의 기록 f: 프레임마다 던질 때 넘어진 핀 수. [[10], [9, 1], ...]
export const newFrames = (n) => Array.from({ length: n }, () => []);
export const isDone = (f, i) => {
    const r = f[i];
    return i < f.length - 1 ? r[0] === 10 || r.length === 2 : r.length === 3 || (r.length === 2 && r[0] + r[1] < 10);
};
export const frameNow = (f) => f.findIndex((_, i) => !isDone(f, i)); // 다 쳤으면 -1

// 점수판 기호: X 스트라이크, / 스페어, - 하나도 못 넘어뜨림
export function marks(r) {
    let left = 10, first = true;
    return r.map((n) => {
        if (n === left) { const m = first ? 'X' : '/'; left = 10; first = true; return m; }
        left -= n;
        first = false;
        return n ? String(n) : '-';
    });
}
export const freshRack = (r) => !r.length || ['X', '/'].includes(marks(r).at(-1)); // 핀 10개가 새로 서는 차례인가

// 프레임별 누적 점수. 스트라이크·스페어의 덤이 아직 안 나온 프레임은 null
export function totals(f) {
    const flat = f.flat();
    let k = 0, sum = 0, open = false;
    return f.map((r, i) => {
        const need = i === f.length - 1 ? r.length : r[0] === 10 || r[0] + r[1] === 10 ? 3 : 2, balls = flat.slice(k, k + need);
        k += r.length;
        if (open || !isDone(f, i) || balls.length < need) { open = true; return null; }
        return (sum += balls.reduce((a, b) => a + b));
    });
}

// 첫 공 뒤에 맨 앞 핀이 없고, 남은 핀이 서로 떨어져 있으면 스플릿. left: 남은 핀 번호(0이 맨 앞)
export function isSplit(left) {
    if (left.length < 2 || left.includes(0)) return false;
    const near = (a, b) => { const x = Math.abs(SPOTS[a].x - SPOTS[b].x), y = Math.abs(SPOTS[a].y - SPOTS[b].y); return x === 0 || (x === 6 && y > 5 && y < 15); };
    const seen = new Set([left[0]]);
    for (const a of seen) for (const b of left) if (near(a, b)) seen.add(b);
    return seen.size < left.length;
}

// 굴린 결과를 한 사람의 기록에 적고, 몇 개를 어떤 기호로 적었는지 돌려준다
export function record({ f, splits }, pins) {
    const i = frameNow(f), r = f[i], first = freshRack(r), up = pins.filter((p) => !p.down), n = pins.length - up.length;
    r.push(n);
    const split = first && isSplit(up.map((p) => p.i));
    if (split) splits.push(`${i}.${r.length - 1}`);
    return { n, mark: marks(r).at(-1), split, done: isDone(f, i) };
}

// ─── 손 떨림과 AI ───
// 겨눈 곳에서 최대 most만큼 빗나간다. 조금 빗나가는 일이 많고 크게 빗나가는 일은 드물다
export const shake = (to, most, rnd = Math.random) => to + (rnd() + rnd() - 1) * most;
export const PULL_SHAKE = 6; // "당겨서 조준"의 떨림

// 난이도: 손 떨림(shake)과, 남은 핀을 칠 때 머릿속으로 던져 보는 자리 수(tries)
const LEVELS = {
    easy: { shake: 32, tries: 1, spin: 0, v: 230 },
    normal: { shake: 18, tries: 5, spin: -0.4, v: 260 },
    hard: { shake: 8, tries: 15, spin: -0.8, v: 300 },
};
// AI가 던질 값. pins: 서 있는 핀
export function aim(level, pins, rnd = Math.random, cond = null) {
    const { shake: most, tries, spin, v } = LEVELS[level];
    const first = pins.length === 10;
    const shot = { x: (first ? 4 - spin * 9 : 0) + (rnd() - 0.5) * 6, to: first ? 2.5 : pins[0].x, v: v + (rnd() - 0.5) * 30, spin: first ? spin : 0 };
    if (cond && tries > 1) { // 익스트림: 자리·방향·세기·회전을 바꿔 가며 던져 보고 가장 많이 넘어가는 것을 고른다
        let best = -1;
        for (let k = 0, s = { ...shot }; k < tries * 3; k++) {
            const after = pins.map((p) => ({ ...p }));
            roll(s, after, cond);
            const n = after.filter((p) => p.down).length;
            if (n > best) { best = n; Object.assign(shot, s); }
            s = { x: (rnd() - 0.5) * 2 * SIDE, to: pins[0].x + (rnd() - 0.5) * 36, v: 230 + rnd() * 110, spin: rnd() < 0.4 ? 0 : (rnd() - 0.5) * 2 };
        }
    } else if (!first && tries > 1) {
        const xs = pins.map((p) => p.x), from = Math.min(...xs) - 5, to = Math.max(...xs) + 5;
        let best = -1;
        for (let k = 0; k < tries; k++) {
            const at = from + (to - from) * k / (tries - 1), after = pins.map((p) => ({ ...p }));
            roll({ ...shot, to: at }, after);
            const n = after.filter((p) => p.down).length;
            if (n > best) { best = n; shot.to = at; }
        }
    }
    shot.to = shake(shot.to, most, rnd);
    return shot;
}
