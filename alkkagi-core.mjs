const FRICTION    = 0.960;
const RESTITUTION = 0.90;
const MIN_SPEED   = 0.20;
const MAX_LAUNCH  = 20;
const BOARD_SIZE   = 560;
const BM          = 18; // board margin (wooden frame width)

export { FRICTION, RESTITUTION, MIN_SPEED, MAX_LAUNCH, BOARD_SIZE, BM };

// 양쪽 브라우저와 서버가 같은 좌표와 충돌 계산을 사용한다.
export class AlkkagiPhysics {
    get R() {
        return Math.max(12, Math.min(Math.floor(Math.min(this.W, this.H) / 14), 22));
    }

    get bLeft()   { return BM; }
    get bRight()  { return this.W - BM; }
    get bTop()    { return BM; }
    get bBottom() { return this.H - BM; }

    setupPieces() {
        const R  = this.R;
        const bW = this.bRight  - this.bLeft;
        const bH = this.bBottom - this.bTop;
        const spacing = bH / 6;

        this.marbles = [];
        for (let i = 0; i < 5; i++) {
            this.marbles.push({ color:'red',  x: this.bLeft  + bW*0.15, y: this.bTop + spacing*(i+0.5) + spacing*0.1, vx:0, vy:0, r:R, alive:true });
            this.marbles.push({ color:'blue', x: this.bRight - bW*0.15, y: this.bTop + spacing*(i+0.5) + spacing*0.1, vx:0, vy:0, r:R, alive:true });
        }

        // 익스트림 모드: 보드 중앙에 세로로 고정 장애물 3개(양쪽 구슬 열과는 충분히 떨어진 위치)
        this.obstacles = [];
        if (this.variant === 'extreme') {
            const cx = (this.bLeft + this.bRight) / 2;
            const cy = (this.bTop + this.bBottom) / 2;
            const OR = R * 1.15;
            const gap = bH * 0.22;
            this.obstacles = [
                { x: cx, y: cy,        r: OR },
                { x: cx, y: cy - gap,  r: OR },
                { x: cx, y: cy + gap,  r: OR },
            ];
        }

    }

    update() {
        const alive = this.marbles.filter(m => m.alive);

        for (const m of alive) {
            m.x += m.vx; m.y += m.vy;
            m.vx *= FRICTION; m.vy *= FRICTION;
            if (Math.abs(m.vx) < MIN_SPEED) m.vx = 0;
            if (Math.abs(m.vy) < MIN_SPEED) m.vy = 0;
        }

        for (const m of alive) {
            for (const o of this.obstacles) {
                this.resolveObstacleHit(m, o);
            }
        }

        for (let i = 0; i < alive.length; i++) {
            for (let j = i+1; j < alive.length; j++) {
                this.resolveCollision(alive[i], alive[j]);
            }
        }

        for (const m of this.marbles) {
            if (!m.alive) continue;
            if (m.x < this.bLeft || m.x > this.bRight || m.y < this.bTop || m.y > this.bBottom) {
                m.alive = false;
                this.playOutSound?.();
            }
        }

        this.updateCounters?.();
    }

    resolveCollision(a, b) {
        const dx   = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minD = a.r + b.r;
        if (dist >= minD || dist === 0) return;

        const overlap = (minD - dist) / 2;
        const nx = dx/dist, ny = dy/dist;
        a.x -= nx*overlap; a.y -= ny*overlap;
        b.x += nx*overlap; b.y += ny*overlap;

        const dot = (a.vx-b.vx)*nx + (a.vy-b.vy)*ny;
        if (dot <= 0) return;
        const imp = dot * RESTITUTION;
        a.vx -= imp*nx; a.vy -= imp*ny;
        b.vx += imp*nx; b.vy += imp*ny;
        this.playHitSound?.(dot);
    }

    // 고정 장애물(익스트림 모드)과의 충돌. 장애물은 움직이지 않으므로
    // 운동량 변화는 전부 구슬 쪽에 반사(reflection)로 적용한다.
    resolveObstacleHit(m, o) {
        const dx = m.x - o.x, dy = m.y - o.y;
        const dist = Math.hypot(dx, dy);
        const minD = m.r + o.r;
        if (dist >= minD || dist === 0) return;

        const nx = dx/dist, ny = dy/dist;
        m.x = o.x + nx*minD; m.y = o.y + ny*minD;

        const dot = m.vx*nx + m.vy*ny;
        if (dot >= 0) return; // 이미 멀어지는 중이면 반사하지 않음
        const j = -(1 + RESTITUTION) * dot;
        m.vx += j*nx; m.vy += j*ny;
        this.playHitSound?.(-dot, true);
    }

}
