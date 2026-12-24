import * as Bowl from './bowling-core.mjs';

const { LANE, FAR, END, DT, BALL_R, SIDE, VMIN, VMAX } = Bowl;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const STRIKE = '<svg viewBox="0 0 24 14" role="img" aria-label="X"><path d="M1 1 12 7 1 13zM23 1 12 7 23 13z"/></svg>';
const PIN_SHAPE = [[0, 1.05], [0.06, 1.3], [0.3, 2.4], [0.44, 2.15], [0.62, 1.05], [0.72, 0.95], [0.86, 1.3], [0.96, 0.95], [1, 0.2]]; // [높이, 반지름]
const BALL_COLORS = [['#ffab94', '#d63526', '#5a110a'], ['#8fb8ff', '#2f6fe5', '#10265c']];
const CAM = 330; // 눈에서 공까지의 거리
const SEATS = ['black', 'white']; // 온라인 좌석: 방장이 빨강(0)
// AI 평균 점수(쉬움·보통·어려움), 설정마다 1,000경기 안팎으로 쟀다. 공이나 핀의 움직임을 바꾸면 다시 잰다
const AI_AVERAGE = { normal: { 5: [55, 74, 92], 10: [110, 147, 184] }, extreme: { 5: [32, 57, 84], 10: [60, 116, 166] } };
const LEAN = 0.3 / 14; // 기울기 1마다 화면에서 레인이 기우는 정도

// 공 표면의 점: 손가락 구멍 셋과 띠 무늬. 굴리면 회전이 눈에 보인다
const ballDots = () => {
    const dots = [[0, -0.35, 0.94, 1], [0.24, -0.1, 0.96, 1], [-0.12, 0.02, 0.99, 1]];
    for (let i = 0; i < 22; i++) { const a = i / 11 * Math.PI; dots.push([Math.cos(a) * 0.97, Math.sin(a) * 0.97, Math.sin(a * 2) * 0.24, 0]); }
    return dots.map(([x, y, z, hole]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l, hole]; });
};

// ─── 화면 ─────────────────────────────────────────────────────
// 두 사람(0 빨강, 1 파랑)이 한 프레임씩 번갈아 친다. AI 대전은 사람이 0.
class BowlingGame {
    constructor() {
        this.$ = (id) => document.getElementById(id);
        this.canvas = this.$('bw-canvas');
        this.ctx = this.canvas.getContext('2d');
        // 속성값은 한/영 span으로 나눌 수 없어 여기서 언어에 맞춰 넣는다
        this.canvas.setAttribute('role', 'img');
        this.canvas.setAttribute('aria-label', this.tr('볼링 레인', 'Bowling lane'));
        this.$('bw-spin').setAttribute('aria-label', this.tr('공에 줄 회전', 'Spin'));
        this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.mode = null;          // 'ai' | 'pvp' | 'online'
        this.myColor = 'black';
        this.inputLocked = false;  // 온라인: 내 차례가 아니면 multiplayer.js가 잠근다
        this.hooks = {};           // 온라인: afterMove, onlineCreate
        this.difficulty = 'normal';
        this.frames = 10;
        this.extreme = false;      // 익스트림: 프레임마다 레인의 조건이 바뀐다
        this.aiGames = 0;          // AI 대전에서 먼저 치는 쪽을 판마다 바꾸는 데 쓴다
        this.timers = [];
        this.raf = 0;
        this.W = this.H = 300;
        let saved;
        try { saved = localStorage.getItem('bowl-mode'); } catch { /* 저장소가 막힌 브라우저 */ }
        this.clear();
        this.bindEvents();
        this.setThrow(['swipe', 'pull'].includes(saved) ? saved : matchMedia('(pointer: coarse)').matches ? 'swipe' : 'pull');
        new ResizeObserver(() => this.fit()).observe(this.canvas);
        this.render();
    }

    get en() { return window.i18n && window.i18n.getLang() === 'en'; }
    tr(ko, en) { return this.en ? en : ko; }

    clear() {
        for (const t of this.timers) clearTimeout(t);
        this.timers = [];
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.phase = 'idle';       // idle | ready | wait(온라인: 상대나 서버를 기다림) | ai | roll | result | over
        this.next = null;          // 온라인: 굴러가는 공이 멈추면 보여 줄 서버의 판
        this.players = [0, 1].map(() => ({ f: Bowl.newFrames(this.frames), splits: [], x: 0 }));
        this.who = 0;
        this.conds = this.extreme ? Bowl.newConds(this.frames) : null; // 익스트림: 프레임마다 하나씩
        this.lean = 0;             // 지금 화면에서 레인이 기운 정도
        this.pins = Bowl.newPins();
        this.ball = Bowl.launch(0, 0, VMIN, 0);
        this.dots = ballDots();
        this.camY = 0;
        this.track = [];           // 공이 지나온 길
        this.shot = null;          // 마지막으로 던진 값
        this.aiMove = null;
        this.dropGrab();
        this.$('bw-say').classList.remove('on');
    }

    later(fn, ms) { this.timers.push(setTimeout(fn, ms)); }
    dropGrab() { this.grab = this.trail = this.aim = null; }

    // ── 시작 ──
    showStep(id) {
        for (const s of ['bw-step-mode', 'bw-step-kind', 'bw-step-len', 'bw-step-diff', 'bw-step-online', 'bw-step-online-join']) this.$(s).classList.toggle('hidden', s !== id);
    }

    showModeScreen() {
        this.$('bw-win-overlay').classList.add('hidden');
        this.$('bw-mode-overlay').classList.remove('hidden');
        this.showStep('bw-step-mode');
    }

