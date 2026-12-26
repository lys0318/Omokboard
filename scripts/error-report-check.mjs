// errors.js 점검: 우리 코드의 오류만, 개인 정보 없이, 넘치지 않게 보내는가. 모든 게임 페이지가 게임 코드보다 먼저 부르는가
// 실행: node scripts/error-report-check.mjs
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
let failed = 0;
const check = (ok, msg) => { if (!ok) { failed++; console.error('FAIL', msg); } };

const O = 'https://omokboard.com';
function run(fire) {
  const on = {}, sent = [];
  const window = { gtag: (...a) => sent.push(a), addEventListener: (type, f) => { on[type] = f; } };
  vm.runInNewContext(readFileSync(new URL('errors.js', root), 'utf8'), { window, location: { origin: O } });
  fire({
    error: (message, filename, lineno = 1, colno = 2) => on.error({ message, filename, lineno, colno, target: window }),
    load: (tagName, src) => on.error({ target: { tagName, src } }),
    reject: (reason) => on.unhandledrejection({ reason }),
  });
  for (const [kind, name, p] of sent) check(kind === 'event' && name === 'exception' && p.fatal === false && p.description.length <= 100, `형식 ${JSON.stringify([kind, name, p])}`);
  return sent.map((a) => a[2].description);
}
const same = (got, want, msg) => check(JSON.stringify(got) === JSON.stringify(want), `${msg}: ${JSON.stringify(got)}`);

same(run((f) => f.error('Uncaught TypeError: x is null', `${O}/yut.js?v=18`, 512, 13)), ['/yut.js?v=18:512:13 Uncaught TypeError: x is null'], '우리 코드의 오류');
same(run((f) => f.error('Uncaught Error: a', `${O}/yut?room=ABC123&fbclid=zz`, 3, 1)), ['/yut:3:1 Uncaught Error: a'], '주소의 방 코드는 보내지 않는다');
same(run((f) => f.load('SCRIPT', `${O}/yut.js?v=99`)), ['/yut.js?v=99 불러오기 실패'], '우리 스크립트를 못 불러옴');
same(run((f) => f.reject({ message: 'no', stack: `Error: no\n    at f (${O}/multiplayer.js?v=10:75:3)\n    at ${O}/x.js:1:1` })), ['/multiplayer.js?v=10:75:3 no'], '처리하지 않은 약속 실패(크롬)');
same(run((f) => f.reject({ message: 'no', stack: `f@${O}/multiplayer.js:75:3\ng@${O}/x.js:1:1` })), ['/multiplayer.js:75:3 no'], '처리하지 않은 약속 실패(사파리)');
same(run((f) => {
  f.error('Script error.', '');
  f.error('Uncaught ad', 'https://t1.daumcdn.net/kas/static/ba.min.js');
  f.error('Uncaught ext', 'chrome-extension://abc/x.js');
  f.error('ResizeObserver loop completed with undelivered notifications.', `${O}/yut`);
  // Cloudflare가 우리 페이지 끝에 끼워 넣는 스크립트의 오류(사파리·크롬·파이어폭스 문구). 주소는 우리 페이지로 찍힌다
  f.error('SecurityError: Blocked a frame with origin "https://omokboard.com" from accessing a cross-origin frame.', `${O}/yut`, 663, 93);
  f.error(`Uncaught SecurityError: Failed to read a named property 'document' from 'Window': Blocked a frame with origin "${O}" from accessing a cross-origin frame.`, `${O}/yut`, 663, 93);
  f.error('Error: Permission denied to access property "document" on cross-origin object', `${O}/yut`, 663, 93);
  f.load('SCRIPT', 'https://pagead2.googlesyndication.com/x.js');
  f.load('IMG', `${O}/a.png`);
  f.reject(undefined); f.reject({ name: 'AbortError', message: 'Share canceled' });
  f.reject({ message: 'ad', stack: 'at https://t1.daumcdn.net/x.js:1:1' });
}), [], '광고·확장 프로그램·해 없는 오류는 보내지 않는다');
check(run((f) => { for (let i = 0; i < 9; i++) f.error('같은 오류', `${O}/a.js`); }).length === 1, '같은 오류는 한 번만');
check(run((f) => { for (let i = 0; i < 50; i++) f.error(`오류 ${i}`, `${O}/a.js`); }).length === 5, '한 페이지에 5개까지만');
check(run((f) => f.error('가'.repeat(300), `${O}/a.js`))[0].length === 100, '100자로 자른다');

// 게임 코드보다 먼저 불러야 게임이 켜지지 않는 오류도 잡는다. 통계를 쓰는 페이지(게임·홈)는 모두 부른다
let pages = 0;
for (const dir of ['', 'en/']) for (const f of readdirSync(new URL(dir || '.', root)).filter((n) => n.endsWith('.html'))) {
  const html = readFileSync(new URL(dir + f, root), 'utf8');
  if (!html.includes('/analytics.js')) continue;
  pages++;
  const own = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)].filter((m) => !/^https?:|adfit\.js/.test(m[1]));
  check(/^\/errors\.js\?v=\d+$/.test(own[0]?.[1]) && !/defer|async|module/.test(own[0][0]), `${dir}${f}: 첫 스크립트가 errors.js가 아님 (${own[0]?.[1]})`);
  // 언어 버튼은 스크립트가 도착하기 전에 눌러도 넘어가야 한다 → 다른 언어의 같은 페이지로 가는 링크
  const slug = f.replace(/^index\.html$|\.html$/, ''), [, tag, to, text] = html.match(/<(\w+) href="([^"]*)" id="lang-toggle"[^>]*>([^<]*)</) ?? [];
  check(tag === 'a' && to === (dir ? '/' : '/en/') + slug && text === (dir ? '한국어' : 'EN'), `${dir}${f}: 언어 링크 ${JSON.stringify([tag, to, text])}`);
}
check(pages === 32, `errors.js를 확인한 페이지 ${pages}개`);

if (failed) process.exit(1);
console.log(`OK: 오류 기록, 페이지 ${pages}개`);
