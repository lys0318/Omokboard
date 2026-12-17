import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';

// 메시지를 큐에 쌓아 순서대로 꺼내 쓰는 헬퍼. 첫 메시지(joined 또는 error)를 함께 돌려준다.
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
  // 재접속하면 서버가 "재접속" 알림을 joined보다 먼저 보낼 수 있다.
  let first = await next();
  while (first.type !== 'joined' && first.type !== 'error') first = await next();
  return { ws, next, first, send: (m) => ws.send(JSON.stringify(m)) };
}

// 특정 종류의 메시지가 올 때까지 앞의 것을 버린다.
async function until(conn, type) {
  for (;;) {
    const m = await conn.next();
    if (m.type === type) return m;
  }
}

async function createRoom(initialState) {
  const res = await SELF.fetch('https://example.com/api/room', {
    method: 'POST',
    body: JSON.stringify({ gameId: 'yut', initialState }),
  });
  return res.json();
}

// n명이 들어온 로비. 방장(a)이 받은 lobby 메시지는 모두 소비해 둔다.
async function lobby(n) {
  const { code, token } = await createRoom();
  const people = [await connect(code, token)];
  for (let i = 1; i < n; i++) {
    people.push(await connect(code));
    for (let j = 0; j < i; j++) await until(people[j], 'lobby');
  }
  return { code, people };
}

describe('윷놀이 4인 방: 입장', () => {
  it('4명 입장은 black·white·green·yellow, 5번째는 ROOM_FULL', async () => {
    const { code, people } = await lobby(4);
    expect(people.map((p) => p.first.color)).toEqual(['black', 'white', 'green', 'yellow']);
    const fifth = await connect(code);
    expect(fifth.first).toMatchObject({ type: 'error', code: 'ROOM_FULL' });
  });

  it('2명이 모여도 자동 시작하지 않는다', async () => {
    const { code, token } = await createRoom();
    const a = await connect(code, token);
    const b = await connect(code);
    expect(b.first.status).toBe('waiting');
    expect(b.first.seats).toEqual(['black', 'white']);
    expect(b.first.host).toBe('black');
    expect(await a.next()).toEqual({ type: 'lobby', seats: ['black', 'white'], host: 'black' });
  });
});

describe('윷놀이 4인 방: 시작', () => {
  it('방장이 아니면 NOT_HOST, 혼자면 NEED_PLAYERS', async () => {
    const { code, token } = await createRoom();
    const a = await connect(code, token);
    a.send({ type: 'start' });
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'NEED_PLAYERS', seq: 0 });
    const b = await connect(code);
    await a.next(); // lobby
    b.send({ type: 'start' });
    expect(await b.next()).toMatchObject({ type: 'rejected', reason: 'NOT_HOST' });
  });

  it('방장이 시작하면 모두 start를 받는다', async () => {
    const { people } = await lobby(3);
    people[0].send({ type: 'start' });
    for (const p of people) {
      const m = await p.next();
      expect(m).toEqual({
        type: 'start', turn: 'black', seats: ['black', 'white', 'green'],
        state: { rule: 'basic', seats: ['black', 'white', 'green'] },
      });
    }
  });

  it('시작한 방에 새 사람은 ALREADY_STARTED, 토큰이 있는 사람은 자리 복귀', async () => {
    const { code, people } = await lobby(2);
    people[0].send({ type: 'start' });
    await people[0].next(); await people[1].next();
    const late = await connect(code);
    expect(late.first).toMatchObject({ type: 'error', code: 'ALREADY_STARTED' });
    const back = await connect(code, people[1].first.token);
    expect(back.first).toMatchObject({ type: 'joined', color: 'white', status: 'playing' });
  });

  it('두 번 시작할 수 없다', async () => {
    const { people } = await lobby(2);
    people[0].send({ type: 'start' });
    await people[0].next();
    people[0].send({ type: 'start' });
    expect(await people[0].next()).toMatchObject({ type: 'rejected', reason: 'NOT_WAITING' });
  });

  it('로비에서 방장이 끊기면 다음 자리가 방장', async () => {
    const { people } = await lobby(3);
    people[0].ws.close();
    const m = await until(people[1], 'lobby');
    expect(m.host).toBe('white');
    people[1].send({ type: 'start' });
    const s = await people[1].next();
    expect(s.type).toBe('start');
    expect(s.seats).toEqual(['white', 'green']); // 끊긴 방장 자리는 시작할 때 비운다
    expect(s.turn).toBe('white');
  });
});

