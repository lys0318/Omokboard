// 도깨비 윷 멍석: 판과 같은 캔버스에 멍석을 그리고, 당겨서 튕기기를 받고, 날아가는 윷가락을 재생한다.
// 규칙(결과 계산)은 yut-dokkaebi.mjs(window.YutFlick)가 맡는다. 여기는 화면만.
class YutMat {
    constructor(game) {
        this.game = game;
        this.canvas = game.canvas;
        this.interactive = false;
        this.onShot = null;
        this.drag = null;     // { sx, sy, cx, cy } 캔버스 좌표
        this.path = null;     // 재생 중인 경로 [[x, y], ...] (멍석 단위)
        this.step = 0;
        this.final = null;    // 멈춘 뒤 { x, y, result }
        const c = this.canvas;
        const pos = (e) => {
            const r = c.getBoundingClientRect();
            return { x: (e.clientX - r.left) * (c.width / r.width), y: (e.clientY - r.top) * (c.height / r.height) };
        };
        c.addEventListener('pointerdown', (e) => {
            if (this.game.view !== 'mat' || !this.interactive || this.path) return;
            const p = pos(e);
            this.drag = { sx: p.x, sy: p.y, cx: p.x, cy: p.y };
            c.setPointerCapture?.(e.pointerId);
            e.preventDefault();
            this.draw();
        });
        c.addEventListener('pointermove', (e) => {
            if (!this.drag) return;
            // 놓기를 놓쳤다(창 밖에서 놓음 등): 버튼이 안 눌린 채 움직이면 조준을 취소한다
            if (e.buttons === 0) { this.drag = null; this.draw(); return; }
            const p = pos(e);
            this.drag.cx = p.x; this.drag.cy = p.y;
            e.preventDefault();
            this.draw();
        });
        const up = (e) => {
            if (!this.drag) return;
            const shot = this.shot();
            this.drag = null;
            e.preventDefault();
            this.draw();
            if (!shot) return; // 톡 친 것(세기 VMIN 미만)은 아무 일도 없다
            this.interactive = false;
            this.onShot?.(shot.vx, shot.vy);
        };
        c.addEventListener('pointerup', up);
        const cancel = () => { if (this.drag) { this.drag = null; this.draw(); } };
        c.addEventListener('pointercancel', cancel);
        c.addEventListener('lostpointercapture', cancel); // pointerup 뒤에도 오지만 그때는 drag가 이미 비어 있다
    }

    // 당긴 방향의 반대로, 당긴 길이 ÷ 0.35W × VMAX의 세기(VMAX에서 자른다)
    shot() {
        const F = window.YutFlick, d = this.drag;
        if (!d) return null;
        const dx = d.sx - d.cx, dy = d.sy - d.cy, len = Math.hypot(dx, dy);
        if (!len) return null;
        const speed = Math.min(F.VMAX, (len / (this.game.W * 0.35)) * F.VMAX);
        if (speed < F.VMIN) return null;
        return { vx: (dx / len) * speed, vy: (dy / len) * speed, speed };
    }

    open({ interactive, onShot } = {}) {
        this.game.view = 'mat';
        this.interactive = !!interactive;
        this.onShot = onShot || null;
        this.path = null; this.final = null; this.drag = null;
        this.canvas.style.touchAction = 'none'; // 멍석에서 당기는 동안 화면이 스크롤되지 않게
        this.game.draw();
    }

    close() {
        this.playToken = (this.playToken || 0) + 1;
        this.game.view = 'board';
        this.interactive = false; this.onShot = null;
        this.path = null; this.final = null; this.drag = null;
        this.canvas.style.touchAction = '';
        this.game.draw();
    }

    // 서버(또는 로컬)가 정한 튕김을 프레임마다 그린다. 멈추면 결과를 띄우고 끝난다
    play(vx, vy) {
        const F = window.YutFlick;
        const path = [];
        const end = F.simulate(vx, vy, (x, y) => path.push([x, y]));
        this.path = path; this.step = 0; this.final = null; this.drag = null;
        const token = this.playToken = (this.playToken || 0) + 1; // 새 재생이 시작되면 이전 재생은 멈춘다
        return new Promise((resolve) => {
            // 숨은 탭은 requestAnimationFrame이 멈춘다: 재생 없이 결과만 보여 주고 끝낸다
            if (document.hidden) { this.path = null; this.final = end; this.draw(); resolve(end); return; }
            // 시간으로 진행한다(물리 2프레임 = 화면 1프레임 속도). 화면이 안 그려지는 탭은 rAF가 멈추므로
            // 타이머로도 깨워 결과가 늦지 않게 한다
            const t0 = performance.now(), frameMs = 1000 / 120;
            const next = () => { let woke = false; const go = () => { if (!woke) { woke = true; tick(); } }; requestAnimationFrame(go); setTimeout(go, 50); };
            const tick = () => {
                if (token !== this.playToken) { resolve(null); return; }
                this.step = Math.min(path.length, Math.max(1, Math.floor((performance.now() - t0) / frameMs)));
                if (this.step >= path.length) {
                    this.path = null;
                    this.final = end;
                    this.draw();
                    resolve(end);
                    return;
                }
                this.draw();
                next();
            };
            next();
        });
    }

