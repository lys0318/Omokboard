// Omokboard Language Support (KO / EN)
(function () {
    var T = {
        ko: {
            'nav.omok': '오목', 'nav.c4': '사목', 'nav.reversi': '리버시', 'nav.dots': '점잇기', 'nav.chess': '체스', 'nav.ak': '알까기', 'nav.ttakji': '딱지치기', 'nav.bowling': '볼링',
            'nav.yut': '윷놀이', 'nav.sudoku': '스도쿠', 'nav.baseball': '숫자야구', 'nav.ttt': '틱택토',
            'nav.mine': '지뢰찾기', 'nav.2048': '2048', 'nav.ladder': '사다리타기',
            'lang.btn': 'EN',
            'btn.restart': '게임 재시작', 'btn.back': '← 뒤로', 'btn.replay': '다시 하기', 'btn.leave': '나가기',
            'mode.select': '게임 모드를 선택하세요',
            'mode.pvp': '1:1 하기', 'mode.pvp.desc': '친구와 대결',
            'mode.ai': 'AI 대전', 'mode.ai.desc': 'AI와 대결',
            'mode.diff': '난이도를 선택하세요',
            'mode.easy': '쉬움', 'mode.easy.desc': '가볍게 즐기기',
            'mode.normal': '보통', 'mode.normal.desc': '적당한 도전',
            'mode.hard': '어려움', 'mode.hard.desc': '실력 발휘', 'mode.hard.ak': '정밀 조준',
            'game.win': '승리!', 'game.lose': '패배...', 'game.draw': '무승부',
            'game.confirmLeaveMidGame': '게임을 종료하고 나가시겠습니까?',
            'game.confirmLangSwitch': '언어를 바꾸면 진행 중인 게임이 처음부터 다시 시작됩니다. 바꿀까요?',
            'game.draw.msg': '무승부입니다!', 'game.draw.full': '보드가 가득 찼습니다.',
            'game.ai.thinking': 'AI 생각중...', 'game.close': '치열한 승부였네요.',
            'omok.black': '흑돌 (Black)', 'omok.white': '백돌 (White)',
            'omok.black.turn': '흑의 차례입니다', 'omok.white.turn': '백의 차례입니다',
            'omok.you.win': '당신이 승리했습니다.', 'omok.ai.win': 'AI가 승리했습니다.',
            'omok.black.win': '흑돌이 승리했습니다.', 'omok.white.win': '백돌이 승리했습니다.',
            'c4.red': '빨강 (Red)', 'c4.yellow': '노랑 (Yellow)',
            'c4.red.turn': '빨강의 차례입니다', 'c4.yellow.turn': '노랑의 차례입니다',
            'c4.you': '당신', 'c4.ai': 'AI', 'c4.red.n': '빨강', 'c4.yellow.n': '노랑',
            'reversi.subtitle': '리버시 - 돌을 뒤집어 보드를 차지하세요',
            'rev.black': '흑돌', 'rev.white': '백돌', 'rev.ai.white': 'AI (백돌)',
            'rev.black.turn': '흑돌의 차례입니다', 'rev.white.turn': '백돌의 차례입니다',
            'rev.black.pass': '흑돌은 둘 곳이 없어 차례를 넘깁니다',
            'rev.white.pass': '백돌은 둘 곳이 없어 차례를 넘깁니다',
            'rev.black.win': '흑돌이 승리했습니다!',
            'rev.white.win': '백돌이 승리했습니다!',
            'rev.ai.win': 'AI가 승리했습니다.',
            'dots.subtitle': '점잇기 - 선을 이어 네모를 차지하세요',
            'dots.red': '빨강', 'dots.blue': '파랑', 'dots.ai.blue': 'AI (파랑)',
            'dots.red.turn': '빨강의 차례입니다', 'dots.blue.turn': '파랑의 차례입니다',
            'dots.red.win': '빨강이 더 많은 네모를 차지했습니다!',
            'dots.blue.win': '파랑이 더 많은 네모를 차지했습니다!',
            'dots.you.win': '당신이 더 많은 네모를 차지했습니다!',
            'dots.ai.win': 'AI가 더 많은 네모를 차지했습니다.',
            'chess.white': '흰색 (White)', 'chess.black': '검정 (Black)',
            'chess.ai.black': 'AI (Black)',
            'chess.white.turn': '흰색의 차례입니다', 'chess.black.turn': '검정의 차례입니다',
            'chess.checkmate': '체크메이트!',
            'chess.check.w': '흰색 체크!', 'chess.check.b': '검정 체크!',
            'chess.you.win': '당신이 승리했습니다!', 'chess.ai.win': 'AI가 승리했습니다.',
            'chess.white.win': '흰색(백)이 승리했습니다.',
            'chess.black.win': '검정(흑)이 승리했습니다.',
            'chess.stalemate': '스테일메이트',
            'chess.stalemate.desc': '움직일 수 있는 수가 없습니다. 무승부!',
            'chess.threefold.desc': '같은 국면이 3번 반복되었습니다.',
            'chess.gameover.desc': '게임이 끝났습니다.',
            'ak.red': '빨강', 'ak.blue': '파랑', 'ak.ai.blue': 'AI (파랑)',
            'ak.red.turn': '빨강의 차례입니다', 'ak.blue.turn': '파랑의 차례입니다',
            'ak.you.win': '당신이 상대 구슬을 모두 밀어냈습니다!',
            'ak.ai.win': 'AI가 당신의 구슬을 모두 밀어냈습니다.',
            'ak.red.win': '빨강이 상대 구슬을 모두 밀어냈습니다!',
            'ak.blue.win': '파랑이 상대 구슬을 모두 밀어냈습니다!',
            'ak.variant.select': '게임 방식을 선택하세요',
            'ak.classic': '클래식', 'ak.classic.desc': '기본 알까기',
            'ak.extreme': '익스트림', 'ak.extreme.desc': '중앙 장애물 3개 추가',
            'ak.subtitle.classic': '구슬을 튕겨 상대를 밀어내세요',
            'ak.subtitle.extreme': '장애물을 피해 상대를 밀어내세요',
            'footer.home': '홈', 'footer.about': '게임 소개', 'footer.guides': '공략 모음', 'footer.contact': '문의', 'footer.privacy': '개인정보처리방침',
            'footer.copy': '© 2026 오목보드. All rights reserved.',
            'howto.title': '게임 방법',
            'howto.goal': '목표:', 'howto.flow': '진행:', 'howto.controls': '조작:', 'howto.tip': '팁:',
            'howto.free': '자유 배치:', 'howto.flip': '뒤집기:', 'howto.pass': '패스:', 'howto.pieceValue': '기물 가치:', 'howto.specialMove': '특수 이동:',
            'howto.aiMode': 'AI 모드:', 'howto.elimination': '탈락:', 'howto.extraTurn': '추가 턴:',
            'howto.omok.goal.before': '가로·세로·대각선 중 한 방향으로 같은 색 돌',
            'howto.omok.goal.count': '5개',
            'howto.omok.goal.after': '를 먼저 연속으로 놓으면 승리',
            'howto.omok.flow.before': '흑이 먼저 시작하고 번갈아 착수. 각 턴은',
            'howto.omok.flow.time': '30초',
            'howto.omok.flow.after': '제한',
            'howto.omok.controls': '보드의 빈 교차점을 클릭해 돌을 놓으세요',
            'howto.omok.tip': '3·4연속을 만들며 공격하고, 상대의 4연속은 반드시 막으세요',
            'howto.c4.goal.before': '가로·세로·대각선으로 같은 색 돌',
            'howto.c4.goal.count': '4개',
            'howto.c4.goal.after': '를 먼저 연속으로 놓으면 승리',
            'howto.c4.controls': '나무 바둑판 위의 원하는 교차점을 클릭해 돌을 놓으세요',
            'howto.c4.free': '중력 없이 어느 교차점이든 자유롭게 착수할 수 있습니다',
            'howto.c4.tip': '가로·세로·대각선 4개 연속을 동시에 노리면 상대가 막기 어렵습니다',
            'howto.rev.goal': '게임이 끝났을 때 더 많은 돌을 가진 플레이어가 승리합니다',
            'howto.rev.controls': '표시된 착수 가능 칸을 클릭해 돌을 놓으세요',
            'howto.rev.flip': '내 돌로 상대 돌을 직선으로 감싸면 그 사이의 돌이 모두 뒤집힙니다',
            'howto.rev.pass': '둘 수 있는 곳이 없으면 자동으로 차례를 넘깁니다',
            'howto.rev.tip': '모서리 칸은 뒤집히지 않으므로 가능하면 먼저 차지하세요',
            'howto.dots.goal': '선을 이어 더 많은 네모를 완성하면 승리합니다',
            'howto.dots.controls': '점과 점 사이의 빈 선을 클릭하거나 터치하세요',
            'howto.dots.extraTurn': '네모를 완성하면 점수를 얻고 한 번 더 둡니다',
            'howto.dots.aiMode': '빨강(당신)이 먼저 선을 긋고 파랑(AI)이 응수합니다',
            'howto.dots.tip': '세 번째 선을 함부로 만들면 상대에게 네모를 내줄 수 있습니다',
            'howto.chess.goal.before': '상대방의 킹을',
            'howto.chess.goal.key': '체크메이트',
            'howto.chess.goal.after': '로 몰면 승리합니다',
            'howto.chess.controls': '기물을 클릭하면 이동 가능한 칸이 표시되고, 이동할 칸을 클릭해 이동합니다',
            'howto.chess.pieceValue': '폰(1) · 나이트/비숍(3) · 룩(5) · 퀸(9) · 킹(무한)',
            'howto.chess.specialMove': '폰 승격은 자동으로 퀸으로 변환됩니다',
            'howto.chess.aiMode': '흰색(당신)이 먼저 두고, 검정(AI)이 응수합니다',
            'howto.ak.goal': '상대방의 구슬 5개를 모두 보드 밖으로 밀어내면 승리합니다',
            'howto.ak.controls.before': '자신의 구슬을 클릭한 뒤',
            'howto.ak.controls.drag': '드래그',
            'howto.ak.controls.after': '하면 반대 방향으로 발사됩니다',
            'howto.ak.elimination': '구슬의 중심이 보드 테두리를 벗어나면 즉시 탈락합니다',
            'howto.ak.aiMode': '빨강(당신)이 먼저 발사하고 파랑(AI)이 응수합니다',
            'howto.ak.tip': '드래그 거리가 길수록 파워가 강해지며, 같은 팀 구슬도 밀 수 있습니다',
            'index.subtitle': '설치 없이 브라우저에서 바로 즐기는 무료 온라인 보드게임',
            'index.omok.desc': '5개를 먼저 연속으로 놓으면 승리',
            'index.c4.desc': '4개를 먼저 연속으로 놓으면 승리',
            'index.reversi.desc': '상대 돌을 뒤집어 더 많이 차지하세요',
            'index.dots.desc': '선을 이어 네모를 차지하세요',
            'index.chess.desc': '킹을 체크메이트로 몰면 승리',
            'index.ak.desc': '구슬을 튕겨 상대를 보드 밖으로',
            'index.pvp': 'AI 대전 · 2인 대전', 'index.play': '플레이 →',
            'online.waiting': '상대를 기다리는 중입니다.',
            'online.paused': '상대의 연결이 끊겼습니다. 잠시 기다립니다.',
            'online.finished': '대국이 종료되었습니다.',
            'online.RATE_LIMITED': '요청이 많습니다. 1분 뒤에 다시 시도해 주세요.',
            'online.INVALID_TOKEN': '이전 자리를 찾을 수 없습니다. 초대 링크로 다시 들어와 주세요.',
            'online.ROOM_EXPIRED': '30분 동안 활동이 없어 방이 닫혔습니다.',
            'online.OPPONENT_LEFT': '상대가 돌아오지 않아 대전이 종료되었습니다.',
            'online.DISCONNECTED': '재접속 시간이 지났습니다. 새 방에서 다시 시작해 주세요.',
            'online.connected': '서버에 연결되었습니다.',
            'online.reconnecting': '연결이 끊겨 재접속 중입니다.',
            'online.opponentLeft': '상대의 연결이 끊겼습니다.',
            'online.opponentBack': '상대가 돌아왔습니다.',
            'online.starting': '게임을 시작합니다!',
            'online.rematchWait': '상대방이 재대결을 원합니다. "다시하기"를 눌러 수락하세요.',
            'online.rematchWaitingSelf': '상대방을 기다리는 중입니다...',
            'online.confirmLeaveMidGame': '게임을 종료하고 나가시겠습니까? 상대방은 대기 화면으로 돌아갑니다.',
            'online.err.roomFull': '이미 두 명이 대전 중인 방입니다.',
            'online.err.roomFull4': '이미 4명이 모인 방입니다.',
            'online.err.alreadyStarted': '이미 시작한 방입니다.',
            'online.err.notHost': '방장만 시작할 수 있습니다.',
            'online.err.needPlayers': '2명 이상 모여야 시작할 수 있습니다.',
            'yut.lobby.waitHost': '방장이 시작하기를 기다리는 중입니다.',
            'yut.lobby.start': '시작',
            'yut.lobby.host': '방장',
            'online.err.roomNotFound': '존재하지 않는 방 코드입니다.',
            'online.err.wrongGame': '다른 게임의 방 코드입니다.',
            'online.err.notYourTurn': '상대 차례입니다.',
            'online.err.cellTaken': '이미 돌이 놓인 자리입니다.',
            'online.err.seqMismatch': '판을 서버 기준으로 맞췄습니다.',
            'online.err.createFailed': '방 생성에 실패했습니다.',
            'online.err.replaced': '다른 창에서 같은 자리로 접속해 이 창의 연결이 종료되었습니다.',
            'online.err.codeLength': '6자리 코드를 입력하세요.',
            'online.copied': '복사했습니다 ✓',
            'online.copyManual': '아래 주소를 길게 눌러 복사하세요.',
            'online.share': '공유하기',
            'online.shareText': '같이 게임해요! 링크를 누르면 바로 방에 들어옵니다.',
        },
        en: {
            'nav.omok': 'Omok', 'nav.c4': 'Connect 4', 'nav.reversi': 'Reversi', 'nav.dots': 'Dots & Boxes', 'nav.chess': 'Chess', 'nav.ak': 'Alkkagi', 'nav.ttakji': 'Ttakji', 'nav.bowling': 'Bowling',
            'nav.yut': 'Yut Nori', 'nav.sudoku': 'Sudoku', 'nav.baseball': 'Number Baseball', 'nav.ttt': 'Tic-Tac-Toe',
            'nav.mine': 'Minesweeper', 'nav.2048': '2048', 'nav.ladder': 'Ladder Game',
            'lang.btn': '한국어',
            'btn.restart': 'Restart', 'btn.back': '← Back', 'btn.replay': 'Play Again', 'btn.leave': 'Leave',
            'mode.select': 'Select Game Mode',
            'mode.pvp': '2 Players', 'mode.pvp.desc': 'Play with a friend',
            'mode.ai': 'vs AI', 'mode.ai.desc': 'Play against AI',
            'mode.diff': 'Select Difficulty',
            'mode.easy': 'Easy', 'mode.easy.desc': 'Casual play',
            'mode.normal': 'Normal', 'mode.normal.desc': 'Moderate challenge',
            'mode.hard': 'Hard', 'mode.hard.desc': 'Show your skills', 'mode.hard.ak': 'Precise aiming',
            'game.win': 'Victory!', 'game.lose': 'Defeat...', 'game.draw': 'Draw',
            'game.confirmLeaveMidGame': 'End the game and leave?',
            'game.confirmLangSwitch': 'Switching languages restarts the current game. Switch anyway?',
            'game.draw.msg': "It's a draw!", 'game.draw.full': 'The board is full.',
            'game.ai.thinking': 'AI is thinking...', 'game.close': 'What a close match!',
            'omok.black': 'Black', 'omok.white': 'White',
            'omok.black.turn': "It's Black's turn", 'omok.white.turn': "It's White's turn",
            'omok.you.win': 'You win!', 'omok.ai.win': 'AI wins.',
            'omok.black.win': 'Black wins!', 'omok.white.win': 'White wins!',
            'c4.red': 'Red', 'c4.yellow': 'Yellow',
            'c4.red.turn': "It's Red's turn", 'c4.yellow.turn': "It's Yellow's turn",
            'c4.you': 'You', 'c4.ai': 'AI', 'c4.red.n': 'Red', 'c4.yellow.n': 'Yellow',
            'reversi.subtitle': 'Reversi - flip discs and control the board',
            'rev.black': 'Black', 'rev.white': 'White', 'rev.ai.white': 'AI (White)',
            'rev.black.turn': "It's Black's turn", 'rev.white.turn': "It's White's turn",
            'rev.black.pass': 'Black has no legal moves and passes',
            'rev.white.pass': 'White has no legal moves and passes',
            'rev.black.win': 'Black wins!',
            'rev.white.win': 'White wins!',
            'rev.ai.win': 'AI wins.',
            'dots.subtitle': 'Dots & Boxes - draw lines and claim boxes',
            'dots.red': 'Red', 'dots.blue': 'Blue', 'dots.ai.blue': 'AI (Blue)',
            'dots.red.turn': "It's Red's turn", 'dots.blue.turn': "It's Blue's turn",
            'dots.red.win': 'Red claimed more boxes!',
            'dots.blue.win': 'Blue claimed more boxes!',
            'dots.you.win': 'You claimed more boxes!',
            'dots.ai.win': 'AI claimed more boxes.',
            'chess.white': 'White', 'chess.black': 'Black',
            'chess.ai.black': 'AI (Black)',
            'chess.white.turn': "It's White's turn", 'chess.black.turn': "It's Black's turn",
            'chess.checkmate': 'Checkmate!',
            'chess.check.w': 'White in check!', 'chess.check.b': 'Black in check!',
            'chess.you.win': 'You win!', 'chess.ai.win': 'AI wins.',
            'chess.white.win': 'White wins.',
            'chess.black.win': 'Black wins.',
            'chess.stalemate': 'Stalemate',
            'chess.stalemate.desc': 'No legal moves. Draw!',
            'chess.threefold.desc': 'Position repeated 3 times.',
            'chess.gameover.desc': 'Game over.',
            'ak.red': 'Red', 'ak.blue': 'Blue', 'ak.ai.blue': 'AI (Blue)',
            'ak.red.turn': "It's Red's turn", 'ak.blue.turn': "It's Blue's turn",
            'ak.you.win': 'You knocked out all opponent marbles!',
            'ak.ai.win': 'AI knocked out all your marbles.',
            'ak.red.win': 'Red knocked out all opponent marbles!',
            'ak.blue.win': 'Blue knocked out all opponent marbles!',
            'ak.variant.select': 'Choose a game style',
            'ak.classic': 'Classic', 'ak.classic.desc': 'Standard Alkkagi',
            'ak.extreme': 'Extreme', 'ak.extreme.desc': '3 obstacles in the center',
            'ak.subtitle.classic': 'Flick marbles to knock out your opponent',
            'ak.subtitle.extreme': 'Dodge the obstacles and knock them out',
            'footer.home': 'Home', 'footer.about': 'About', 'footer.guides': 'Guides', 'footer.contact': 'Contact', 'footer.privacy': 'Privacy Policy',
            'footer.copy': '© 2026 Omokboard. All rights reserved.',
            'howto.title': 'How to Play',
            'howto.goal': 'Goal:', 'howto.flow': 'Flow:', 'howto.controls': 'Controls:', 'howto.tip': 'Tip:',
            'howto.free': 'Free Placement:', 'howto.flip': 'Flipping:', 'howto.pass': 'Pass:', 'howto.pieceValue': 'Piece Values:', 'howto.specialMove': 'Special Move:',
            'howto.aiMode': 'AI Mode:', 'howto.elimination': 'Elimination:', 'howto.extraTurn': 'Extra Turn:',
            'howto.omok.goal.before': 'Place',
            'howto.omok.goal.count': '5 stones',
            'howto.omok.goal.after': ' of the same color in a row horizontally, vertically, or diagonally to win',
            'howto.omok.flow.before': 'Black moves first, then players alternate turns. Each turn has a',
            'howto.omok.flow.time': '30-second',
            'howto.omok.flow.after': 'limit',
            'howto.omok.controls': 'Click an empty intersection on the board to place a stone',
            'howto.omok.tip': "Build 3- and 4-stone lines to attack, and always block your opponent's 4-stone line",
            'howto.c4.goal.before': 'Place',
            'howto.c4.goal.count': '4 stones',
            'howto.c4.goal.after': ' of the same color in a row horizontally, vertically, or diagonally to win',
            'howto.c4.controls': 'Click any intersection on the wooden board to place a stone',
            'howto.c4.free': 'There is no gravity, so you can place a stone on any empty intersection',
            'howto.c4.tip': 'Threatening multiple 4-in-a-row lines at once makes it harder for your opponent to block',
            'howto.rev.goal': 'The player with more discs when the game ends wins',
            'howto.rev.controls': 'Click a highlighted legal square to place a disc',
            'howto.rev.flip': 'Trap opponent discs in a straight line between your discs to flip them',
            'howto.rev.pass': 'If a player has no legal moves, their turn passes automatically',
            'howto.rev.tip': 'Corners cannot be flipped, so take them whenever you can',
            'howto.dots.goal': 'Draw lines and complete more boxes to win',
            'howto.dots.controls': 'Click or tap an empty edge between two dots',
            'howto.dots.extraTurn': 'Complete a box to score and take another turn',
            'howto.dots.aiMode': 'Red (you) draws first, and Blue (AI) responds',
            'howto.dots.tip': 'Careless third sides can give boxes to your opponent',
            'howto.chess.goal.before': 'Put the opponent’s king in',
            'howto.chess.goal.key': 'checkmate',
            'howto.chess.goal.after': ' to win',
            'howto.chess.controls': 'Click a piece to show legal moves, then click a destination square to move it',
            'howto.chess.pieceValue': 'Pawn(1) · Knight/Bishop(3) · Rook(5) · Queen(9) · King(infinite)',
            'howto.chess.specialMove': 'Pawn promotion automatically becomes a queen',
            'howto.chess.aiMode': 'White (you) moves first, and Black (AI) responds',
            'howto.ak.goal': 'Knock all 5 opponent marbles off the board to win',
            'howto.ak.controls.before': 'Click one of your marbles and',
            'howto.ak.controls.drag': 'drag',
            'howto.ak.controls.after': ' to launch it in the opposite direction',
            'howto.ak.elimination': 'A marble is eliminated as soon as its center leaves the board edge',
            'howto.ak.aiMode': 'Red (you) shoots first, and Blue (AI) responds',
            'howto.ak.tip': 'Longer drags create more power, and you can also push your own marbles',
            'index.subtitle': 'Free online board games - play instantly in your browser',
            'index.omok.desc': 'Place 5 in a row to win',
            'index.c4.desc': 'Place 4 in a row to win',
            'index.reversi.desc': 'Flip opponent discs and control the board',
            'index.dots.desc': 'Draw lines and claim boxes',
            'index.chess.desc': 'Checkmate the King to win',
            'index.ak.desc': 'Flick marbles off the board',
            'index.pvp': 'vs AI · 2 Players', 'index.play': 'Play →',
            'online.waiting': 'Waiting for an opponent…',
            'online.paused': 'Your opponent disconnected. Waiting a moment…',
            'online.finished': 'The match has ended.',
            'online.RATE_LIMITED': 'Too many requests. Please try again in a minute.',
            'online.INVALID_TOKEN': 'Your previous seat is unavailable. Please reopen the invitation.',
            'online.ROOM_EXPIRED': 'The room closed after 30 minutes of inactivity.',
            'online.OPPONENT_LEFT': 'The match ended because your opponent did not return.',
            'online.DISCONNECTED': 'Reconnection timed out. Please start a new room.',
            'online.connected': 'Connected to the server.',
            'online.reconnecting': 'Connection lost. Reconnecting…',
            'online.opponentLeft': 'Your opponent disconnected.',
            'online.opponentBack': 'Your opponent is back.',
            'online.starting': 'Starting the game!',
            'online.rematchWait': 'Your opponent wants a rematch. Click "Rematch" to accept.',
            'online.rematchWaitingSelf': 'Waiting for your opponent…',
            'online.confirmLeaveMidGame': 'End the game and leave? Your opponent will return to the waiting room.',
            'online.err.roomFull': 'This room already has two players.',
            'online.err.roomFull4': 'This room already has four players.',
            'online.err.alreadyStarted': 'This game has already started.',
            'online.err.notHost': 'Only the host can start.',
            'online.err.needPlayers': 'At least two players are needed to start.',
            'yut.lobby.waitHost': 'Waiting for the host to start…',
            'yut.lobby.start': 'Start',
            'yut.lobby.host': 'Host',
            'online.err.roomNotFound': "This room code doesn't exist.",
            'online.err.wrongGame': 'This code belongs to a different game.',
            'online.err.notYourTurn': "It's your opponent's turn.",
            'online.err.cellTaken': 'That spot is already taken.',
            'online.err.seqMismatch': 'Synced the board with the server.',
            'online.err.createFailed': 'Failed to create the room.',
            'online.err.replaced': 'This tab was disconnected because the same seat connected from another tab.',
            'online.err.codeLength': 'Enter a 6-character code.',
            'online.copied': 'Copied ✓',
            'online.copyManual': 'Press and hold the address below to copy it.',
            'online.share': 'Share',
            'online.shareText': "Let's play! Tap the link to join my room.",
        }
    };

    // 언어는 URL/페이지 기준 (/en/* = 영어). <html lang>은 페이지마다 올바르게 박혀 있음.
    var lang = document.documentElement.lang === 'en' ? 'en' : 'ko';

    function t(key) {
        return (T[lang] && T[lang][key]) || (T.ko && T.ko[key]) || key;
    }

    function getLang() { return lang; }

    function renderContactEmails() {
        document.querySelectorAll('[data-contact-email]').forEach(function (el) {
            var user = el.getAttribute('data-user');
            var domain = el.getAttribute('data-domain');
            if (!user || !domain) return;
            var address = user + '@' + domain;
            var link = document.createElement('a');
            link.href = 'mailto:' + address;
            link.textContent = address;
            el.textContent = '';
            el.appendChild(link);
        });
    }

    function applyLang() {
        document.querySelectorAll('[data-i18n]').forEach(function (el) {
            var key = el.getAttribute('data-i18n');
            var val = t(key);
            if (val) el.textContent = val;
        });
        document.querySelectorAll('.ko-only').forEach(function (el) {
            el.style.display = lang === 'ko' ? '' : 'none';
        });
        document.querySelectorAll('.en-only').forEach(function (el) {
            el.style.display = lang === 'en' ? '' : 'none';
        });
        var btn = document.getElementById('lang-toggle');
        if (btn) btn.textContent = t('lang.btn');
        document.documentElement.lang = lang === 'en' ? 'en' : 'ko';
        var games = ['omokGame', 'c4Game', 'reversiGame', 'dotsGame', 'chessGame', 'alkkagiGame', 'tttGame', 'sudokuGame', 'yutGame', 'mineGame', 'g2048Game', 'ladderGame'];
        games.forEach(function (g) {
            if (window[g] && typeof window[g].refreshLang === 'function') window[g].refreshLang();
        });
        renderContactEmails();
    }

    // 게임 중인가: 모드 선택 창이 모두 닫혀 있으면 판이 진행 중이다(2048은 모드 창이 없어 점수로 본다).
    // ponytail: 게임이 끝난 뒤에도 모드 창은 닫혀 있어서 그때도 확인을 묻는다. 게임별 종료 상태까지 보려면 여기서 따로 확인.
    function inGame() {
        var modes = document.querySelectorAll('.game-mode-overlay, #mode-overlay');
        if (modes.length) return Array.prototype.every.call(modes, function (el) { return el.classList.contains('hidden'); });
        return !!(window.g2048Game && window.g2048Game.score > 0);
    }

    // EN/한국어 버튼 → 같은 페이지의 다른 언어 URL로 이동 (/omok ↔ /en/omok).
    // 다른 주소의 페이지를 새로 여는 것이라 진행 중인 판은 처음부터 다시 시작된다 → 게임 중이면 먼저 묻는다.
    function toggleLang() {
        if (inGame() && !confirm(t('game.confirmLangSwitch'))) return;
        var p = location.pathname;
        var target;
        if (p === '/en' || p.indexOf('/en/') === 0) {
            target = p.replace(/^\/en(?=\/|$)/, '') || '/';
        } else {
            target = '/en' + (p === '/' ? '/' : p);
        }
        location.href = target;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyLang);
    } else {
        applyLang();
    }

    window.i18n = { t: t, getLang: getLang, toggleLang: toggleLang, applyLang: applyLang };
    window.toggleLang = toggleLang;
})();