// n명으로 시작한 판. start 메시지는 모두 소비해 둔다.
async function playing(n) {
  const { code, people } = await lobby(n);
  people[0].send({ type: 'start' });
  for (const p of people) await until(p, 'start');
  return { code, people };
}

async function rolled(n) {
  const room = await playing(n);
  await runInDurableObject(env.ROOM.get(env.ROOM.idFromName(room.code)), async (_, st) => {
    const state = await st.storage.get('state');
    await st.storage.put('state', { ...state, results: [{ v: 1, name: '도' }], canThrow: false, phase: 'selectToken' });
  });
  return room;
}

describe('윷놀이 4인 방: 차례 검사', () => {
  it('던지지 않고 차례를 지정하거나 말을 옮길 수 없다', async () => {
    const { people: [a] } = await playing(3);
    a.send({ type: 'move', seq: 1, move: { nextTurn: 'purple', state: {} } });
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'BAD_MOVE' });
    a.send({ type: 'move', seq: 1, move: { tokenIndex: 0, value: 1 } });
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'BAD_MOVE', seq: 0 });
  });

  it('move의 state.seats는 서버가 활성 자리로 덮어쓴다', async () => {
    const { people: [a, b] } = await rolled(3);
    a.send({ type: 'move', seq: 1, move: { tokenIndex: 0, value: 1, nextTurn: 'yellow', state: { seats: ['black', 'white', 'green', 'yellow'], t: 1 } } });
    const m = await b.next();
    expect(m.turn).toBe('white');
    expect(m.move.state.seats).toEqual(['black', 'white', 'green']);
    expect(m.move.state).not.toHaveProperty('t');
  });
});

describe('윷놀이 4인 방: 나가기', () => {
  it('판 중 나가기: 3명이면 removed, 차례가 넘어간다', async () => {
    const { people: [a, b, c] } = await rolled(3);
    a.send({ type: 'move', seq: 1, move: { tokenIndex: 0, value: 1, nextTurn: 'yellow', state: {} } });
    for (const p of [a, b, c]) await p.next();
    b.send({ type: 'leave' });
    const toA = await a.next();
    expect(toA).toEqual({ type: 'removed', seat: 'white', turn: 'green', seq: 1 });
    expect(await c.next()).toEqual(toA);
  });

  it('판 중 나가기: 2명이면 남은 사람은 로비로', async () => {
    const { code, people: [a, b] } = await playing(2);
    b.send({ type: 'leave' });
    expect(await a.next()).toMatchObject({ type: 'status', status: 'waiting', reason: 'OPPONENT_LEFT_ROOM' });
    expect(await a.next()).toEqual({ type: 'lobby', seats: ['black'], host: 'black' });
    const c = await connect(code); // 로비라서 새 사람이 들어올 수 있다
    expect(c.first).toMatchObject({ type: 'joined', color: 'white', status: 'waiting' });
  });

  it('로비에서 나가기는 자리만 비운다', async () => {
    const { people: [a, b] } = await lobby(3);
    a.send({ type: 'leave' });
    expect(await until(b, 'lobby')).toEqual({ type: 'lobby', seats: ['white', 'green'], host: 'white' });
  });
});

