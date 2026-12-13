// 도깨비 윷 공용 규칙: 멍석 과녁 튕기기, 도깨비 칸, 도깨비 주머니.
// 서버(worker/yut-room.js)·브라우저(yut.html)·검사 스크립트가 같은 파일을 쓴다.
// 결과가 기기마다 같도록 삼각함수·제곱근 없이 사칙연산만 쓴다.

export const MAT = 800;                 // 멍석 한 변(단위). 원점은 왼쪽 위
export const START = { x: 400, y: 760 }; // 윷가락을 놓는 자리(아래 가운데)
export const FRICTION = 0.96;
export const MIN_SPEED = 0.2;           // 알까기와 같다
export const VMIN = 2;
// 실측(scripts/yut-flick-stats.mjs)으로 맞춘 값. 개·걸 칸은 크고 가까워서 손떨림이 작으면 거의 다 맞는다.
export const VMAX = 32;
export const WOBBLE_ANGLE = 0.24;       // 손떨림: 방향(라디안 근사)
export const WOBBLE_POWER = 0.32;       // 손떨림: 세기 비율
export const MAX_FRAMES = 2000;

export const RESULTS = {
  빽도: { v: -1, name: '빽도' },
  도: { v: 1, name: '도' },
  개: { v: 2, name: '개' },
  걸: { v: 3, name: '걸' },
  윷: { v: 4, name: '윷' },
  모: { v: 5, name: '모' },
};

// 네모칸 다섯 개(모 < 빽도 < 윷 < 걸 < 개). 여기 안 들어간 멍석은 모두 도다.
const square = (name, cx, cy, side) => ({ name, x0: cx - side / 2, y0: cy - side / 2, x1: cx + side / 2, y1: cy + side / 2 });
export const ZONES = [
  square('모', 350, 90, 130),
  square('빽도', 170, 215, 140),
  square('윷', 625, 195, 155),
  square('걸', 605, 445, 170),
  square('개', 205, 470, 190),
];

// 그 결과를 노릴 때 겨눌 자리. 도는 네모칸이 없는 출발 자리 바로 위
export function aimPoint(name) {
  const z = ZONES.find((r) => r.name === name);
  return z ? { x: (z.x0 + z.x1) / 2, y: (z.y0 + z.y1) / 2 } : { x: START.x, y: 600 };
}

const offMat = (x, y) => x < 0 || y < 0 || x > MAT || y > MAT;

// 멈춘 자리의 결과. null이면 낙(멍석 밖)
export function zoneAt(x, y) {
  if (offMat(x, y)) return null;
  const z = ZONES.find((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1);
  return RESULTS[z ? z.name : '도'];
}

// 서버가 믿을 수 있는 튕김인지(신뢰 경계). 숫자가 아니거나 범위 밖이면 거절
export function isValidFlick(vx, vy) {
  if (typeof vx !== 'number' || typeof vy !== 'number' || !Number.isFinite(vx) || !Number.isFinite(vy)) return false;
  const s = vx * vx + vy * vy;
  return s >= VMIN * VMIN && s <= VMAX * VMAX * (1 + 1e-9);
}

// 손떨림. r1·r2는 [0,1) 난수(서버가 뽑는다). 작은 각 회전 근사라 삼각함수가 없다
export function wobble(vx, vy, r1, r2) {
  const a = (2 * r1 - 1) * WOBBLE_ANGLE;
  const k = 1 + (2 * r2 - 1) * WOBBLE_POWER;
  return { vx: (vx - a * vy) * k, vy: (vy + a * vx) * k };
}

// START에서 (vx, vy)로 튕긴 윷가락이 멈추는 자리. onStep(x, y)은 그리기용
export function simulate(vx, vy, onStep) {
  let x = START.x, y = START.y, frames = 0;
  while (frames < MAX_FRAMES) {
    x += vx; y += vy; frames++;
    onStep?.(x, y);
    if (offMat(x, y)) return { x, y, frames, result: null };
    vx *= FRICTION; vy *= FRICTION;
    if (vx * vx + vy * vy < MIN_SPEED * MIN_SPEED) break;
  }
  return { x, y, frames, result: zoneAt(x, y) };
}

// 도깨비 칸 후보: 1~24번 중 모서리·가운데(5·10·15·22번)를 뺀 20칸
export const DOKKAEBI_CANDIDATES = Array.from({ length: 24 }, (_, i) => i + 1)
  .filter((n) => ![5, 10, 15, 22].includes(n));

export function placeDokkaebi(rand) {
  const count = rand() < 0.5 ? 5 : 6;
  const pool = [...DOKKAEBI_CANDIDATES];
  // 첫 변(1~4, 후보의 앞 네 칸)에 한 칸은 둔다: 말이 절반은 여기 멈춰서, 없으면 주머니가 거의 안 열린다
  const out = pool.splice(Math.floor(rand() * 4), 1);
  while (out.length < count) out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  return out.sort((a, b) => a - b);
}

// 도깨비 주머니 카드와 뽑힐 가중치
export const CARDS = [
  { id: 'again', w: 3 }, { id: 'fwd2', w: 3 }, { id: 'back1', w: 2 }, { id: 'swap', w: 2 },
  { id: 'shield', w: 2 }, { id: 'leader', w: 2 },
  { id: 'trap', w: 2 }, { id: 'trapStrong', w: 1 }, { id: 'dud', w: 2 },
];
const CARD_TOTAL = CARDS.reduce((s, c) => s + c.w, 0);

// r은 [0,1) 난수. 가중치를 누적해 고른다
export function drawCard(r) {
  let acc = r * CARD_TOTAL;
  for (const c of CARDS) { if (acc < c.w) return c.id; acc -= c.w; }
  return CARDS[CARDS.length - 1].id;
}
