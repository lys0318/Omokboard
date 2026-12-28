import { SELF, env, runInDurableObject, runDurableObjectAlarm } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';

// Cloudflare 무료 한도는 하루 100,000줄 저장이다(2026-12-28에 넘었다). 한 수에 몇 줄을 쓰는지 여기서 지킨다.
async function connect(code, token) {
  const res = await SELF.fetch(`https://example.com/api/room/${code}`, {
    headers: { Upgrade: 'websocket', Origin: 'https://example.com' },
  });
  const ws = res.webSocket;
  ws.accept();
  ws.send(JSON.stringify({ type: 'join', token }));
  const queue = [], waiters = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (waiters.length) waiters.shift()(msg); else queue.push(msg);
  });
  const next = () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((r) => waiters.push(r)));
  const until = async (type) => { for (;;) { const m = await next(); if (m.type === type) return m; } };
  return { ws, next, until, joined: await until('joined'), send: (m) => ws.send(JSON.stringify(m)) };
}

async function setup(gameId) {
  const res = await SELF.fetch('https://example.com/api/room', { method: 'POST', body: JSON.stringify({ gameId }) });
  const { code, token } = await res.json();
  const a = await connect(code, token);
  const b = await connect(code);
  return { a, b, stub: env.ROOM.get(env.ROOM.idFromName(code)), code };
}

// SQLite가 지금까지 바꾼 줄 수. 알람 예약도 한 줄로 잡힌다.
const rows = (stub) => runInDurableObject(stub, (_, state) =>
  state.storage.sql.exec('SELECT total_changes() AS n').one().n);

describe('저장하는 줄 수', () => {
  it('오목은 한 수에 한 줄만 쓴다', async () => {
    const { a, b, stub } = await setup('omok');
    const before = await rows(stub);
    for (let seq = 1; seq <= 6; seq++) {
      (seq % 2 ? a : b).send({ type: 'move', seq, move: { row: seq, col: seq * 2 } });
      await a.until('move');
      await b.until('move');
    }
    expect(await rows(stub) - before).toBe(6);
  });

  it('윷놀이는 던지기와 말 옮기기에 한 줄씩 쓴다', async () => {
    const { a, b, stub } = await setup('yut');
    a.send({ type: 'start' });
    await a.until('start');
    await b.until('start');
    const before = await rows(stub);
    a.send({ type: 'throw', seq: 1 });
    await a.until('throw');
    a.send({ type: 'move', seq: 2, move: {} });
    await a.until('move');
    expect(await rows(stub) - before).toBe(2);
  });

  it('딱지치기는 치기와 판정에 한 줄씩 쓴다', async () => {
    const { a, stub } = await setup('ttakji');
    const before = await rows(stub);
    a.send({ type: 'hit', seq: 1, x: 200, y: 200, power: 0.5 });
    await a.until('hit');
    a.send({ type: 'move', seq: 2, move: {} });
    await a.until('move');
    expect(await rows(stub) - before).toBe(2);
  });
});

describe('알람은 앞당길 때만 다시 건다', () => {
  it('먼저 울린 알람은 아무것도 넘기지 않고 다음 마감으로 다시 잡힌다', async () => {
    const { a, b, stub } = await setup('omok');
    a.send({ type: 'move', seq: 1, move: { row: 7, col: 7 } });
    await a.until('move');
    await b.until('move');
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const { alarm, deadline } = await runInDurableObject(stub, async (room, state) =>
      ({ alarm: await state.storage.getAlarm(), deadline: room.read().turnDeadline }));
    expect(alarm).toBe(deadline);
    b.send({ type: 'move', seq: 2, move: { row: 0, col: 0 } });
    expect(await b.next()).toMatchObject({ type: 'move', seq: 2, turn: 'black' }); // timeout이 끼지 않았다
  });
});

describe('배포 때 열려 있던 방', () => {
  it('항목별로 저장된 예전 방도 이어서 둘 수 있다', async () => {
    const { a, b, stub, code } = await setup('omok');
    a.send({ type: 'move', seq: 1, move: { row: 7, col: 7 } });
    await b.until('move');
    // 새 코드가 쓴 방을 예전 모양(항목마다 한 줄)으로 되돌린다
    await runInDurableObject(stub, async (room, state) => {
      const old = room.read();
      await state.storage.delete('room');
      await state.storage.put(old);
    });
    const back = await connect(code, b.joined.token);
    expect(back.joined).toMatchObject({ color: 'white', status: 'playing', seq: 1, turn: 'white' });
    expect(back.joined.state.board[7][7]).toBe('black');
    back.send({ type: 'move', seq: 2, move: { row: 0, col: 0 } });
    expect(await back.until('move')).toMatchObject({ seq: 2, turn: 'black' });
  });
});
