import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { limitRequest, readMessage, readRoom, withinBudget } from '../worker/guards.mjs';

const url = 'https://example.com/api/room';
const create = body => SELF.fetch(url, { method: 'POST', body });

describe('온라인 방 요청 검증', () => {
  it('형식, 크기, 게임 종류를 검사하고 임의의 초기 판을 무시한다', async () => {
    expect((await create('{')).status).toBe(400);
    expect((await create('가'.repeat(3000))).status).toBe(413);
    expect((await create('{"gameId":"other"}')).status).toBe(400);
    const body = JSON.stringify({ gameId: 'alkkagi', initialState: { variant: 'extreme', marbles: [] } });
    expect(await readRoom(new Request(url, { method: 'POST', body }))).toEqual({
      gameId: 'alkkagi', initialState: { variant: 'extreme' },
    });
    expect((await create(body)).headers.get('Cache-Control')).toBe('no-store');
  });

  it('출처가 없거나 다른 소켓과 URL에 포함된 토큰을 거절한다', async () => {
    const headers = { Upgrade: 'websocket' };
    const room = url + '/ABC123';
    expect((await SELF.fetch(room, { headers })).status).toBe(403);
    headers.Origin = 'https://other.example';
    expect((await SELF.fetch(room, { headers })).status).toBe(403);
    headers.Origin = 'https://example.com';
    expect((await SELF.fetch(room + '?token=old', { headers })).status).toBe(400);
  });

  it('제한에 도달하면 대기 시간을 알리고 새 시간 구간에서 메시지를 받는다', async () => {
    const blocked = await limitRequest(new Request(url), { limit: async () => ({ success: false }) });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBe('60');
    const seat = {};
    for (let i = 0; i < 40; i++) expect(withinBudget(seat, 100)).toBe(true);
    expect(withinBudget(seat, 101)).toBe(false);
    expect(withinBudget(seat, 10100)).toBe(true);
    expect(readMessage(JSON.stringify({ type: 'move', value: '가'.repeat(6000) }))).toBeNull();
    expect(readMessage('null')).toBeNull();
  });

  it('입장 전에는 방 메시지를 받을 수 없다', async () => {
    const { code, token } = await (await create('{"gameId":"omok"}')).json();
    const connect = async () => {
      const { webSocket } = await SELF.fetch(url + '/' + code, {
        headers: { Upgrade: 'websocket', Origin: 'https://example.com' },
      });
      webSocket.accept();
      return webSocket;
    };
    const join = (ws, token) => new Promise(resolve => {
      ws.addEventListener('message', e => resolve(JSON.parse(e.data)), { once: true });
      ws.send(JSON.stringify({ type: 'join', token }));
    });
    const waiting = await connect();
    const messages = [];
    waiting.addEventListener('message', e => { messages.push(JSON.parse(e.data).type); });
    const host = await connect();
    expect((await join(host, token)).color).toBe('black');
    const guest = await connect();
    expect((await join(guest)).color).toBe('white');
    expect((await join(waiting)).code).toBe('ROOM_FULL');
    expect(messages).toEqual(['error']);
    host.close();
    guest.close();
  });
});
