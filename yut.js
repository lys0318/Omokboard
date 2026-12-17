// 윷놀이 (Yut Nori) — 표준 윷판(외곽 + 대각선 지름길) · PvP + AI
// 노드: 0~19 외곽, 20~24 대각선/중앙, FINISH=99, WAIT=-1
const YUT_FINISH = 99, YUT_WAIT = -1;
// 윷가락 4개가 각각 반반 → 빽도 1/16, 도 3/16, 개 6/16, 걸 4/16, 윷 1/16, 모 1/16 (rollYut과 같은 분포)
const YUT_ODDS = [[-1, 1/16], [1, 3/16], [2, 6/16], [3, 4/16], [4, 1/16], [5, 1/16]];
// 참가자 키(차례 순서 = 빨강·파랑·초록·노랑)와 온라인 방 좌석 이름
const YUT_KEYS = ['p1', 'p2', 'p3', 'p4'];
const YUT_SEAT = { p1: 'black', p2: 'white', p3: 'green', p4: 'yellow' };
const YUT_KEY_OF = { black: 'p1', white: 'p2', green: 'p3', yellow: 'p4' };
// 말 / 말 하이라이트 / 상태 글자색 / 이름
const YUT_COLORS = {
    p1: { fill: '#ef4444', light: '#ff9a9a', text: '#fca5a5', ko: '빨강', en: 'Red' },
    p2: { fill: '#3b82f6', light: '#9ec2ff', text: '#93c5fd', ko: '파랑', en: 'Blue' },
    p3: { fill: '#22c55e', light: '#86efac', text: '#86efac', ko: '초록', en: 'Green' },
    p4: { fill: '#eab308', light: '#fde047', text: '#fde047', ko: '노랑', en: 'Yellow' },
};
// shieldNode: 도깨비 감투(보호막)를 쓴 칸. 주인 차례가 다시 오면 사라진다
const yutFreshPlayer = () => ({ tokens: [YUT_WAIT, YUT_WAIT, YUT_WAIT, YUT_WAIT], done: 0, shieldNode: null });
// 도깨비 주머니 카드 이름(화면용). 효과는 applyCard
const YUT_CARD_TEXT = {
    again:  { ko: '한 번 더! · 윷을 한 번 더 던져요', en: 'Throw Again · Flick once more' },
    fwd2:   { ko: '도깨비 발걸음 · 두 칸 앞으로', en: 'Goblin Stride · +2' },
    back1:  { ko: '헛발질 · 한 칸 뒤로', en: 'Stumble · −1' },
    swap:   { ko: '자리 바꾸기 · 상대 말과 자리를 바꿔요', en: 'Swap Places · Trade spots with a rival' },
    shield: { ko: '도깨비 감투 · 다음 내 차례까지 안 잡힘', en: "Goblin Hat · Can't be caught" },
    leader: { ko: '도깨비 장난 · 선두 한 칸 뒤로', en: 'Goblin Prank · Leader −1' },
    trap:       { ko: '약한 함정 · 원하는 칸에 설치, 걸리면 두 칸 뒤로', en: 'Weak Trap · Set it on any space, −2 if caught' },
    trapStrong: { ko: '강한 함정 · 원하는 칸에 설치, 걸리면 처음부터', en: 'Strong Trap · Set it on any space, back to the start if caught' },
    dud:    { ko: '꽝 · 아무 일도 없어요', en: 'Dud · Nothing happens' },
};

// AI가 노린 구역에 실제로 들어갈 확률(난이도별). node scripts/yut-flick-stats.mjs --ai 의 출력
const AI_HIT = {
    easy:   { 도: 1, 개: 0.62, 걸: 0.48, 윷: 0.17, 모: 0.11 },
    normal: { 도: 1, 개: 0.75, 걸: 0.6, 윷: 0.21, 모: 0.12 },
    hard:   { 도: 1, 개: 0.79, 걸: 0.61, 윷: 0.21, 모: 0.12 },
};
const yutGauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

