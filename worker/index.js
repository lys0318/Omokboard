import { error, limitRequest, readRoom } from './guards.mjs';
import { generateCode } from './code.js';
export { RoomDO } from './room.js';

// 합친 글: 옛 경로 → 새 경로
const MOVED = {
  '/yut-guide': '/yut',
  '/alkkagi-guide': '/alkkagi',
  '/korean-games': '/yut',
  '/game-recommendations': '/free-board-games',
  '/board-games-for-kids': '/free-board-games',
  '/brain-training': '/free-board-games',
  '/ladder-uses': '/ladder',
  '/chess-openings': '/chess',
  // 공략 본문을 게임 페이지 아래로 합침 (2026-11-17)
  '/omok-guide': '/omok',
  '/connect4-guide': '/connect4',
  '/reversi-guide': '/reversi',
  '/dots-guide': '/dots',
  '/chess-guide': '/chess',
  '/tictactoe-guide': '/tictactoe',
  '/sudoku-guide': '/sudoku',
  '/minesweeper-guide': '/minesweeper',
  '/2048-guide': '/2048',
  '/ladder-guide': '/ladder',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // www는 정본 주소로 301 (같은 사이트가 두 주소로 색인되지 않게)
    if (url.hostname === 'www.omokboard.com') {
      url.hostname = 'omokboard.com';
      return Response.redirect(url.toString(), 301);
    }

    // 다른 페이지로 합친 글의 옛 주소는 내용이 옮겨 간 곳으로 301 (영어판 /en/ 접두어 유지)
    const en = url.pathname.startsWith('/en/') ? '/en' : '';
    const movedTo = MOVED[url.pathname.slice(en.length).replace(/\.html$/, '')];
    if (movedTo) {
      url.pathname = en + movedTo;
      return Response.redirect(url.toString(), 301);
    }

    // /api 외의 경로는 정적 자산이 처리한다.
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    const origin = request.headers.get('Origin');
    const socket = request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
    if ((origin || socket) && origin !== url.origin) return error('BAD_ORIGIN', 403);
    if (url.search) return error('INVALID_REQUEST', 400);

    if (url.pathname === '/api/room' && request.method === 'POST') {
      const blocked = await limitRequest(request, env.CREATE_LIMIT);
      if (blocked) return blocked;
      return createRoom(request, env);
    }

    const blocked = await limitRequest(request, env.JOIN_LIMIT);
    if (blocked) return blocked;

    // 좌석 배정 없이 코드만으로 게임 종류를 확인한다(틱택토 클래식/얼티메이트처럼
    // 한 페이지에 여러 게임 엔진이 걸려 있을 때 입장 전에 화면을 고르는 데 사용).
    const infoMatch = url.pathname.match(/^\/api\/room\/([A-Z0-9]{6})\/info$/);
    if (infoMatch && request.method === 'GET') {
      const stub = env.ROOM.get(env.ROOM.idFromName(infoMatch[1]));
      return stub.fetch('https://do/info');
    }

    // 방 코드 하나가 DO 인스턴스 하나에 대응한다.
    const m = url.pathname.match(/^\/api\/room\/([A-Z0-9]{6})$/);
    if (m && socket && request.method === 'GET') {
      const stub = env.ROOM.get(env.ROOM.idFromName(m[1]));
      return stub.fetch(request);
    }

    return new Response('not found', { status: 404 });
  },
};

// 코드가 겹치면 다른 코드로 재시도한다.
async function createRoom(request, env) {
  const input = await readRoom(request);
  if (input instanceof Response) return input;
  const body = JSON.stringify(input);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    const stub = env.ROOM.get(env.ROOM.idFromName(code));
    const res = await stub.fetch('https://do/create', { method: 'POST', body });
    if (res.status !== 201 && res.status !== 409) return error('CREATE_FAILED', 500);
    if (res.status === 201) {
      const data = await res.json();
      return Response.json({ code, ...data }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
    }
  }
  return new Response(JSON.stringify({ error: 'NO_CODE_AVAILABLE' }), { status: 503 });
}
