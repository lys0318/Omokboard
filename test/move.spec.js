import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';

// 메시지를 큐에 쌓아 순서대로 꺼내 쓰는 헬퍼.
async function connect(code, token) {
  const res = await SELF.fetch(`https://example.com/api/room/${code}`, {
    headers: { Upgrade: 'websocket', Origin: 'https://example.com' },
  });
  const ws = res.webSocket;
  ws.accept();
  ws.send(JSON.stringify({ type: 'join', token }));
  const queue = [];
  const waiters = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (waiters.length) waiters.shift()(msg);
    else queue.push(msg);
  });
  const next = () =>
    queue.length ? Promise.resolve(queue.shift()) : new Promise((r) => waiters.push(r));
  const joined = await next();
  return { ws, next, joined, send: msg => ws.send(JSON.stringify(msg)) };
}

async function setup() {
  const res = await SELF.fetch('https://example.com/api/room', {
    method: 'POST',
    body: JSON.stringify({ gameId: 'omok' }),
  });
  const { code, token } = await res.json();
  const a = await connect(code, token);
  const b = await connect(code);
  // 정원이 차면 서버가 먼저 있던 A에게 status:playing 을 보낸다. 소비해 둔다.
  await a.next();
  return { code, a, b };
}

describe('수 릴레이', () => {
  it('black의 수가 양쪽에 전달되고 turn이 넘어간다', async () => {
    const { a, b } = await setup();
    a.ws.send(JSON.stringify({ type: 'move', move: { cell: '7,7', state: { x: 1 } }, seq: 1 }));
    const toA = await a.next();
    const toB = await b.next();
    expect(toA.type).toBe('move');
    expect(toA.seq).toBe(1);
    expect(toA.turn).toBe('white');
    expect(toB.move.cell).toBe('7,7');
  });

  it('오목에서는 서버가 수와 차례, 종료 여부를 결정한다', async () => {
    const { a, b } = await setup();
    a.send({ type: 'move', move: { row: 7, col: 7, nextTurn: 'black', finished: true }, seq: 1 });
    const move = await b.next();
    expect(move).toMatchObject({ type: 'move', turn: 'white', result: null, move: { by: 'black' } });
    expect(move.move.state.board[7][7]).toBe('black');
    await a.next();
    a.send({ type: 'move', move: { row: 0, col: 0 }, seq: 2 });
    expect(await a.next()).toMatchObject({ reason: 'NOT_YOUR_TURN' });
  });

  it('재접속하면 서버가 마지막으로 승인한 칸을 복원한다', async () => {
    const { code, a, b } = await setup();
    a.send({ type: 'move', seq: 1, move: { row: 2, col: 3 } });
    await b.next();
    b.send({ type: 'move', seq: 2, move: { row: 4, col: 5, state: { last: [0, 0] } } });
    await b.next();
    const back = await connect(code, a.joined.token);
    expect(back.joined.state.last).toEqual([4, 5]);
  });

  it('남의 차례에 두면 rejected', async () => {
    const { b } = await setup();
    b.ws.send(JSON.stringify({ type: 'move', move: { cell: '7,7' }, seq: 1 }));
    const msg = await b.next();
    expect(msg.type).toBe('rejected');
    expect(msg.reason).toBe('NOT_YOUR_TURN');
  });

  it('이미 찬 칸이면 rejected', async () => {
    const { a, b } = await setup();
    a.ws.send(JSON.stringify({ type: 'move', move: { cell: '7,7' }, seq: 1 }));
    await a.next();
    await b.next();
    b.ws.send(JSON.stringify({ type: 'move', move: { cell: '7,7' }, seq: 2 }));
    const msg = await b.next();
    expect(msg.type).toBe('rejected');
    expect(msg.reason).toBe('CELL_TAKEN');
  });

  it('seq가 어긋나면 rejected + 현재 상태 동봉', async () => {
    const { a } = await setup();
    a.ws.send(JSON.stringify({ type: 'move', move: { cell: '7,7' }, seq: 99 }));
    const msg = await a.next();
    expect(msg.type).toBe('rejected');
    expect(msg.reason).toBe('SEQ_MISMATCH');
    expect(msg.seq).toBe(0);
  });
});

