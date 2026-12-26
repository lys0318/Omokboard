// 디자인 개편(놀이판 팝) 정적 검사: 글꼴 링크, style.css 버전, 색 토큰 대비, 대체 글꼴.
// 실행: node scripts/design-check.mjs  (실패 항목을 한 줄씩 출력, 하나라도 있으면 exit 1)
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
const pages = readdirSync(root).filter((f) => f.endsWith('.html')); // 루트의 한국어 원본만 (en/, dist/ 제외)
const GAMES = {
  trad: ['yut', 'alkkagi', 'ttakji'],
  brain: ['omok', 'chess', 'reversi', 'connect4', 'dots', 'tictactoe', 'bowling'],
  solo: ['number-baseball', 'sudoku', 'minesweeper', '2048', 'ladder'],
};

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) { failed++; console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
};

// 1) 글꼴 링크와 style.css 버전
for (const f of pages) {
  const h = read(f);
  check(`${f}: Outfit 없음`, !h.includes('Outfit'));
  check(`${f}: Black Han Sans 링크`, h.includes('fonts.googleapis.com/css2?family=Black+Han+Sans'));
  check(`${f}: Pretendard 링크`, h.includes('pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css'));
  check(`${f}: jsDelivr preconnect`, h.includes('rel="preconnect" href="https://cdn.jsdelivr.net"'));
  check(`${f}: style.css?v=22`, h.includes('style.css?v=22'));
}
for (const f of ['style.css', 'dots.js', 'yut.js']) check(`${f}: Outfit 없음`, !read(f).includes('Outfit'));

