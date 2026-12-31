// 카카오 애드핏 삽입. <script src="adfit.js">를 둔 자리에 배너를 넣는다.
// 실제 폭을 재서 728px가 들어가면 PC 배너(728×90), 아니면 모바일 배너(320×100).
// 게임 페이지에서는 화면이 넓으면 게임 옆에도 세로 배너(160×600)를 하나 넣는다(자리는 style.css의 .ad-side).
(function () {
    var cur = document.currentScript;
    if (!cur || !cur.parentNode) return;

    // 광고단위 코드는 자리마다 따로 발급받는다: 같은 코드를 한 페이지에 두 번 쓰면 애드핏이 거부한다(한 페이지에 4개까지).
    // 코드가 비어 있는 자리에는 아무것도 넣지 않는다.
    var UNITS = {
        bottom: ['DAN-toY1URhbBemsgCc6', 'DAN-LJxzhNvLbwF6UZxT'], // [PC, 모바일]
        home: ['DAN-hqFTv8c0GhLxloF5', 'DAN-5nDDqIXCuR3z92eO'], // 홈 화면 첫 묶음 아래
        side: 'DAN-HNCjSCicOvMEdZyO'
    };

    function put(wrap, unit, w, h) {
        var ins = document.createElement('ins');
        ins.className = 'kakao_ad_area';
        ins.style.cssText = 'display:none;';
        ins.setAttribute('data-ad-unit', unit);
        ins.setAttribute('data-ad-width', w);
        ins.setAttribute('data-ad-height', h);
        wrap.appendChild(ins);
    }

    // 1) 스크립트를 둔 자리
    var pair = UNITS[cur.getAttribute('data-slot') || 'bottom'];
    if (pair[0] && pair[1]) {
        var wrap = document.createElement('div');
        wrap.style.cssText = 'display:flex;justify-content:center;align-items:center;width:100%;padding:16px 0 8px;';
        cur.parentNode.insertBefore(wrap, cur);
        var pc = (wrap.clientWidth || window.innerWidth || 320) >= 728;
        // 광고 자리를 미리 비워 두어 광고가 뜰 때 아래 내용이 밀리지 않게 한다
        wrap.style.minHeight = pc ? '114px' : '124px'; // 광고 높이 + 위아래 여백 24
        put(wrap, pair[pc ? 0 : 1], pc ? '728' : '320', pc ? '90' : '100');
    }

    // 2) 게임 옆. 화면이 좁으면 .ad-side가 display:none이라 넣지 않는다
    var stage = document.querySelector('.game-stage');
    if (UNITS.side && stage) {
        var side = document.createElement('div');
        side.className = 'ad-side';
        stage.appendChild(side);
        if (getComputedStyle(side).display === 'none') side.remove();
        else put(side, UNITS.side, '160', '600');
    }

    // 로더는 한 번만. 광고 자리를 한 번 훑고 끝나므로 페이지의 자리가 모두 생긴 뒤에 부른다
    if (!window.__adfitLoaded) {
        window.__adfitLoaded = true;
        document.addEventListener('DOMContentLoaded', function () {
            var s = document.createElement('script');
            s.src = '//t1.kakaocdn.net/kas/static/ba.min.js';
            s.async = true;
            document.body.appendChild(s);
        });
    }
})();
