// 딱지치기: 판정식·AI(TtakjiCore, DOM 없음)와 화면(TtakjiGame, 캔버스).
// 판정: 친 위치(바닥 딱지 기준 가장자리까지의 거리)와 세기로 뒤집힐 확률을 정하고, 난수 하나로 결과를 정한다.
// 온라인에서는 난수만 서버가 정하고(worker/ttakji.mjs) 판정은 양쪽 브라우저가 이 식으로 똑같이 한다.
export const TtakjiCore = (() => {
    const BOARD = 400;            // 가상 판 (화면 크기와 상관없이 이 좌표로 계산)
    const CENTER = BOARD / 2;
    const TILE = 140;             // 바닥 딱지 한 변
    const MAX_CHANCE = 0.92;
    // 바닥 딱지 각도: 몇 번째로 놓인 딱지인가(k)로 정한다 → 온라인 양쪽이 항상 같다
    const ANGLES = [-8, 12, -15, 5, 18, -3, 10, -12, 7, -18];
    const tileAngle = (k) => ANGLES[((k % ANGLES.length) + ANGLES.length) % ANGLES.length];

    // 위치 점수: 가운데 0, 가장자리 1, 바깥 > 1. 가장자리 바로 안쪽(0.85~1)이 가장 잘 뒤집히고,
    // 살짝 바깥은 바람으로만, 1.6을 넘으면 헛손질. (오목보드의 판정 규칙이지 실제 물리값이 아니다)
    const EDGE = [[0, 0.12], [0.5, 0.3], [0.85, 1], [1, 1], [1.15, 0.6], [1.6, 0]];
    function edgeScore(m) {
        if (m >= 1.6) return 0;
        for (let i = 1; i < EDGE.length; i++) {
            const [a, ea] = EDGE[i - 1], [b, eb] = EDGE[i];
            if (m <= b) return ea + (eb - ea) * (m - a) / (b - a);
        }
        return 0;
    }

    // 들뜬 변: 놓일 때마다 한 변이 살짝 떠 있고, 그쪽으로 그림자가 넓게 진다. 각도처럼 k로 정해 온라인 양쪽이 같다.
    // 변 번호(딱지 기준 좌표의 바깥 방향): 0 = +u, 1 = -u, 2 = +v, 3 = -v
    // 딱지를 대각선으로 네 조각 냈을 때 들뜬 변 쪽 조각(바깥 포함)을 치면 그대로, 나머지 세 조각은 0.65배.
    const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const LIFTS = [0, 2, 1, 3, 2, 0, 3];
    const liftSide = (k) => LIFTS[((k % LIFTS.length) + LIFTS.length) % LIFTS.length];
    const OTHER_SIDE = 0.65;

    // 판 좌표 → 바닥 딱지 기준 좌표 (u, v)
    function local(k, x, y) {
        const t = tileAngle(k) * Math.PI / 180, dx = x - CENTER, dy = y - CENTER;
        return [dx * Math.cos(t) + dy * Math.sin(t), -dx * Math.sin(t) + dy * Math.cos(t)];
    }
    const sideOf = (u, v) => (Math.abs(u) >= Math.abs(v) ? (u >= 0 ? 0 : 1) : (v >= 0 ? 2 : 3));

    // 바닥 딱지 기준 거리 m (가운데 0, 가장자리 1)
    function edgeDistance(k, x, y) {
        const [u, v] = local(k, x, y);
        return Math.max(Math.abs(u), Math.abs(v)) / (TILE / 2);
    }

    function flipChance(k, x, y, power) {
        const p = Math.max(0, Math.min(1, power));
        const [u, v] = local(k, x, y);
        const m = Math.max(Math.abs(u), Math.abs(v)) / (TILE / 2);
        const side = sideOf(u, v) === liftSide(k) ? 1 : OTHER_SIDE;
        return Math.min(MAX_CHANCE, MAX_CHANCE * edgeScore(m) * side * Math.pow(p, 1.5));
    }

    const resolve = (k, x, y, power, roll) => roll < flipChance(k, x, y, power);

    const num = (v) => typeof v === 'number' && Number.isFinite(v);
    const isValidShot = (x, y, power) =>
        num(x) && num(y) && num(power) && x >= 0 && x <= BOARD && y >= 0 && y <= BOARD && power >= 0 && power <= 1;

    // AI: 판정식은 사람과 같고 들뜬 변을 알아보는지와 조준·세기의 정확도로 난이도를 나눈다
    // (목표 성공률 쉬움 25% / 보통 50% / 어려움 75%).
    // 쉬움은 들뜬 변을 신경 쓰지 않고 딱지 위 아무 곳을, 보통은 절반쯤만 들뜬 변을, 어려움은 늘 들뜬 변의
    // 가장자리 바로 안쪽(0.92)을 노린다. see = 들뜬 변을 노리는 비율.
    const AIM = { normal: { sd: 0.2, pm: 0.86, ps: 0.1, see: 0.5 }, hard: { sd: 0.12, pm: 0.92, ps: 0.05, see: 1 } };
    const gauss = (rng) => {
        let u = 0, v = 0;
        while (!u) u = rng();
        while (!v) v = rng();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    function aiShot(level, k, rng = Math.random) {
        const h = TILE / 2;
        let u, v, power;
        if (!AIM[level]) {
            u = (rng() * 2 - 1) * h; v = (rng() * 2 - 1) * h;
            power = 0.42 + rng() * 0.5;
        } else {
            const c = AIM[level], d = h * 0.92, along = (rng() * 2 - 1) * h * 0.7;
            const [nu, nv] = SIDES[rng() < c.see ? liftSide(k) : Math.floor(rng() * 4)];
            u = nu * d - nv * along + gauss(rng) * c.sd * h;
            v = nv * d + nu * along + gauss(rng) * c.sd * h;
            power = clamp(c.pm + gauss(rng) * c.ps, 0, 1);
        }
        const t = tileAngle(k) * Math.PI / 180;
        return {
            x: clamp(CENTER + u * Math.cos(t) - v * Math.sin(t), 0, BOARD),
            y: clamp(CENTER + u * Math.sin(t) + v * Math.cos(t), 0, BOARD),
            power,
        };
    }

    return { BOARD, CENTER, TILE, MAX_CHANCE, OTHER_SIDE, tileAngle, liftSide, edgeDistance, flipChance, resolve, isValidShot, aiShot };
})();