    // 고른 프레임 수와 모드에 맞는 AI 평균 점수를 적고 난이도를 묻는다
    showDiff() {
        const avg = AI_AVERAGE[this.extreme ? 'extreme' : 'normal'][this.frames];
        ['easy', 'normal', 'hard'].forEach((d, i) => { this.$(`bw-${d}-avg`).textContent = this.tr(`평균 ${avg[i]}점`, `${avg[i]} average`); });
        this.showStep('bw-step-diff');
    }

    startGame(mode) {
        this.clear();
        this.mode = mode;
        this.$('bw-mode-overlay').classList.add('hidden');
        this.$('bw-win-overlay').classList.add('hidden');
        if (mode === 'ai') this.who = this.aiGames % 2;
        this.beginBall();
        this.fit(); // 일반과 익스트림은 핀이 서는 높이가 다르다
    }

    get seat() { return this.mode === 'online' ? SEATS.indexOf(this.myColor) : 0; } // 이 화면의 사람이 0(빨강)인가 1(파랑)인가
    isHuman(who) { return this.mode === 'pvp' || who === this.seat; }
    get me() { return this.players[this.who]; }
    get frame() { return Bowl.frameNow(this.me.f); } // 지금 차례인 사람이 치는 프레임(0부터), 다 쳤으면 -1
    get cond() { return this.conds?.[this.frame] ?? null; }

    // 공 하나를 던질 준비. 핀이 새로 서는 차례면 10개를 다시 세운다
    beginBall() {
        if (this.mode !== 'online') this.pins = Bowl.freshRack(this.me.f[this.frame]) ? Bowl.newPins() : this.pins.filter((p) => !p.down);
        this.ball = Bowl.launch(this.me.x, 0, VMIN, 0, this.cond);
        this.track = [];
        this.shot = null;
        this.camY = 0; // 천천히 돌아오면 그동안 누른 자리가 어긋난다
        this.phase = 'ready';
        if (!this.isHuman(this.who)) {
            if (this.mode === 'ai') this.foeThrow(Bowl.aim(this.difficulty, this.pins, Math.random, this.cond), 1000);
            else this.phase = 'wait';
        }
        if (this.cond && !this.me.f[this.frame].length) { // 새 프레임: 이번 조건을 크게 알린다
            this.say(this.condText()[0]);
            this.later(() => this.$('bw-say').classList.remove('on'), 900);
        }
        this.render();
        this.loop();
    }

    // AI나 온라인 상대의 공: 설 자리로 옮긴 뒤 던진다
    foeThrow(shot, ms) {
        this.phase = 'ai';
        this.aiMove = { from: this.ball.x, to: shot.x, t0: performance.now() };
        this.later(() => this.throwBall(shot), ms);
    }

    // ── 온라인: 핀은 서버가 정한다. 던지자마자 받은 판(next)을 공이 멈춘 뒤에 보여 준다 ──
    // multiplayer.js가 재대결·상대 나감 때 부른다
    resetGame() { this.startGame(this.mode); }

    // 서버의 판으로 맞춘다 (입장·재접속·거절·공이 멈춘 뒤). 굴러가던 공은 치운다
    applyOnline(state) {
        const spots = this.players.map((p) => p.x), { lean } = this;
        this.frames = state.frames;
        this.extreme = !!state.extreme;
        this.clear();
        this.conds = state.conds ?? null; // 조건도 서버가 정한다
        this.lean = lean;                 // 같은 프레임의 두 번째 공에서 레인을 다시 기울이지 않는다
        this.players = SEATS.map((c, i) => ({ ...state[c], x: spots[i] }));
        this.pins = state.pins;
        this.who = SEATS.indexOf(state.turn);
        this.currentTurn = state.turn;
        if (this.frame < 0) this.finish();
        else this.beginBall();
        this.fit();
    }

    // 내 공의 결과가 왔다. 공이 이미 멈췄으면 바로 보여 준다
    confirm(state) {
        this.next = state;
        this.currentTurn = state.turn;
        if (this.phase === 'wait') this.applyOnline(state);
    }

    // 상대가 던졌다. 앞 공을 아직 보고 있으면(가려져 있던 창) 건너뛰고 따라잡는다
    replay(shot, state) {
        if (this.next) this.applyOnline(this.next);
        this.next = state;
        this.currentTurn = state.turn;
        this.foeThrow(shot, 650);
        this.render();
        this.loop();
    }

    // ── 던지기 ──
    throwBall({ x, to, v, spin }) {
        if (this.isHuman(this.who)) this.taught = true;
        this.dropGrab();
        this.aiMove = null;
        this.ball = Bowl.launch(x, to, v, spin, this.ball.cond);
        this.me.x = x;
        this.track = [[x, 0]];
        this.shot = { v, spin };
        this.phase = 'roll';
        this.rest = 0;
        this.hits = 0;
        this.sound();
        this.render();
        this.loop();
    }

    get spin() { const v = +this.$('bw-spin').value; return Math.abs(v) < 6 ? 0 : v / 100; }
    setSpin(v) {
        this.$('bw-spin').value = v;
        if (this.aim) this.aim.spin = this.spin;
        this.render();
        this.draw();
    }

    setThrow(m) {
        this.throwMode = m;
        this.taught = false; // 첫 안내 그림을 다시 보여 준다
        this.dropGrab();
        for (const id of ['swipe', 'pull']) this.$('bw-' + id).setAttribute('aria-pressed', id === m);
        this.$('bw-spin').classList.toggle('hidden', m !== 'pull');
        this.render();
        this.draw();
    }

