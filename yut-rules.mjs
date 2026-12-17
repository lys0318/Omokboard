export const YUT_FINISH = 99, YUT_WAIT = -1;
export const YUT_KEYS = ['p1', 'p2', 'p3', 'p4'];
export const YUT_SEAT = { p1: 'black', p2: 'white', p3: 'green', p4: 'yellow' };
export const YUT_KEY_OF = { black: 'p1', white: 'p2', green: 'p3', yellow: 'p4' };
export const yutFreshPlayer = () => ({ tokens: [YUT_WAIT, YUT_WAIT, YUT_WAIT, YUT_WAIT], done: 0, shieldNode: null });

export class YutRules {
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
        this.showTrapBanner?.(this.trapHit);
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

    // 지름길 규칙대로 갈 때 완주까지 남은 칸 수. 대기 말은 20, 모서리(5·10)와 중앙(22)은 지름길로 짧아진다.
    remaining(pos) {
        if (pos === YUT_FINISH) return 0;
        let p = pos === YUT_WAIT ? 0 : pos, prev = -2, first = true, n = 0;
        while (p !== YUT_FINISH) { const nx = this.nextNode(p, prev, first); first = false; p = nx.pos; prev = nx.prev; n++; }
        return n;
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

}
