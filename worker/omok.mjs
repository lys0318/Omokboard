// 마지막 착수에서 네 방향만 확인한다. 장목도 승리로 보는 화면 규칙과 같다.
export function omokResult(move, turn, target = 5) {
  const { row, col, state } = move ?? {};
  const board = state?.board;
  if (!Number.isInteger(row) || !Number.isInteger(col) || board?.[row]?.[col] !== turn) return null;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let count = 1;
    for (const sign of [-1, 1]) {
      for (let n = 1; n < target; n++) {
        if (board[row + dr * n * sign]?.[col + dc * n * sign] !== turn) break;
        count++;
      }
    }
    if (count >= target) return { winner: turn, row, col };
  }
  return Array.isArray(board) && board.every(r => Array.isArray(r) && !r.includes(null))
    ? { winner: 'draw' } : null;
}