describe('온라인 대전 수명과 재접속', () => {
  it('대기 중인 방과 상대방이 끊긴 방에서는 수를 받지 않는다', async () => {
    const res = await SELF.fetch('https://example.com/api/room', {
      method: 'POST', body: JSON.stringify({ gameId: 'omok' }),
    });
    const { code, token } = await res.json();
    const a = await connect(code, token);
    const move = { type: 'move', seq: 1, move: { cell: '7,7' } };
    a.send(move);
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'NOT_PLAYING', seq: 0 });
    const b = await connect(code);
    await a.next();
    b.ws.close();
    await a.next();
    expect(await a.next()).toMatchObject({ status: 'paused' });
    a.send(move);
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'NOT_PLAYING', seq: 0 });
    const back = await connect(code, b.joined.token);
    expect(back.joined).toMatchObject({ type: 'joined', status: 'playing', color: 'white', seq: 0 });
    await a.next();
    expect(await a.next()).toMatchObject({ status: 'playing' });
    a.send(move);
    expect(await a.next()).toMatchObject({ type: 'move', seq: 1 });
  });

  it('오목 종료 후 다시 접속해도 결과와 재대결 신청을 유지하고 새 판에서 비운다', async () => {
    const { a, b, code } = await setup();
    const board = Array.from({ length: 15 }, () => Array(15).fill(null));
    let last;
    for (let i = 0; i < 9; i++) {
      const row = i % 2 ? 6 : 7, col = 3 + Math.floor(i / 2);
      const p = i % 2 ? b : a;
      board[row][col] = p.joined.color;
      p.send({ type: 'move', seq: i + 1, move: { row, col, cell: row + ',' + col, state: { board } } });
      last = await a.next();
      expect(await b.next()).toEqual(last);
      if (i < 8) expect(last.result).toBeNull();
    }
    expect(last.result).toEqual({ winner: 'black', row: 7, col: 7 });
    const stub = env.ROOM.get(env.ROOM.idFromName(code));
    await runInDurableObject(stub, async (_, state) => {
      expect(await state.storage.get('turnDeadline')).toBeNull();
    });
    a.send({ type: 'move', seq: 10, move: { cell: '3,3' } });
    expect(await a.next()).toMatchObject({ reason: 'NOT_PLAYING', seq: 9 });
    a.send({ type: 'rematch' });
    expect(await b.next()).toMatchObject({ type: 'rematch_wait' });
    a.ws.close();
    const back = await connect(code, a.joined.token);
    expect(back.joined).toMatchObject({ status: 'finished', result: last.result, rematchReady: { black: true }, state: { board } });
    b.send({ type: 'rematch' });
    expect(await back.next()).toMatchObject({ type: 'rematch_start' });
    const again = await connect(code, b.joined.token);
    expect(again.joined).toMatchObject({ status: 'playing', seq: 0, state: null, result: null, rematchReady: {} });
  });

  it('끊겼을 때 남은 턴 시간만 재접속 후 이어 간다', async () => {
    const { code, a, b } = await setup();
    const stub = env.ROOM.get(env.ROOM.idFromName(code));
    await runInDurableObject(stub, async (_, state) => {
      await state.storage.put('turnDeadline', Date.now() + 12000);
    });
    a.ws.close();
    await b.next();
    expect(await b.next()).toMatchObject({ status: 'paused' });
    const back = await connect(code, a.joined.token);
    const remaining = back.joined.turnDeadline - Date.now();
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(12000);
    await b.next();
    expect(await b.next()).toMatchObject({ status: 'playing', turnDeadline: back.joined.turnDeadline });
  });

  it('재대결 신청자가 끊긴 상태에서 상대가 수락하면 복귀할 때까지 새 판을 멈춘다', async () => {
    const { a, b, code } = await setup();
    const stub = env.ROOM.get(env.ROOM.idFromName(code));
    await runInDurableObject(stub, async (_, state) => {
      await state.storage.put({ status: 'finished', result: { winner: 'draw' }, turnDeadline: null,
        rematchReady: { black: true } });
      const players = await state.storage.get('players');
      players.black.connected = false;
      await state.storage.put('players', players);
    });
    b.send({ type: 'rematch' });
    expect(await b.next()).toMatchObject({ type: 'rematch_start', status: 'paused' });
    const back = await connect(code, a.joined.token);
    expect(back.joined).toMatchObject({ status: 'playing', result: null, seq: 0 });
    await b.next();
    expect(await b.next()).toMatchObject({ type: 'status', status: 'playing' });
  });

  it('사용자 착수만 방 만료를 30분 연장하고 자동 턴 전환은 연장하지 않는다', async () => {
    const { a, code } = await setup();
    const stub = env.ROOM.get(env.ROOM.idFromName(code));
    await runInDurableObject(stub, async (_, state) => {
      await state.storage.put('roomExpiresAt', Date.now() + 10000);
    });
    a.send({ type: 'move', seq: 1, move: { cell: '1,1' } });
    await a.next();
    await runInDurableObject(stub, async (room, state) => {
      const expiry = await state.storage.get('roomExpiresAt');
      expect(expiry).toBeGreaterThan(Date.now() + 1790000);
      await state.storage.put('turnDeadline', Date.now() - 1);
      await room.alarm();
      expect(await state.storage.get('roomExpiresAt')).toBe(expiry);
    });
  });
});