    // 화면에서 (ux, uy) 방향으로 곧게 뻗으면 앞핀 줄의 어디에 닿는가
    toLane(ux, uy) {
        const [bx, by] = this.at(this.ball.x, 0), [hx, hy, s] = this.at(0, FAR);
        return (bx + ux / Math.max(0.2, -uy) * (by - hy) - hx) / s;
    }

    // 휘게 밀기. pts: [x, y, 시각]. 끝점 방향이 목표, 활처럼 부푼 만큼이 회전, 빠르기가 세기
    fromSwipe(pts) {
        const a = pts[0], z = pts.at(-1), dx = z[0] - a[0], dy = z[1] - a[1], len = Math.hypot(dx, dy);
        if (dy > -this.unit * 0.1) return null;
        let bow = 0;
        for (const p of pts) { const off = (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / len; if (Math.abs(off) > Math.abs(bow)) bow = off; }
        // 길쭉한 휴대폰 화면에서는 조금만 비뚤어도 크게 빗나가므로 민 방향을 덜 반영한다
        const [, hy, s] = this.at(0, FAR), keen = Math.min(1, 90 * s / (this.at(0, 0)[1] - hy));
        const curve = bow / len, bend = Math.max(0, Math.abs(curve) - 0.025), speed = len / this.unit / Math.max(0.04, (z[2] - a[2]) / 1000);
        return {
            x: this.ball.x,
            to: this.ball.x + (this.toLane(dx, dy) - this.ball.x) * keen,
            v: clamp(VMIN + (speed - 0.7) / 3 * (VMAX - VMIN), VMIN, VMAX),
            spin: clamp(-Math.sign(curve) * bend / 0.15, -1, 1),
        };
    }

    // 당겨서 조준. (dx, dy)만큼 당기면 반대쪽으로 나간다
    fromPull(dx, dy) {
        const power = clamp((Math.hypot(dx, dy) / this.unit - 0.05) / 0.2, 0, 1);
        return { x: this.ball.x, to: clamp(this.toLane(-dx, -Math.max(1, dy)), -34, 34), v: VMIN + power * (VMAX - VMIN), spin: this.spin, ok: dy > this.unit * 0.05 };
    }

    get canThrow() { return this.phase === 'ready' && !(this.mode === 'online' && this.inputLocked); }

    onDown(e) {
        if (!this.canThrow || !e.isPrimary || e.button) return;
        const p = this.spot(e);
        this.grab = { from: p, last: p, x: this.ball.x, throwing: false };
        this.canvas.setPointerCapture?.(e.pointerId);
        e.preventDefault();
    }

    onMove(e) {
        const g = this.grab, U = this.unit;
        if (!g || !e.isPrimary) return;
        const many = e.getCoalescedEvents?.() ?? [];
        for (const q of many.length ? many : [e]) {
            const p = this.spot(q), dx = p[0] - g.from[0], dy = p[1] - g.from[1], want = this.throwMode === 'swipe' ? -dy : dy;
            if (!g.throwing && want > U * 0.035 && want > Math.abs(dx) * 0.6) {
                g.throwing = true;
                if (this.throwMode === 'swipe') this.trail = [g.last];
            }
            if (!g.throwing) { // 좌우로 끌면 설 자리를 옮긴다
                this.ball.x = clamp(g.x + dx / this.at(0, 0)[2], -SIDE, SIDE);
                g.last = p;
            } else if (this.trail) this.trail.push(p);
            else this.aim = this.fromPull(p[0] - g.last[0], p[1] - g.last[1]);
        }
        this.draw();
    }

    onUp(e) {
        if (!this.grab || !e.isPrimary) return;
        const { trail, aim } = this, shot = trail ? this.fromSwipe(trail) : aim?.ok ? { ...aim, to: Bowl.shake(aim.to, Bowl.PULL_SHAKE) } : null;
        this.dropGrab();
        if (!shot) return this.draw();
        this.throwBall(shot);
        if (this.mode === 'online') this.hooks.afterMove?.({ x: shot.x, to: shot.to, v: shot.v, spin: shot.spin });
    }

    // ── 움직임 ──
    loop() {
        if (this.raf) return;
        let prev = performance.now();
        const tick = (now) => {
            // 온라인은 가려졌던 창이 돌아오면 그동안의 장면을 한 번에 따라잡는다
            const dt = Math.min(this.mode === 'online' ? 9 : 0.05, (now - prev) / 1000);
            prev = now;
            this.raf = 0;
            this.advance(dt);
            this.draw();
            if ((!['ready', 'wait', 'over', 'idle'].includes(this.phase) || this.lean !== this.leanTo) && !this.raf) this.raf = requestAnimationFrame(tick);
        };
        this.raf = requestAnimationFrame(tick);
    }

    get leanTo() { const c = this.ball.cond; return c?.kind === 'tilt' ? c.slope * LEAN : 0; }

    advance(dt) {
        const b = this.ball, turn = this.leanTo - this.lean;
        this.lean = this.calm || Math.abs(turn) < 0.002 ? this.leanTo : this.lean + turn * Math.min(1, dt * 5);
        if (this.aiMove) {
            const { from, to, t0 } = this.aiMove, t = clamp((performance.now() - t0) / 600, 0, 1);
            b.x = from + (to - from) * t * t * (3 - 2 * t);
        }
        if (this.phase === 'roll') {
            for (this.rest += dt; this.rest > DT && this.phase === 'roll'; this.rest -= DT) {
                Bowl.step(b, this.pins, (p, power) => {
                    if (p.down === false) Object.assign(p, this.fall(p)); // 처음 맞은 핀: 넘어지는 방향과 튀는 높이(보기에만 쓴다)
                    if (dt < 0.2) this.clack(power);
                });
                if (b.y < FAR && !b.gutter) this.track.push([b.x, b.y]);
                if (Bowl.settled(b, this.pins)) this.finishBall();
            }
            this.turnBall(-b.vy, b.vx, 0, Math.hypot(b.vx, b.vy) * dt / b.r * 0.55);
            if (!b.gutter && !b.fell) this.turnBall(0, 0, 1, -b.spin * 13 * dt);
        }
        if (this.rolling) this.rolling.gain.value = this.phase === 'roll' && b.y < END && !b.fell ? 0.5 : 0;
        if (!this.calm && ['roll', 'result'].includes(this.phase)) this.camY += (clamp(b.y - 40, 0, 205) - this.camY) * Math.min(1, dt * 8);
    }

    fall(p) {
        const s = Math.hypot(p.vx, p.vy) || 1;
        return { angle: Math.atan2(p.vy, p.vx || 0.01), twist: (Math.random() - 0.5) * 9, hop: Math.min(13, s * 0.05) * Math.random() };
    }

    turnBall(ax, ay, az, w) {
        const l = Math.hypot(ax, ay, az);
        if (!l || !w) return;
        ax /= l; ay /= l; az /= l;
        const c = Math.cos(w), s = Math.sin(w);
        this.dots = this.dots.map(([x, y, z, hole]) => {
            const d = (ax * x + ay * y + az * z) * (1 - c);
            return [x * c + (ay * z - az * y) * s + ax * d, y * c + (az * x - ax * z) * s + ay * d, z * c + (ax * y - ay * x) * s + az * d, hole];
        });
    }

    // ── 결과 ──
    finishBall() {
        const { n, mark: m, split, done } = Bowl.record(this.me, this.pins);
        this.phase = 'result';
        this.say(m === 'X' ? this.tr('스트라이크!', 'Strike!') : m === '/' ? this.tr('스페어!', 'Spare!') : split ? this.tr('스플릿', 'Split')
            : n ? this.tr(`${n}개`, `${n}`) : this.ball.fell ? this.tr('함정!', 'Trapped!') : this.ball.gutter ? this.tr('거터!', 'Gutter!') : this.tr('0개', '0'));
        this.render();
        this.later(() => {
            this.$('bw-say').classList.remove('on');
            if (this.mode === 'online') {
                if (this.next) this.applyOnline(this.next);
                else this.phase = 'wait'; // 서버의 답이 아직이다
                return;
            }
            if (done) this.who = 1 - this.who;
            if (this.frame < 0) this.finish();
            else this.beginBall();
        }, 1250);
    }

    say(text) {
        this.$('bw-say').textContent = text;
        this.$('bw-say').classList.add('on');
    }

    score(who) { return Bowl.totals(this.players[who].f).filter((v) => v !== null).at(-1) ?? 0; }

    finish() {
        this.phase = 'over';
        this.camY = 0;
        this.track = [];
        this.pins = Bowl.newPins();
        this.ball.y = END + 20; // 공은 치워 둔다
        this.render();
        this.loop();
        if (this.mode === 'ai') this.aiGames++;
        const pvp = this.mode === 'pvp', a = this.score(this.seat), b = this.score(1 - this.seat); // a: 나(둘이 하기는 1P)
        this.$('bw-win-title').textContent = a === b ? this.tr('무승부', 'Draw')
            : pvp ? this.tr(`${a > b ? 1 : 2}P 승리!`, `${a > b ? 1 : 2}P Wins!`)
            : a > b ? this.tr('승리!', 'You Win!') : this.tr('패배', 'You Lose');
        this.$('bw-win-desc').textContent = pvp ? `${a} : ${b}` : this.tr(`나 ${a}점 · ${this.foe} ${b}점`, `You ${a} · ${this.foe} ${b}`);
        this.later(() => this.$('bw-win-overlay').classList.remove('hidden'), 600);
        if (this.mode === 'online') this.onGameOver?.();
    }

    // ── 글자 ──
    get foe() { return this.mode === 'ai' ? 'AI' : this.tr('상대', 'Opponent'); }
    name(who) {
        if (this.mode === 'ai' || this.mode === 'online') return who === this.seat ? this.tr('나', 'You') : this.mode === 'ai' ? 'AI' : this.tr('상대', 'Opp.');
        return `${who + 1}P`;
    }

    spinText(v) {
        const p = Math.round(Math.abs(v) * 100);
        if (p < 5) return this.tr('회전 없음', 'No spin');
        return v < 0 ? this.tr(`왼쪽 회전 ${p}`, `Left spin ${p}`) : this.tr(`오른쪽 회전 ${p}`, `Right spin ${p}`);
    }

    statusText() {
        if (!this.mode) return '';
        if (this.phase === 'over') return this.tr('경기 끝', 'Game over');
        if (!this.isHuman(this.who)) return ['ai', 'wait'].includes(this.phase) ? this.tr(`${this.foe}가 겨누는 중…`, `${this.foe} is aiming…`) : this.tr(`${this.foe} 차례`, `${this.foe}'s turn`);
        return this.mode === 'pvp' ? this.tr(`${this.who + 1}P 차례`, `${this.who + 1}P's turn`) : this.tr('내 차례', 'Your turn');
    }

    // 이번 프레임의 조건: [이름, 한 줄 설명]
    condText() {
        const c = this.phase === 'over' ? null : this.ball.cond; // 결과를 보여 주는 동안은 방금 던진 레인의 조건
        if (!c) return null;
        const right = c.slope > 0;
        return {
            cones: [this.tr('장애물', 'Cones'), this.tr('맞으면 튕겨요', 'The ball bounces off')],
            tilt: [this.tr('기울어진 레인', 'Tilted lane'), right ? this.tr('오른쪽으로 흘러요', 'Drifts right') : this.tr('왼쪽으로 흘러요', 'Drifts left')],
            hole: [this.tr('함정 구멍', 'Trap hole'), this.tr('빠지면 0개예요', 'Fall in for 0 pins')],
            small: [this.tr('작은 공', 'Small ball'), this.tr('가벼워서 핀에 밀려요', 'The pins push it aside')],
            ice: [this.tr('얼음 레인', 'Ice lane'), this.tr('회전이 거의 안 먹어요', 'Spin barely works')],
        }[c.kind];
    }

    infoText() {
        if (this.shot) return this.tr(`세기 ${this.power(this.shot.v)}`, `Power ${this.power(this.shot.v)}`) + ' · ' + this.spinText(this.shot.spin);
        return this.phase === 'ready' && this.throwMode === 'pull' ? this.spinText(this.spin) : '';
    }
    power(v) { return Math.round((v - VMIN) / (VMAX - VMIN) * 100); }

    render() {
        this.$('bw-status').textContent = this.statusText();
        this.$('bw-info').textContent = this.infoText();
        const cond = this.condText();
        this.$('bw-cond').innerHTML = cond ? `<b>${cond[0]}</b> ${cond[1]}` : '';
        const now = this.phase === 'over' ? -1 : this.frame, n = this.players[0].f.length;
        const cells = Array.from({ length: n }, (_, k) => `<th scope="col"${this.mode && k === now ? ' class="now"' : ''}>${k + 1}</th>`).join('');
        const rows = this.players.map((p, who) => {
            const on = !!this.mode && who === this.who && now >= 0, split = this.tr('스플릿', 'split');
            const top = p.f.map((r, i) => `<td${on && i === now ? ' class="now"' : ''}><div>${Bowl.marks(r).map((m, k) =>
                m === 'X' ? STRIKE : p.splits.includes(`${i}.${k}`) ? `<span class="split" aria-label="${m} ${split}">${m}</span>` : `<span>${m}</span>`).join('')}</div></td>`).join('');
            const low = Bowl.totals(p.f).map((v) => `<td>${v ?? ''}</td>`).join('');
            return `<tbody class="p${who}${on ? ' on' : ''}"><tr class="m"><th rowspan="2" scope="rowgroup"${on ? ' aria-current="true"' : ''}>${this.name(who)}</th>${top}<td class="sum" rowspan="2">${this.score(who)}</td></tr><tr class="t">${low}</tr></tbody>`;
        }).join('');
        this.$('bw-board').innerHTML = `<table aria-label="${this.tr('점수판', 'Scoreboard')}"><colgroup><col style="width:10.5%"><col span="${n - 1}"><col style="width:${n === 5 ? 19 : 12}%"><col style="width:11%"></colgroup><thead><tr><td></td>${cells}<th scope="col">${this.tr('합계', 'Total')}</th></tr></thead>${rows}</table>`;
    }

    // ── 그리기: 공 뒤에서 내려다보는 원근. 공이 굴러가면 따라간다 ──
    // 남는 화면을 다 쓰도록 비율에 따라 눈높이를 바꾼다. 앞핀은 위에서 9%, 던질 공은 80% 높이에 온다
    fit() {
        const w = this.canvas.clientWidth, h = this.canvas.clientHeight, d = Math.min(2, window.devicePixelRatio || 1);
        if (!w || !h) return;
        this.W = w;
        this.H = h;
        this.dropGrab(); // 당기던 중에 화면이 돌아가면 좌표가 어긋난다
        const U = Math.min(w, h * 1.18), near = 5.22 * U / CAM, far = 5.22 * U / (CAM + FAR + 31);
        this.scale = 5.22 * U;
        this.unit = Math.min(w, h); // 손짓의 길이를 재는 자
        this.eye = (h * (this.conds ? 0.67 : 0.71) - 15 * far) / (near - far); // 익스트림은 조건을 적을 자리만큼 핀을 내린다
        this.top = h * 0.8 - this.eye * near;
        this.canvas.width = Math.round(w * d);
        this.canvas.height = Math.round(h * d);
        this.ctx.setTransform(d, 0, 0, d, 0, 0);
        this.draw();
    }

    // 레인 좌표 → 화면 좌표와 그 자리의 축척
    at(x, y, z = 0) {
        const s = this.scale / Math.max(40, y + CAM - this.camY);
        return [this.W / 2 + x * s, this.top + (this.eye - z + x * this.lean) * s, s];
    }

    quad(x0, x1, y0, y1, fill) {
        const g = this.ctx, [a, b, c, d] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => this.at(x, y));
        g.fillStyle = fill;
        g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.lineTo(d[0], d[1]); g.fill();
    }

