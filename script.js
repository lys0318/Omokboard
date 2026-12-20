class OmokGame {
    constructor() {
        this.boardSize = 15;
        this.board = Array.from({ length: this.boardSize }, () => Array(this.boardSize).fill(null));
        this.currentTurn = 'black';
        this.isGameOver = false;
        this.gameMode = null; // 'pvp' or 'ai'
        this.difficulty = 'normal'; // 'easy' | 'normal' | 'hard'
        this.timeLeft = 30;
        this.timerInterval = null;

        // DOM Elements
        this.boardElement = document.getElementById('board');
        this.statusMessageElement = document.getElementById('status-message');
        this.timerDisplayElement = document.getElementById('timer-display');
        this.playerBlackElement = document.getElementById('player-black');
        this.playerWhiteElement = document.getElementById('player-white');
        this.resetBtn = document.getElementById('reset-btn');
        this.winOverlay = document.getElementById('win-overlay');
        this.winTitle = document.getElementById('win-title');
        this.winDesc = document.getElementById('win-desc');
        this.modalResetBtn = document.getElementById('modal-reset-btn');
        this.modeOverlay = document.getElementById('mode-overlay');

        this.init();
    }

    init() {
        this.renderBoard();
        this.bindEvents();
        this.initAudio();
    }

    // ─── 효과음 ──────────────────────────────────────────────

    initAudio() {
        try {
            const AudioCtx = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
            this.audioCtx = new AudioCtx();
        } catch (e) {
            this.audioCtx = null;
        }
    }

    resumeAudio() {
        if (this.audioCtx && this.audioCtx.state === 'suspended') {
            this.audioCtx.resume();
        }
    }

    // 돌 놓는 소리 (나무 돌 타격음)
    playStoneSound() {
        if (!this.audioCtx) return;
        this.resumeAudio();
        const ctx = this.audioCtx;
        const now = ctx.currentTime;

        // 노이즈 버스트 (타격감)
        const bufSize = Math.floor(ctx.sampleRate * 0.07);
        const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 4);
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buf;

        const noiseFilter = ctx.createBiquadFilter();
        noiseFilter.type = 'bandpass';
        noiseFilter.frequency.value = 1500;
        noiseFilter.Q.value = 0.6;

        const noiseGain = ctx.createGain();
        noiseGain.gain.setValueAtTime(0.5, now);
        noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

        noise.connect(noiseFilter);
        noiseFilter.connect(noiseGain);
        noiseGain.connect(ctx.destination);
        noise.start(now);

        // 저음 (울림)
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(80, now + 0.12);

        const oscGain = ctx.createGain();
        oscGain.gain.setValueAtTime(0.35, now);
        oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

        osc.connect(oscGain);
        oscGain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.12);
    }

    // 째깍 소리 (10초 이내 타이머)
    playTickSound() {
        if (!this.audioCtx) return;
        this.resumeAudio();
        const ctx = this.audioCtx;
        const now = ctx.currentTime;

        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(1100, now);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.04);
    }

    renderBoard() {
        this.boardElement.innerHTML = '';

        const starPoints = [
            [3,3],[3,7],[3,11],
            [7,3],[7,7],[7,11],
            [11,3],[11,7],[11,11]
        ];

        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                const cell = document.createElement('div');
                cell.className = 'cell';
                cell.dataset.row = r;
                cell.dataset.col = c;
                cell.style.top = `calc(${r} * var(--cell-size))`;
                cell.style.left = `calc(${c} * var(--cell-size))`;

                if (starPoints.some(([sr, sc]) => sr === r && sc === c)) {
                    const star = document.createElement('div');
                    star.className = 'star-point';
                    cell.appendChild(star);
                }

                this.boardElement.appendChild(cell);
            }
        }
    }

    bindEvents() {
        this.boardElement.addEventListener('click', (e) => {
            const cell = e.target.closest('.cell');
            if (cell) {
                // 온라인 대전에서 내 차례가 아니면 입력 차단
                if (this.inputLocked) return;
                // AI 모드에서 AI 차례엔 클릭 무시
                if (this.gameMode === 'ai' && this.currentTurn === 'white') return;
                const row = parseInt(cell.dataset.row);
                const col = parseInt(cell.dataset.col);
                this.placeStone(row, col);
            }
        });

        this.resetBtn.addEventListener('click', () => this.showModeScreen());
        this.modalResetBtn.addEventListener('click', () => {
            this.winOverlay.classList.add('hidden');
            this.startGame(this.gameMode, this.difficulty);
        });

        // 모드 버튼은 onclick 속성으로도 처리 (bindEvents 백업)
    }

    showModeScreen() {
        clearInterval(this.timerInterval);
        this.modeOverlay.classList.remove('hidden');
        document.getElementById('step-mode').classList.remove('hidden');
        for (const step of ['difficulty', 'online', 'online-join']) {
            document.getElementById('step-' + step).classList.add('hidden');
        }
    }

    // 모드 창에서 하던 판으로 돌아올 때(replay.js): 남은 시간부터 이어 간다
    resumeGame() {
        this.startTimer(Date.now() + this.timeLeft * 1000);
    }

    // 이어하기(replay.js). 시작하지 않았거나 온라인이면 undefined, 끝난 판이면 null
    saveState() {
        if (!this.gameMode || this.gameMode === 'online') return undefined;
        if (this.isGameOver) return null;
        const last = this.boardElement.querySelector('.stone.last')?.parentElement.dataset;
        return { gameMode: this.gameMode, difficulty: this.difficulty, board: this.board, turn: this.currentTurn,
            timeLeft: this.timeLeft, last: last ? [+last.row, +last.col] : null };
    }

    loadState(s) {
        this.startGame(s.gameMode, s.difficulty);
        window.OmokboardAdapters.omok.restore(this, s);
        this.timeLeft = s.timeLeft;
        this.resumeGame();
        if (this.gameMode === 'ai' && this.currentTurn === 'white') this.scheduleAIMove();
    }

    startGame(mode, difficulty = 'normal') {
        this.gameMode = mode;
        this.difficulty = difficulty;
        this.modeOverlay.classList.add('hidden');

        // AI 모드일 때 흰돌 라벨 변경
        const whiteNameEl = this.playerWhiteElement.querySelector('.player-name');
        if (mode === 'ai') {
            whiteNameEl.textContent = 'AI (White)';
        } else {
            whiteNameEl.textContent = window.i18n ? window.i18n.t('omok.white') : '백돌 (White)';
        }

        this.resetGame();
    }

    resetGame() {
        clearTimeout(this.aiTimer);
        clearTimeout(this.resultTimer);
        clearInterval(this.timerInterval);
        this.board = Array.from({ length: this.boardSize }, () => Array(this.boardSize).fill(null));
        this.currentTurn = 'black';
        this.isGameOver = false;

        // 승리 선 제거
        this.boardElement.querySelectorAll('.win-line').forEach(el => el.remove());

        const starPoints = [[3,3],[3,7],[3,11],[7,3],[7,7],[7,11],[11,3],[11,7],[11,11]];
        document.querySelectorAll('.cell').forEach(cell => {
            const r = parseInt(cell.dataset.row);
            const c = parseInt(cell.dataset.col);
            cell.classList.remove('has-stone');
            cell.innerHTML = '';
            if (starPoints.some(([sr, sc]) => sr === r && sc === c)) {
                const star = document.createElement('div');
                star.className = 'star-point';
                cell.appendChild(star);
            }
        });

        this.updateUI();
        this.startTimer();
    }

    // ─── 타이머 ───────────────────────────────────────────────

    stopTimer() {
        clearInterval(this.timerInterval);
        this.timerInterval = null;
        this.timerDisplayElement.classList.remove('urgent');
    }

    startTimer(deadline) {
        if (this.isGameOver) return;
        clearInterval(this.timerInterval); // AI가 생각하는 동안 내 시계가 남아 차례를 넘기지 않게 먼저 멈춘다
        // AI 차례엔 타이머 없음
        if (this.gameMode === 'ai' && this.currentTurn === 'white') {
            this.timerDisplayElement.textContent = '-';
            this.timerDisplayElement.classList.remove('urgent');
            return;
        }

        this.timeLeft = deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 30;
        this.updateTimerDisplay();
        if (!this.modeOverlay.classList.contains('hidden')) return; // 모드 창을 열어 둔 동안은 시간이 흐르지 않는다

        this.timerInterval = setInterval(() => {
            this.timeLeft = Math.max(0, this.timeLeft - 1);
            this.updateTimerDisplay();

            if (this.timeLeft <= 0) {
                clearInterval(this.timerInterval);

                // 온라인 대전은 턴이 서버 권위다. 여기서 턴을 넘기지 않고
                // 서버의 move/timeout 메시지가 와야 반영한다(양쪽 판 어긋남 방지).
                if (this.gameMode === 'online') return;

                this.currentTurn = this.currentTurn === 'black' ? 'white' : 'black';
                this.updateUI();
                this.startTimer();

                // AI 모드에서 시간 초과로 AI 차례가 됐을 경우
                if (this.gameMode === 'ai' && this.currentTurn === 'white') {
                    this.scheduleAIMove();
                }
            }
        }, 1000);
    }

    updateTimerDisplay() {
        this.timerDisplayElement.textContent = this.timeLeft;
        if (this.timeLeft <= 10 && this.timeLeft > 0) {
            this.timerDisplayElement.classList.add('urgent');
            this.playTickSound();
        } else {
            this.timerDisplayElement.classList.remove('urgent');
        }
    }

    // ─── 돌 놓기 ─────────────────────────────────────────────

    placeStone(row, col, opts = {}) {
        if (this.isGameOver || this.board[row][col] !== null) return;
        this.playStoneSound();

        this.board[row][col] = this.currentTurn;

        const cell = document.querySelector(`.cell[data-row="${row}"][data-col="${col}"]`);
        cell.classList.add('has-stone');
        const stone = document.createElement('div');
        this.boardElement.querySelector('.stone.last')?.classList.remove('last');
        stone.className = `stone ${this.currentTurn} last`;
        cell.appendChild(stone);

        // 승패 판정 전에 호출한다. 승리 시 아래에서 return 하므로 마지막 수도 전송돼야 한다.
        if (this.onMoveApplied) this.onMoveApplied(row, col, opts);

        const winningCells = this.checkWin(row, col);
        if (winningCells) {
            this.handleWin(winningCells);
            return;
        }

        if (this.checkDraw()) {
            this.handleDraw();
            return;
        }

        this.currentTurn = this.currentTurn === 'black' ? 'white' : 'black';
        this.updateUI();
        this.startTimer();

        if (this.gameMode === 'ai' && this.currentTurn === 'white') {
            this.scheduleAIMove();
        }
    }

    // ─── AI ──────────────────────────────────────────────────

    scheduleAIMove() {
        const delay = this.difficulty === 'easy' ? 1200 : this.difficulty === 'hard' ? 100 : 500;
        this.aiTimer = setTimeout(() => {
            if (this.isGameOver) return;
            const move = this.getBestMove();
            if (move) this.placeStone(move.r, move.c);
        }, delay);
    }

    getBestMove() {
        if (this.difficulty === 'easy') return this.getGreedyMove(0.5, true);
        const depth = this.difficulty === 'hard' ? 4 : 2;
        return this.getSearchMove(depth);
    }

    // 1수 앞만 보는 탐욕적 수 (쉬움용)
    getGreedyMove(defenseFactor, randomize) {
        const candidates = this.getCandidateCells();
        const scored = [];
        for (const { r, c } of candidates) {
            this.board[r][c] = 'white';
            const aiScore = this.evaluatePosition(r, c, 'white');
            this.board[r][c] = null;
            this.board[r][c] = 'black';
            const playerScore = this.evaluatePosition(r, c, 'black');
            this.board[r][c] = null;
            const score = aiScore >= 1000000 ? aiScore : Math.max(aiScore, playerScore * defenseFactor);
            scored.push({ r, c, score });
        }
        scored.sort((a, b) => b.score - a.score);
        if (!scored.length) return { r: 7, c: 7 };
        if (randomize && scored[0].score < 1000000 && scored.length > 1) {
            const pool = scored.slice(0, Math.min(5, scored.length));
            return pool[Math.floor(Math.random() * pool.length)];
        }
        return scored[0];
    }

    // 알파베타 탐색 (보통 2수 / 어려움 4수) — 열린 3·4와 포크(이중위협) 인식
    getSearchMove(maxDepth) {
        const cand = this.searchCandidates(1);
        if (!cand.length) return { r: 7, c: 7 };

        // 1) 즉시 승리 (5목)
        for (const { r, c } of cand) {
            this.board[r][c] = 'white';
            const win = this.evaluatePosition(r, c, 'white') >= 1000000;
            this.board[r][c] = null;
            if (win) return { r, c };
        }
        // 2) 상대 즉시 승리 차단
        const blocks = [];
        for (const { r, c } of cand) {
            this.board[r][c] = 'black';
            const win = this.evaluatePosition(r, c, 'black') >= 1000000;
            this.board[r][c] = null;
            if (win) blocks.push({ r, c });
        }
        if (blocks.length) return this.bestOffenseFrom(blocks);

        // 3) 알파베타
        const ordered = this.orderMoves(cand, 'white');
        let best = ordered[0], bestScore = -Infinity;
        let alpha = -Infinity;
        const beta = Infinity;
        for (const { r, c } of ordered) {
            this.board[r][c] = 'white';
            const score = this.search(maxDepth - 1, alpha, beta, false);
            this.board[r][c] = null;
            if (score > bestScore) { bestScore = score; best = { r, c }; }
            if (bestScore > alpha) alpha = bestScore;
        }
        return best;
    }

    bestOffenseFrom(list) {
        let best = list[0], bestScore = -Infinity;
        for (const { r, c } of list) {
            this.board[r][c] = 'white';
            const s = this.evaluatePosition(r, c, 'white');
            this.board[r][c] = null;
            if (s > bestScore) { bestScore = s; best = { r, c }; }
        }
        return best;
    }

    search(depth, alpha, beta, whiteToMove) {
        const base = this.evaluateBoard();
        if (Math.abs(base) >= 900000 || depth === 0) return base;
        const cand = this.orderMoves(this.searchCandidates(1), whiteToMove ? 'white' : 'black');
        if (!cand.length) return base;
        const CAP = 12;
        let n = 0;
        if (whiteToMove) {
            let best = -Infinity;
            for (const { r, c } of cand) {
                if (n++ >= CAP) break;
                this.board[r][c] = 'white';
                best = Math.max(best, this.search(depth - 1, alpha, beta, false));
                this.board[r][c] = null;
                if (best > alpha) alpha = best;
                if (alpha >= beta) break;
            }
            return best;
        } else {
            let best = Infinity;
            for (const { r, c } of cand) {
                if (n++ >= CAP) break;
                this.board[r][c] = 'black';
                best = Math.min(best, this.search(depth - 1, alpha, beta, true));
                this.board[r][c] = null;
                if (best < beta) beta = best;
                if (alpha >= beta) break;
            }
            return best;
        }
    }

    // 돌 주변 빈 칸만 후보로
    searchCandidates(radius) {
        const set = new Set();
        let has = false;
        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                if (!this.board[r][c]) continue;
                has = true;
                for (let dr = -radius; dr <= radius; dr++) {
                    for (let dc = -radius; dc <= radius; dc++) {
                        const nr = r + dr, nc = c + dc;
                        if (nr >= 0 && nr < this.boardSize && nc >= 0 && nc < this.boardSize && !this.board[nr][nc]) {
                            set.add(nr * this.boardSize + nc);
                        }
                    }
                }
            }
        }
        if (!has) return [{ r: 7, c: 7 }];
        return Array.from(set).map(k => ({ r: Math.floor(k / this.boardSize), c: k % this.boardSize }));
    }

    orderMoves(cand, player) {
        const opp = player === 'white' ? 'black' : 'white';
        return cand.map(({ r, c }) => {
            this.board[r][c] = player;
            const a = this.evaluatePosition(r, c, player);
            this.board[r][c] = null;
            this.board[r][c] = opp;
            const d = this.evaluatePosition(r, c, opp);
            this.board[r][c] = null;
            return { r, c, h: Math.max(a, d * 0.9) };
        }).sort((x, y) => y.h - x.h);
    }

    // 보드 전체 평가 (길이 5 윈도우; white 양수, black 음수)
    evaluateBoard() {
        const W = [0, 2, 12, 120, 1500, 1000000];
        const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
        const n = this.boardSize;
        let score = 0;
        for (let r = 0; r < n; r++) {
            for (let c = 0; c < n; c++) {
                for (const [dr, dc] of dirs) {
                    const er = r + dr * 4, ec = c + dc * 4;
                    if (er < 0 || er >= n || ec < 0 || ec >= n) continue;
                    let w = 0, b = 0;
                    for (let k = 0; k < 5; k++) {
                        const v = this.board[r + dr * k][c + dc * k];
                        if (v === 'white') w++; else if (v === 'black') b++;
                    }
                    if (w && b) continue;
                    if (w) score += W[w]; else if (b) score -= W[b];
                }
            }
        }
        return score;
    }

    getCandidateCells() {
        const candidates = new Set();
        const range = this.difficulty === 'easy' ? 1 : this.difficulty === 'hard' ? 3 : 2;

        let hasAny = false;
        for (let r = 0; r < this.boardSize; r++) {
            for (let c = 0; c < this.boardSize; c++) {
                if (this.board[r][c] === null) continue;
                hasAny = true;
                for (let dr = -range; dr <= range; dr++) {
                    for (let dc = -range; dc <= range; dc++) {
                        const nr = r + dr, nc = c + dc;
                        if (nr >= 0 && nr < this.boardSize && nc >= 0 && nc < this.boardSize && this.board[nr][nc] === null) {
                            candidates.add(`${nr},${nc}`);
                        }
                    }
                }
            }
        }

        if (!hasAny) return [{ r: 7, c: 7 }];

        return Array.from(candidates).map(key => {
            const [r, c] = key.split(',').map(Number);
            return { r, c };
        });
    }

    evaluatePosition(row, col, player) {
        const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];
        let total = 0;

        for (const [dr, dc] of directions) {
            let count = 1;
            let openEnds = 0;

            // 한쪽 방향
            let r = row + dr, c = col + dc;
            while (r >= 0 && r < this.boardSize && c >= 0 && c < this.boardSize && this.board[r][c] === player) {
                count++; r += dr; c += dc;
            }
            if (r >= 0 && r < this.boardSize && c >= 0 && c < this.boardSize && this.board[r][c] === null) openEnds++;

            // 반대 방향
            r = row - dr; c = col - dc;
            while (r >= 0 && r < this.boardSize && c >= 0 && c < this.boardSize && this.board[r][c] === player) {
                count++; r -= dr; c -= dc;
            }
            if (r >= 0 && r < this.boardSize && c >= 0 && c < this.boardSize && this.board[r][c] === null) openEnds++;

            total += this.getPatternScore(count, openEnds);
        }

        return total;
    }

    getPatternScore(count, openEnds) {
        if (count >= 5) return 1000000;
        if (openEnds === 0) return 0;
        if (count === 4) return openEnds === 2 ? 100000 : 10000;
        if (count === 3) return openEnds === 2 ? 5000 : 500;
        if (count === 2) return openEnds === 2 ? 100 : 10;
        return openEnds === 2 ? 5 : 1;
    }

    // ─── 승패 판정 ────────────────────────────────────────────

    checkWin(row, col) {
        const directions = [
            [[0, 1], [0, -1]],
            [[1, 0], [-1, 0]],
            [[1, 1], [-1, -1]],
            [[1, -1], [-1, 1]]
        ];

        const player = this.board[row][col];

        for (const dir of directions) {
            let count = 1;
            let currentLine = [{ r: row, c: col }];

            for (const [dr, dc] of dir) {
                let r = row + dr, c = col + dc;
                while (r >= 0 && r < this.boardSize && c >= 0 && c < this.boardSize && this.board[r][c] === player) {
                    count++;
                    currentLine.push({ r, c });
                    r += dr; c += dc;
                }
            }

            if (count >= 5) return currentLine;
        }
        return null;
    }

    checkDraw() {
        for (let r = 0; r < this.boardSize; r++)
            for (let c = 0; c < this.boardSize; c++)
                if (this.board[r][c] === null) return false;
        return true;
    }

    drawWinLine(winningCells) {
        const sorted = [...winningCells].sort((a, b) => a.r - b.r || a.c - b.c);
        const first = sorted[0];
        const last = sorted[sorted.length - 1];

        const boardRect = this.boardElement.getBoundingClientRect();
        const cellW = boardRect.width / this.boardSize;
        const cellH = boardRect.height / this.boardSize;

        const x1 = first.c * cellW + cellW / 2;
        const y1 = first.r * cellH + cellH / 2;
        const x2 = last.c * cellW + cellW / 2;
        const y2 = last.r * cellH + cellH / 2;

        const length = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
        const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;

        const line = document.createElement('div');
        line.className = 'win-line';
        line.style.width = `${length}px`;
        line.style.left = `${x1}px`;
        line.style.top = `${y1}px`;
        line.style.transform = `translateY(-50%) rotate(${angle}deg)`;
        this.boardElement.appendChild(line);
    }

    handleWin(winningCells) {
        this.isGameOver = true;
        clearInterval(this.timerInterval);
        this.timerDisplayElement.classList.remove('urgent');

        winningCells.forEach(({ r, c }) => {
            const stone = document.querySelector(`.cell[data-row="${r}"][data-col="${c}"] .stone`);
            if (stone) stone.classList.add('winning');
        });

        this.drawWinLine(winningCells);

        this.resultTimer = setTimeout(() => {
            const isBlack = this.currentTurn === 'black';
            const isLose = this.gameMode === 'online' ? isBlack !== (this.myColor === 'black') : !isBlack && this.gameMode === 'ai';
            let winnerName;
            if (this.gameMode === 'ai') {
                winnerName = isBlack ? window.i18n.t('omok.you.win') : window.i18n.t('omok.ai.win');
            } else {
                winnerName = isBlack ? window.i18n.t('omok.black.win') : window.i18n.t('omok.white.win');
            }
            this.winTitle.textContent = isLose ? window.i18n.t('game.lose') : window.i18n.t('game.win');
            this.winTitle.classList.toggle('result-lose', isLose);
            this.winDesc.textContent = winnerName;
            this.winOverlay.classList.remove('hidden');
            if (this.gameMode === 'online' && this.onGameOver) this.onGameOver();
        }, 800);
    }

    handleDraw() {
        this.isGameOver = true;
        clearInterval(this.timerInterval);
        this.timerDisplayElement.classList.remove('urgent');
        this.statusMessageElement.textContent = window.i18n.t('game.draw.msg');
        this.resultTimer = setTimeout(() => {
            this.winTitle.textContent = window.i18n.t('game.draw');
            this.winDesc.textContent = window.i18n.t('game.close');
            this.winTitle.style.background = 'linear-gradient(to right, #94a3b8, #64748b)';
            this.winOverlay.classList.remove('hidden');
            if (this.gameMode === 'online' && this.onGameOver) this.onGameOver();
        }, 800);
    }

    // ─── UI ──────────────────────────────────────────────────

    updateUI() {
        this.boardElement.dataset.turn = this.currentTurn;

        if (this.currentTurn === 'black') {
            this.playerBlackElement.classList.add('active');
            this.playerWhiteElement.classList.remove('active');
            this.statusMessageElement.textContent = window.i18n.t('omok.black.turn');
        } else {
            this.playerWhiteElement.classList.add('active');
            this.playerBlackElement.classList.remove('active');
            this.statusMessageElement.textContent = this.gameMode === 'ai' ? window.i18n.t('game.ai.thinking') : window.i18n.t('omok.white.turn');
        }
    }

    refreshLang() {
        if (!this.isGameOver) this.updateUI();
    }
}

// script 태그가 body 맨 아래에 있으므로 DOM이 이미 준비됨
window.omokGame = new OmokGame();
