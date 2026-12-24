// 방 생성·연결·메시지에 공통으로 적용하는 상한과 형식.
const GAMES = new Set(['omok', 'connect4', 'reversi', 'dots', 'chess', 'tictactoe',
  'ultimate', 'alkkagi', 'number-baseball', 'ttakji', 'yut', 'bowling']);
const MAX_CREATE = 8192;
const MAX_MESSAGE = 16384;
const encoder = new TextEncoder();

export const error = (code, status, extra = {}) =>
  Response.json({ error: code }, { status, headers: { 'Cache-Control': 'no-store', ...extra } });

export async function readRoom(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_CREATE) return error('TOO_LARGE', 413);
  if (!request.body) return error('INVALID_ROOM', 400);
  const bytes = new Uint8Array(MAX_CREATE);
  let length = 0;
  for await (const chunk of request.body) {
    if (length + chunk.length > MAX_CREATE) return error('TOO_LARGE', 413);
    bytes.set(chunk, length);
    length += chunk.length;
  }
  let input;
  try { input = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length))); }
  catch { return error('INVALID_JSON', 400); }
  if (!GAMES.has(input?.gameId)) return error('INVALID_GAME', 400);
  const { gameId, initialState } = input;
  // 생성자는 설정만 고른다. 실제 판과 점수는 서버에서 초기화한다.
  const room = { gameId };
  if (gameId === 'alkkagi') room.initialState = { variant: initialState?.variant === 'extreme' ? 'extreme' : 'classic' };
  if (gameId === 'yut') room.initialState = { rule: initialState?.rule === 'dokkaebi' ? 'dokkaebi' : 'basic' };
  if (gameId === 'bowling') room.initialState = { frames: initialState?.frames === 5 ? 5 : 10, extreme: initialState?.extreme === true };
  if (gameId === 'number-baseball') room.initialState = { digits: initialState?.digits === 4 ? 4 : 3 };
  return room;
}

export async function limitRequest(request, limiter) {
  const key = request.headers.get('CF-Connecting-IP') || 'local';
  const { success } = await limiter.limit({ key });
  return success ? null : error('RATE_LIMITED', 429, { 'Retry-After': '60' });
}

export function readMessage(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE || encoder.encode(raw).length > MAX_MESSAGE) return null;
  try {
    const msg = JSON.parse(raw);
    return msg && typeof msg.type === 'string' && msg.type.length <= 16 ? msg : null;
  } catch { return null; }
}

// 좌석과 함께 저장되므로 Durable Object가 절전에서 깨어나도 횟수가 유지된다.
export function withinBudget(seat, now) {
  if (!seat.windowStart || now - seat.windowStart >= 10000) {
    seat.windowStart = now;
    seat.count = 0;
  }
  return ++seat.count <= 40;
}

export const validToken = token => typeof token === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token);

export function matchesToken(saved, token) {
  return validToken(saved) && validToken(token) && crypto.subtle.timingSafeEqual(encoder.encode(saved), encoder.encode(token));
}