    wall(x0, x1, y, z0, z1, fill) {
        const a = this.at(x0, y, z0), b = this.at(x1, y, z1);
        this.ctx.fillStyle = fill;
        this.ctx.fillRect(a[0], b[1], b[0] - a[0], a[1] - b[1]);
    }

    line(pts, color, width, dash = []) {
        if (pts.length < 2) return;
        const g = this.ctx;
        g.strokeStyle = color; g.lineWidth = width; g.lineCap = g.lineJoin = 'round'; g.setLineDash(dash);
        g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke();
        g.setLineDash([]);
    }

    draw() {
        if (!this.scale) return;
        this.drawLane();
        this.line(this.track.map(([x, y]) => this.at(x, y, 0.1)), 'rgba(255,207,63,.75)', 3);
        const shot = this.aim ?? (this.throwMode === 'pull' && this.phase === 'ready' && this.mode ? { x: this.ball.x, to: this.ball.x, v: 260, spin: this.spin } : null);
        if (shot) { // 공이 갈 길을 앞쪽 78%까지만 미리 보여 준다
            // 익스트림은 조건을 읽는 게임이라 앞쪽 40%까지만
            const b = Bowl.launch(shot.x, shot.to, shot.v, shot.spin, this.ball.cond), pts = [], far = FAR * (this.ball.cond ? 0.4 : 0.78);
            while (b.y < far && !b.gutter && !b.fell) { Bowl.step(b, []); pts.push(this.at(b.x, b.y)); }
            this.line(pts, this.aim ? '#d63526' : 'rgba(214,53,38,.5)', 4, [2, 9]);
        }
        let ballDone = false;
        for (const p of [...this.pins, ...this.ball.cones].sort((a, b) => b.y - a.y)) {
            if (!ballDone && p.y < this.ball.y) { this.drawBall(); ballDone = true; }
            if ('i' in p) this.drawPin(p); else this.drawCone(p);
        }
        if (!ballDone) this.drawBall();
        if (this.trail) this.line(this.trail, 'rgba(255,255,255,.85)', 5);
        if (!this.taught && this.phase === 'ready' && !this.grab) this.drawHint();
    }

