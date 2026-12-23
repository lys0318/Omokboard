# 볼링 ① 단계 구현 계획

**Goal:** AI 대전과 둘이 하기가 되는 일반 볼링을 사이트에 넣는다.
**Spec:** docs/superpowers/specs/2026-12-24-bowling-design.md
**진행 방식:** 이 세션에서 직접(하위 에이전트 없음). 커밋은 사용자가 말할 때만 한다.

## Global Constraints
- `bowling-core.mjs`: `Math.hypot`·`Math.sin/cos`·`Math.pow` 금지, 난수는 인자 `rnd`로만.
- 화면 글은 한국어·영어 모두. 새 의존성 없음. `style.css?v=21`, `fx.js?v=4`, `lang.js`는 버전을 올린다.

## Review Focus
- 당기던 중 두 번째 손가락·`pointercancel` → 던지지 않고 준비 상태로 돌아간다.
- 던지는 중 "게임 재시작" 후 "하던 판 이어하기" → 같은 판이 이어진다.
- 화면을 돌리거나 창 크기를 바꿔도 레인과 겨누는 방향이 맞는다.
- 레인 위에서 휠을 굴려도 페이지가 넘어간다(공을 잡지 않았을 때).
- 저장소가 막힌 브라우저에서도 시작된다.

## Tasks
1. **핵심 계산** — `scripts/bowling-check.mjs`를 먼저 쓰고 실패를 본 뒤 `bowling-core.mjs`를 만든다. 내보내는 것: `newFrames(n)`, `isDone(f,i)`, `frameNow(f)`, `marks(r)`, `freshRack(r)`, `totals(f)`, `isSplit(left)`, `newPins(rnd)`, `launch(x,to,v,spin)`, `step(b,pins,onHit)`, `settled(b,pins)`, `roll(shot,pins)`(끝까지 계산), `aim(level,x,pins,rnd)`(AI가 던질 값).
2. **균형** — 모의 던지기로 당겨서 조준의 떨림과 AI 떨림을 정한다. 목표: 두 방법의 스트라이크 비율이 비슷하고, AI 10프레임 평균이 쉬움 < 보통 < 어려움으로 뚜렷이 갈린다.
3. **화면** — `bowling.js`(`BowlingGame`, 다른 게임과 같은 메서드 이름), `bowling.html`.
4. **사이트 연결** — 메뉴·홈·목록·문구 15종·영어판·llms·분석·다시 하기·개인정보·점검 스크립트·공유 그림.
5. **실측과 글** — `scripts/ai-benchmark.mjs bowling` 결과를 게임 페이지와 AI 실측 글에 적는다.
6. **확인** — `npm run build`, `play-check` 볼링, 다섯 화면 크기 사진.