    // 멍석 단위(0~800) → 캔버스 좌표. 바깥 여백은 낙(멍석 밖)이다
    get inset() { return this.game.W * 0.06; }
    toCanvas(x, y) {
        const m = this.inset, s = (this.game.W - m * 2) / window.YutFlick.MAT;
        return { x: m + x * s, y: m + y * s, s };
    }

    draw() {
        const g = this.game, ctx = g.ctx, F = window.YutFlick;
        if (!ctx || !F) return;
        const W = g.W, m = this.inset, en = g.en;
        // 멍석 밖(낙)
        ctx.fillStyle = '#1c1410'; ctx.fillRect(0, 0, W, g.H);
        ctx.fillStyle = '#e8a87c'; ctx.font = `700 ${Math.floor(W * 0.03)}px 'Pretendard Variable', sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(en ? 'OUT' : '낙', W / 2, m / 2);
        // 멍석 바탕은 모두 도
        const tl = this.toCanvas(0, 0), br = this.toCanvas(F.MAT, F.MAT);
        ctx.fillStyle = '#d9b77e'; ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
        // 짚 결
        ctx.strokeStyle = 'rgba(90,60,30,0.12)'; ctx.lineWidth = 1;
        for (let y = 0; y <= F.MAT; y += 20) { const a = this.toCanvas(0, y), b = this.toCanvas(F.MAT, y); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
        // 네모칸 다섯 개와 이름
        const shade = { 모: '#a63d2a', 빽도: '#5b4636', 윷: '#2f5d8a', 걸: '#3f6b3a', 개: '#8a5a1c' };
        const name = (n) => (en ? g.engName(n) : n);
        ctx.font = `800 ${Math.floor(W * (en ? 0.036 : 0.045))}px 'Pretendard Variable', sans-serif`;
        for (const z of F.ZONES) {
            const a = this.toCanvas(z.x0, z.y0), b = this.toCanvas(z.x1, z.y1);
            ctx.fillStyle = shade[z.name]; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
            ctx.strokeStyle = '#fff7ed'; ctx.lineWidth = 2; ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
            ctx.fillStyle = '#fff7ed'; ctx.fillText(name(z.name), (a.x + b.x) / 2, (a.y + b.y) / 2);
        }
        const mid = this.toCanvas(400, 320);
        ctx.fillStyle = '#3b2410'; ctx.fillText(name('도'), mid.x, mid.y);
        // 멍석 테두리
        ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = 3; ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

        // 조준선(당기는 중)
        const st = this.toCanvas(F.START.x, F.START.y);
        const shot = this.shot();
        if (shot) {
            const len = (shot.speed / F.VMAX) * W * 0.45;
            ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3; ctx.setLineDash([6, 5]);
            ctx.beginPath(); ctx.moveTo(st.x, st.y);
            ctx.lineTo(st.x + (shot.vx / shot.speed) * len, st.y + (shot.vy / shot.speed) * len); ctx.stroke();
            ctx.setLineDash([]);
        }
        // 윷가락
        let at = F.START, turn = 0;
        if (this.path && this.step > 0) { const p = this.path[this.step - 1]; at = { x: p[0], y: p[1] }; turn = this.step * 0.35; }
        else if (this.final) at = this.final;
        const p = this.toCanvas(at.x, at.y);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(turn);
        const len = W * 0.07, w = W * 0.014;
        for (let i = 0; i < 4; i++) {
            ctx.fillStyle = i === 0 ? '#7c2d12' : '#f5e6c8';
            ctx.strokeStyle = '#3b2410'; ctx.lineWidth = 1.5;
            const x = (i - 1.5) * w * 1.25;
            ctx.beginPath(); ctx.roundRect?.(x - w / 2, -len / 2, w, len, w / 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();

        // 위 안내 · 결과
        ctx.textBaseline = 'middle';
        if (this.final) {
            const r = this.final.result;
            const text = r ? (en ? g.engName(r.name) : r.name) + '!' : (en ? 'Out!' : '낙!');
            ctx.fillStyle = 'rgba(15,10,5,0.75)'; ctx.fillRect(0, g.H * 0.42, W, g.H * 0.16);
            ctx.fillStyle = r ? '#facc15' : '#fca5a5';
            ctx.font = `900 ${Math.floor(W * 0.1)}px 'Pretendard Variable', sans-serif`;
            ctx.fillText(text, W / 2, g.H / 2);
        } else {
            const who = g.playerName(g.current);
            const hint = this.interactive
                ? (en ? `${who}: pull back and release` : `${who} — 뒤로 당겼다 놓아 튕기세요`)
                : (en ? `${who} is flicking…` : `${who} 튕기는 중…`);
            ctx.fillStyle = '#fef3c7'; ctx.font = `700 ${Math.floor(W * 0.032)}px 'Pretendard Variable', sans-serif`;
            ctx.fillText(hint, W / 2, g.H - m / 2);
        }
        ctx.textBaseline = 'alphabetic';
    }
}