    drawLane() {
        const g = this.ctx, near = this.camY - CAM + 60, back = END + 14, { lean } = this, c = this.ball.cond, ice = c?.kind === 'ice';
        g.fillStyle = '#0d0908'; g.fillRect(0, 0, this.W, this.H);
        this.lean = 0; // 기우는 것은 레인뿐이다. 바닥과 벽은 그대로
        this.quad(-130, 130, near, back, '#241a15');
        this.wall(-34, 34, back, 0, 26, '#080606');
        this.wall(-90, -30.5, back, 0, 26, '#1b1310'); this.wall(30.5, 90, back, 0, 26, '#1b1310');
        this.wall(-140, 140, back, 24, 120, '#d63526'); this.wall(-140, 140, back, 24, 27, '#ffcf3f');
        for (let i = -7; i <= 7; i++) {
            const [x, y, s] = this.at(i * 13, back, 43);
            g.fillStyle = i % 2 ? '#ffcf3f' : '#f6efe3';
            g.beginPath(); g.arc(x, y, 3.4 * s, 0, 7); g.fill();
        }
        this.lean = lean;
        for (const s of [-1, 1]) {
            this.quad(s * 21, s * 30.5, near, back, '#0b0a0a');
            this.quad(s * 23.5, s * 27.5, near, back, '#1f1d1c');
            this.quad(s * 30.5, s * 33, near, back, '#8a1f16');
        }
        const wood = g.createLinearGradient(0, this.H, 0, this.at(0, back)[1]);
        (ice ? ['#6fb3d2', '#a5d8ea', '#d8f1f8'] : ['#d29a57', '#e3b26d', '#f0c988']).forEach((tint, i) => wood.addColorStop([0, 0.55, 1][i], tint));
        this.quad(-LANE, LANE, near, back, wood);
        for (let i = 1; i < 14; i += 2) this.quad(-LANE + i * 3, -LANE + 3 + i * 3, near, back, ice ? 'rgba(255,255,255,.16)' : 'rgba(120,66,20,.13)');
        const shine = g.createLinearGradient(this.at(-LANE, 200)[0], 0, this.at(LANE, 200)[0], 0);
        shine.addColorStop(0, 'rgba(255,255,255,0)'); shine.addColorStop(0.5, 'rgba(255,255,255,.2)'); shine.addColorStop(1, 'rgba(255,255,255,0)');
        this.quad(-12, 12, near, back, shine);
        this.quad(-LANE, LANE, -9, -7.5, '#1a1208'); // 파울 라인
        for (let i = -3; i <= 3; i++) { // 겨눌 때 보는 화살표
            const y = 150 - Math.abs(i) * 11, [p, l, r] = [[0, 10], [-1.2, 0], [1.2, 0]].map(([dx, dy]) => this.at(i * 5.6 + dx, y + dy));
            g.fillStyle = '#7c2016';
            g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(l[0], l[1]); g.lineTo(r[0], r[1]); g.fill();
        }
        if (c?.kind === 'hole') {
            for (const [grow, dy, fill] of [[1.2, 0, '#6b2f12'], [0, 0, '#050303'], [-1.4, -1.5, '#1d110b']]) {
                g.fillStyle = fill;
                g.beginPath();
                for (let a = 0; a < 6.3; a += 0.2) { const [x, y] = this.at(c.x + Math.cos(a) * (c.r + grow), c.y + dy + Math.sin(a) * (c.r + grow) * 1.6); g.lineTo(x, y); }
                g.fill();
            }
        }
    }