class YutGame {
    constructor() {
        this.coords = {
            0:[5,5],1:[5,4],2:[5,3],3:[5,2],4:[5,1],5:[5,0],
            6:[4,0],7:[3,0],8:[2,0],9:[1,0],10:[0,0],
            11:[0,1],12:[0,2],13:[0,3],14:[0,4],15:[0,5],
            16:[1,5],17:[2,5],18:[3,5],19:[4,5],
            20:[3.75,1.25],21:[1.25,1.25],22:[2.5,2.5],23:[3.75,3.75],24:[1.25,3.75]
        };
        this.bigNodes = [0,5,10,15,22];

        this.players = {};
        for (const k of YUT_KEYS) this.players[k] = yutFreshPlayer();
        this.order = ['p1', 'p2'];  // 이번 판 참가자(차례 순서). 같은 기기·온라인은 2~4명
        this.rule = 'basic';        // 'basic' | 'dokkaebi'
        this.nodes = [];            // 도깨비 칸(도깨비 윷만)
        this.traps = [];            // 설치된 함정 [{ node, strong }]
        this.trapHit = null;        // 방금 걸린 함정 { key, strong }(알림용)
        this.playerCount = 2;
        this.current = 'p1';
        this.gameMode = 'pvp';
        this.vsAI = false;
        this.difficulty = 'normal';
        this.results = [];          // [{v,name}]
        this.canThrow = true;
        this.phase = 'throw';       // 'throw' | 'selectToken' | 'selectDest' | 'pouch' | 'selectSpot'
        this.view = 'board';        // 'board' | 'mat'(도깨비 윷 멍석)
        this.pouch = null;          // 도깨비 주머니를 여는 칸(카드를 기다리는 중)
        this.drawPending = false;   // 온라인: 카드를 요청하고 기다리는 중
        this.spotOptions = [];      // 카드로 고를 수 있는 칸(자리 바꾸기 대상·함정 놓을 칸)
        this.pickCard = null;       // 칸을 고르는 중인 카드
        this.selectedToken = null;
        this.destOptions = [];      // [{v,name,dest,x,y}]
        this.isGameOver = false;
        this.busy = false;
        this.glow = 0;
        this.inputLocked = false; // 온라인 대전: 내 차례가 아니면 true
        this.hooks = {};
        this.onGameOver = null; // 온라인 대전: 대국 종료를 알리는 훅
        this._glowRAF = null;

        this.canvas = document.getElementById('yut-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.mat = typeof YutMat !== 'undefined' ? new YutMat(this) : null;
        this.cardEl = document.getElementById('yut-card');
        this.spotSkipBtn = document.getElementById('yut-spot-skip');
        this.peekBtn = document.getElementById('yut-peek');
        this.statusEl = document.getElementById('yut-status');
        this.throwBtn = document.getElementById('yut-throw-btn');
        this.resultsEl = document.getElementById('yut-results');
        this.throwResultEl = document.getElementById('yut-throw-result');
        this.modeOverlay = document.getElementById('yut-mode-overlay');
        this.winOverlay = document.getElementById('yut-win-overlay');
        this.winTitle = document.getElementById('yut-win-title');
        this.winDesc = document.getElementById('yut-win-desc');
        this.infoEls = {}; this.playerEls = {};
        for (const k of YUT_KEYS) {
            this.infoEls[k] = document.getElementById(`yut-${k}-info`);
            this.playerEls[k] = document.getElementById(`yut-player-${k}`);
        }

        this.resize();
        window.addEventListener('resize', () => this.resize());
        this.bindEvents();
    }

    get en() { return window.i18n && window.i18n.getLang() === 'en'; }

    resize() {
        const maxW = Math.max(280, Math.min(window.innerWidth - 32, 460)); // innerWidth가 0으로 잡히는 상황(프리렌더 등)에서 음수 크기로 캔버스가 터지지 않도록 하한을 둔다
        this.W = maxW; this.H = maxW;
        this.canvas.width = this.W; this.canvas.height = this.H;
        this.margin = this.W * 0.1;
        this.draw();
    }

    nodePos(id) {
        const [gx, gy] = this.coords[id];
        const span = this.W - this.margin * 2;
        return { x: this.margin + gx/5*span, y: this.margin + gy/5*span };
    }
    finishPos() { const p = this.nodePos(0); return { x: p.x, y: p.y + this.W*0.075 }; }

    bindEvents() {
        this.throwBtn.addEventListener('click', () => this.onThrow());
        this.peekBtn?.addEventListener('click', () => this.closeMat());
        this.canvas.addEventListener('click', (e) => this.onCanvasClick(e));
        this.spotSkipBtn?.addEventListener('click', () => { if (this.phase === 'selectSpot') this.finishCard(this.pickCard, null); });
        // 1단계: 규칙(기본 윷·도깨비 윷)
        for (const rule of ['basic', 'dokkaebi']) document.getElementById(`yut-rule-${rule}`)?.addEventListener('click', () => {
            this.rule = rule;
            document.getElementById('yut-step-rule').classList.add('hidden');
            document.getElementById('yut-step-mode').classList.remove('hidden');
            this.updateThrowBtn();
        });
        document.getElementById('yut-mode-back')?.addEventListener('click', () => {
            document.getElementById('yut-step-mode').classList.add('hidden');
            document.getElementById('yut-step-rule').classList.remove('hidden');
        });
        // 같은 기기: 인원(2~4)을 고른 뒤 시작
        document.getElementById('yut-pvp-btn').addEventListener('click', () => {
            document.getElementById('yut-step-mode').classList.add('hidden');
            document.getElementById('yut-step-count').classList.remove('hidden');
        });
        for (const n of [2, 3, 4]) document.getElementById(`yut-count-${n}`).addEventListener('click', () => this.startGame('pvp', null, n));
        document.getElementById('yut-count-back').addEventListener('click', () => {
            document.getElementById('yut-step-count').classList.add('hidden');
            document.getElementById('yut-step-mode').classList.remove('hidden');
        });
        document.getElementById('yut-ai-select-btn').addEventListener('click', () => {
            document.getElementById('yut-step-mode').classList.add('hidden');
            document.getElementById('yut-step-diff').classList.remove('hidden');
        });
        document.getElementById('yut-online-select-btn').addEventListener('click', () => {
            document.getElementById('yut-step-mode').classList.add('hidden');
            document.getElementById('yut-step-online').classList.remove('hidden');
        });
        document.getElementById('yut-easy-btn').addEventListener('click',   () => this.startGame('ai','easy'));
        document.getElementById('yut-normal-btn').addEventListener('click', () => this.startGame('ai','normal'));
        document.getElementById('yut-hard-btn').addEventListener('click',   () => this.startGame('ai','hard'));
        document.getElementById('yut-diff-back').addEventListener('click', () => { window.location.href='index.html'; });
        document.getElementById('yut-reset-btn').addEventListener('click', () => this.showModeScreen());
        document.getElementById('yut-modal-reset').addEventListener('click', () => {
            this.winOverlay.classList.add('hidden'); this.showModeScreen();
        });
    }

    showModeScreen() {
        this.stopGlow();
        this.modeOverlay.classList.remove('hidden');
        document.getElementById('yut-step-rule')?.classList.remove('hidden');
        for (const s of ['mode', 'diff', 'count', 'online', 'online-join']) document.getElementById(`yut-step-${s}`)?.classList.add('hidden');
    }

    // count: 같은 기기 인원(2~4). AI 대전은 늘 1대1, 온라인은 방의 자리 목록(setupOnline)을 따른다.
    startGame(mode, diff, count = 2) {
        // 'online'도 그대로 보존해야 온라인 전용 분기(입력 잠금·훅)가 걸린다.
        this.gameMode = mode === 'ai' ? 'ai' : mode === 'online' ? 'online' : 'pvp';
        this.vsAI = mode === 'ai';
        this.difficulty = diff || 'normal';
        this.playerCount = mode === 'pvp' ? Math.min(4, Math.max(2, count || 2)) : 2;
        this.modeOverlay.classList.add('hidden');
        this.reset();
    }

    // 새 판을 차리면(reset·setupOnline) 지난 판이 예약해 둔 일은 버린다
    later(fn, ms) {
        const no = this.gameNo;
        setTimeout(() => { if (no === this.gameNo) fn(); }, ms);
    }

    reset() {
        this.gameNo = (this.gameNo || 0) + 1;
        for (const k of YUT_KEYS) this.players[k] = yutFreshPlayer();
        this.order = YUT_KEYS.slice(0, this.playerCount || 2);
        this.current = this.order[0];
        // 온라인은 방이 도깨비 칸을 정해 준다(setupOnline). 로컬은 판마다 새로 뽑는다
        if (this.gameMode !== 'online') this.nodes = this.rule === 'dokkaebi' ? YutFlick.placeDokkaebi(Math.random) : [];
        this.traps = []; this.trapHit = null;
        this.results = [];
        this.canThrow = true;
        this.phase = 'throw';
        this.selectedToken = null;
        this.destOptions = [];
        this.isGameOver = false;
        this.busy = false;
        this.clearDokkaebi();
        this.throwResultEl.textContent = '';
        this.stopGlow();
        this.renderResults();
        this.draw();
        this.updateStatus();
        this.updateThrowBtn();
    }

    // ─── 윷 던지기 ────────────────────────────────────────────
    // 윷가락 4개 중 하나를 "표식 막대"로 두고, 평면이 딱 1개(도) 나왔는데
    // 그게 표식 막대일 때만 빽도로 갈린다 (실제 윷 도구의 뒷도 막대와 같은 원리).
    // 도(4/16) 전체를 도(3/16)·빽도(1/16)로 쪼갤 뿐, 개·걸·윷·모 확률은 그대로다.
    // sticks: 온라인 대전에서 서버가 뽑아 보낸 윷가락 4개의 앞뒤(boolean).
    // 로컬(2인·AI)에서는 인자 없이 불러 그대로 여기서 뽑는다.
    rollYut(sticks) {
        let flats = 0, markedFlat = false;
        for (let i = 0; i < 4; i++) {
            const up = sticks ? !!sticks[i] : Math.random() < 0.5;
            if (up) flats++;
            if (i === 0 && up) markedFlat = true;
        }
        if (flats === 1 && markedFlat) return { v: -1, name: '빽도' };
        const map = { 1:{v:1,name:'도'}, 2:{v:2,name:'개'}, 3:{v:3,name:'걸'}, 4:{v:4,name:'윷'}, 0:{v:5,name:'모'} };
        return map[flats];
    }

    onThrow() {
        if (this.isGameOver || this.busy || !this.canThrow) return;
        if (this.pouch != null || this.phase === 'selectSpot' || this.view === 'mat') return;
        if (this.gameMode === 'ai' && this.current === 'p2') return;
        if (this.gameMode === 'online' && this.inputLocked) return;
        // 도깨비 윷: 멍석을 열어 당겨서 튕긴다
        if (this.rule === 'dokkaebi') { this.openMat(); return; }
        // 온라인에서는 내가 직접 뽑지 않는다 — 서버가 뽑아 양쪽에 뿌려준다.
        if (this.gameMode === 'online') { this.hooks.requestThrow?.(); return; }
        this.doThrow();
    }

    // 도깨비 윷: 멍석을 열고 튕기기를 받는다. 온라인은 서버가 흔들림·결과를 정해 모두에게 보낸다
    openMat() {
        if (!this.mat) return;
        this.mat.open({ interactive: true, onShot: (vx, vy) => {
            if (this.gameMode === 'online') { this.hooks.requestFlick?.(vx, vy); this.updateThrowBtn(); return; }
            const w = YutFlick.wobble(vx, vy, Math.random(), Math.random());
            this.applyServerFlick(w.vx, w.vy, YutFlick.simulate(w.vx, w.vy).result, true);
        } });
        this.updateThrowBtn();
    }
    // 튕기기 전에 말판을 다시 본다. '멍석에 튕기기'로 돌아온다
    closeMat() {
        if (this.view !== 'mat' || !this.mat.interactive) return;
        this.mat.close();
        this.updateThrowBtn();
    }

    // 튕긴 윷가락을 멍석에 재생하고 0.8초 결과를 보여 준 뒤 판으로 돌아가 반영한다
    applyServerFlick(vx, vy, result, mine) {
        if (this.isGameOver) return;
        // 재생 중에 새 판 상태가 오면(clearDokkaebi) 이 결과는 버린다 — 상태가 이미 그 뒤를 담고 있다
        const id = this.flickSeq = (this.flickSeq || 0) + 1;
        const finish = () => { if (id !== this.flickSeq) return; this.busy = false; this.applyThrowResult(result, { emit: mine }); };
        if (!this.mat) { finish(); return; }
        this.busy = true;
        if (this.view !== 'mat') this.mat.open({ interactive: false });
        this.mat.interactive = false;
        this.updateThrowBtn(); this.updateStatus();
        this.mat.play(vx, vy).then(() => setTimeout(() => { if (id === this.flickSeq) this.mat.close(); finish(); }, 800));
    }

    // 서버가 뽑아준 윷가락을 반영한다. mine이면(내 차례면) 턴이 끝나는 경우
    // 상대에게 알려야 하므로 emit 플래그를 켜서 넘긴다.
    applyServerThrow(sticks, mine) {
        if (this.isGameOver) return;
        this.doThrow(sticks, { emit: mine });
    }

    // 온라인 대전: 지금 판 상태와 다음 차례를 상대에게 보낸다.
    // 윷놀이는 한 턴에 던지기·이동이 여러 번 섞이므로, 행동이 끝난 시점의
    // 상태를 통째로 보내고 받는 쪽은 그대로 반영한다(규칙 재계산 없이).
    emitOnlineState() {
        if (this.gameMode !== 'online') return;
        this.hooks.afterMove?.({ nextTurn: YUT_SEAT[this.current] });
        this.trapHit = null; // 알림은 한 번만 보낸다
    }

    doThrow(sticks, opts) {
        this.applyThrowResult(this.rollYut(sticks), opts);
    }

    // 던진 결과 하나를 반영한다. r이 null이면 낙(멍석 밖): 이 결과는 없고, 윷·모로 생긴 한 번 더도 사라진다
    applyThrowResult(r, opts) {
        if (r) {
            this.results.push(r);
            const bonus = (r.name === '윷' || r.name === '모');
            this.canThrow = bonus;
            this.throwResultEl.textContent = (this.en ? this.engName(r.name) : r.name) + ' (' + r.v + ')' + (bonus ? (this.en ? ' — throw again!' : ' — 한 번 더!') : '');
        } else {
            this.canThrow = false;
            this.throwResultEl.textContent = this.en ? 'Out! Off the mat' : '낙! 멍석 밖으로 나갔어요';
        }
        this.renderResults();
        if (!this.hasAnyMove()) {
            // 움직일 말이 전혀 없음
            if (!this.canThrow) {
                this.setStatusNoMove();
                // 온라인에서 남이 던졌으면 차례는 던진 사람이 보낸 상태로만 넘어간다.
                // 여기서도 넘기면, 그 상태가 이 타이머보다 먼저 왔을 때 한 사람을 건너뛴다
                if (this.gameMode !== 'online' || opts?.emit) this.later(() => {
                    this.endTurn();
                    if (opts?.emit) this.emitOnlineState();
                }, 900);
            }
            else { this.updateStatus(); }
            this.updateThrowBtn();
            return;
        }
        this.phase = 'selectToken';
        this.selectedToken = null;
        this.destOptions = [];
        this.updateGlow();
        this.updateStatus();
        this.updateThrowBtn();
        // 말을 고르기 전에도 던진 결과를 저장해 재접속 때 다시 던지지 않는다.
        if (opts?.emit) this.emitOnlineState();
    }

    engName(n){ return ({'도':'Do','개':'Gae','걸':'Geol','윷':'Yut','모':'Mo','빽도':'Backdo'})[n]; }

    hasAnyMove() {
        if (!this.results.length) return false;
        const p = this.players[this.current];
        // 대기 말만 있는데 결과가 빽도뿐인 경우처럼, 토큰은 있어도 실제로 쓸 수
        // 없는 결과일 수 있으므로 (토큰, 결과) 조합의 실제 합법성까지 확인한다.
        return p.tokens.some(pos => {
            if (pos === YUT_FINISH) return false;
            return this.results.some(r => this.travel(pos, r.v).legal !== false);
        });
    }
    setStatusNoMove() { this.statusEl.textContent = this.en ? 'No moves — turn passes' : '움직일 말이 없어 턴 넘김'; }

    // ─── 이동 경로 ────────────────────────────────────────────
    nextNode(pos, prev, firstStep) {
        if (firstStep && pos === 5)  return { pos: 20, prev: 5 };
        if (firstStep && pos === 10) return { pos: 21, prev: 10 };
        if (firstStep && pos === 22) return { pos: 23, prev: 22 };
        if (pos === 20) return { pos: 22, prev: 20 };
        if (pos === 21) return { pos: 22, prev: 21 };
        if (pos === 22) return (prev === 20) ? { pos: 24, prev: 22 } : { pos: 23, prev: 22 };
        if (pos === 24) return { pos: 15, prev: 24 };
        if (pos === 23) return { pos: YUT_FINISH, prev: 23 };
        if (pos === 19) return { pos: YUT_FINISH, prev: 19 };
        return { pos: pos + 1, prev: pos };
    }

    // nextNode()의 역방향(빽도용). 지름길 합류점(22)은 어느 대각선에서 왔는지
    // 말의 위치에 저장돼 있지 않아 구분할 수 없으므로, 5-대각선(20) 쪽을 되돌아가는
    // 경로로 간주한다. 22에 멈춘 말이 드물고, 어느 쪽으로 되돌리든 판 위의 유효한
    // 칸으로만 이동하므로 실사용에 문제되지 않는다.
    prevNode(pos) {
        if (pos === 0)  return { pos: YUT_WAIT };
        if (pos === 20) return { pos: 5 };
        if (pos === 21) return { pos: 10 };
        if (pos === 22) return { pos: 20 };
        if (pos === 23) return { pos: 22 };
        if (pos === 24) return { pos: 22 };
        return { pos: pos - 1 };
    }

    // start 노드에서 steps 칸 이동. 도=1..모=5 만큼 정확히 전진, 빽도(steps=-1)는 후진.
    travel(startPos, steps) {
        if (steps < 0) {
            // 빽도는 이미 판에 나온 말만 물릴 수 있다 (대기 말을 낼 수는 없음).
            if (startPos === YUT_WAIT) return { pos: YUT_WAIT, prev: YUT_WAIT, legal: false };
            let pos = startPos;
            for (let s = 0; s < -steps; s++) {
                pos = this.prevNode(pos).pos;
                if (pos === YUT_WAIT) break; // 출발점 이전으로는 더 물러나지 않는다
            }
            return { pos, prev: -2, legal: true };
        }
        // 대기 말은 출발점(노드0)에서 시작해 steps칸 전진 → 도:1, 개:2, 걸:3, 윷:4, 모:5
        let pos, prev, first;
        if (startPos === YUT_WAIT) { pos = 0; prev = YUT_WAIT; first = false; }
        else { pos = startPos; prev = -2; first = true; }
        for (let s = 0; s < steps; s++) {
            const nx = this.nextNode(pos, prev, first && s === 0 && startPos !== YUT_WAIT);
            pos = nx.pos; prev = nx.prev;
            if (pos === YUT_FINISH) return { pos, prev, legal: true };
        }
        return { pos, prev, legal: true };
    }

    tokensAt(player, node) {
        const out = [];
        this.players[player].tokens.forEach((t, i) => { if (t === node) out.push(i); });
        return out;
    }

    movableTokens() {
        const p = this.players[this.current];
        const out = []; const seen = new Set(); let waitShown = false;
        p.tokens.forEach((pos, i) => {
            if (pos === YUT_FINISH) return;
            if (pos === YUT_WAIT) { if (waitShown) return; waitShown = true; out.push(i); return; }
            if (seen.has(pos)) return; seen.add(pos); out.push(i);
        });
        return out;
    }

    tokenScreenPos(idx) {
        if (idx == null) return { x: -100, y: -100 };
        const pos = this.players[this.current].tokens[idx];
        if (pos === YUT_WAIT) return this.waitPos(this.current, this._waitOrder(this.current, idx));
        if (pos === YUT_FINISH || this.coords[pos] === undefined) return { x: -100, y: -100 };
        const p = this.nodePos(pos), o = this.stackOffset(pos, this.current);
        return { x: p.x + o.dx, y: p.y + o.dy };
    }

    // 한 칸에 여러 사람 말이 함께 설 때(보호막·카드 이동) 사람마다 자리를 비켜 준다
    stackOffset(node, key) {
        const here = this.order.filter(k => this.players[k].tokens.includes(node));
        const i = here.indexOf(key), d = this.W * 0.022;
        if (here.length < 2 || i < 0) return { dx: 0, dy: 0 };
        if (here.length === 2) return { dx: i === 0 ? -d : d, dy: 0 };
        return { dx: i % 2 ? d : -d, dy: i < 2 ? -d : d };
    }
    _waitOrder(player, idx) {
        // idx가 대기 말 중 몇 번째인지
        let k = 0;
        const toks = this.players[player].tokens;
        for (let i = 0; i < idx; i++) if (toks[i] === YUT_WAIT) k++;
        return k;
    }

    computeDestOptions(idx) {
        const pos = this.players[this.current].tokens[idx];
        const opts = []; const seenV = new Set();
        for (const r of this.results) {
            if (seenV.has(r.v)) continue; seenV.add(r.v);
            const t = this.travel(pos, r.v);
            if (t.legal === false) continue; // 대기 말은 빽도를 쓸 수 없음
            const dest = t.pos;
            const xy = dest === YUT_FINISH ? this.finishPos() : this.nodePos(dest);
            opts.push({ v: r.v, name: r.name, dest, x: xy.x, y: xy.y });
        }
        return opts;
    }

    // ─── 입력 (캔버스) ────────────────────────────────────────
    onCanvasClick(e) {
        if (this.view === 'mat') return; // 멍석은 yut-mat.js가 포인터로 처리한다
        if (this.isGameOver || this.busy) return;
        if (this.gameMode === 'ai' && this.current === 'p2') return;
        if (this.gameMode === 'online' && this.inputLocked) return;
        if (this.phase === 'selectSpot') {
            const rect = this.canvas.getBoundingClientRect();
            const x = (e.clientX - rect.left) * (this.canvas.width / rect.width);
            const y = (e.clientY - rect.top) * (this.canvas.height / rect.height);
            const pick = this.spotOptions.find(n => { const p = this.nodePos(n); return Math.hypot(x - p.x, y - p.y) < this.W * 0.06; });
            if (pick != null) this.finishCard(this.pickCard, pick);
            return;
        }
        if (!this.results.length) {
            this.statusEl.textContent = this.canThrow ? (this.en ? 'Throw the yut' : '윷을 던지세요') : '';
            return;
        }
        const rect = this.canvas.getBoundingClientRect();
        const x = (e.clientX - rect.left) * (this.canvas.width / rect.width);
        const y = (e.clientY - rect.top) * (this.canvas.height / rect.height);
        const R = this.W * 0.06;

        if (this.phase === 'selectDest') {
            // 목적지 마커 클릭?
            let pick = null, pd = R;
            for (const opt of this.destOptions) {
                const d = Math.hypot(x - opt.x, y - opt.y);
                if (d < pd) { pd = d; pick = opt; }
            }
            if (pick) { this.applyChosen(this.selectedToken, pick); return; }
            // 아니면 다른 말 재선택 시도 (아래로)
        }

        // 말 선택
        const movable = this.movableTokens();
        let pickIdx = null, pdist = this.W * 0.07;
        for (const i of movable) {
            const xy = this.tokenScreenPos(i);
            const d = Math.hypot(x - xy.x, y - xy.y);
            if (d < pdist) { pdist = d; pickIdx = i; }
        }
        if (pickIdx != null) {
            this.selectedToken = pickIdx;
            this.destOptions = this.computeDestOptions(pickIdx);
            this.phase = 'selectDest';
            this.updateStatus();
            this.draw();
        } else {
            // 빈 곳 클릭 → 선택 해제
            this.selectedToken = null;
            this.destOptions = [];
            this.phase = 'selectToken';
            this.updateStatus();
            this.draw();
        }
    }

    applyChosen(tokenIdx, opt) {
        // 결과 소비 (해당 값 1개)
        const ri = this.results.findIndex(r => r.v === opt.v);
        if (ri < 0) return;
        this.results.splice(ri, 1);
        const res = this.executeMove(this.current, tokenIdx, opt.v);
        this.selectedToken = null;
        this.destOptions = [];
        this.renderResults();
        if (res.captured) this.canThrow = true;
        this.draw();
        if (this.checkWin()) { this.stopGlow(); this.emitOnlineState(); return; }
        if (res.dokkaebi) { this.openPouch(res.dest); return; }
        this.afterMovePhase();
        this.emitOnlineState();
    }

    // ─── 도깨비 주머니 ─────────────────────────────────────────
    // 도깨비 칸에 멈췄다. 카드를 뽑는 동안은 입력을 막는다(온라인은 서버가 카드를 뽑는다)
    openPouch(node) {
        this.pouch = node; this.busy = true; this.phase = 'pouch';
        this.selectedToken = null; this.destOptions = [];
        this.stopGlow(); this.draw(); this.updateStatus(); this.updateThrowBtn();
        if (this.gameMode === 'online') { this.emitOnlineState(); this.requestDrawOnce(); return; }
        this.applyServerCard(YutFlick.drawCard(Math.random()), true);
    }

    requestDrawOnce() {
        if (this.drawPending) return;
        this.drawPending = true;
        this.hooks.requestDraw?.();
    }

    // 주머니를 연 채 새로고침·재접속했으면 카드를 다시 요청한다(어댑터가 내 차례에 부른다)
    resumePouch() {
        if (this.gameMode !== 'online' || this.pouch == null || this.inputLocked) return;
        this.requestDrawOnce();
    }

    // 뽑힌 카드: 모두에게 배너를 띄우고, 뽑은 사람만 효과를 낸다(상태는 그 사람이 move로 보낸다)
    // drawPending은 효과를 낼 때(finishCard)까지 켜 둔다: 그 사이 resumePouch가 또 요청하지 않게
    applyServerCard(card, mine) {
        this.showCardBanner(card);
        if (mine) this.later(() => this.resolveCard(card), 900);
    }

    showCardBanner(card) {
        const t = YUT_CARD_TEXT[card];
        if (t) this.showBanner('👹 ' + (this.en ? t.en : t.ko));
    }
    showTrapBanner({ key, strong }) {
        const who = this.playerName(key);
        this.showBanner('💥 ' + (this.en ? `${who} hit a ${strong ? 'strong trap · back to the start' : 'weak trap · −2'}`
            : `${who} · ${strong ? '강한 함정에 걸려 처음부터' : '약한 함정에 걸려 두 칸 뒤로'}`));
    }
    showBanner(text) {
        const el = this.cardEl;
        if (!el) return;
        el.textContent = text;
        el.classList.remove('hidden');
        clearTimeout(this._cardTimer);
        this._cardTimer = setTimeout(() => el.classList.add('hidden'), 1600);
    }

    resolveCard(card) {
        if (this.pouch == null) return;
        const trap = card === 'trap' || card === 'trapStrong';
        const spots = card === 'swap' ? this.swapTargets(this.current, this.pouch) : trap ? this.trapSpots() : [];
        if (spots.length) {
            if (this.gameMode === 'ai' && this.current === 'p2') {
                this.finishCard(card, trap ? this.aiTrapChoice('p2', spots) : this.aiSwapChoice('p2', this.pouch));
                return;
            }
            this.phase = 'selectSpot'; this.pickCard = card; this.spotOptions = spots; this.busy = false;
            this.spotSkipBtn?.classList.remove('hidden');
            this.updateStatus(); this.updateThrowBtn(); this.updateGlow(); this.draw();
            return;
        }
        this.finishCard(card, null);
    }

    finishCard(card, choice) {
        const key = this.current, node = this.pouch;
        this.spotSkipBtn?.classList.add('hidden');
        this.spotOptions = []; this.pickCard = null;
        this.applyCard(card, key, node, choice);
        this.pouch = null; this.drawPending = false;
        const aiTurn = this.gameMode === 'ai' && key === 'p2';
        if (!aiTurn) this.busy = false;
        this.draw();
        if (this.checkWin()) { this.busy = false; this.stopGlow(); this.emitOnlineState(); return; }
        if (aiTurn) { this.later(() => this.aiMove(), 650); return; }
        this.afterMovePhase();
        this.emitOnlineState();
    }

    // 판을 새로 차리거나 차례가 바뀔 때 멍석·주머니 상태를 비운다
    clearDokkaebi() {
        this.flickSeq = (this.flickSeq || 0) + 1; // 재생 중인 튕김 결과를 무효로
        if (this.view === 'mat') this.mat?.close();
        this.view = 'board';
        this.pouch = null; this.drawPending = false; this.spotOptions = []; this.pickCard = null;
        this.spotSkipBtn?.classList.add('hidden');
    }

    afterMovePhase() {
        if (this.results.length) { this.phase = 'selectToken'; }
        else if (this.canThrow) { this.phase = 'throw'; }
        else { this.endTurn(); return; }
        this.updateGlow();
        this.updateStatus();
        this.updateThrowBtn();
        this.draw();
    }

    // fromCard: 카드로 움직인 경우(도깨비 칸에 멈춰도 주머니를 다시 열지 않는다)
    executeMove(player, tokenIdx, value, fromCard = false) {
        const p = this.players[player];
        const startPos = p.tokens[tokenIdx];
        const dest = this.travel(startPos, value).pos;
        let group = startPos === YUT_WAIT ? [tokenIdx] : this.tokensAt(player, startPos);
        group.forEach(i => { p.tokens[i] = dest; });
        // 보호막은 묶음을 따라간다(판 밖으로 나가면 사라진다)
        if (startPos !== YUT_WAIT && p.shieldNode === startPos) p.shieldNode = (dest === YUT_FINISH || dest === YUT_WAIT) ? null : dest;
        let captured = false, finished = false;
        if (dest === YUT_FINISH) { group.forEach(() => p.done++); finished = true; }
        else if (dest !== YUT_WAIT) { // 빽도로 대기로 돌아간 건 잡기가 아니다
            // 도착 칸에 있는 다른 모든 사람의 말을 잡는다(판에 없는 사람·보호막 칸 주인은 제외)
            for (const opp of this.order) {
                if (opp === player || this.players[opp].shieldNode === dest) continue;
                const hit = this.tokensAt(opp, dest);
                if (hit.length) { hit.forEach(i => this.players[opp].tokens[i] = YUT_WAIT); captured = true; }
            }
        }
        const dokkaebi = this.rule === 'dokkaebi' && !fromCard && !finished && dest !== YUT_WAIT && this.nodes.includes(dest);
        if (this.springTrap(player, dest)) captured = true;
        return { dest, captured, finished, dokkaebi };
    }

    trapAt(node) { return this.traps?.find(t => t.node === node); }

    // 함정 칸에 멈춘 말이 걸린다(누가 설치했든). 물러나며 상대를 잡았으면 true
    springTrap(key, node) {
        const t = this.trapAt(node);
        if (!t) return false;
        this.traps = this.traps.filter(x => x !== t); // 한 번 걸리면 사라진다
        this.trapHit = { key, strong: t.strong };
        this.showTrapBanner(this.trapHit);
        const p = this.players[key], group = this.tokensAt(key, node);
        if (!t.strong) return this.executeMove(key, group[0], -2, true).captured; // 또 함정이면 거기서 이어진다
        group.forEach(i => { p.tokens[i] = YUT_WAIT; });
        if (p.shieldNode === node) p.shieldNode = null;
        return false;
    }

    // 함정을 놓을 수 있는 칸: 출발점·도깨비 칸·다른 함정·말이 있는 칸을 뺀다
    trapSpots() {
        const taken = new Set([...this.nodes, ...this.traps.map(t => t.node), ...this.order.flatMap(k => this.players[k].tokens)]);
        return Array.from({ length: 24 }, (_, i) => i + 1).filter(n => !taken.has(n));
    }

    // ─── 도깨비 주머니 카드 ─────────────────────────────────────
    // node에 선 key의 묶음에 카드 효과를 낸다. 화면은 건드리지 않는다.
    applyCard(card, key, node, choice = null) {
        const p = this.players[key];
        const first = this.tokensAt(key, node)[0];
        let captured = false, finished = false;
        if (card === 'again') this.canThrow = true;
        else if ((card === 'fwd2' || card === 'back1') && first != null) {
            ({ captured, finished } = this.executeMove(key, first, card === 'fwd2' ? 2 : -1, true));
            if (captured) this.canThrow = true;
        } else if (card === 'swap' && choice != null && this.swapTargets(key, node).includes(choice)) {
            const opp = this.order.find(k => k !== key && this.players[k].shieldNode !== choice && this.players[k].tokens.includes(choice));
            const mine = this.tokensAt(key, node), theirs = this.tokensAt(opp, choice);
            mine.forEach(i => { p.tokens[i] = choice; });
            theirs.forEach(i => { this.players[opp].tokens[i] = node; });
            if (p.shieldNode === node) p.shieldNode = choice;
        } else if (card === 'shield' && first != null) p.shieldNode = node;
        else if (card === 'leader') {
            const t = this.leaderTarget(key);
            if (t) {
                const to = this.prevNode(t.node).pos;
                this.tokensAt(t.key, t.node).forEach(i => { this.players[t.key].tokens[i] = to; });
                this.springTrap(t.key, to);
            }
        } else if ((card === 'trap' || card === 'trapStrong') && this.trapSpots().includes(choice)) {
            this.traps = [...this.traps, { node: choice, strong: card === 'trapStrong' }];
        }
        return { captured, finished };
    }

    // 자리 바꾸기 대상: 판 위에 선 다른 사람 말 칸(보호막 칸은 뺀다)
    swapTargets(key, node) {
        const out = new Set();
        for (const k of this.order) {
            if (k === key) continue;
            for (const pos of this.players[k].tokens)
                if (pos !== YUT_WAIT && pos !== YUT_FINISH && pos !== node && pos !== this.players[k].shieldNode) out.add(pos);
        }
        return [...out].sort((a, b) => a - b);
    }

    // 도깨비 장난 대상: 나를 뺀 사람 중 완주에 가장 가까운 말(보호막 제외). 같으면 차례 순서상 먼저
    leaderTarget(key) {
        let best = null;
        for (let k = this.nextPlayer(key); k !== key; k = this.nextPlayer(k)) {
            const pl = this.players[k];
            for (const pos of new Set(pl.tokens)) {
                if (pos === YUT_WAIT || pos === YUT_FINISH || pos === pl.shieldNode) continue;
                const r = this.remaining(pos);
                if (!best || r < best.r) best = { key: k, node: pos, r };
            }
        }
        return best && { key: best.key, node: best.node };
    }

    checkWin() {
        for (const pk of this.order) {
            if (this.players[pk].done >= 4) {
                this.isGameOver = true;
                this.updateStatus(); // 점수판을 4/4로
                setTimeout(() => {
                    let title, desc;
                    if (this.gameMode === 'ai') {
                        const win = pk === 'p1';
                        title = win ? (this.en ? 'You Win!' : '승리!') : (this.en ? 'You Lose' : '패배');
                        desc = win ? (this.en ? 'All 4 mal finished!' : '말 4개 완주!') : (this.en ? 'The AI finished first.' : 'AI가 먼저 완주했습니다.');
                    } else {
                        title = this.playerName(pk) + (this.en ? ' Wins!' : ' 승리!');
                        desc = this.en ? 'All 4 mal finished!' : '말 4개를 모두 완주했습니다!';
                    }
                    this.winTitle.textContent = title;
                    this.winDesc.textContent = desc;
                    this.winOverlay.classList.remove('hidden');
                    if (this.gameMode === 'online' && this.onGameOver) this.onGameOver();
                }, 400);
                return true;
            }
        }
        return false;
    }

    endTurn() {
        this.results = [];
        this.selectedToken = null;
        this.destOptions = [];
        this.canThrow = true;
        this.phase = 'throw';
        this.throwResultEl.textContent = '';
        this.current = this.nextPlayer(this.current);
        this.players[this.current].shieldNode = null; // 보호막은 주인 차례가 다시 오면 끝난다
        this.renderResults();
        this.updateGlow();
        this.draw();
        this.updateStatus();
        this.updateThrowBtn();
        if (this.gameMode === 'ai' && this.current === 'p2' && !this.isGameOver) {
            this.later(() => this.aiTurn(), 700);
        }
    }

    // ─── AI ──────────────────────────────────────────────────
    aiTurn() {
        if (this.isGameOver) return;
        this.busy = true;
        this.stopGlow();
        this.updateThrowBtn();
        const throwLoop = () => {
            if (this.canThrow && this.rule === 'dokkaebi') { this.aiFlick(throwLoop); return; }
            if (this.canThrow) {
                const r = this.rollYut();
                this.results.push(r);
                this.canThrow = (r.name === '윷' || r.name === '모');
                this.throwResultEl.textContent = r.name + ' (' + r.v + ')';
                this.renderResults();
                this.later(throwLoop, 600);
            } else {
                this.later(() => this.aiMove(), 500);
            }
        };
        throwLoop();
    }

    aiMove() {
        if (this.isGameOver) { this.busy = false; return; }
        if (!this.results.length) {
            if (this.canThrow) { this.aiTurn(); return; }
            this.busy = false; this.endTurn(); return;
        }
        const best = this.aiChoose('p2');
        if (!best) { this.busy = false; this.endTurn(); return; }
        const ri = this.results.indexOf(best.res); if (ri >= 0) this.results.splice(ri, 1);
        const r = this.executeMove('p2', best.i, best.res.v);
        if (r.captured) this.canThrow = true;
        this.renderResults();
        this.draw();
        if (this.checkWin()) { this.busy = false; return; }
        if (r.dokkaebi) { this.openPouch(r.dest); return; } // finishCard가 aiMove를 이어 간다
        this.later(() => this.aiMove(), 650);
    }

    // 도깨비 윷 AI: 노릴 구역을 정해 조준 오차와 손떨림을 붙여 튕기고, 결과를 쌓은 뒤 next를 부른다
    aiFlick(next) {
        const w = this.aiAim(this.aiFlickTarget());
        const r = YutFlick.simulate(w.vx, w.vy).result;
        const done = () => {
            if (r) { this.results.push(r); this.canThrow = r.name === '윷' || r.name === '모'; }
            else this.canThrow = false;
            this.throwResultEl.textContent = r ? (this.en ? this.engName(r.name) : r.name) + ' (' + r.v + ')' : (this.en ? 'Out! Off the mat' : '낙! 멍석 밖으로 나갔어요');
            this.renderResults(); this.updateStatus();
            this.later(next, 600);
        };
        if (!this.mat) { done(); return; }
        this.mat.open({ interactive: false });
        this.updateStatus();
        // 재생이 끊기면(새 판) end가 null이다: 결과를 버린다
        this.mat.play(w.vx, w.vy).then((end) => { if (end) this.later(() => { this.mat.close(); done(); }, 800); });
    }

    // 쉬움: 도·개·걸 중 무작위. 보통: 개·걸 중 더 좋은 수가 나오는 쪽.
    // 어려움: 개·걸·윷·모마다 (적중률 × 그 결과로 둘 수 있는 최선 수가 판을 얼마나 낫게 하나)
    aiFlickTarget() {
        if (this.difficulty === 'easy') return ['도', '개', '걸'][Math.floor(Math.random() * 3)];
        const bestFor = (name, evalFn) => {
            const res = YutFlick.RESULTS[name];
            let best = -Infinity;
            this.players.p2.tokens.forEach((pos, i) => {
                if (pos === YUT_FINISH) return;
                const t = this.travel(pos, res.v);
                if (t.legal !== false) best = Math.max(best, evalFn({ res, i, pos, dest: t.pos }) - this.trapCost(t.pos));
            });
            return best;
        };
        if (this.difficulty !== 'hard') {
            const ev = m => this.aiEvalNormal('p1', m);
            return bestFor('개', ev) >= bestFor('걸', ev) ? '개' : '걸';
        }
        // 점수가 음수일 수 있어 지금 판 대비 나아지는 양에 적중률을 곱한다
        const base = this.aiEvalHard('p2', 'p1', { i: -1, pos: YUT_WAIT, dest: YUT_FINISH });
        let pick = '개', top = -Infinity;
        for (const name of ['도', '개', '걸', '윷', '모']) {
            const s = AI_HIT.hard[name] * (bestFor(name, m => this.aiEvalHard('p2', 'p1', m)) - base);
            if (s > top) { top = s; pick = name; }
        }
        return pick;
    }

    // 그 구역 가운데에 흔들림 없이 멈추는 튕기기(구역마다 한 번 계산) + 난이도별 조준 오차 + 손떨림
    aiAim(name) {
        const F = YutFlick;
        this._aim = this._aim || {};
        if (!this._aim[name]) {
            const t = F.aimPoint(name);
            const dx = t.x - F.START.x, dy = t.y - F.START.y, d = Math.hypot(dx, dy);
            let lo = F.VMIN, hi = F.VMAX;
            for (let k = 0; k < 40; k++) {
                const s = (lo + hi) / 2, r = F.simulate(dx / d * s, dy / d * s);
                if (Math.hypot(r.x - F.START.x, r.y - F.START.y) < d) lo = s; else hi = s;
            }
            this._aim[name] = { ang: Math.atan2(dx, -dy), speed: lo };
        }
        const { ang, speed } = this._aim[name];
        const [ea, ep] = { easy: [0.12, 0.15], normal: [0.06, 0.08], hard: [0.03, 0.04] }[this.difficulty] || [0.06, 0.08];
        const a = ang + yutGauss() * ea;
        const s = Math.min(F.VMAX, Math.max(F.VMIN, speed * (1 + yutGauss() * ep)));
        return F.wobble(Math.sin(a) * s, -Math.cos(a) * s, Math.random(), Math.random());
    }

    // 자리 바꾸기: 완주까지 남은 칸이 가장 많이 줄어드는 대상. 줄지 않으면 안 바꾼다
    aiSwapChoice(key, node) {
        let pick = null, gain = 0;
        for (const t of this.swapTargets(key, node)) {
            const d = this.remaining(node) - this.remaining(t);
            if (d > gain) { gain = d; pick = t; }
        }
        return pick;
    }

    // 쉬움: 둘 수 있는 수 중 무작위. 보통: 완주·잡기·전진만 보는 한 수 탐욕.
    // 어려움: 수를 둔 뒤의 판 전체를 평가한다. 지름길을 반영한 실제 남은 거리와,
    // 상대가 다음에 한 번 던져서 내 말을 잡을 확률(업힌 말이 많을수록 손실도 커짐)까지 본다.
    aiChoose(me) {
        const opp = me === 'p1' ? 'p2' : 'p1';
        const legal = []; const seen = new Set();
        for (const res of this.results) {
            this.players[me].tokens.forEach((pos, i) => {
                if (pos === YUT_FINISH) return;
                const key = res.v + ':' + pos; // 업힌 말·대기 말끼리는 같은 수
                if (seen.has(key)) return; seen.add(key);
                const t = this.travel(pos, res.v);
                if (t.legal === false) return; // 대기 말은 빽도를 쓸 수 없음
                legal.push({ res, i, pos, dest: t.pos });
            });
        }
        if (!legal.length) return null;
        if (this.difficulty === 'easy') return legal[Math.floor(Math.random() * legal.length)];
        const evalMove = this.difficulty === 'hard' ? m => this.aiEvalHard(me, opp, m) : m => this.aiEvalNormal(opp, m);
        let best = null, bestScore = -Infinity;
        for (const m of legal) { const s = evalMove(m) - this.trapCost(m.dest); if (s > bestScore) { bestScore = s; best = m; } }
        return best;
    }

    // 그 칸의 함정에 걸리면 잃는 칸 수
    trapCost(dest) {
        const t = this.trapAt(dest);
        return t ? (t.strong ? 20 - this.remaining(dest) : 2) : 0;
    }

    // 함정 놓을 칸: 상대가 다음에 멈출 만하고 나는 덜 멈출, 완주에 가까운 칸. 쉬움은 아무 데나
    aiTrapChoice(key, spots) {
        if (this.difficulty === 'easy') return spots[Math.floor(Math.random() * spots.length)];
        const opp = this.order.find(k => k !== key);
        const worth = n => (this.hitChance(this.players[opp].tokens, n) - this.hitChance(this.players[key].tokens, n)) * (20 - this.remaining(n));
        return spots.reduce((a, b) => (worth(b) > worth(a) ? b : a));
    }

    aiEvalNormal(opp, { pos, dest }) {
        let score = 0;
        if (dest === YUT_FINISH) score += 100;
        const hit = this.tokensAt(opp, dest);
        if (dest !== YUT_FINISH && hit.length) score += 60 + this.progress(this.players[opp].tokens[hit[0]]) * 2;
        score += this.progress(dest) - this.progress(pos);
        if (pos === YUT_WAIT) score += 2;
        return score;
    }

    aiEvalHard(me, opp, m) {
        const mine = this.players[me].tokens.slice(), theirs = this.players[opp].tokens.slice();
        mine.forEach((p, k) => { if (k === m.i || (m.pos !== YUT_WAIT && p === m.pos)) mine[k] = m.dest; });
        let captured = false;
        if (m.dest !== YUT_FINISH) theirs.forEach((p, k) => { if (p === m.dest) { theirs[k] = YUT_WAIT; captured = true; } });
        const done = arr => arr.reduce((s, p) => s + 20 - this.remaining(p), 0);
        let score = done(mine) - done(theirs) + (captured ? 3 : 0); // 잡으면 한 번 더 던진다(평균 2칸 남짓)
        // ponytail: 상대의 다음 한 번 던지기만 본다. 윷·모로 이어지는 추가 던지기와 결과 조합은 무시.
        for (const spot of new Set(mine.filter(p => p !== YUT_WAIT && p !== YUT_FINISH))) {
            const hit = this.hitChance(theirs, spot);
            if (hit) score -= hit * (mine.filter(p => p === spot).length * (20 - this.remaining(spot)) + 3);
        }
        return score;
    }

    // 지름길 규칙대로 갈 때 완주까지 남은 칸 수. 대기 말은 20, 모서리(5·10)와 중앙(22)은 지름길로 짧아진다.
    remaining(pos) {
        if (pos === YUT_FINISH) return 0;
        let p = pos === YUT_WAIT ? 0 : pos, prev = -2, first = true, n = 0;
        while (p !== YUT_FINISH) { const nx = this.nextNode(p, prev, first); first = false; p = nx.pos; prev = nx.prev; n++; }
        return n;
    }

    // tokens 중 하나가 한 번 던져서 spot에 도착할 확률
    hitChance(tokens, spot) {
        let chance = 0;
        for (const [v, prob] of YUT_ODDS) {
            if (tokens.some(t => { if (t === YUT_FINISH) return false; const r = this.travel(t, v); return r.legal !== false && r.pos === spot; })) chance += prob;
        }
        return chance;
    }

    progress(pos) {
        if (pos === YUT_WAIT) return 0;
        if (pos === YUT_FINISH) return 30;
        const order = {20:6.5,22:10,24:13.5,21:11.5,23:18};
        if (order[pos] != null) return order[pos];
        return pos;
    }

    // 대기 말: 빨강 오른쪽 위, 파랑 왼쪽 위, 초록 왼쪽 아래, 노랑 오른쪽 아래(칸·완주 표시와 안 겹치게)
    waitPos(player, k) {
        const top = this.W * 0.05 + k * this.W * 0.11, bottom = this.W * 0.95 - k * this.W * 0.11;
        const right = this.W - this.W * 0.04, left = this.W * 0.04;
        return { p1: { x: right, y: top }, p2: { x: left, y: top }, p3: { x: left, y: bottom }, p4: { x: right, y: bottom } }[player];
    }

    // key 다음 차례(빠진 사람은 건너뛴다. key가 이미 빠졌어도 된다)
    nextPlayer(key) {
        const i = YUT_KEYS.indexOf(key);
        for (let k = 1; k <= YUT_KEYS.length; k++) {
            const c = YUT_KEYS[(i + k) % YUT_KEYS.length];
            if (this.order.includes(c)) return c;
        }
        return key;
    }

    playerName(key) {
        if (this.gameMode === 'ai') return key === 'p1' ? (this.en ? 'You' : '나') : 'AI';
        return YUT_COLORS[key][this.en ? 'en' : 'ko'];
    }

    // 온라인: 판에서 빠진 사람(나가기·유예 만료). 차례가 그 사람에게서 넘어가면 던져 둔 결과는 버린다.
    removePlayer(key, newCurrentKey) {
        if (!this.order.includes(key)) return;
        this.order = this.order.filter(k => k !== key);
        const next = this.order.includes(newCurrentKey) ? newCurrentKey
            : this.current === key ? this.nextPlayer(key) : this.current;
        if (next !== this.current) {
            this.current = next;
            this.results = []; this.canThrow = true; this.phase = 'throw';
            this.selectedToken = null; this.destOptions = []; this.busy = false;
            this.players[next].shieldNode = null; // 차례가 왔으니 보호막이 끝난다(endTurn과 같다)
            this.clearDokkaebi();
        }
        const c = YUT_COLORS[key];
        this.throwResultEl.textContent = this.en ? `${c.en} left — their mal are removed` : `${c.ko}이 나가서 말을 뺐습니다`;
        this.updateGlow(); this.draw(); this.updateStatus(); this.updateThrowBtn();
    }

    // 온라인: 방이 정한 참가자·첫 차례로 새 판을 차린다. 로비 상태처럼 자리 목록이 없으면 2명.
    setupOnline({ seats, turn, rule, nodes } = {}) {
        this.gameNo = (this.gameNo || 0) + 1;
        this.rule = rule === 'dokkaebi' ? 'dokkaebi' : 'basic';
        this.nodes = nodes ? [...nodes] : [];
        this.traps = []; this.trapHit = null;
        for (const k of YUT_KEYS) this.players[k] = yutFreshPlayer();
        this.order = seats && seats.length ? seats.map(s => YUT_KEY_OF[s]) : ['p1', 'p2'];
        this.current = YUT_KEY_OF[turn] && this.order.includes(YUT_KEY_OF[turn]) ? YUT_KEY_OF[turn] : this.order[0];
        this.results = []; this.canThrow = true; this.phase = 'throw';
        this.selectedToken = null; this.destOptions = []; this.isGameOver = false; this.busy = false;
        this.clearDokkaebi();
        this.throwResultEl.textContent = '';
        this.updateGlow(); this.draw(); this.updateStatus(); this.updateThrowBtn();
    }

    // ─── 결과 칩 (표시 전용) ──────────────────────────────────
    renderResults() {
        // 결과 칩은 표시하지 않음 (목적지 마커로 안내)
        if (this.resultsEl) this.resultsEl.innerHTML = '';
    }

    updateThrowBtn() {
        const aiTurn = this.gameMode === 'ai' && this.current === 'p2';
        const locked = this.gameMode === 'online' && this.inputLocked;
        const dk = this.view === 'mat' || this.pouch != null || this.phase === 'selectSpot';
        this.throwBtn.disabled = !this.canThrow || this.isGameOver || this.busy || aiTurn || locked || dk;
        this.throwBtn.style.opacity = this.throwBtn.disabled ? '0.5' : '1';
        this.peekBtn?.classList.toggle('hidden', !(this.view === 'mat' && this.mat?.interactive));
        const flick = this.rule === 'dokkaebi';
        this.throwBtn.querySelector('.yut-throw-basic')?.classList.toggle('hidden', flick);
        this.throwBtn.querySelector('.yut-throw-dk')?.classList.toggle('hidden', !flick);
    }

    updateStatus() {
        // 참가자 칸: 판에 없는 사람은 숨기고, 현재 차례를 강조한다(다른 게임과 동일). 3~4명이면 줄 바꿈 배치
        this.playerEls?.p1?.parentElement?.classList.toggle('yut-many', this.order.length > 2);
        for (const k of YUT_KEYS) {
            const on = this.order.includes(k), el = this.playerEls?.[k], info = this.infoEls?.[k];
            if (el) { el.classList.toggle('hidden', !on); el.classList.toggle('active', on && this.current === k && !this.isGameOver); }
            if (info && on) info.textContent = this.playerName(k) + ' ' + this.players[k].done + '/4';
        }
        this.statusEl.style.color = this.isGameOver ? '' : YUT_COLORS[this.current].text;
        if (this.isGameOver) return;
        if (this.busy) {
            this.statusEl.textContent = this.pouch != null ? (this.en ? 'Opening the goblin pouch…' : '도깨비 주머니를 여는 중…')
                : this.view === 'mat' ? (this.en ? 'Flicking…' : '튕기는 중…')
                : (this.en ? 'AI is playing…' : 'AI 진행 중…');
            return;
        }
        if (this.phase === 'selectSpot') {
            this.statusEl.textContent = this.pickCard === 'swap' ? (this.en ? 'Pick a mal to swap places with' : '자리를 바꿀 상대 말을 고르세요')
                : (this.en ? 'Pick a space for the trap' : '함정을 놓을 칸을 고르세요');
            return;
        }
        const who = this.playerName(this.current);
        if (this.phase === 'selectDest') this.statusEl.textContent = (this.en ? 'Pick a highlighted cell' : '이동할 칸(표시)을 누르세요');
        else if (this.phase === 'selectToken') this.statusEl.textContent = who + (this.en ? ': pick a glowing mal' : ' 차례 — 움직일 말 선택');
        else if (this.canThrow) this.statusEl.textContent = who + (this.rule === 'dokkaebi' ? (this.en ? ': flick onto the mat' : ' 차례 — 멍석에 튕기세요') : (this.en ? ': throw the yut' : ' 차례 — 윷을 던지세요'));
        else this.statusEl.textContent = who + (this.en?"'s turn" : ' 차례');
    }

    // ─── 반짝임 애니메이션 ───────────────────────────────────
    updateGlow() {
        const human = !(this.gameMode === 'ai' && this.current === 'p2');
        if (human && !this.isGameOver && ['selectToken', 'selectDest', 'selectSpot'].includes(this.phase)) this.startGlow();
        else this.stopGlow();
    }
    startGlow() {
        if (this._glowRAF) return;
        const loop = (t) => { this.glow = (Math.sin(t / 280) + 1) / 2; this.draw(); this._glowRAF = requestAnimationFrame(loop); };
        this._glowRAF = requestAnimationFrame(loop);
    }
    stopGlow() {
        if (this._glowRAF) { cancelAnimationFrame(this._glowRAF); this._glowRAF = null; }
    }

    // ─── 그리기 ──────────────────────────────────────────────
    draw() {
        const ctx = this.ctx;
        if (!ctx) return;
        if (this.view === 'mat' && this.mat) { this.mat.draw(); return; }
        ctx.clearRect(0,0,this.W,this.H);
        ctx.fillStyle = '#0f172a'; ctx.fillRect(0,0,this.W,this.H);

        ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2;
        const seg = (a,b) => { const A=this.nodePos(a),B=this.nodePos(b); ctx.beginPath(); ctx.moveTo(A.x,A.y); ctx.lineTo(B.x,B.y); ctx.stroke(); };
        for (let i=0;i<20;i++) seg(i,(i+1)%20);
        seg(5,20); seg(20,22); seg(22,24); seg(24,15);
        seg(10,21); seg(21,22); seg(22,23); seg(23,0);

        for (let id=0; id<=24; id++) {
            if (this.coords[id] === undefined) continue;
            const {x,y} = this.nodePos(id);
            const big = this.bigNodes.includes(id);
            const dk = this.rule === 'dokkaebi' && this.nodes.includes(id); // 도깨비 칸: 보라 + 작은 뿔
            const r = big ? this.W*0.045 : this.W*0.03;
            ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2);
            ctx.fillStyle = dk ? '#8b5cf6' : big ? '#deae6c' : 'rgba(222,174,108,0.6)';
            ctx.fill();
            ctx.strokeStyle = dk ? '#ddd6fe' : 'rgba(90,60,30,0.7)'; ctx.lineWidth = 2; ctx.stroke();
            if (dk) {
                ctx.fillStyle = '#ddd6fe';
                for (const s of [-1, 1]) {
                    ctx.beginPath(); ctx.moveTo(x + s*r*0.2, y - r*0.85); ctx.lineTo(x + s*r*0.75, y - r*1.55); ctx.lineTo(x + s*r*0.7, y - r*0.7); ctx.closePath(); ctx.fill();
                }
            }
        }
        // 함정: 색만으로 구분하지 않게 글자도 쓴다(약한 것 −2, 강한 것 ✕)
        for (const { node, strong } of this.traps) {
            const { x, y } = this.nodePos(node);
            ctx.beginPath(); ctx.arc(x, y, this.W * 0.036, 0, Math.PI * 2);
            ctx.fillStyle = strong ? '#b91c1c' : '#f59e0b'; ctx.fill();
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.setLineDash([3, 2]); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = strong ? '#fff' : '#1c1410'; ctx.font = `bold ${Math.floor(this.W * 0.036)}px 'Pretendard Variable', sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(strong ? '✕' : '−2', x, y); ctx.textBaseline = 'alphabetic';
        }
        const s0 = this.nodePos(0);
        ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = `${Math.floor(this.W*0.03)}px 'Pretendard Variable', sans-serif`;
        ctx.textAlign='center'; ctx.fillText(this.en?'START':'출발', s0.x, s0.y - this.W*0.06);

        // 말(한 칸에 여러 사람이면 사람마다 비켜서 그린다)
        const byNode = {};
        for (const pk of this.order) this.players[pk].tokens.forEach((pos) => {
            if (pos === YUT_WAIT || pos === YUT_FINISH) return;
            const here = (byNode[pos] = byNode[pos] || []);
            if (!here.includes(pk)) here.push(pk);
        });
        Object.keys(byNode).forEach(node => byNode[node].forEach(pk => {
            const c = this.nodePos(+node), o = this.stackOffset(+node, pk);
            const x = c.x + o.dx, y = c.y + o.dy;
            const col = YUT_COLORS[pk].fill;
            const r = this.W*0.032;
            ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2);
            const g = ctx.createRadialGradient(x-r*0.3,y-r*0.3,r*0.1,x,y,r);
            g.addColorStop(0, YUT_COLORS[pk].light); g.addColorStop(1, col);
            ctx.fillStyle = g; ctx.fill();
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
            const cnt = this.tokensAt(pk, +node).length;
            if (cnt > 1) {
                ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.floor(this.W*0.035)}px 'Pretendard Variable', sans-serif`;
                ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText(cnt, x, y); ctx.textBaseline='alphabetic';
            }
            if (this.players[pk].shieldNode === +node) { // 도깨비 감투
                ctx.beginPath(); ctx.arc(x, y, r * 1.35, 0, Math.PI * 2);
                ctx.strokeStyle = '#c4b5fd'; ctx.lineWidth = 2.5; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
            }
        }));

        // 대기 말
        for (const pk of this.order) {
            let k = 0;
            this.players[pk].tokens.forEach(t => {
                if (t !== YUT_WAIT) return;
                const xy = this.waitPos(pk, k); k++;
                const col = YUT_COLORS[pk].fill;
                ctx.beginPath(); ctx.arc(xy.x, xy.y, this.W*0.022, 0, Math.PI*2);
                ctx.fillStyle = col; ctx.globalAlpha = 0.6; ctx.fill(); ctx.globalAlpha = 1;
            });
        }

        const human = !(this.gameMode === 'ai' && this.current === 'p2');

        // 선택 가능한 말 반짝임
        if (human && !this.isGameOver && this.phase === 'selectToken') {
            const a = 0.35 + 0.5 * this.glow;
            const rr = this.W * (0.05 + 0.012 * this.glow);
            for (const i of this.movableTokens()) {
                const xy = this.tokenScreenPos(i);
                ctx.beginPath(); ctx.arc(xy.x, xy.y, rr, 0, Math.PI*2);
                ctx.strokeStyle = `rgba(250,204,21,${a})`; ctx.lineWidth = 3; ctx.stroke();
            }
        }

        // 자리 바꾸기 대상
        if (human && !this.isGameOver && this.phase === 'selectSpot') {
            const a = 0.35 + 0.5 * this.glow;
            for (const n of this.spotOptions) {
                const p = this.nodePos(n);
                ctx.beginPath(); ctx.arc(p.x, p.y, this.W * 0.055, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(196,181,253,${a})`; ctx.lineWidth = 3; ctx.stroke();
            }
        }

        // 선택된 말 + 목적지 표시
        if (human && !this.isGameOver && this.phase === 'selectDest' && this.selectedToken != null) {
            const sxy = this.tokenScreenPos(this.selectedToken);
            ctx.beginPath(); ctx.arc(sxy.x, sxy.y, this.W*0.05, 0, Math.PI*2);
            ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3.5; ctx.stroke();
            for (const opt of this.destOptions) {
                const a = 0.45 + 0.45 * this.glow;
                ctx.beginPath(); ctx.arc(opt.x, opt.y, this.W*0.04, 0, Math.PI*2);
                ctx.fillStyle = `rgba(34,197,94,${0.25 + 0.25*this.glow})`; ctx.fill();
                ctx.strokeStyle = `rgba(74,222,128,${a})`; ctx.lineWidth = 3; ctx.stroke();
                ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.floor(this.W*0.03)}px 'Pretendard Variable', sans-serif`;
                ctx.textAlign='center'; ctx.textBaseline='middle';
                ctx.fillText(this.en ? this.engName(opt.name)[0] : opt.name, opt.x, opt.y);
                ctx.textBaseline='alphabetic';
            }
        }
    }

    // 온라인 대전: 재대결·상대나가기 시 판만 초기화한다(모드 화면은 건드리지 않음).
    resetGame() {
        this.reset();
    }

    // multiplayer.js가 세션 좌석('black'/'white'/'green'/'yellow')과 비교하는 데 쓴다.
    // 좌석 순서 = 빨강·파랑·초록·노랑 = p1~p4.
    get currentTurn() {
        return YUT_SEAT[this.current];
    }

    refreshLang() {
        if (!this.isGameOver) this.updateStatus();
        this.renderResults();
    }
}

window.yutGame = new YutGame();
