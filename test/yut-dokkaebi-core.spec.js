import { describe, it, expect } from 'vitest';
import * as F from '../yut-dokkaebi.mjs';

describe('도깨비 윷: 멍석 튕기기', () => {
  it('같은 입력이면 같은 결과', () => {
    const a = F.simulate(3, -25), b = F.simulate(3, -25);
    expect(b).toEqual(a);
    expect(a.frames).toBeGreaterThan(0);
  });

  it('세기 0에 가까우면 도', () => {
    expect(F.simulate(0, -2).result.name).toBe('도');
  });

  it('너무 세면 낙', () => {
    expect(F.simulate(0, -36).result).toBeNull();
  });

  it('onStep은 프레임마다 위치를 받는다', () => {
    const steps = [];
    const r = F.simulate(0, -10, (x, y) => steps.push([x, y]));
    expect(steps.length).toBe(r.frames);
    expect(steps.at(-1)).toEqual([r.x, r.y]);
  });

  it('isValidFlick: 세기 범위와 숫자 검사', () => {
    expect(F.isValidFlick(0, -1.9)).toBe(false); // 톡 친 것
    expect(F.isValidFlick(0, -2)).toBe(true);
    expect(F.isValidFlick(0, -32)).toBe(true); // VMAX
    expect(F.isValidFlick(0, -32.1)).toBe(false);
    expect(F.isValidFlick(30, -30)).toBe(false); // VMAX 초과
    expect(F.isValidFlick(NaN, 1)).toBe(false);
    expect(F.isValidFlick('3', 1)).toBe(false);
    expect(F.isValidFlick(Infinity, 0)).toBe(false);
  });

  it('wobble: 가운데 난수면 그대로, 끝 난수면 세기가 커진다', () => {
    expect(F.wobble(0, -20, 0.5, 0.5)).toEqual({ vx: 0, vy: -20 });
    const w = F.wobble(0, -20, 1, 1);
    expect(w.vx * w.vx + w.vy * w.vy).toBeGreaterThan(400);
  });

  it('구역: 네모칸 5개, 크기는 모 < 빽도 < 윷 < 걸 < 개, 멍석 안에서 서로 안 겹친다', () => {
    const size = (n) => { const z = F.ZONES.find((r) => r.name === n); expect(z.y1 - z.y0).toBe(z.x1 - z.x0); return z.x1 - z.x0; };
    expect(F.ZONES).toHaveLength(5);
    expect(['모', '빽도', '윷', '걸', '개'].map(size)).toEqual([130, 140, 155, 170, 190]);
    for (const a of F.ZONES) {
      expect(a.x0 >= 0 && a.y0 >= 0 && a.x1 <= F.MAT && a.y1 <= F.MAT).toBe(true);
      for (const b of F.ZONES) if (a !== b) expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true);
    }
  });

  it('zoneAt: 네모칸 안은 그 이름, 나머지 멍석은 모두 도, 밖은 낙', () => {
    for (const z of F.ZONES) { const p = F.aimPoint(z.name); expect(F.zoneAt(p.x, p.y).name).toBe(z.name); }
    const d = F.aimPoint('도');
    for (const [x, y] of [[d.x, d.y], [5, 5], [795, 5], [400, 300], [400, 760], [5, 795]]) expect(F.zoneAt(x, y).name).toBe('도');
    expect(F.zoneAt(-1, 400)).toBeNull();
    expect(F.zoneAt(400, 801)).toBeNull();
  });
  // node scripts/yut-flick-stats.mjs --golden 의 출력. 물리(마찰·멈춤·구역)가 실수로 바뀌면 여기서 걸린다.
  it('기준 입력의 결과가 바뀌지 않는다', () => {
    const GOLDEN = [
      { vx: 0, vy: -2, x: 400, y: 714.8801175992103, frames: 57, name: '도' },
      { vx: 0, vy: -9, x: 400, y: 539.8492929814413, frames: 94, name: '도' },
      { vx: -8, vy: -12, x: 202.7511195609997, y: 464.12667934149994, frames: 105, name: '개' },
      { vx: 8.4, vy: -12.8, x: 607.337796623211, y: 444.0566908598679, frames: 107, name: '걸' },
      { vx: -9.3, vy: -22, x: 169.38117178324373, y: 214.45008378831832, frames: 118, name: '빽도' },
      { vx: 9.1, vy: -22.8, x: 625.6592835239235, y: 194.61190501698442, frames: 118, name: '윷' },
      { vx: -2, vy: -27, x: 350.35792266641306, y: 89.83195599657437, frames: 121, name: '모' },
      { vx: 0, vy: -36, x: 400, y: -2.368060724428889, frames: 46, name: null },
    ];
    for (const g of GOLDEN) {
      const r = F.simulate(g.vx, g.vy);
      expect({ x: r.x, y: r.y, frames: r.frames, name: r.result?.name ?? null }).toEqual({ x: g.x, y: g.y, frames: g.frames, name: g.name });
    }
  });
});

describe('도깨비 윷: 도깨비 칸과 주머니', () => {
  it('placeDokkaebi: 금지 칸 없음, 5~6칸, 겹치지 않음, 오름차순', () => {
    let i = 0;
    const rand = () => ((i = (i * 9301 + 49297) % 233280) / 233280);
    for (let n = 0; n < 1000; n++) {
      const nodes = F.placeDokkaebi(rand);
      expect([5, 6]).toContain(nodes.length);
      expect(new Set(nodes).size).toBe(nodes.length);
      for (const x of nodes) expect(F.DOKKAEBI_CANDIDATES).toContain(x);
      expect([...nodes].sort((a, b) => a - b)).toEqual(nodes);
      expect(nodes[0]).toBeLessThanOrEqual(4); // 첫 변(1~4)에 적어도 한 칸
    }
    expect(F.DOKKAEBI_CANDIDATES).toHaveLength(20);
    for (const banned of [0, 5, 10, 15, 22]) expect(F.DOKKAEBI_CANDIDATES).not.toContain(banned);
  });

  it('drawCard: 양 끝과 가중치 비율', () => {
    expect(F.drawCard(0)).toBe('again');
    expect(F.drawCard(0.999)).toBe('dud');
    const w = Object.fromEntries(F.CARDS.map((c) => [c.id, c.w]));
    expect([w.trap, w.trapStrong]).toEqual([2, 1]);
    const total = F.CARDS.reduce((s, c) => s + c.w, 0);
    const count = Object.fromEntries(F.CARDS.map((c) => [c.id, 0]));
    const N = 10000;
    for (let k = 0; k < N; k++) count[F.drawCard((k + 0.5) / N)]++;
    for (const c of F.CARDS) expect(Math.abs(count[c.id] / N - c.w / total)).toBeLessThan(0.02);
  });
});