// 2) 색 토큰 대비 (WCAG 상대 휘도)
const css = read('style.css');
const rootBlock = (css.match(/:root\s*{([\s\S]*?)}/) || [])[1] || '';
const tokens = {};
for (const [, k, v] of rootBlock.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) tokens[k] = v.trim();
const color = (x) => {
  for (let i = 0; i < 5 && x && x.startsWith('var('); i++) x = tokens[x.slice(4, -1).trim()];
  if (!x || !/^#[0-9a-f]{3,6}$/i.test(x)) return null;
  if (x.length === 4) x = '#' + [...x.slice(1)].map((c) => c + c).join('');
  return x;
};
const lum = (h) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const PAIRS = [
  ['--text-main', '--bg-dark'], ['--text-main', '--surface'], ['--text-muted', '--surface'], ['--text-muted', '--bg-dark'],
  ['#fff', '--pop-red'], ['#fff', '--pop-blue'], ['--on-yellow', '--pop-yellow'], ['--accent-blue', '--bg-dark'],
  ['--on-yellow', '--accent-blue-hover'], ['#fff', '--accent-hover'],
  // 부품(Task 3): 모드 버튼 글자·설명, 부제 스티커, 보조 버튼(평소·올림)
  ['--bg-dark', '--text-main'], ['#5a4a3a', '--text-main'], ['#5a4a3a', '#ffffff'],
  ['--text-main', '--surface-2'], ['--text-main', '#42332a'],
];
for (const [a, b] of PAIRS) {
  const ca = color(a.startsWith('#') ? a : `var(${a})`), cb = color(b.startsWith('#') ? b : `var(${b})`);
  if (!ca || !cb) { check(`대비 ${a} / ${b}`, false, '토큰 없음'); continue; }
  const r = ratio(ca, cb);
  check(`대비 ${a} / ${b}`, r >= 4.5, `${r.toFixed(2)}:1 (${ca} / ${cb})`);
}

// 차례가 아닌 사람 이름도 읽혀야 한다: .player의 흐림을 섞은 뒤 가장 어두운 이름 색(윷놀이)의 대비
const playerRule = (css.match(/\n\.player \{([\s\S]*?)}/) || [])[1] || '';
const dim = +(playerRule.match(/opacity:\s*([\d.]+)/) || [0, 1])[1];
const nameColors = [...read('yut.html').matchAll(/#yut-p\d-info { color: (#[0-9a-f]{6})/g)].map((m) => m[1]);
check('윷놀이 이름 색 4개', nameColors.length === 4, nameColors.join());
const mix = (a, b) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * dim + parseInt(b.slice(i, i + 2), 16) * (1 - dim)).toString(16).padStart(2, '0')).join('');
for (const c of [color('var(--text-main)'), ...nameColors]) {
  const r = ratio(mix(c, color('var(--surface)')), color('var(--surface)'));
  check(`차례 아닌 이름 ${c}`, r >= 4.5, `${r.toFixed(2)}:1 (흐림 ${dim})`);
}

// 3) 대체 글꼴 (글꼴 서버가 막혀도 글자가 보이게)
for (const k of ['--font-display', '--font-body']) {
  const v = tokens[k] || '';
  check(`${k} 대체 글꼴`, v.includes("'Malgun Gothic'") && /sans-serif\s*$/.test(v), v || '없음');
}

// 4) 게임 페이지 분류 표시 <body data-cat>
for (const [cat, games] of Object.entries(GAMES)) {
  for (const g of games) {
    const body = (read(`${g}.html`).match(/<body[^>]*>/) || [''])[0];
    check(`${g}.html: data-cat="${cat}"`, body.includes(`data-cat="${cat}"`), body);
    check(`${g}.html: 상단 메뉴 맨 앞에 홈 링크`, /<nav class="game-nav">\s*<a href="\/" class="game-nav-brand">/.test(read(`${g}.html`)));
  }
}

// 5) 바닥글: 어느 페이지에서나 나머지 안내 페이지로 갈 수 있고, 자기 자신 링크는 없다 (partials/footer.html)
for (const f of pages.filter((f) => f !== '404.html')) {
  const footer = (read(f).match(/<footer[\s\S]*?<\/footer>/) || [''])[0];
  const self = f === 'index.html' ? '/' : f.replace('.html', '');
  for (const link of ['/', 'about', 'guides', 'contact', 'privacy'])
    check(`${f}: 바닥글 ${link}`, footer.includes(`href="${link}" data-i18n`) === (link !== self));
}

// 5) 노랑(--accent-blue) 배경 위 밝은 글자 금지 — 규칙·인라인 style 하나하나 검사
const LIGHT = /^(#fff|#ffffff|white|var\(--text-main\))$/i;
const BG_YELLOW = /background(?:-color)?\s*:[^;]*var\(--accent-blue(?:-hover)?\)/;
const colorOf = (decl) => ((decl.match(/(?:^|[;\s{])color\s*:\s*([^;]+)/) || [])[1] || '').trim();
for (const f of pages) {
  const h = read(f);
  const rules = [];
  for (const [, block] of h.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    for (const [, sel, decl] of block.matchAll(/([^{}]+)\{([^{}]*)\}/g)) rules.push({ sel: sel.trim(), decl });
  }
  const base = Object.fromEntries(rules.map((r) => [r.sel, r.decl]));
  for (const r of rules) {
    if (!BG_YELLOW.test(r.decl)) continue;
    let c = colorOf(r.decl);
    if (!c && r.sel.includes(':hover')) c = colorOf(base[r.sel.replace(/:hover/g, '')] || '');
    check(`${f}: 노랑 배경 위 밝은 글자 (${r.sel})`, !LIGHT.test(c), c);
  }
  for (const [, decl] of h.matchAll(/style="([^"]*)"/g)) {
    if (BG_YELLOW.test(decl)) check(`${f}: 노랑 배경 위 밝은 글자 (인라인)`, !LIGHT.test(colorOf(decl)), decl.slice(0, 80));
  }
}

// 6) 연출 스크립트 fx.js: 14개 게임 페이지에만
const gameFiles = new Set(Object.values(GAMES).flat().map((g) => `${g}.html`));
for (const f of pages) {
  const has = read(f).includes('<script src="/fx.js?v=4" defer></script>');
  check(`${f}: fx.js ${gameFiles.has(f) ? '포함' : '없음'}`, has === gameFiles.has(f));
}

// 7) 톡 눌러 두는 판은 쓸어 넘길 수 있어야 한다: 손을 대는 순간 두거나 화면 넘기기를 막으면 넘기려다 수가 두어진다
for (const g of ['connect4', 'reversi', 'dots']) {
  check(`${g}: 쓸어 넘기기를 막지 않음`, !/touch-action:\s*none/.test(read(`${g}.html`)) && !/'(touchstart|touchend|pointerdown)'/.test(read(`${g}.js`)));
}

// 8) 후원 계좌 자리표시가 그대로 배포되지 않게
check('about.html: 후원 계좌 자리표시가 남음', !read('about.html').includes('[계좌번호]'));

// 9) 한 페이지에서 같은 스크립트를 다른 주소(?v=)로 부르지 않는다: 브라우저가 다른 파일로 보고 두 번 실행해 게임이 두 개 겹쳐 돈다
for (const f of [...pages, ...readdirSync(new URL('en/', root)).filter((f) => f.endsWith('.html')).map((f) => `en/${f}`)]) {
  const seen = {};
  for (const [, url] of read(f).matchAll(/(?:\bsrc=|\bfrom\s+|\bimport\s+)["']([^"']+\.m?js(?:\?[^"']*)?)["']/g)) {
    const u = new URL(url, `https://omokboard.com/${f}`);
    (seen[u.origin + u.pathname] ??= new Set()).add(u.search);
  }
  for (const [path, v] of Object.entries(seen)) check(`${f}: ${path.split('/').pop()}를 한 주소로 부름`, v.size === 1, [...v].join(' / '));
}

if (failed) { console.log(`${failed}개 실패`); process.exit(1); }
console.log('OK');
