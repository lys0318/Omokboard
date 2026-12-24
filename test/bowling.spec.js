import { SELF } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import * as Bowl from '../bowling-core.mjs';

// 메시지를 큐에 쌓아 순서대로 꺼내 쓰는 헬퍼. joined 메시지도 돌려준다.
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
  let joined = await next();
  while (joined.type !== 'joined') joined = await next();
  return { ws, next, joined, send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)) };
}

async function setup(initialState = { frames: 5 }) {
  const res = await SELF.fetch('https://example.com/api/room', {
    method: 'POST',
    body: JSON.stringify({ gameId: 'bowling', initialState }),
  });
  const { code, token } = await res.json();
  const a = await connect(code, token); // black(방장, 선공)
  const b = await connect(code); // white
  await a.next(); // status:playing 소비
  return { code, a, b };
}

const SHOT = { x: 8, to: 2, v: 280, spin: -0.8 };
const GUTTER = { x: 0, to: 34, v: 280, spin: 0 };
const empty = (n) => ({ f: Array.from({ length: n }, () => []), splits: [] });

describe('볼링 온라인 (핀은 서버가 정한다)', () => {
  it('방장은 길이만 고르고, 점수와 핀은 서버가 정한다', async () => {
    const { a, b } = await setup({ frames: 5, black: { f: [[10]] }, pins: [] });
    expect(a.joined.state).toMatchObject({ frames: 5, black: empty(5), white: empty(5) });
    expect(a.joined.state.pins).toHaveLength(10);
    expect(b.joined.state).toEqual(a.joined.state);
    expect((await setup({ frames: 99 })).a.joined.state.frames).toBe(10);
  });

  it('던지는 즉시 결과가 정해지고, 브라우저가 같은 핀으로 굴린 장면과 같다', async () => {
    const { code, a, b } = await setup();
    const pins = structuredClone(a.joined.state.pins);
    Bowl.roll(SHOT, pins); // 브라우저가 할 계산
    const up = pins.filter((p) => !p.down), n = 10 - up.length, strike = n === 10;
    a.send({ type: 'move', seq: 1, move: { ...SHOT, n: 10, state: { black: { f: [[10]] } } } });
    const toA = await a.next(), toB = await b.next();
    expect(toB).toEqual(toA);
    expect(toA).toMatchObject({ type: 'move', seq: 1, turn: strike ? 'white' : 'black', move: { ...SHOT, by: 'black' }, result: null });
    expect(toA.move.state.black.f[0]).toEqual([n]);
    if (strike) expect(toA.move.state.pins).toHaveLength(10);
    else expect(toA.move.state.pins).toEqual(up);

    // 공이 굴러가는 도중에 다시 들어와도 이미 정해진 판을 받는다
    const back = await connect(code, b.joined.token);
    expect(back.joined).toMatchObject({ state: toA.move.state, pending: null, seq: 1 });
  });

  it('남은 핀을 이어서 치고, 한 프레임이 끝나면 핀 10개를 다시 세워 상대에게 넘긴다', async () => {
    const { a, b } = await setup();
    a.send({ type: 'move', seq: 1, move: GUTTER });
    expect(await a.next()).toMatchObject({ turn: 'black', move: { state: { black: { f: [[0], [], [], [], []] } } } });
    a.send({ type: 'move', seq: 2, move: GUTTER });
    const m = await a.next();
    expect(m).toMatchObject({ turn: 'white', move: { state: { black: { f: [[0, 0], [], [], [], []] } } } });
    expect(m.move.state.pins).toHaveLength(10);
    await b.next(); await b.next();
    b.send({ type: 'move', seq: 3, move: GUTTER });
    expect(await b.next()).toMatchObject({ type: 'move', seq: 3, turn: 'white' });
  });

  it('익스트림: 조건은 서버가 정하고, 두 사람이 프레임마다 같은 조건으로 친다', async () => {
    const { a, b } = await setup({ frames: 5, extreme: true, conds: [] });
    const { conds, pins } = a.joined.state;
    expect(b.joined.state.conds).toEqual(conds);
    expect(conds.map((c) => c.kind).sort()).toEqual([...Bowl.KINDS].sort());
    expect((await setup({ frames: 10, extreme: true })).a.joined.state.conds).toHaveLength(10);
    expect((await setup({ frames: 5, extreme: 'yes' })).a.joined.state.conds).toBeNull();

    // 브라우저가 같은 조건으로 굴린 결과가 서버와 같다. 상대의 첫 프레임도 같은 조건이다
    let m = { turn: 'black', move: { state: { pins } } }, seq = 0;
    for (let i = 0; i < 4 && (m.move.state.white?.f[1].length ?? 0) === 0; i++) {
      const by = m.turn, frame = Bowl.frameNow(m.move.state[by]?.f ?? empty(5).f), mine = structuredClone(m.move.state.pins);
      Bowl.roll(SHOT, mine, conds[frame]);
      (by === 'black' ? a : b).send({ type: 'move', seq: ++seq, move: SHOT });
      m = await a.next(); await b.next();
      expect(m.move.state[by].f[frame].at(-1)).toBe(mine.filter((p) => p.down).length);
      expect(m.move.state.conds).toEqual(conds);
    }
  });

  it('익스트림 재대결은 익스트림 그대로, 조건은 새로 뽑는다', async () => {
    const { a, b } = await setup({ frames: 5, extreme: true });
    let m = { turn: 'black' }, seq = 0;
    while (!m.result) {
      (m.turn === 'black' ? a : b).send({ type: 'move', seq: ++seq, move: GUTTER });
      m = await a.next(); await b.next();
    }
    a.send({ type: 'rematch' }); await b.next();
    b.send({ type: 'rematch' });
    const { state } = await a.next();
    expect(state).toMatchObject({ frames: 5, extreme: true, black: empty(5) });
    expect(state.conds).toHaveLength(5);
    expect(state.conds).not.toEqual(a.joined.state.conds);
  });

  it('차례가 아니거나 값이 범위 밖이면 거절하고 던지기 전 판을 돌려준다', async () => {
    const { a, b } = await setup();
    b.send({ type: 'move', seq: 1, move: SHOT });
    expect((await b.next()).reason).toBe('NOT_YOUR_TURN');
    for (const bad of [{ x: 18 }, { x: '8' }, { x: null }, { to: null }, { v: 100 }, { v: 346 }, { spin: 1.1 }, { spin: undefined }]) {
      a.send({ type: 'move', seq: 1, move: { ...SHOT, ...bad } });
      expect(await a.next()).toMatchObject({ type: 'rejected', reason: 'BAD_MOVE', state: a.joined.state, seq: 0 });
    }
    a.send('{"type":"move","seq":1,"move":{"x":8,"to":1e999,"v":280,"spin":0}}'); // 1e999는 Infinity가 된다
    expect((await a.next()).reason).toBe('BAD_MOVE');
  });

  it('끝까지 치면 점수로 승패를 정하고, 재대결은 상대가 먼저 던진다', async () => {
    const { a, b } = await setup();
    let m = { turn: 'black' }, seq = 0;
    while (!m.result) {
      (m.turn === 'black' ? a : b).send({ type: 'move', seq: ++seq, move: m.turn === 'black' ? SHOT : GUTTER });
      m = await a.next(); await b.next();
      expect(m.type).toBe('move');
    }
    const { black, white } = m.move.state;
    expect([black, white].map((p) => Bowl.frameNow(p.f))).toEqual([-1, -1]);
    expect(white.f).toEqual(Array(5).fill([0, 0]));
    expect(m.result.winner).toBe('black');
    a.send({ type: 'move', seq: seq + 1, move: SHOT });
    expect((await a.next()).reason).toBe('NOT_PLAYING');

    a.send({ type: 'rematch' }); await b.next(); // rematch_wait
    b.send({ type: 'rematch' });
    const r = await a.next();
    expect(r).toMatchObject({ type: 'rematch_start', turn: 'white', state: { frames: 5, black: empty(5), white: empty(5) } });
    expect(r.state.pins).toHaveLength(10);
  });

  it('상대가 나가면 남은 사람과 새 상대가 같은 핀으로 시작한다', async () => {
    const { code, a, b } = await setup();
    a.send({ type: 'move', seq: 1, move: GUTTER }); await a.next(); await b.next();
    b.send({ type: 'leave' });
    const left = await a.next();
    expect(left).toMatchObject({ type: 'status', status: 'waiting', reason: 'OPPONENT_LEFT_ROOM', turn: 'black', seq: 0, state: { frames: 5, black: empty(5) } });
    const c = await connect(code);
    expect(c.joined.state).toEqual(left.state);
  });
});