    drawCone(c) {
        const g = this.ctx, [x, y, s] = this.at(c.x, c.y), R = Bowl.CONE_R * s, tall = 11 * s;
        g.fillStyle = 'rgba(40,18,6,.35)';
        g.beginPath(); g.ellipse(x, y, R * 1.5, R * 0.55, 0, 0, 7); g.fill();
        g.lineWidth = Math.max(1, 0.35 * s); g.strokeStyle = '#2a1a10'; g.lineJoin = 'round';
        const slab = (w0, h0, w1, h1, fill) => { g.fillStyle = fill; g.beginPath(); g.moveTo(x - w0, y - h0); g.lineTo(x + w0, y - h0); g.lineTo(x + w1, y - h1); g.lineTo(x - w1, y - h1); g.closePath(); g.fill(); g.stroke(); };
        slab(R * 1.35, -R * 0.2, R * 1.2, R * 0.35, '#b8481a');
        slab(R, R * 0.3, R * 0.22, tall, '#ff7a24');
        slab(R * 0.72, tall * 0.42, R * 0.48, tall * 0.68, '#fff6e6');
    }

    drawPin(p) {
        const g = this.ctx, tilt = p.down ? Math.min(1, p.t / 0.28) : 0, th = tilt * Math.PI / 2;
        const spun = p.down ? p.angle + p.twist * (1 - Math.exp(-p.t * 1.2)) / 1.2 : 0, dx = Math.cos(spun), dy = Math.sin(spun); // 돌면서 넘어지다 잦아든다
        const lift = tilt * 2.2 + (p.down ? Math.max(0, Math.sin(Math.min(1, p.t / 0.55) * Math.PI)) * p.hop : 0);
        const A = this.at(p.x, p.y, lift), B = this.at(p.x + dx * 15 * Math.sin(th), p.y + dy * 15 * Math.sin(th), lift + 15 * Math.cos(th)), s = A[2];
        const ax = B[0] - A[0], ay = B[1] - A[1], long = Math.hypot(ax, ay) || 1, nx = -ay / long, ny = ax / long;
        const foot = this.at(p.x, p.y);
        g.fillStyle = 'rgba(40,18,6,.35)';
        g.beginPath(); g.ellipse(foot[0] + dx * tilt * 6 * s, foot[1], (2.6 + tilt * 4) * s, 1.1 * s, 0, 0, 7); g.fill();
        const pt = (t, w) => [A[0] + ax * t + nx * w * s, A[1] + ay * t + ny * w * s];
        const edge = [...PIN_SHAPE.map(([t, w]) => pt(t, -w)), ...PIN_SHAPE.map(([t, w]) => pt(t, w)).reverse()], end = edge.at(-1);
        g.beginPath(); g.moveTo((edge[0][0] + end[0]) / 2, (edge[0][1] + end[1]) / 2);
        edge.forEach((q, i) => { const n = edge[(i + 1) % edge.length]; g.quadraticCurveTo(q[0], q[1], (q[0] + n[0]) / 2, (q[1] + n[1]) / 2); });
        const l = pt(0.35, 2.4), r = pt(0.35, -2.4), skin = g.createLinearGradient(l[0], l[1], r[0], r[1]);
        skin.addColorStop(0, '#fffdf6'); skin.addColorStop(0.6, '#f1e9da'); skin.addColorStop(1, '#b9ab96');
        g.fillStyle = skin; g.fill();
        g.lineWidth = Math.max(1, 0.3 * s); g.strokeStyle = '#2a1a10'; g.stroke();
        for (const t of [0.63, 0.74]) this.line([pt(t, -0.95), pt(t, 0.95)], '#d63526', 0.75 * s * Math.max(0.35, long / (15 * s)));
    }

