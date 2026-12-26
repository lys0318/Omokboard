// 방문자 화면에서 난 오류를 구글 애널리틱스(exception 이벤트)에 남긴다.
// 게임 코드보다 먼저 불러야 게임이 아예 켜지지 않는 오류도 잡는다. 점검: scripts/error-report-check.mjs
(function () {
  if (typeof window.gtag !== 'function') return;
  var home = location.origin + '/';
  var sent = {}, left = 5; // 같은 오류는 한 번, 한 페이지에 5개까지

  function send(where, what) {
    // 주소 뒤의 방 코드 등은 빼고 파일 버전(?v=)만 남긴다. 애널리틱스는 값을 100자까지 받는다
    var text = (where.replace(home, '/').replace(/\?(?!v=\d)[^\s:]*/, '') + ' ' + what).slice(0, 100);
    if (sent[text] || !left) return;
    sent[text] = true;
    left--;
    window.gtag('event', 'exception', { description: text, fatal: false });
  }

  // 우리가 고칠 수 없는 오류는 뺀다: 광고·확장 프로그램, 그리고 Cloudflare가 페이지 끝에 끼워 넣는 스크립트가
  // 다른 창(frame)을 읽다 막힌 것. 이것은 주소가 우리 페이지로 찍혀서 문구로 가린다(우리 코드는 frame을 쓰지 않는다)
  var NOT_OURS = /ResizeObserver loop|Blocked a frame|cross-origin object/;
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t.tagName) {
      if (t.tagName === 'SCRIPT' && t.src.indexOf(home) === 0) send(t.src, '불러오기 실패');
    } else if (e.filename && e.filename.indexOf(home) === 0 && !NOT_OURS.test(e.message)) {
      send(e.filename + ':' + e.lineno + ':' + e.colno, e.message);
    }
  }, true); // 불러오기 실패는 위로 올라오지 않아 내려가는 길에서 받는다

  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    if (!r || r.name === 'AbortError') return; // 공유 창을 닫은 것 등
    var at = String(r.stack).split(/[\s@()]+/).filter(function (s) { return s.indexOf(home) === 0; })[0];
    if (at) send(at, r.message);
  });
})();