describe('윷놀이 4인 방: 유예 만료', () => {
  const base = () => ({
    initialized: true, gameId: 'yut', rule: 'basic', status: 'paused', turn: 'white', seq: 5, first: 'black',
    roomExpiresAt: Date.now() + 100_000, graceDeadline: Date.now() - 1, rematchReady: {},
    state: { seats: ['black', 'white', 'green'], results: [{ v: 3, name: '걸' }], canThrow: false, phase: 'selectToken' },
  });

  it('차례인 사람의 유예가 만료되면 다음 사람 차례, 저장된 결과는 비워진다', async () => {
    const stub = env.ROOM.get(env.ROOM.idFromName('YUTALARM1'));
    await runInDurableObject(stub, async (instance, st) => {
      await st.storage.put({
        ...base(),
        players: {
          black: { token: 'a', connected: true },
          white: { token: 'b', connected: false, graceDeadline: Date.now() - 1 },
          green: { token: 'c', connected: true },
          yellow: null,
        },
      });
      await instance.alarm();
      expect(await st.storage.get('turn')).toBe('green');
      expect(await st.storage.get('status')).toBe('playing');
      const s = await st.storage.get('state');
      expect(s.results).toEqual([]);
      expect(s.seats).toEqual(['black', 'green']);
      expect((await st.storage.get('players')).white).toBeNull();
    });
  });

  it('유예 만료로 1명만 남으면 finished', async () => {
    const stub = env.ROOM.get(env.ROOM.idFromName('YUTALARM2'));
    await runInDurableObject(stub, async (instance, st) => {
      await st.storage.put({
        ...base(),
        players: {
          black: { token: 'a', connected: true },
          white: { token: 'b', connected: false, graceDeadline: Date.now() - 1 },
          green: null, yellow: null,
        },
      });
      await instance.alarm();
      expect(await st.storage.get('status')).toBe('finished');
    });
  });

  it('끝난 판은 지난 유예 마감을 지워 알람이 다시 깨지 않게 한다', async () => {
    const stub = env.ROOM.get(env.ROOM.idFromName('YUTALARM4'));
    await runInDurableObject(stub, async (instance, st) => {
      await st.storage.put({
        ...base(), status: 'finished',
        players: { black: { token: 'a', connected: false, graceDeadline: Date.now() - 1 }, white: null, green: null, yellow: null },
      });
      await instance.alarm();
      expect(await st.storage.get('graceDeadline')).toBeNull();
      expect(await st.storage.getAlarm()).toBeGreaterThan(Date.now() + 60_000); // 방 만료 시각으로 잡힌다
    });
  });

  it('마감 전인 자리는 그대로 둔다', async () => {
    const stub = env.ROOM.get(env.ROOM.idFromName('YUTALARM3'));
    await runInDurableObject(stub, async (instance, st) => {
      await st.storage.put({
        ...base(),
        players: {
          black: { token: 'a', connected: true },
          white: { token: 'b', connected: false, graceDeadline: Date.now() + 60_000 },
          green: { token: 'c', connected: true }, yellow: null,
        },
      });
      await instance.alarm();
      expect(await st.storage.get('turn')).toBe('white');
      expect((await st.storage.get('players')).white).not.toBeNull();
    });
  });
});

describe('윷놀이 4인 방: 재대결', () => {
  it('재대결은 남은 모두가 눌러야 시작, 선공은 다음 사람', async () => {
    const { people: [a, b, c] } = await playing(3);
    a.send({ type: 'rematch' });
    expect(await b.next()).toMatchObject({ type: 'rematch_wait', color: 'black' });
    b.send({ type: 'rematch' });
    await until(c, 'rematch_wait');
    c.send({ type: 'rematch' });
    const m = await until(a, 'rematch_start');
    expect(m.turn).toBe('white');
    expect(m.state).toEqual({ rule: 'basic', seats: ['black', 'white', 'green'] });
  });

  it('한 명이 나간 뒤 남은 둘이 준비돼 있으면 재대결 시작', async () => {
    const { people: [a, b, c] } = await playing(3);
    a.send({ type: 'rematch' });
    await b.next();
    b.send({ type: 'rematch' });
    await until(a, 'rematch_wait');
    c.send({ type: 'leave' });
    expect(await a.next()).toMatchObject({ type: 'removed', seat: 'green' });
    const m = await a.next();
    expect(m).toMatchObject({ type: 'rematch_start', turn: 'white' });
    expect(m.state.seats).toEqual(['black', 'white']);
  });
});

describe('윷놀이 연결 복구', () => {
  it('던지고 말을 고르기 전에도 같은 결과를 보존하고 끊긴 동안은 새로 던지지 않는다', async () => {
    const { code, people: [a, b] } = await playing(2);
    a.send({ type: 'throw', seq: 1 });
    const pending = await a.next();
    await b.next();
    b.ws.close();
    expect(await until(a, 'status')).toMatchObject({ status: 'paused' });
    a.send({ type: 'throw', seq: 2 });
    expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'NOT_PLAYING', seq: 1 });
    const back = await connect(code, b.first.token);
    expect(back.first).toMatchObject({ status: 'playing', pending });
    expect(await until(a, 'status')).toMatchObject({ status: 'playing', pending });
    a.send({ type: 'move', seq: 2, move: { nextTurn: 'black', state: { phase: 'selectToken' } } });
    await until(a, 'move');
    const again = await connect(code, a.first.token);
    const backDo = pending.sticks[0] && pending.sticks.filter(Boolean).length === 1;
    expect(again.first).toMatchObject({ state: { phase: backDo ? 'throw' : 'selectToken' }, pending: null });
  });
});