    drawBall() {
        const b = this.ball;
        if (b.y > END + 12) return;
        // 함정에 빠지면 구멍 속으로 작아지며 사라진다
        const sink = b.fell ? Math.min(1, (b.t - b.fell) / 0.3) : 0, size0 = b.r * (1 - sink * 0.75);
        if (sink === 1) return;
        const g = this.ctx, low = b.gutter ? -2.5 : -sink * 4, [x, y, s] = this.at(b.x, b.y, size0 + low), r = size0 * s, foot = this.at(b.x, b.y, low);
        g.fillStyle = 'rgba(30,12,4,.45)';
        g.beginPath(); g.ellipse(foot[0], foot[1], r * 1.02, r * 0.34, 0, 0, 7); g.fill();
        const skin = g.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r);
        BALL_COLORS[this.who].forEach((c, i) => skin.addColorStop([0, 0.35, 1][i], c));
        g.fillStyle = skin;
        g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
        g.lineWidth = Math.max(1, 0.3 * s); g.strokeStyle = '#000'; g.stroke();
        for (const [mx, my, mz, hole] of this.dots) {
            const near = -my * 0.93 + mz * 0.36; // 눈 쪽을 보는 점만 그린다
            if (near < 0.12) continue;
            const size = r * (hole ? 0.13 : 0.1);
            g.fillStyle = hole ? '#0a0505' : `rgba(255,207,63,${0.35 + near * 0.6})`;
            g.beginPath(); g.ellipse(x + mx * r * 0.95, y - (mz * 0.93 + my * 0.36) * r * 0.95, size, size * (0.4 + near * 0.6), 0, 0, 7); g.fill();
        }
    }

    // 첫 던지기 전에 손을 어떻게 움직이는지 그려 준다
    drawHint() {
        const g = this.ctx, swipe = this.throwMode === 'swipe', k = Math.min(this.W, this.H * 0.75) / 400, [x, y] = this.at(this.ball.x, 0, BALL_R), pts = [];
        for (let t = 0; t <= 1; t += 0.05) pts.push(swipe ? [x + Math.sin(t * Math.PI) * 46 * k, y - (40 + t * 130) * k] : [x, y + (32 + t * 34) * k]);
        this.line(pts, 'rgba(0,0,0,.6)', 9);
        this.line(pts, '#fff', 4, [1, 10]);
        const [ex, ey] = pts.at(-1), [qx, qy] = pts.at(-4), n = Math.hypot(ex - qx, ey - qy), ux = (ex - qx) / n * 11 * k, uy = (ey - qy) / n * 11 * k;
        g.fillStyle = '#fff';
        g.beginPath(); g.moveTo(ex + ux * 1.4, ey + uy * 1.4); g.lineTo(ex - uy, ey + ux); g.lineTo(ex + uy, ey - ux); g.fill();
        const text = swipe ? this.tr('휘게 밀어 던지기', 'Swipe in a curve') : this.tr('당겼다 놓기', 'Pull back, let go'), ty = y - (swipe ? 192 : 42) * k;
        g.font = `400 ${Math.max(17, 20 * k)}px "Black Han Sans", sans-serif`;
        g.textAlign = 'center'; g.lineWidth = 6; g.lineJoin = 'round'; g.strokeStyle = '#000';
        const half = g.measureText(text).width / 2 + 6, tx = clamp(x, half, this.W - half);
        g.strokeText(text, tx, ty); g.fillText(text, tx, ty);
    }

    // ── 소리: 굴러가는 소리와 핀 부딪히는 소리를 만들어 낸다 ──
    sound() {
        try {
            if (!this.audio) {
                const au = this.audio = new (window.AudioContext || window.webkitAudioContext)();
                this.noise = au.createBuffer(1, au.sampleRate * 2, au.sampleRate);
                const d = this.noise.getChannelData(0);
                for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
                const n = au.createBufferSource(), f = au.createBiquadFilter();
                n.buffer = this.noise; n.loop = true;
                f.type = 'lowpass'; f.frequency.value = 170;
                this.rolling = au.createGain(); this.rolling.gain.value = 0;
                n.connect(f).connect(this.rolling).connect(au.destination);
                n.start();
            }
            this.audio.resume();
        } catch { /* 소리를 못 내는 브라우저 */ }
    }

    clack(power) {
        const au = this.audio;
        if (au?.state !== 'running' || ++this.hits > 14) return; // 아직 화면을 누르지 않은 온라인 손님은 소리가 막혀 있다
        const t = au.currentTime + Math.random() * 0.02, v = Math.min(0.5, power / 420);
        const play = (node, gain, end, ...filters) => {
            const z = au.createGain();
            z.gain.setValueAtTime(gain, t); z.gain.exponentialRampToValueAtTime(0.001, t + end);
            [node, ...filters, z, au.destination].reduce((a, b) => a.connect(b));
            node.start(t); node.stop(t + end + 0.02);
        };
        const n = au.createBufferSource(), f = au.createBiquadFilter(), o = au.createOscillator();
        n.buffer = this.noise; n.playbackRate.value = 0.9 + Math.random() * 0.2;
        f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 1500; f.Q.value = 3;
        play(n, v * 2.2, 0.11, f);
        o.type = 'triangle'; o.frequency.setValueAtTime(620 + Math.random() * 420, t); o.frequency.exponentialRampToValueAtTime(260, t + 0.07);
        play(o, v * 0.7, 0.08);
    }

    // ── 이벤트 ──
    spot(e) {
        const r = this.canvas.getBoundingClientRect();
        return [(e.clientX - r.left) * this.W / r.width, (e.clientY - r.top) * this.H / r.height, e.timeStamp];
    }

    bindEvents() {
        const on = (id, fn) => this.$(id).addEventListener('click', fn);
        on('bw-ai-btn', () => { this.pending = 'ai'; this.showStep('bw-step-kind'); });
        on('bw-pvp-btn', () => { this.pending = 'pvp'; this.showStep('bw-step-kind'); });
        on('bw-online-btn', () => this.showStep('bw-step-online'));
        on('online-create-btn', () => { this.pending = 'online'; this.showStep('bw-step-kind'); });
        for (const k of ['classic', 'extreme']) on(`bw-${k}-btn`, () => { this.extreme = k === 'extreme'; this.showStep('bw-step-len'); });
        for (const n of [10, 5]) on(`bw-len-${n}`, () => {
            this.frames = n;
            if (this.pending === 'ai') this.showDiff();
            else if (this.pending === 'online') this.hooks.onlineCreate?.();
            else this.startGame('pvp');
        });
        for (const d of ['easy', 'normal', 'hard']) on(`bw-${d}-btn`, () => { this.difficulty = d; this.startGame('ai'); });
        on('bw-len-back', () => this.showStep('bw-step-kind'));
        on('bw-kind-back', () => this.showStep(this.pending === 'online' ? 'bw-step-online' : 'bw-step-mode'));
        on('bw-diff-back', () => this.showStep('bw-step-len'));
        on('bw-reset-btn', () => this.showModeScreen());
        on('bw-modal-reset', () => this.startGame(this.mode));
        for (const m of ['swipe', 'pull']) on('bw-' + m, () => {
            this.setThrow(m);
            try { localStorage.setItem('bowl-mode', m); } catch { /* 저장소가 막힌 브라우저 */ }
        });
        this.$('bw-spin').addEventListener('input', () => this.setSpin(this.$('bw-spin').value));

        const cv = this.canvas;
        cv.addEventListener('pointerdown', (e) => this.onDown(e));
        cv.addEventListener('pointermove', (e) => this.onMove(e));
        cv.addEventListener('pointerup', (e) => this.onUp(e));
        cv.addEventListener('pointercancel', () => { this.dropGrab(); this.draw(); });
        // 휠은 공을 잡고 있을 때만 회전을 바꾼다. 늘 잡아 두면 레인 위에서 페이지를 넘길 수 없다
        cv.addEventListener('wheel', (e) => {
            if (!this.grab || this.throwMode !== 'pull') return;
            e.preventDefault();
            this.setSpin(+this.$('bw-spin').value + Math.sign(e.deltaY) * 5);
        }, { passive: false });
        document.addEventListener('keydown', (e) => {
            const n = { ArrowLeft: -10, ArrowRight: 10 }[e.key];
            if (!n || !this.canThrow || this.throwMode !== 'pull' || e.target.tagName === 'INPUT') return;
            if (!this.$('bw-mode-overlay').classList.contains('hidden')) return;
            e.preventDefault();
            this.setSpin(+this.$('bw-spin').value + n);
        });
    }

    refreshLang() { this.render(); this.draw(); }
}

window.bowlingGame = new BowlingGame();
