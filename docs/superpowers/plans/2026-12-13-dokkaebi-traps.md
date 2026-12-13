# 도깨비 윷 2차 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. 사용자가 직접 방식(서브에이전트 없음)을 골랐다.

**Goal:** 멍석을 네모칸으로 바꾸고 함정 카드와 말판 보기를 더한다.

**Architecture:** 구역·카드·도깨비 칸 수는 서버와 화면이 같이 쓰는 `yut-dokkaebi.mjs`에서만 바꾼다. 함정은 `yut.js`의 `executeMove` 한 곳에서 터뜨리고 상태로 주고받는다(서버는 상태를 그대로 저장하므로 바꿀 것이 없다). 자리 바꾸기의 칸 고르기를 함정 설치에도 같이 쓴다.

**Spec:** docs/superpowers/specs/2026-12-13-dokkaebi-traps-design.md

## Global Constraints

- 커밋·푸시는 사용자가 요청할 때만. 따라서 작업마다 커밋하지 않는다. 커밋 문구에 Claude 표기를 넣지 않는다.
- 결과가 기기마다 같도록 `yut-dokkaebi.mjs`에는 삼각함수·제곱근을 쓰지 않는다.
- 편집은 파일의 원래 줄바꿈을 지킨다(edit.cjs).
- `en/`·`sitemap.xml`·`page-dates.json`은 `node build-en.js`로만 바꾼다. `page-dates.json`은 `yut`만 바뀌어야 한다.
- 기본 윷과 다른 게임의 동작은 그대로.

## Review Focus

1. 함정 뒤로 밀린 칸에 또 함정 → 연달아 걸리고 멈춘다(작업 2).
2. 함정에 걸려 물러나며 상대를 잡음 → 차례인 사람만 한 번 더(작업 2).
3. 도깨비 장난으로 밀린 상대가 함정 칸에 섬 → 걸린다(작업 2).
4. 함정 카드를 들고 새로고침 → 같은 카드로 다시 고른다(작업 3).
5. 말판을 보다가 새 판·상대 나감 → 버튼이 남지 않는다(작업 4).

### Task 1: 구역·카드·도깨비 칸 수

**Files:** `yut-dokkaebi.mjs`, `yut.js`(aiAim, AI_HIT), `yut-mat.js`(구역 그리기), `scripts/yut-flick-stats.mjs`, `test/yut-dokkaebi-core.spec.js`, `test/yut-dokkaebi.spec.js`

**Interfaces — Produces:** `ZONES`(네모 5개, `{name,x0,y0,x1,y1}`), `aimPoint(name): {x,y}`(도는 `{x:400,y:600}`), `CARDS`에 `trap`(2)·`trapStrong`(1), `placeDokkaebi` 5~6칸.

- [ ] 테스트: 칸 크기 순서, 서로 안 겹침, 멍석 안, 가운데는 그 이름, 나머지는 도, 밖은 null, `aimPoint('도')`는 도. 도깨비 칸 5~6개(단위·방). 기준 입력은 새로 뽑는다.
- [ ] 실패 확인 → 구현 → 통과 확인.
- [ ] `yut-flick-stats`: 다섯 칸 겨냥을 모두 재고, 목표 = 무작위는 도가 가장 많고 낙 ≤ 22%, 겨냥은 개 75~85·걸 58~68·윷 17~27·빽도 13~23·모 8~16. `--ai` 출력으로 `AI_HIT`를 바꾼다.

### Task 2: 함정 규칙

**Files:** `yut.js`, `scripts/yut-engine-check.mjs`

**Interfaces — Produces:** `this.traps: {node, strong}[]`, `trapAt(node)`, `trapSpots(): number[]`, `springTrap(key, node): {captured, dest}`(함정이 없으면 `{captured:false, dest:node}`), `this.trapHit: {key, strong}|null`, `applyCard('trap'|'trapStrong', key, node, spot)`.

- [ ] 검사: 약한 함정 두 칸 뒤·사라짐, 강한 함정 대기로, 업힌 말 같이, 자기 함정도, 지나가면 그대로, 물러나며 잡으면 `captured`, 연달아 걸림, 도깨비 장난으로 밀려도 걸림(상대가 잡아도 나는 한 번 더 없음), 감투로 못 막음, 설치 불가 칸, 1번 칸 약한 함정은 대기로, 새 판에서 비움.
- [ ] 실패 확인 → 구현 → 통과 확인.

### Task 3: 칸 고르기·AI·온라인

**Files:** `yut.js`, `adapters/yut.js`, `yut.html`, `scripts/yut-engine-check.mjs`

**Interfaces — Produces:** 단계 이름 `selectSwap`→`selectSpot`, `swapOptions`→`spotOptions`, `swapSkipBtn`→`spotSkipBtn`(`#yut-spot-skip`, "쓰지 않기" / "Don't use it"), `this.pickCard`, `aiTrapChoice(key): number|null`, `trapCost(dest): number`, `showTrapBanner()`. 상태에 `traps`·`trapHit`.

- [ ] 검사: 함정 카드는 `selectSpot`과 `trapSpots()`를 연다, 고르면 설치되고 차례가 이어진다, 안 쓰면 설치 안 됨, AI 보통은 상대 앞 칸을 고르고 자기 함정 칸으로 안 간다, 어댑터 왕복에 `traps`가 남는다.
- [ ] 실패 확인 → 구현(함정 그리기: 약한 것은 주황에 "−2", 강한 것은 빨강에 "✕") → 통과 확인.

### Task 4: 말판 보기·점수판

**Files:** `yut.js`, `yut.html`, `scripts/yut-engine-check.mjs`

**Interfaces — Produces:** `#yut-peek`("← 말판 보기" / "← See the board"), `closeMat()`. 버튼은 멍석이 열려 있고 튕길 수 있을 때만 보인다(`updateThrowBtn`에서).

- [ ] 검사: 열고 닫으면 다시 던질 수 있다, 튕긴 뒤에는 버튼이 숨는다, `checkWin`이 점수판을 4/4로 바꾼다.
- [ ] 실패 확인 → 구현 → 통과 확인.

### Task 5: 글·빌드·브라우저 확인

**Files:** `yut.html`(규칙·카드 표·실측 표·FAQ, 한국어와 영어), `build-en.js`(설명이 달라지면), 생성 파일

- [ ] 글: 네모칸, 손떨림(약 14도, 32%), 실측 표(다섯 칸 겨냥), 카드 확률(x/19), 함정 설명, 도깨비 칸 5~6곳, 말판 보기. 틀린 옛 숫자가 남지 않았는지 검색한다.
- [ ] `node build-en.js && npm run build`, `npm test`, 검사 스크립트 전부, 로컬 스모크.
- [ ] 브라우저: 같은 기기 함정 설치·걸림, AI 세 난이도 끝까지, 온라인 두 탭 함정 동기화·새로고침, 375px, 영어.
