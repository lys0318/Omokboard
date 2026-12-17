import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import * as Dk from '../yut-dokkaebi.mjs';

async function connect(code, token) {
  const res = await SELF.fetch(`https://example.com/api/room/${code}`, { headers: { Upgrade: 'websocket', Origin: 'https://example.com' } });
  const ws = res.webSocket;
  ws.accept();
  ws.send(JSON.stringify({ type: 'join', token }));
  const queue = [], waiters = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (waiters.length) waiters.shift()(msg); else queue.push(msg);
  });
  const next = () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((r) => waiters.push(r)));
  let first = await next();
  while (first.type !== 'joined' && first.type !== 'error') first = await next();
  return { ws, next, first, send: (m) => ws.send(JSON.stringify(m)) };
}

async function until(conn, type) {
  for (;;) { const m = await conn.next(); if (m.type === type) return m; }
}

// 2명이 모여 시작한 판. 두 사람 모두 start 메시지를 받아 둔다.
async function started(rule = 'dokkaebi') {
  const res = await SELF.fetch('https://example.com/api/room', {
    method: 'POST', body: JSON.stringify({ gameId: 'yut', initialState: { rule } }),
  });
  const { code, token } = await res.json();
  const a = await connect(code, token);
  const b = await connect(code);
  a.send({ type: 'start' });
  const start = await until(a, 'start');
  await until(b, 'start');
  return { a, b, start, code };
}

const NAMES = ['빽도', '도', '개', '걸', '윷', '모'];

describe('도깨비 윷 방: 도깨비 칸', () => {
  it('시작하면 도깨비 칸 5~6개가 state.nodes로 온다, 금지 칸 없음', async () => {
    const { start } = await started();
    expect(start.state.rule).toBe('dokkaebi');
    expect([5, 6]).toContain(start.state.nodes.length);
    for (const n of start.state.nodes) expect(Dk.DOKKAEBI_CANDIDATES).toContain(n);
  });

  it('기본 윷 방에는 도깨비 칸이 없다', async () => {
    const { start } = await started('basic');
    expect(start.state.nodes).toBeUndefined();
  });

  it('재대결하면 도깨비 칸을 다시 뽑는다', async () => {
    const { a, b, start } = await started();
    const seen = new Set([start.state.nodes.join(',')]);
    for (let i = 0; i < 20 && seen.size < 2; i++) {
      a.send({ type: 'rematch' });
      await until(b, 'rematch_wait');
      b.send({ type: 'rematch' });
      const m = await until(a, 'rematch_start');
      await until(b, 'rematch_start');
      seen.add(m.state.nodes.join(','));
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('도깨비 윷 방: 튕기기·주머니', () => {
  it('flick은 모두에게 같은 결과를 보내고 차례는 그대로', async () => {
    const { a, b } = await started();
    a.send({ type: 'flick', vx: 3, vy: -20, seq: 1 });
    const toA = await a.next();
    expect(await b.next()).toEqual(toA);
    expect(toA).toMatchObject({ type: 'flick', seq: 1, turn: 'black' });
    if (toA.result !== null) expect(NAMES).toContain(toA.result.name);
    expect(Dk.simulate(toA.vx, toA.vy).result).toEqual(toA.result);
  });

  it('범위 밖 flick은 BAD_FLICK, 차례가 아니면 NOT_YOUR_TURN', async () => {
    const { a, b } = await started();
    a.send({ type: 'flick', vx: 0, vy: -1, seq: 1 });
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'BAD_FLICK', seq: 0 });
    a.send({ type: 'flick', vx: '3', vy: -20, seq: 1 });
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'BAD_FLICK' });
    b.send({ type: 'flick', vx: 0, vy: -20, seq: 1 });
    expect(await b.next()).toMatchObject({ type: 'rejected', reason: 'NOT_YOUR_TURN' });
    a.send({ type: 'flick', vx: 0, vy: -20, seq: 5 });
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'SEQ_MISMATCH' });
  });

  it('기본 윷 방이면 NOT_DOKKAEBI', async () => {
    const { a } = await started('basic');
    a.send({ type: 'flick', vx: 0, vy: -20, seq: 1 });
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'NOT_DOKKAEBI' });
    a.send({ type: 'draw', seq: 1 });
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'NOT_DOKKAEBI' });
  });

  it('주머니에 도착하기 전에는 카드를 뽑지 못한다', async () => {
    const { a } = await started();
    a.send({ type: 'draw', seq: 1 });
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'BAD_PHASE' });
  });

  async function atPouch() {
    const game = await started();
    await runInDurableObject(env.ROOM.get(env.ROOM.idFromName(game.code)), async (_, st) => {
      const state = await st.storage.get('state');
      await st.storage.put('state', { ...state, pouch: state.nodes[0], phase: 'pouch' });
    });
    return game;
  }

  it('draw는 CARDS의 id 하나를 보낸다', async () => {
    const { a, b } = await atPouch();
    a.send({ type: 'draw', seq: 1 });
    const m = await a.next();
    expect(m).toMatchObject({ type: 'card', seq: 1, turn: 'black' });
    expect(Dk.CARDS.map((c) => c.id)).toContain(m.card);
    expect(await b.next()).toEqual(m);
  });

  it('판이 움직이지 않고 다시 draw하면(새로고침 등) 같은 카드를 다시 준다', async () => {
    const { a, b } = await atPouch();
    const cards = new Set();
    for (let seq = 1; seq <= 6; seq++) {
      a.send({ type: 'draw', seq });
      const m = await a.next();
      await b.next();
      cards.add(m.card);
    }
    expect(cards.size).toBe(1);
  });

  it('재대결하면 쥐고 있던 카드를 버린다(새 판 seq가 겹쳐도 옛 카드가 나오지 않게)', async () => {
    const { a, b, code } = await atPouch();
    a.send({ type: 'draw', seq: 1 });
    await a.next(); await b.next();
    a.send({ type: 'rematch' });
    await until(b, 'rematch_wait');
    b.send({ type: 'rematch' });
    await until(a, 'rematch_start');
    await until(b, 'rematch_start');
    const stub = env.ROOM.get(env.ROOM.idFromName(code));
    await runInDurableObject(stub, async (_i, st) => expect(await st.storage.get('heldCard')).toBeNull());
  });
});
