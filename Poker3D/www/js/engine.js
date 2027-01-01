/* engine.js — 순수 포커 로직 (DOM / THREE 의존 없음).
 * 브라우저 전역: Engine.  Node: module.exports (tests/ 에서 사용).
 *
 * 카드: 0..51 정수. rank = c % 13 (0 = '2' … 12 = 'A'), suit = floor(c / 13) (0♠ 1♥ 2♦ 3♣).
 *
 * ── 족보 ──
 *   Engine.evalHand(cards5~7) → 점수(클수록 강함). Engine.category(점수) = 0~8, Engine.handName(점수) = 한글 족보명
 *   Engine.bestFive(cards) → 그 점수를 만드는 다섯 장.  Engine.equity(hole, board, opp, n, rng) → 무작위 상대 opp 명 상대 승률
 *   Engine.prePct(c1, c2) → 시작 패가 전체 1326 조합 중 상위 몇 %(0~1)인가 (작을수록 좋은 패)
 *
 * ── Engine.Hand : 한 판의 상태 기계 ──
 * 화면 쪽(game.js)은 이 객체의 메서드만 호출하고 그 사이사이에 애니메이션을 기다린다. Hand 는 넘겨받은 player 객체의
 * 다음 필드를 직접 고친다: chips, bet(이번 라운드), total(이번 판 누적), folded, allIn, acted, inHand, cards[], seat, score
 *
 *   new Hand(players, { dealer, sb, bb, rng, chip, prev })
 *   postBlinds() dealHole() beginRound() legal(seat) act(seat, a) endRound() dealStreet() showdown() settle(res)
 *   live() canAct() pot() pots()   board street currentBet minRaise raises toAct dealer sbSeat bbSeat
 *   (추가) history[]   공개된 행동 기록 {street, seat, type:'sb'|'bb'|'fold'|'check'|'call'|'raise', amount, to, allIn, frac}
 *          aggressor   가장 최근 베팅 라운드의 마지막 베팅/레이즈 좌석(-1 = 없음). 쇼다운 공개 순서에 쓴다
 *          sbDead, deadButton   데드 버튼 규칙으로 스몰 블라인드가 비었는지 / 버튼이 빈 자리에 있는지
 *          startChips[] 판 시작 때의 칩,  chip  팟을 나눌 때의 최소 칩 단위
 *
 * 적용한 규칙 (노리밋 텍사스 홀덤):
 *   · 버튼/블라인드 — 데드 버튼. 빅 블라인드는 매 판 한 자리씩 전진하고(같은 사람이 두 번 내거나 건너뛰지 않는다),
 *     스몰 블라인드는 직전 빅 블라인드 자리, 버튼은 직전 스몰 블라인드 자리다. 그 자리 사람이 탈락했으면 스몰 블라인드는
 *     비고(sbDead — postBlinds 가 빅 블라인드만 돌려준다) 버튼은 빈 자리에 놓인다(deadButton). 그래서 dealer·sbSeat 가
 *     가리키는 좌석의 inHand 가 false 일 수 있다. 직전 판 정보가 없으면(첫 판, 누군가 다시 앉음) 버튼이 다음 사람에게 넘어간다.
 *     둘이 남으면 버튼이 스몰 블라인드를 내고 프리플랍에 먼저, 그 뒤로는 나중에 행동한다.
 *   · 칩이 모자란 블라인드는 올인. 콜할 금액은 그래도 빅 블라인드 전액이다(상대가 모두 올인이면 실제 맞출 금액까지만).
 *   · 최소 레이즈 = 이번 라운드의 가장 큰 (온전한) 베팅·레이즈 폭. 그보다 작은 올인은 이미 행동한 사람에게
 *     레이즈 권한을 다시 열어 주지 않는다(legal().canRaise = false — 콜/폴드만). 작은 올인이 쌓여 온전한 레이즈 폭이 되면 열린다.
 *   · 사이드 팟은 기여액 단계별로 나누고, 받아 주는 사람이 없는 초과분은 돌려준다(refunds).
 *   · 나누어 떨어지지 않는 칩은 버튼 왼쪽 첫 승자부터 한 개씩.
 *   · 카드는 버튼 왼쪽부터 한 장씩 두 바퀴(둘이면 빅 블라인드가 먼저 받는다), 플랍·턴·리버 전에 한 장씩 번.
 *
 *   legal(seat) → { toCall, canCheck, canRaise, minTo, maxTo }.  act() 는 어긋난 요청(없는 행동, 범위 밖 금액, 소수, NaN)을
 *     가장 가까운 합법 행동으로 고쳐 적용하므로 칩 총합이 깨지거나 판이 멈추지 않는다. toAct 가 -1 이면 그 라운드에 더 물을 사람이 없다.
 *   검증: tests/engine.test.js 가 엔진과 따로 쓴 참조 모델로 무작위 판·작은 스택 전수 조사·game.js 방식 2,000 세션을 견준다.
 *
 * ── 컴퓨터 상대 (4라운드: 균형 전략의 모양을 뼈대로, 오르는 블라인드·토너먼트 대응) ──
 *   Engine.decide(hand, seat, style, rng) → { type, to?, eq, thinkMs, line, tell }           ← 서명과 반환 모양은 그대로
 *        style = PERSONAS 의 원소, 또는 옛 형식 { aggr(약 0.8~1.3), tight(약 -0.03~+0.03) }, 생략하면 뼈대 그대로(Engine.NEUTRAL).
 *        자기 패와 공개 정보(보드·베팅·스택·행동 기록·지난 판들의 공개 행동 통계)만 본다. 상대 패와 덱은 읽지 않는다.
 *        같은 rng 면 같은 결정이다(섞어 치는 빈도도 rng 로 정한다). thinkMs: 사람 같은 고민 시간(약 400~4500ms).
 *        eq: 상대들의 추정 레인지에 대한 승산(프리플랍은 어림). line: 왜 그렇게 했는지의 표지 — open / 3bet / 3bet-bluff / squeeze / 4bet /
 *        push / reshove / call-allin / cbet / value / thin-value / semi-bluff / barrel / bluff / probe / stab / check-to-raiser / trap /
 *        raise-value / semi-raise / bluff-raise / bluff-catch / call / call-draw / fold … (디버그·연출용).
 *        tell: 'snap' | 'normal' | 'tank' | 'act'(강한 패로 일부러 뜸 들임) — 몸짓 연출용 힌트.
 *        블라인드: 판마다 hand.sb / hand.bb 가 무엇이든(10/20, 15/30, 125/250, 1,000/2,000 …) 모든 문턱과 금액은 빅 블라인드의 배수로 따진다.
 *        금액의 단위는 그 단계에 맞춘다(Engine._unit: ½BB 를 넘지 않는 가장 큰 1·2.5·5×10ⁿ — BB 20 → 10, 30 → 10, 250 → 100, 2,000 → 1,000).
 *        올인과, 남의 어정쩡한 올인 때문에 생긴 최소 레이즈만 단위에서 벗어날 수 있다. 스택은 5칩 단위의 어떤 수여도 된다.
 *   Engine.PERSONAS[0..7]  앞의 넷이 기본 성격(정석파 tag / 콜링 스테이션 station / 승부사 lag / 바위 nit). game.js 가 상대 좌석 i 에 PERSONAS[i-1] 을 준다.
 *        넷 다 같은 뼈대를 쓰고 정해진 배율만큼만 벗어난다(필드 설명은 아래 "성격" 절). 누구도 퍼 주는 사람이 아니다.
 *        Engine.NEUTRAL = 벗어남이 없는 뼈대 그대로의 성격.
 *   Engine.notes(player) → 공개 행동에서 뽑은 추정치 { hands, seen, vpip, pfr, fold(베팅에 폴드), af,
 *                           threeBet(리레이즈 빈도), foldTo3(3벳에 폴드), bet(플랍 이후 먼저 베팅하는 빈도),
 *                           betSt[1..3](플랍·턴·리버 각각에서 먼저 베팅하는 빈도) }
 *        AI 는 판이 시작될 때의 값(hand.notes0)을 그 판 내내 쓴다 — 지금 받고 있는 베팅을 그 사람의 버릇으로 세지 않는다.
 *        hands = 카드를 받은 판 수, seen = 프리플랍에 차례가 온 판 수. 표본이 적을 때는 뼈대 AI 의 평균값 쪽으로 당겨진 값이다.
 *
 *   이 AI 는 솔버가 아니다. 무엇이 계산한 균형이고, 무엇이 지식으로 옮겨 적은 차트이고, 무엇이 조율한 어림인지 나눠 적는다.
 *
 *   (가) 계산한 균형 — 짧은 스택의 푸시/폴드뿐이다.  js/gto.js (tests/gen_gto.js 가 Node 에서 만든 표. engine.js 보다 먼저 싣는다)
 *        · GTO.EQ  시작 패 169종끼리의 프리플랍 올인 승률(쌍마다 3만 번 몬테카를로, 오차 0.3%p 안팎). 같은 카드를 나눠 쓰는 효과는
 *                  레인지끼리 견줄 때 무시한다(근사).
 *        · GTO.PF  5인 푸시/폴드 게임(전원 같은 스택 2~20BB, 블라인드만, 앤티 없음, 올인 아니면 폴드)의 근사 내시 균형. 우연 표본 CFR 로 풀었고,
 *                  어느 자리든 혼자 전략을 바꿔 더 벌 수 있는 양이 판당 0.002BB 이하임을 최선 응수 계산으로 확인했다.
 *        쓰는 곳: 유효 스택(내 스택과, 남은 상대 가운데 가장 큰 스택 중 작은 쪽)이 15.5BB 이하일 때의 첫 진입(올인 아니면 폴드),
 *                 그리고 "올인만 나온" 판에서 20.5BB 이하의 올인을 받을지. 블라인드 단계나 캐시/토너먼트를 가리지 않는다.
 *        이 표가 균형이 아니게 되는 경우(그래도 표를 쓴다 — 근사): 스택이 서로 다를 때(유효 스택으로 읽는다), 사람이 다섯보다 적을 때
 *                 (뒤 자리로 읽는다), 스택 사이의 보간, 성격·상대 통계에 따라 폭을 조금 넓히고 좁힐 때. 표 자체는 칩 기대값만 본다
 *                 (토너먼트의 상금은 아래 "토너먼트의 상금 (ICM)" 이 따로 얹는다).
 *        gto.js 가 없으면 console.warn 한 번 하고 거친 근사식으로 돌아간다(게임은 돌지만 짧은 스택 플레이가 부정확해진다).
 *
 *   (가-2) 받아 적은 표 — js/pre.js (engine.js 보다 먼저 싣는다. 없으면 아래 (나)의 차트만으로 친다)
 *        8인 테이블의 스택 깊이별 프리플랍 표(빅 블라인드 앤티 1BB 가 있는 판 a / 없는 판 n, 둘만 남은 판 ha / hn, 4~100BB)와
 *        앤티 있는 판의 올인·폴드 표(2~25BB)를 학습 자료에서 숫자로 옮긴 것이다. 이 프로그램이 푼 것이 아니고, 자료에는 "절반 넘게 하는 패"만
 *        적혀 있어 섞는 비율은 버려졌다. 올인과 작은 레이즈를 가르는 선은 자료의 비율에 맞춘 어림이다.
 *        쓰는 곳(tabStrategy): 첫 진입(스몰 블라인드의 림프 포함), 림프한 스몰 블라인드를 만난 빅 블라인드, 한 명이 연 판(콜 한 명까지),
 *                 림프한 뒤 레이즈를 맞은 스몰 블라인드, 내가 연 판에 맞은 3벳. 그 밖(림프가 낀 판, 4벳 이후 등)은 (나)의 차트.
 *        앤티가 있는가는 hand.ante 로 안다(캐시는 0 → 앤티 없는 표). 자리는 뒤에서부터 맞추고 9인의 앞자리는 맨 앞자리 표를 좁혀 쓴다.
 *        성격·상대 통계는 표의 폭에 배율로 얹는다. 대국(같은 카드로 옛 차트와 견주기)에서 밀린 곳은 표를 쓰지 않는다:
 *                 앤티 없는 판의 9.5BB 이하 첫 진입(위의 GTO.PF), 앤티 없는 20~25BB 에서 남이 연 판, 빅 블라인드의 콜 폭은 표의 0.65배.
 *
 *   (나) 솔버 결과의 "모양"을 지식으로 옮겨 적은 차트 — 이 프로그램이 풀어서 얻은 것이 아니다(검증한 균형도 아니다)
 *        · 100BB 5인 자리별 오픈 폭(HJ 19.5% · CO 27% · BTN 45% · SB 42%)과 시작 패 서열, 경계의 패는 빈도로 섞는다.
 *        · 오픈을 마주했을 때(자리 조합 10가지: 값 3벳 / 블러프 3벳 / 콜), 3벳·4벳을 마주했을 때, 림퍼 고립, 스퀴즈, 콜드 4벳.
 *          레이즈 크기·스택 깊이·콜러 수에 따라 폭을 줄이고 늘리는 규칙은 손으로 정한 것이다. 15.5~30BB 구간(작게 열고, 다시 올인)도 마찬가지.
 *          빅 블라인드 방어와 표를 쓸 수 없는 올인 받기는 차트가 아니라 (가)의 승률표로
 *          "상대의 추정 레인지에 대한 승률 × 실현율(손으로 정한 값) ≥ 팟 오즈"를 계산한다.
 *        · 크기: 오픈 2.5BB(스몰 블라인드 3BB, 32BB 이하 2BB, 림퍼마다 +1BB), 3벳 자리 있으면 3배·없으면 4배(+콜러마다 1배),
 *          4벳 2.2~2.5배, 스택의 ⅓ 을 넘기면 올인. 플랍 이후는 ⅓·½·⅔·¾·팟·1.25·1.5배 메뉴에서 보드 성격·거리·SPR 로 고르고
 *          남은 스택을 고르게 나누는 크기(기하 크기)를 쓴다.
 *
 *   (다) 조율한 어림(휴리스틱) — 플랍 이후 전부. 균형을 계산하지 않는다
 *        · 레인지 추적: 공개된 행동 하나하나마다 모든 사람의 레인지(프리플랍 169종 → 플랍부터 1326 조합의 가중치)를
 *          "그 행동을 그 패로 했을 법한 정도"로 곱해 간다. 프리플랍은 (나)의 차트 자체가 그 가능도이고, 플랍 이후는 자기 레인지 안의
 *          순위와 드로 여부로 만든 손으로 짠 모형이다. 상대의 공개 통계(Engine.notes)로 넓고 좁음을 보정한다.
 *        · 판단: 내 패의 승산을 그 레인지들에 대해 몬테카를로(240회, 리버는 정확히)로 재고, 내 쪽 공개 레인지와 견주어 값 베팅 문턱(크기별),
 *          블러프 몫(값 조합 수 × 크기별 비율 s/(1+s), 드로 → 백도어·블로커 → 허공 순으로 채움), 연속 베팅 빈도(레인지 우위),
 *          체크레이즈, 프로브, 얇은 값 베팅, 리버 양극화, SPR 에 따른 올인 결심, 여럿이 남았을 때의 조임을 정한다.
 *        · 베팅을 받았을 때(4라운드에서 고침): ① 추정 레인지 상대 승산이 팟 오즈(+거리별 실현율 할증)를 넘으면 콜,
 *          ② 아니어도 내 공개 레인지의 위쪽 "최소 방어 빈도(MDF = 팟/(팟+베팅)) × 비율"만큼은 지킨다. 비율은 플랍 0.55 · 턴 0.5 · 리버 0.7,
 *          베팅이 작을수록 0.85 까지 올라가고(팟의 ¼ 이하), 자리가 없으면 0.9배, 레이즈를 받았으면 0.6배, 여럿이 남았으면 더 줄인다.
 *          플랍·턴에서는 승산이 최소한 팟 오즈는 되어야 한다. 이 비율들은 조율값이 아니라 설계 결정이다: 3라운드의 값(0.4 · 0.3 · 0.2)은
 *          값 베팅 위주인 상대 풀에서는 더 벌지만, 리버의 ⅓팟 베팅에 64%, 팟 베팅에 78% 를 접어서(MDF 는 25% · 50%) 반 팟으로 아무 패나
 *          찔러 대는 상대에게 100판당 5~10BB 안팎을 내줬다(tests/arena.js 의 x:nsel-… 상대로 잰 값). 지금 값은 그 구멍을 막는 대신, 좀처럼 블러프하지 않는 상대에게는 조금 더 내준다.
 *        · 그 밖의 문턱·배율(아래 TUNE)은 tests/train.js 가 옛 AI·착취형 상대·블러프 상대·짧은 스택 테이블의 풀을 상대로 한 대국으로
 *          고른 값이다 — 균형을 계산한 것이 아니라 그 풀에서 잘 버는 쪽으로 고른 어림이고, 풀이 바뀌면 달라진다.
 *
 *   (라) 상대 성향을 이용하는 층 — Engine.notes 만 보고, 정해진 폭 안에서만 움직인다(성격의 adapt 로 세기를 정한다)
 *        3벳에 잘 접는 사람에게 블러프 3벳을 최대 1.8배(안 접으면 0.5배까지), 뒤가 타이트하면 오픈을 최대 1.15배,
 *        잘 접는 상대에게 블러프를 최대 1.35배(안 접으면 0.7배까지), 값 베팅 문턱 ±12%,
 *        베팅한 사람이 평소에도, 바로 그 거리에서도 자주 베팅하는 사람이면 ②의 방어 몫을 최대 1.4배(그래도 MDF 의 92% 를 넘지 않는다),
 *        좀처럼 안 하는 사람이면 0.75배까지. 자주 베팅하는 사람의 레인지에 넣는 허공 몫은 최대 1.5배. 거리별로 보는 까닭: 플랍에서만
 *        늘 찔러 대는 사람의 턴·리버 베팅까지 가볍게 보면 오히려 털린다(4라운드에 그렇게 고치기 전에는 그런 상대가 100판당 15BB 넘게 벌었다).
 *        처음 보는 상대에게는 이 층이 거의 움직이지 않는다(통계가 평균 쪽으로 당겨져 있다) — 뼈대만으로 버텨야 한다.
 *
 *   실력의 근거와 알려진 약점: 이 머리말 끝의 "측정" 절과 node tests/selfplay.js --report 의 출력.
 *   Engine.chart(o) → { r, c, kind, … } | null     차트 앱(charts.js)용. 뼈대 전략이 시작 패 169종을 얼마나 자주 올리고(r) 따라가는지(c). 자세한 것은 chartOf 위의 주석
 *   Engine._range(hand, seat[, nb]) → { combos, classes, pre }   추적 중인 레인지의 사본(레인지 앱용): 플랍부터 1326 조합(combos), 그 전에는 169종(classes), pre = 프리플랍이 끝났을 때의 169종.
 *        nb = 지금까지 눈에 보인 바닥 카드 수(딜러가 펼치기 전인 카드는 빼지 않는다). 공개된 행동만 쓴다 — 홀 카드와 덱은 읽지 않는다
 *   시험·학습용 훅(게임에서는 쓰지 않는다): Engine._tune(obj) 조율값 바꿔 끼우기,
 *        Engine._dbg(hand) 마지막 판단의 중간값(_tune({debug:true}) 일 때), Engine._gto { EQM, pfFill, JAM_ORDER, clsOf, hasTables },
 *        Engine._unit(bb, chip) 그 블라인드 단계의 금액 단위.
 *
 *   측정 (node tests/selfplay.js --report --hands 40000 --seeds 4, 7.44백만 판; ± 는 표준오차; 값은 이 시뮬레이션의 상대 풀에서만 뜻이 있다)
 *        · 옛(2라운드) 성격 넷 사이의 한 자리: 뼈대 +15.2 ±2.5 bb/100(같은 자리의 옛 중립 -1.7 ±2.3), 다섯 구성 평균 +10.1 ±1.1.
 *          스택이 섞인 판 +8.3 ±2.3(옛 중립 +5.5 ±2.2). 새 성격 넷 사이에 앉은 옛 AI: 평균 -14.6 ±1.2.
 *        · 착취형 상대가 새 성격 넷 사이에 앉았을 때 그 상대의 성적: 미치광이 -1312 ±18 · 콜링 스테이션 -358 ±8 · 바위 -14.8 ±1.8 ·
 *          무조건 연속 베팅 -20.7 ±3.2 · 체크만 오면 ¾팟 -55.5 ±4.3 · 최소 레이즈 남발 -515 ±9 · 팟 오즈대로만 -17.7 ±2.3.
 *        · 어떤 패로든 60/70/80% 베팅하는 상대(통계가 40판마다 지워지는 "처음 보는 사람"): -144 ±7 / -148 ±7 / -165 ±7,
 *          70% 베팅 + 20% 레이즈 -70.8 ±4.5. 잘 치는 뼈대에 블러프만 얹은 상대: 플랍 100% ½팟 -1.0 ±2.5(오래 보면 +9.6 ±3.7),
 *          플랍 100% ⅓팟 +0.8 ±2.4(오래 보면 +8.3 ±3.3), 세 거리 팟 100% -30.0 ±4.1, 리버 팟 100% -12.0 ±3.1. 견줌: 같은 자리의 뼈대 +1.4 ±2.6.
 *        · 블라인드 15/30 · 125/250 · 1,000/2,000 의 100BB 판: +9.8 ±3.6 · +14.5 ±3.5 · +14.8 ±3.6. 4~25BB 판: +1.6 ~ +6.3 (±1.5).
 *          블라인드가 오르는 5인 승자 독식 토너먼트의 우승률 23.9% ±0.9 (같은 자리의 옛 중립 20.7% ±0.8, 기대 20%).
 *        · 뼈대 다섯의 통계: VPIP 27.0 · PFR 19.2 · 3벳 6.8 · 3벳에 폴드 55 · 연속 베팅 65 · 그에 폴드 53 · AF 2.5 · WTSD 22.2 · W$SD 52.5.
 *          베팅에 폴드 플랍 54% · 턴 60% · 리버 56% (3라운드: 56 · 60 · 74).
 *        · decide(): 한 프로세스만 돌 때 평균 0.05ms · 최대 7ms(27만 회), 네 프로세스가 함께 돌 때 평균 0.07ms · 최대 68ms(2,800만 회 가운데).
 *   알려진 약점(숨기지 않는다)
 *        · 플랍·턴의 중간 크기 베팅에는 여전히 MDF 보다 많이 접는다(1:1 판에서 플랍 ½팟에 53%, 턴 ¾팟에 63% — MDF 는 35% · 42%).
 *          더 지키게 하면 값 베팅 위주인 상대 풀에서 100판당 5~11BB 를 잃어서 여기서 멈췄다. 턴 폴드 60% 와 WTSD 22% 는 통상 범위 밖이다.
 *        · 잘 치면서 플랍마다 작게 찔러 대는 상대는 오래 앉아 있으면 100판당 8~10BB(±3.5)쯤 번다 — 상대 성향 층이 플랍 방어를 넓히는데
 *          그 상대는 턴부터 정직하게 치기 때문이다. 처음 보는 동안에는 벌지 못한다(±2.5 안에서 0).
 *        · 새 성격 가운데 콜링 스테이션은 새 AI 끼리의 판에서 -10.6 ±2.0 으로 진다(성격을 그렇게 정했다). 바위는 옛 AI 판에서 +4.2 ±2.0 로 가장 덜 번다.
 *        · 플랍 이후는 균형이 아니다. 레인지 추적은 손으로 짠 가능도이고, 사람이 그 모형을 벗어나는 식으로(예: 값 패로만 아주 작게,
 *          블러프로만 아주 크게) 치면 읽지 못한다. 측정한 상대는 모두 프로그램이다 — 사람을 상대로 잰 값은 없다.
 *        · 푸시/폴드 표는 5인 · 같은 스택 · 앤티 없음의 균형이다. 스택이 다르거나 사람이 줄면 근사이고, ICM 은 보지 않는다.
 *        · 상대 통계는 판 수가 적으면 평균 쪽으로 당겨져 있어서 수십 판 안에는 거의 적응하지 못한다.
 */
(function (root) {
'use strict';

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUITS = ['♠', '♥', '♦', '♣'];
const HAND_NAMES = ['하이카드', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'];
const P2 = 13 ** 2, P3 = 13 ** 3, P4 = 13 ** 4, CAT_DIV = 13 ** 5;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

/* 13비트 랭크 마스크 → 비트 수 / 스트레이트의 최고 랭크(-1 = 없음) / 위에서 다섯 랭크를 13진수로 묶은 값 */
const POP = new Uint8Array(8192), STR = new Int8Array(8192), TOP5 = new Int32Array(8192);
for (let m = 0; m < 8192; m++) {
  let n = 0, v = 0, k = 0;
  for (let r = 12; r >= 0; r--) if ((m >> r) & 1) { n++; if (k < 5) { v = v * 13 + r; k++; } }
  for (; k < 5; k++) v *= 13;
  POP[m] = n; TOP5[m] = v;
  let sh = -1;
  for (let h = 12; h >= 4; h--) if (((m >> (h - 4)) & 31) === 31) { sh = h; break; }
  STR[m] = sh < 0 && (m & 0x100F) === 0x100F ? 3 : sh;      // A-2-3-4-5 는 5 하이
}
const hiBit = m => 31 - Math.clz32(m);

/* 5~7장의 최고 족보 점수. 클수록 강하다. floor(score / 13^5) 가 족보 종류(0~8), 나머지 다섯 자리(13진수)가 키커.
 * AI 가 한 번 판단에 수천 번 부르므로 배열을 만들지 않고 비트 마스크만 쓴다. */
function evalHand(cs) {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, m1 = 0, m2 = 0, m3 = 0, m4 = 0;   // 무늬별 랭크 마스크, 1·2·3·4장 이상 나온 랭크
  for (let i = 0, n = cs.length; i < n; i++) {
    const c = cs[i], b = 1 << (c % 13);
    if (c < 13) s0 |= b; else if (c < 26) s1 |= b; else if (c < 39) s2 |= b; else s3 |= b;
    m4 |= m3 & b; m3 |= m2 & b; m2 |= m1 & b; m1 |= b;
  }
  const fm = POP[s0] >= 5 ? s0 : POP[s1] >= 5 ? s1 : POP[s2] >= 5 ? s2 : POP[s3] >= 5 ? s3 : 0;
  if (fm && STR[fm] >= 0) return 8 * CAT_DIV + STR[fm] * P4;
  if (m4) { const q = hiBit(m4), k = m1 & ~(1 << q); return 7 * CAT_DIV + q * P4 + (k ? hiBit(k) : 0) * P3; }
  if (m3) { const t = hiBit(m3), r = m2 & ~(1 << t); if (r) return 6 * CAT_DIV + t * P4 + hiBit(r) * P3; }
  if (fm) return 5 * CAT_DIV + TOP5[fm];
  if (STR[m1] >= 0) return 4 * CAT_DIV + STR[m1] * P4;
  if (m3) { const t = hiBit(m3); return 3 * CAT_DIV + t * P4 + ((TOP5[m1 & ~(1 << t)] / P3) | 0) * P2; }
  if (m2) {
    const p = hiBit(m2), r = m2 & ~(1 << p);
    if (r) { const q = hiBit(r), k = m1 & ~(1 << p) & ~(1 << q); return 2 * CAT_DIV + p * P4 + q * P3 + (k ? hiBit(k) : 0) * P2; }
    return CAT_DIV + p * P4 + ((TOP5[m1 & ~(1 << p)] / P2) | 0) * 13;
  }
  return TOP5[m1];
}
const category = score => Math.floor(score / CAT_DIV);
function handName(score) {
  const cat = category(score);
  if (cat === 8 && Math.floor(score / P4) % 13 === 12) return '로열 플러시';
  return HAND_NAMES[cat];
}
/* 숫자까지 붙인 이름: 'A 원페어', 'A·7 투페어', 'K 하이' */
function ranked(score) {
  const cat = category(score), a = RANKS[Math.floor(score / P4) % 13], b = RANKS[Math.floor(score / P3) % 13], n = handName(score);
  return cat === 0 ? a + ' 하이' : cat === 1 || cat === 3 ? a + ' ' + n : cat === 2 ? a + '·' + b + ' ' + n : n;
}
/* 점수를 만드는 다섯 장 (5~7장 입력) */
function bestFive(cards) {
  const n = cards.length;
  if (n <= 5) return cards.slice();
  const target = evalHand(cards);
  if (n === 6) { for (let a = 0; a < n; a++) { const five = cards.filter((_, i) => i !== a); if (evalHand(five) === target) return five; } }
  else for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const five = cards.filter((_, i) => i !== a && i !== b);
    if (evalHand(five) === target) return five;
  }
  return cards.slice(0, 5);
}
/* 무작위 패를 든 상대 opp 명에 대한 승률 (몬테카를로 n회, 비기면 0.5) */
function equity(hole, board, opp, n, rng) {
  rng = rng || Math.random;
  const used = new Set([...hole, ...board]), rest = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
  const need = 5 - board.length, draw = need + opp * 2, h = [0, 0, 0, 0, 0, 0, 0];
  let win = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < draw; j++) { const k = j + Math.floor(rng() * (rest.length - j)); const t = rest[j]; rest[j] = rest[k]; rest[k] = t; }
    for (let j = 0; j < 5; j++) h[2 + j] = j < board.length ? board[j] : rest[j - board.length];
    h[0] = hole[0]; h[1] = hole[1];
    const mine = evalHand(h);
    let res = 1;
    for (let o = 0; o < opp; o++) {
      h[0] = rest[need + 2 * o]; h[1] = rest[need + 2 * o + 1];
      const s = evalHand(h);
      if (s > mine) { res = 0; break; }
      if (s === mine) res = 0.5;
    }
    win += res;
  }
  return win / n;
}
function newDeck(rng) {
  rng = rng || Math.random;
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = d[i]; d[i] = d[j]; d[j] = t; }
  return d;
}

/* ───────────── 공개 행동 관찰 기록 ─────────────
 * 테이블에 앉은 누구나 볼 수 있는 것(누가 얼마나 자주 들어오고, 베팅에 얼마나 잘 접는지)만 센다.
 * player 객체는 판이 바뀌어도 그대로이므로 WeakMap 으로 붙여 둔다. */
const NOTES = new WeakMap();
function rawNotes(p) {
  let s = NOTES.get(p);
  if (!s) NOTES.set(p, s = { hands: 0, seen: 0, vpip: 0, pfr: 0, agg: 0, call: 0, faced: 0, fold: 0, o3: 0, n3: 0, f3o: 0, f3: 0, opp: 0, bets: 0, oppS: [0, 0, 0, 0], betsS: [0, 0, 0, 0] });
  return s;
}
/* 같은 자리의 사람이 바뀌었다(토너먼트에서 다른 이름으로): 기록을 s 로 갈아 끼우고(없으면 새로) 먼저 것을 돌려준다 */
const renote = (p, s) => { const old = NOTES.get(p); if (s) NOTES.set(p, s); else NOTES.delete(p); return old; };
/* hands = 카드를 받은 판 수, seen = 그중 프리플랍에 한 번이라도 차례가 온 판 수.
 * VPIP·PFR 의 분모는 seen 이다: 모두 접어서 빅 블라인드가 그냥 가져간 판(walk)은 들어올지 말지 정할 기회가 없었으므로 세지 않는다. */
function notes(p) {
  const s = rawNotes(p);
  return {
    hands: s.hands, seen: s.seen,
    vpip: (s.vpip + BASE.vpip * 14) / (s.seen + 14), pfr: (s.pfr + BASE.pfr * 14) / (s.seen + 14),   // 표본이 적을 땐 평균적인 사람으로 본다
    fold: (s.fold + BASE.fold * 10) / (s.faced + 10), af: (s.agg + BASE.af * 2) / (s.call + 2),
    threeBet: (s.n3 + BASE.tb * 12) / (s.o3 + 12), foldTo3: (s.f3 + BASE.f3 * 6) / (s.f3o + 6), bet: (s.bets + BASE.bet * 10) / (s.opp + 10),
    betSt: [0, 1, 2, 3].map(k => k ? (s.betsS[k] + BASE.betS[k] * 6) / (s.oppS[k] + 6) : 0),      // 거리별(플랍·턴·리버) 먼저 베팅하는 빈도
  };
}

/* ───────────── 한 판의 상태 기계 ───────────── */
const MEMO = new WeakMap();        // players 배열 → 직전 판의 버튼·블라인드 자리 (데드 버튼 진행용)
class Hand {
  /* players: 좌석 순서(시계 방향) 배열. chips > 0 인 사람만 참가.
   * opts: { dealer: 직전 판의 딜러 버튼 좌석, sb, bb, rng,
   *         chip: 팟을 나눌 때의 최소 칩 단위(기본: 모든 금액이 5의 배수면 5, 아니면 1),
   *         prev: 직전 판(Hand 또는 {dealer, sbSeat, bbSeat}) — 생략하면 같은 players 배열로 치른 직전 판을 기억해서 쓴다. null = 새로 시작,
   *         fixed: { dealer, sbSeat, bbSeat, sbDead } — 버튼과 블라인드 자리를 정해 준다 } */
  constructor(players, opts) {
    const o = opts || {};
    this.players = players; this.n = players.length;
    this.sb = o.sb || 10; this.bb = o.bb || 20; this.rng = o.rng || Math.random;
    this.anteAmt = Math.max(0, o.ante || 0); this.ante = 0;      // 빅 블라인드 앤티: 빅 블라인드가 블라인드와 따로 내는 죽은 돈(ante = 실제로 낸 금액). 베팅(bet · total)에는 세지 않고 메인 팟에 들어간다
    players.forEach((p, i) => {
      p.seat = i; p.bet = 0; p.total = 0; p.allIn = false; p.acted = false; p.cards = [];
      p.inHand = p.chips > 0; p.folded = !p.inHand; p.score = 0;
      if (p.inHand) rawNotes(p).hands++;
    });
    this.board = []; this.street = 0;            // 0 프리플랍, 1 플랍, 2 턴, 3 리버
    this.currentBet = 0; this.minRaise = this.bb; this.raises = 0; this.toAct = -1;
    this.history = []; this.aggressor = -1; this.settled = false; this.runout = false;
    this.startChips = players.map(p => p.chips);
    this.notes0 = players.map(notes);             // 판이 시작될 때의 공개 통계(AI 가 이 판 내내 쓰는 상대 성향 — 지금 받고 있는 베팅 자체를 그 사람의 버릇으로 세지 않게)
    this._moved = new Array(this.n).fill(false);  // 이번 라운드에 한 번이라도 행동했는가 (레이즈 권한 판단)
    this._vp = new Array(this.n).fill(0);         // 이번 판에 통계를 이미 셌는가(비트): 1 = 프리플랍 차례가 왔음, 2 = 자발적 참가, 4 = 프리플랍 레이즈
    this.chip = o.chip || (this.sb % 5 === 0 && this.bb % 5 === 0 && players.every(p => p.chips % 5 === 0) ? 5 : 1);

    const count = players.filter(p => p.inHand).length;
    const mem = o.prev !== undefined ? o.prev : MEMO.get(players);
    // 직전 판을 이어 가는 조건: 호출자가 말한 직전 버튼이 기억과 같고, 그 판에 없던 사람이 새로 앉지 않았다
    const cont = mem && count >= 2 && (o.prev || mem.dealer === o.dealer) &&
      (!mem.seats || players.every((p, i) => !p.inHand || mem.seats[i]));
    this.sbDead = false;
    if (o.fixed) {                                 // 친구 테이블의 참가자: 방장이 정한 자리를 그대로 쓴다
      this.dealer = o.fixed.dealer; this.sbSeat = o.fixed.sbSeat; this.bbSeat = o.fixed.bbSeat; this.sbDead = !!o.fixed.sbDead;
    } else if (cont) {
      this.bbSeat = this.nextIn(mem.bbSeat);
      if (count === 2) this.dealer = this.sbSeat = this.nextIn(this.bbSeat);
      else {
        this.sbSeat = mem.bbSeat; this.sbDead = !players[this.sbSeat].inHand;
        this.dealer = mem.sbSeat;
      }
    } else {
      this.dealer = this.nextIn(o.dealer == null ? this.n - 1 : o.dealer);
      this.sbSeat = count === 2 ? this.dealer : this.nextIn(this.dealer);
      this.bbSeat = this.nextIn(this.sbSeat);
    }
    this.deadButton = !players[this.dealer].inHand;
    MEMO.set(players, { dealer: this.dealer, sbSeat: this.sbSeat, bbSeat: this.bbSeat, seats: players.map(p => p.inHand) });
    this.deck = newDeck(this.rng);
  }
  /* 다음 판의 버튼 자리를 판을 만들지 않고 미리 안다(생성자와 같은 규칙): dealer = 직전 판의 버튼 */
  static forget(players) { MEMO.delete(players); }      // 다음 버튼을 직전 판과 상관없이 dealer 다음 사람으로
  static nextButton(players, dealer) {
    const n = players.length, on = players.map(p => p.chips > 0), count = on.filter(Boolean).length, mem = MEMO.get(players);
    const next = i => { for (let k = 1; k <= n; k++) if (on[(i + k) % n]) return (i + k) % n; return i; };
    if (!(mem && count >= 2 && mem.dealer === dealer && (!mem.seats || on.every((v, i) => !v || mem.seats[i])))) return next(dealer);
    return count === 2 ? next(next(mem.bbSeat)) : mem.sbSeat;
  }
  nextIn(i) { for (let k = 1; k <= this.n; k++) { const j = (i + k) % this.n; if (this.players[j].inHand) return j; } return i; }
  pot() { let s = this.settled ? 0 : this.ante; for (const p of this.players) s += p.total; return s; }
  /* 그 좌석이 이기면 가져갈 수 있는 팟: 남이 낸 칩 가운데 내가 낼 수 있는 만큼까지만 센다(나머지는 낸 사람이 돌려받는다) */
  potFor(seat) { const m = this.players[seat].total + this.players[seat].chips; let s = this.settled ? 0 : this.ante; for (const p of this.players) s += Math.min(p.total, m); return s; }
  /* 이번 거리의 베팅이 끝났을 때 아무도 받아 주지 않은 초과분을 낸 사람에게 바로 돌려준다. 모두 접은 판도 같다. 반환: { seat, amount } | null (아무도 낸 칩이 없으면 정산에서 돌려준다) */
  returnExtra() {
    if (this.toAct >= 0) return null;
    let top = null, next = 0;
    for (const p of this.players) { if (!top || p.total > top.total) { if (top) next = Math.max(next, top.total); top = p; } else next = Math.max(next, p.total); }
    const amount = top && next > 0 ? Math.min(top.total - next, top.bet) : 0;
    if (!(amount > 0) || top.folded) return null;
    top.chips += amount; top.bet -= amount; top.total -= amount; top.allIn = false;
    this.currentBet = Math.max(...this.players.map(p => p.bet));
    return { seat: top.seat, amount };
  }
  live() { return this.players.filter(p => p.inHand && !p.folded); }
  canAct() { return this.live().filter(p => !p.allIn); }
  _put(p, amt) { amt = Math.max(0, Math.min(amt, p.chips)); p.chips -= amt; p.bet += amt; p.total += amt; if (p.chips === 0) p.allIn = true; return amt; }
  _log(seat, type, amount, frac) { const p = this.players[seat]; this.history.push({ street: this.street, seat, type, amount, to: p.bet, allIn: p.allIn, frac: frac || 0 }); }

  /* 블라인드를 건다. 반환: [{seat, amount, kind:'sb'|'bb'}] (스몰 블라인드 자리가 비었으면 빅 블라인드만) */
  postBlinds() {
    const out = [];
    for (const [seat, amt, kind] of [[this.sbSeat, this.sb, 'sb'], [this.bbSeat, this.bb, 'bb']]) {
      if (kind === 'sb' && this.sbDead) continue;
      const a = this._put(this.players[seat], amt);
      out.push({ seat, amount: a, kind }); this._log(seat, kind, a);
    }
    if (this.anteAmt > 0) {                      // 빅 블라인드 앤티: 블라인드를 먼저 내고, 남은 칩에서 앤티를 낸다(칩이 모자라면 앤티가 줄어든다)
      const p = this.players[this.bbSeat], a = Math.min(p.chips, this.anteAmt);
      if (a > 0) { p.chips -= a; this.ante = a; if (p.chips === 0) p.allIn = true; out.push({ seat: this.bbSeat, amount: a, kind: 'ante' }); }
    }
    this.currentBet = this.bb; this.minRaise = this.bb; this.raises = 0;
    return out;
  }
  /* 홀 카드를 나눈다(버튼 왼쪽 첫 사람부터 한 장씩 두 바퀴). 반환: 나눈 순서 [{seat, card, index}] */
  dealHole() {
    const out = [], first = this.nextIn(this.dealer);
    for (let r = 0; r < 2; r++) {
      let i = first;
      do { const c = this.deck.pop(); this.players[i].cards.push(c); out.push({ seat: i, card: c, index: r }); i = this.nextIn(i); } while (i !== first);
    }
    return out;
  }
  /* p 가 아닌 살아 있는 사람 중 가장 큰 이번 라운드 베팅 */
  _maxOther(p) { let m = 0; for (const o of this.players) if (o !== p && o.inHand && !o.folded && o.bet > m) m = o.bet; return m; }
  _needsAct(p) { return p.inHand && !p.folded && !p.allIn && !(p.acted && p.bet === this.currentBet); }
  _roundOver() {
    const live = this.live(), can = live.filter(p => !p.allIn);
    if (live.length <= 1 || can.length === 0) return true;
    // 혼자 남았으면 실제로 맞춰야 할 올인이 있을 때만 차례가 온다 (칩이 모자란 빅 블라인드는 currentBet 보다 적게 걸려 있다)
    if (can.length === 1) return can[0].bet >= this._maxOther(can[0]);
    return can.every(p => p.acted && p.bet === this.currentBet);
  }
  _seek(from) {
    this.toAct = -1;
    if (this._roundOver()) return;
    for (let k = 0; k < this.n; k++) { const j = (from + k) % this.n; if (this._needsAct(this.players[j])) { this.toAct = j; return; } }
  }
  /* 베팅 라운드 시작. 반환: 첫 차례 좌석 (-1 이면 베팅할 사람이 없음) */
  beginRound() {
    this._seek(this.street === 0 ? this.nextIn(this.bbSeat) : this.nextIn(this.dealer));
    if (this.toAct >= 0) this.aggressor = -1;
    return this.toAct;
  }
  /* 그 좌석이 지금 할 수 있는 일.
   * canRaise 는 칩이 남고, 받아 줄 상대가 있고, 레이즈 권한이 열려 있을 때만 true
   * (이미 행동한 뒤 온전한 레이즈에 못 미치는 올인만 맞닥뜨린 사람은 콜/폴드만 할 수 있다). */
  legal(seat) {
    const p = this.players[seat];
    let rivals = 0;
    for (const o of this.players) if (o !== p && o.inHand && !o.folded && !o.allIn) rivals++;
    let owe = this.currentBet - p.bet;
    if (!rivals) owe = Math.min(owe, this._maxOther(p) - p.bet);
    const toCall = Math.max(0, Math.min(owe, p.chips));
    const maxTo = p.bet + p.chips, minTo = Math.min(this.currentBet + this.minRaise, maxTo);
    const open = !this._moved[seat] || this.currentBet - p.bet >= this.minRaise;
    const canRaise = maxTo > this.currentBet && rivals > 0 && open;
    return { toCall, canCheck: toCall === 0, canRaise, minTo, maxTo };
  }
  /* 행동 적용. a = {type:'fold'|'check'|'call'|'raise', to?} (to = 이번 라운드 내 총 베팅액)
   * 규칙에 맞지 않는 요청은 가장 가까운 합법 행동으로 바꾼다.
   * 반환: {seat, type, amount(이번에 낸 칩), to(낸 뒤 p.bet), allIn, opened(첫 베팅이었는지), full(온전한 베팅·레이즈였는지)} — 다음 차례는 this.toAct */
  act(seat, a) {
    const p = this.players[seat], L = this.legal(seat), before = this.currentBet, bet0 = p.bet, pot0 = this.pot(), rz0 = this.raises;
    let type = a && a.type, full = false;
    if (type !== 'fold' && type !== 'call' && type !== 'raise') type = 'check';
    if (type === 'raise' && !L.canRaise) type = L.toCall > 0 ? 'call' : 'check';
    if (type === 'check' && L.toCall > 0) type = 'fold';
    if (type === 'call' && L.toCall <= 0) type = 'check';
    if (type === 'fold') p.folded = true;
    else if (type === 'call') this._put(p, L.toCall);
    else if (type === 'raise') {
      const to = Math.max(L.minTo, Math.min(L.maxTo, Math.round(a.to || 0)));
      this._put(p, to - p.bet);
      full = to - this.currentBet >= this.minRaise;
      if (full) this.minRaise = to - this.currentBet;       // 온전한 레이즈만 다음 최소 레이즈 폭을 바꾼다
      this.currentBet = to; this.raises++; this.aggressor = seat;
      for (const o of this.players) if (o !== p) o.acted = false;
    }
    p.acted = true; this._moved[seat] = true;
    const s = rawNotes(p);
    if (this.street === 0) {
      const f = this._vp[seat], v = type === 'call' || type === 'raise' ? 2 : 0, r = type === 'raise' ? 4 : 0;
      if (!(f & 1)) s.seen++;
      if (v & ~f) s.vpip++;
      if (r & ~f) s.pfr++;
      this._vp[seat] = f | 1 | v | r;
      if (rz0 >= 1 && L.toCall > 0 && L.canRaise) { s.o3++; if (type === 'raise') s.n3++; }      // 레이즈를 받았을 때 다시 올리는 빈도
      if (rz0 >= 2 && (f & 4)) { s.f3o++; if (type === 'fold') s.f3++; }                           // 내 레이즈에 리레이즈가 왔을 때 접는 빈도
    } else {
      if (L.toCall > 0) { s.faced++; if (type === 'fold') s.fold++; }
      else if (L.canRaise) { s.opp++; s.oppS[this.street]++; if (type === 'raise') { s.bets++; s.betsS[this.street]++; } }                            // 먼저 베팅할 수 있을 때 베팅하는 빈도
      if (type === 'raise') s.agg++; else if (type === 'call') s.call++;
    }
    this._log(seat, type, p.bet - bet0, type === 'raise' ? (p.bet - before) / Math.max(1, pot0 + L.toCall) : 0);
    this._seek(seat + 1);
    return { seat, type, amount: p.bet - bet0, to: p.bet, allIn: p.allIn, opened: before === 0, full };
  }
  /* 라운드 종료: 베팅을 팟으로 모은 것으로 치고 라운드 상태를 초기화 */
  endRound() {
    for (const p of this.players) { p.bet = 0; p.acted = false; }
    this._moved.fill(false);
    this.currentBet = 0; this.minRaise = this.bb; this.raises = 0; this.toAct = -1;
  }
  /* 다음 거리로: 한 장 버리고(번) 플랍 3장 / 턴·리버 1장. 반환: 새로 깔린 카드 배열 */
  dealStreet() {
    if (this.canAct().length <= 1 && this.live().length > 1) this.runout = true;   // 더 베팅할 수 없는 채로 카드만 깐다
    this.street++;
    this.deck.pop();
    const n = this.street === 1 ? 3 : 1, cards = [];
    for (let i = 0; i < n; i++) { const c = this.deck.pop(); this.board.push(c); cards.push(c); }
    return cards;
  }
  /* 지금까지 걸린 칩을 메인 팟·사이드 팟으로 나눈다(판 도중에도 쓸 수 있다).
   * 반환: { pots: [{amount, eligible:[좌석]}] (메인 팟부터), refunds: [{seat, amount}] (받아 준 사람이 없는 초과분) } */
  pots() {
    const live = this.live(), pots = [], refunds = [];
    const levels = [...new Set(this.players.filter(p => p.total > 0).map(p => p.total))].sort((a, b) => a - b);
    let prev = 0;
    for (const lv of levels) {
      let amt = 0, contributors = 0;
      for (const p of this.players) { amt += Math.max(0, Math.min(p.total, lv) - prev); if (p.total >= lv) contributors++; }
      prev = lv;
      const elig = live.filter(p => p.total >= lv).map(p => p.seat), last = pots[pots.length - 1];
      if (contributors === 1 && elig.length === 1) refunds.push({ seat: elig[0], amount: amt });
      else if (last && (!elig.length || (elig.length === last.eligible.length && elig.every((s, i) => s === last.eligible[i])))) last.amount += amt;   // 폴드한 사람의 돈으로만 갈린 단계는 같은 팟
      else pots.push({ amount: amt, eligible: elig.length ? elig : live.map(p => p.seat) });
    }
    if (this.ante > 0 && !this.settled) { if (pots.length) pots[0].amount += this.ante; else pots.push({ amount: this.ante, eligible: live.map(p => p.seat) }); }      // 앤티는 메인 팟
    return { pots, refunds };
  }
  /* 승패 계산(칩은 아직 옮기지 않음).
   * 반환: { contested, top(대표 승자 좌석 = 메인 팟 승자), five(대표 승자의 다섯 장),
   *         wins:[{seat,amount}], refunds:[{seat,amount}], scores:[{seat,score,name,five}],
   *         order:[좌석]   패를 까는 순서: 마지막 베팅 라운드의 마지막 공격자부터, 없으면 버튼 왼쪽 첫 사람부터 시계 방향 (승부 없이 끝나면 []),
   *         shows:[좌석] / mucks:[좌석]  order 대로 깔 때 실제로 보여 줘야 하는 사람 / 지고서 안 보여 주고 버려도 되는 사람
   *                                      (누군가 올인이면 전원 공개),
   *         allIn  올인한 사람이 낀 쇼다운인가,
   *         pots:[{amount, eligible:[좌석], winners:[좌석]}]  메인 팟부터 }
   * refunds = 아무도 받아 주지 않은 베팅을 돌려주는 몫. 나누어 떨어지지 않는 칩은 버튼 왼쪽 첫 승자부터 준다. */
  showdown() {
    const ps = this.players, live = this.live(), n = this.n, contested = live.length > 1;
    const dist = s => (s - this.dealer - 1 + n) % n;            // 버튼 왼쪽 첫 자리부터의 거리
    const wins = new Map(), refunds = new Map();
    const add = (m, seat, a) => { if (a > 0) m.set(seat, (m.get(seat) || 0) + a); };
    if (contested) for (const p of live) p.score = evalHand(p.cards.concat(this.board));
    const lay = this.pots(), outPots = [];
    for (const r of lay.refunds) add(refunds, r.seat, r.amount);
    for (const pot of lay.pots) {
      let ws = pot.eligible.map(s => ps[s]);
      if (contested && ws.length > 1) { const best = Math.max(...ws.map(p => p.score)); ws = ws.filter(p => p.score === best); }
      ws.sort((a, b) => dist(a.seat) - dist(b.seat));
      const share = Math.floor(pot.amount / ws.length / this.chip) * this.chip;
      let rem = pot.amount - share * ws.length;
      ws.forEach(p => add(wins, p.seat, share));
      for (let i = 0; rem > 0; i = (i + 1) % ws.length) { const x = Math.min(this.chip, rem); add(wins, ws[i].seat, x); rem -= x; }
      outPots.push({ amount: pot.amount, eligible: pot.eligible, winners: ws.map(p => p.seat) });
    }
    if (!wins.size) { for (const [s, a] of refunds) add(wins, s, a); refunds.clear(); }   // 블라인드 혼자 남은 판: 돌려받는 것이 곧 딴 것
    const top = outPots.length ? ps[outPots[0].winners[0]] : live[0];
    const list = m => [...m].map(([seat, amount]) => ({ seat, amount }));
    const res = {
      contested, top: top.seat, five: contested ? bestFive(top.cards.concat(this.board)) : [],
      wins: list(wins), refunds: list(refunds),
      scores: contested ? live.map(p => ({ seat: p.seat, score: p.score, name: handName(p.score), five: bestFive(p.cards.concat(this.board)) })) : [],
      order: [], shows: [], mucks: [], allIn: contested && live.some(p => p.allIn), pots: outPots,
    };
    if (contested) {
      const first = this.aggressor >= 0 && live.includes(ps[this.aggressor]) ? this.aggressor
        : live.slice().sort((a, b) => dist(a.seat) - dist(b.seat))[0].seat;
      res.order = live.map(p => p.seat).sort((a, b) => (a - first + n) % n - (b - first + n) % n);
      for (const s of res.order) {
        // 자기가 걸린 팟 가운데 하나라도, 먼저 깐 사람들에게 지지 않으면 보여 준다
        const must = res.allIn || !res.shows.length || outPots.some(pot => pot.eligible.includes(s) &&
          res.shows.every(q => !pot.eligible.includes(q) || ps[s].score >= ps[q].score));
        (must ? res.shows : res.mucks).push(s);
      }
    }
    return res;
  }
  /* showdown() 결과대로 칩을 지급하고 판을 닫는다 (두 번 불러도 한 번만 지급) */
  settle(res) {
    if (this.settled) return;
    this.settled = true;
    for (const w of res.wins.concat(res.refunds)) this.players[w.seat].chips += w.amount;
    for (const p of this.players) { p.total = 0; p.bet = 0; }
  }
}

/* ───────────── 컴퓨터 상대: 시작 패 서열 ─────────────
 * 169가지 시작 패를 "먼저 레이즈하고 들어가기 좋은 순서"로 늘어놓은 것(앞쪽은 통용되는 오픈 레인지 차트,
 * 뒤쪽은 무작위 상대 승률 + 무늬·연결성 보정). 사람들은 승률표가 아니라 이런 감각으로 패를 고른다. */
const PRE_ORDER = 'AA KK QQ JJ AKs TT AKo AQs 99 AJs KQs ATs AQo 88 KJs QJs KTs AJo 77 KQo JTs QTs A9s ATo 66 A8s K9s T9s KJo A5s A7s 55 QJo Q9s J9s A4s A6s A3s KTo 98s 44 A2s T8s QTo JTo K8s 87s 33 K7s 22 97s 76s A9o K6s Q8s J8s 65s K5s 86s 54s A8o K9o K4s Q7s 75s T7s K3s Q9o J7s A7o Q6s 96s K2s A5o A6o T9o J9o 64s Q5s K8o 53s 85s A4o J6s K7o Q4s Q3s A3o J5s A2o Q8o Q2s T6s 98o T8o J8o K6o J4s Q7o K5o J3s T5s Q6o J2s K4o 95s 87o 43s K3o T4s 74s T3s K2o T7o Q5o J7o 97o T2s 84s 94s 63s 93s 92s J6o Q4o 76o T6o Q3o J5o 52s 73s Q2o 83s J4o 86o 96o 65o 75o 82s J3o T5o T4o 42s 72s 62s 85o J2o 54o 95o T3o 64o T2o 32s 74o 94o 93o 84o 92o 73o 53o 82o 63o 43o 83o 52o 72o 42o 62o 32o';
const PRE = new Float32Array(169);     // [hi*13+lo] 같은 무늬·페어, [lo*13+hi] 다른 무늬 → 상위 몇 %(0~1)
(function () {
  const R = 'AKQJT98765432'; let cum = 0;
  for (const t of PRE_ORDER.split(' ')) {
    const a = 12 - R.indexOf(t[0]), b = 12 - R.indexOf(t[1]);
    cum += a === b ? 6 : t[2] === 's' ? 4 : 12;
    PRE[t[2] === 'o' ? b * 13 + a : a * 13 + b] = cum / 1326;
  }
})();
function prePct(c1, c2) {
  const a = c1 % 13, b = c2 % 13, hi = a > b ? a : b, lo = a > b ? b : a;
  return PRE[hi !== lo && ((c1 / 13) | 0) !== ((c2 / 13) | 0) ? lo * 13 + hi : hi * 13 + lo];
}

/* ═════════════ 컴퓨터 상대 ═════════════
 * 뼈대는 균형(GTO) 전략의 모양을 따른다.
 *   프리플랍  자리별 차트(솔버 결과의 모양을 옮긴 것) + 짧은 스택은 푸시/폴드 근사 균형표(gto.js, CFR 로 계산)
 *   플랍 이후  공개된 행동만으로 모든 사람의 레인지(1326 조합 가중치)를 따라가고, 그 레인지끼리 견주어
 *              값 베팅 : 블러프 비율, 최소 방어 빈도(MDF), 보드 성격에 따른 크기를 정한다.
 * 성격(PERSONAS)은 이 뼈대에서 조금씩만 벗어난다. 자세한 구분(무엇이 계산한 균형이고 무엇이 어림인지)은 파일 머리말 참고. */
const RK = '23456789TJQKA';
const clsOf = (a, b) => { const ra = a % 13, rb = b % 13, hi = ra > rb ? ra : rb, lo = ra > rb ? rb : ra; return hi !== lo && ((a / 13) | 0) !== ((b / 13) | 0) ? lo * 13 + hi : hi * 13 + lo; };
const CLS_N = new Uint8Array(169), PCT_MID = new Float32Array(169), PRE_RANK = new Uint8Array(169);
const CA = new Uint8Array(1326), CB = new Uint8Array(1326), CCLS = new Uint8Array(1326), CIDX = new Int16Array(2704);
(function () {
  for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) CLS_N[i * 13 + j] = i === j ? 6 : i > j ? 4 : 12;
  const ord = [];
  for (let k = 0; k < 169; k++) { PCT_MID[k] = PRE[k] - CLS_N[k] / 2652; ord.push(k); }
  ord.sort((a, b) => PRE[a] - PRE[b]).forEach((k, i) => { PRE_RANK[i] = k; });
  let m = 0;
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) { CA[m] = a; CB[m] = b; CCLS[m] = clsOf(a, b); CIDX[a * 52 + b] = CIDX[b * 52 + a] = m; m++; }
})();

/* 레인지 표기: 'TT+' '99-66' 'ATs+' 'A5s-A2s' 'KQo', 뒤에 ':0.5' 를 붙이면 그 빈도로 섞는다. 적힌 순서가 곧 "레인지의 중심 → 가장자리" 순서다. */
function expandTok(t) {
  const a = RK.indexOf(t[0]), b = RK.indexOf(t[1]), out = [];
  if (a === b) {
    const lo = t[2] === '-' ? RK.indexOf(t[3]) : a, hi = t[2] === '+' ? 12 : a;
    for (let r = hi; r >= lo; r--) out.push(r * 13 + r);
    return out;
  }
  const s = t[2] === 's', hi = Math.max(a, b), lo = Math.min(a, b), mk = l => s ? hi * 13 + l : l * 13 + hi;
  if (t[3] === '+') for (let l = hi - 1; l >= lo; l--) out.push(mk(l));
  else if (t[3] === '-') { const lo2 = Math.min(RK.indexOf(t[4]), RK.indexOf(t[5])); for (let l = lo; l >= lo2; l--) out.push(mk(l)); }
  else out.push(mk(lo));
  return out;
}
function chart(str) {
  const idx = [], f = []; let w = 0;
  for (const tok of str.trim().split(/\s+/)) {
    const p = tok.split(':'), fr = p[1] === undefined ? 1 : +p[1];
    for (const k of expandTok(p[0])) { idx.push(k); f.push(fr); w += fr * CLS_N[k]; }
  }
  return { idx, f, w };
}
function orderOf(str) {
  const seen = new Uint8Array(169), out = [];
  for (const t of str.trim().split(/\s+/)) for (const k of expandTok(t)) if (!seen[k]) { seen[k] = 1; out.push(k); }
  for (let i = 0; i < 169; i++) { const k = PRE_RANK[i]; if (!seen[k]) out.push(k); }
  return out;
}
/* 차트를 폭 k 배로 out[169] 에 채운다. k<1 이면 가장자리부터 잘라 내고, k>1 이면 섞어 치던 패를 더 자주 치고 그래도 모자라면 ext 순서로 새 패를 보탠다 */
function fillCut(out, ch, k, ext) {
  out.fill(0);
  const idx = ch.idx, f = ch.f, target = ch.w * k; let acc = 0;
  for (let i = 0; i < idx.length; i++) {
    const c = idx[i], n = CLS_N[c]; let g = k > 1 ? Math.min(1, f[i] * k) : f[i];
    if (acc + (g - out[c]) * n > target) g = out[c] + Math.max(0, (target - acc) / n);
    if (g > out[c]) { acc += (g - out[c]) * n; out[c] = g; }
    if (acc >= target - 1e-6) return;
  }
  if (ext) for (let i = 0; i < ext.length && acc < target - 1e-6; i++) {
    const c = ext[i]; if (out[c] >= 1) continue;
    const n = CLS_N[c], g = Math.min(1 - out[c], (target - acc) / n);
    out[c] += g; acc += g * n;
  }
}
function fillMix(out, ch, k) { out.fill(0); const idx = ch.idx, f = ch.f; for (let i = 0; i < idx.length; i++) { const g = Math.min(1, f[i] * k); if (g > out[idx[i]]) out[idx[i]] = g; } }
/* 오픈 서열(PRE_ORDER)의 위에서 폭 w 만큼. 가장자리 패는 섞어 친다(soft = 가장자리 폭의 비율) */
function fillPre(out, w, soft) { const e = Math.max(0.004, soft * w); for (let c = 0; c < 169; c++) { const x = (w + e - PCT_MID[c]) / (2 * e); out[c] = x <= 0 ? 0 : x >= 1 ? 1 : x; } }
/* order 순서로 조합 수 target 만큼. skip[c] 는 그 패가 이미 다른 행동(레이즈)에 쓰인 빈도 */
function fillOrder(out, order, target, skip) {
  out.fill(0); let acc = 0;
  for (let i = 0; i < order.length && acc < target - 1e-6; i++) {
    const c = order[i], room = 1 - (skip ? skip[c] : 0); if (room <= 0) continue;
    const n = CLS_N[c], g = Math.min(room, (target - acc) / n); out[c] = g; acc += g * n;
  }
}
const massOf = a => { let s = 0; for (let c = 0; c < 169; c++) s += a[c] * CLS_N[c]; return s; };

/* ───────────── 미리 계산한 표 (gto.js) ─────────────
 * EQM[x*169+y] = 패 종류 x 가 y 를 상대로 프리플랍 올인했을 때의 승률.  PFT[i] = 스택 PF_ST[i] BB 의 푸시/폴드 표(31 노드 × 169).
 * gto.js 가 없으면(스크립트 태그를 빠뜨렸을 때) 거친 근사로 돌아간다 — 게임은 돌지만 짧은 스택 플레이가 부정확해진다. */
const GT = root.GTO || (function () { try { return typeof require === 'function' ? require('./gto.js') : null; } catch (e) { return null; } })();
const EQM = new Float32Array(169 * 169);
let PFT = null, PF_ST = null;
(function () {
  const A64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+/', dec = new Uint8Array(128);
  for (let i = 0; i < 64; i++) dec[A64.charCodeAt(i)] = i;
  if (GT && GT.EQ && GT.EQ.length === 28392) {
    let p = 0; const s = GT.EQ;
    for (let x = 0; x < 169; x++) {
      EQM[x * 170] = 0.5;
      for (let y = x + 1; y < 169; y++, p += 2) { const v = (dec[s.charCodeAt(p)] * 64 + dec[s.charCodeAt(p + 1)]) / 4095; EQM[x * 169 + y] = v; EQM[y * 169 + x] = 1 - v; }
    }
  } else {
    if (typeof console !== 'undefined') console.warn('engine.js: GTO 표(js/gto.js)를 찾지 못해 근사식으로 대신합니다.');
    for (let x = 0; x < 169; x++) for (let y = 0; y < 169; y++) EQM[x * 169 + y] = clamp(0.5 + 0.42 * (PCT_MID[y] - PCT_MID[x]), 0.12, 0.88);
  }
  if (GT && GT.PF && GT.STACKS) {
    PF_ST = GT.STACKS.slice(); PFT = PF_ST.map(S => {
      const str = GT.PF[S], a = new Float32Array(31 * 169);
      for (let i = 0; i < a.length; i++) a[i] = dec[str.charCodeAt(i)] / 63;
      return a;
    });
  }
})();
const TW = new Float32Array(169);
/* 레인지 W(패 종류별 가중치)를 상대로 한 169종 각각의 올인 승률 → out (같은 카드를 나눠 쓰는 효과는 무시한 근사) */
function eqAll(out, W) {
  let tot = 0;
  for (let j = 0; j < 169; j++) { const w = W[j] * CLS_N[j]; TW[j] = w; tot += w; }
  if (tot <= 0) { out.fill(0.5); return; }
  for (let x = 0; x < 169; x++) { let s = 0; const o = x * 169; for (let j = 0; j < 169; j++) s += TW[j] * EQM[o + j]; out[x] = s / tot; }
}
/* 올인 서열: 탄탄한 콜 레인지(상위 18%)를 상대로 한 승률 순 — 올인 레인지를 넓히고 좁힐 때 쓴다 */
const JAM_ORDER = (function () {
  const W = new Float32Array(169), e = new Float32Array(169);
  fillPre(W, 0.18, 0.1); eqAll(e, W);
  return Array.from({ length: 169 }, (_, k) => k).sort((a, b) => e[b] - e[a]);
})();
/* 실현율: 콜해서 플랍을 볼 때 올인 승률의 몇 할을 실제로 건지는가(무늬·연결성·페어가 높이고, 어정쩡한 오프수트가 낮춘다) */
const REAL = new Float32Array(169);
for (let k = 0; k < 169; k++) {
  const i = (k / 13) | 0, j = k % 13, hi = Math.max(i, j), lo = Math.min(i, j), pair = i === j, suited = i > j, gap = hi - lo - 1;
  REAL[k] = 0.69 + (pair ? 0.14 + 0.005 * hi : (suited ? 0.13 : 0) + (gap <= 0 ? 0.07 : gap === 1 ? 0.05 : gap === 2 ? 0.025 : 0) + (hi === 12 ? 0.04 : 0) - (!suited && lo < 6 && hi < 12 ? 0.04 : 0));
}
const PF_TOP = 15.5;                 // 이 깊이(BB) 이하는 푸시/폴드
function pfFill(out, S, node, k) {
  if (!PFT) {                        // 표가 없을 때의 근사: 스택이 짧고 뒤에 사람이 적을수록 넓게
    let pos = 0, bits = 0; while ((2 << pos) - 1 <= node) pos++;
    for (let m = node - ((1 << pos) - 1); m; m >>= 1) bits += m & 1;
    const w = bits ? clamp(0.32 * Math.pow(10 / S, 0.8) / bits, 0.02, 0.9) : clamp([0.2, 0.27, 0.36, 0.5, 0][pos] * Math.pow(10 / S, 0.6), 0, 0.9);
    fillOrder(out, JAM_ORDER, w * k * 1326); return;
  }
  const n = PF_ST.length; S = clamp(S / Math.pow(k || 1, 1.5), PF_ST[0], PF_ST[n - 1]);
  let i = 0; while (i < n - 2 && PF_ST[i + 1] < S) i++;
  const t = clamp((S - PF_ST[i]) / (PF_ST[i + 1] - PF_ST[i]), 0, 1), A = PFT[i], B = PFT[i + 1], o = node * 169;
  for (let c = 0; c < 169; c++) out[c] = A[o + c] * (1 - t) + B[o + c] * t;
}

/* ───────────── 프리플랍 차트 (5인 · 100BB) ─────────────
 * 자리 번호 = 4 - (프리플랍에 내 뒤에서 행동하는 사람 수): 0 HJ · 1 CO · 2 BTN · 3 SB · 4 BB.
 * 먼저 여는 폭은 오픈 서열(PRE_ORDER)의 위에서부터. 레이즈를 받았을 때는 (내 자리, 연 사람 자리)마다
 *   v = 값으로 하는 3벳,  b = 블러프 3벳(블로커·무늬 있는 패를 섞어서),  c = 콜.   빅 블라인드의 콜은 차트 대신 팟 오즈로 정한다(oddsCall).
 * 숫자는 공개된 6인 솔버 차트들의 모양을 5인에 맞춰 옮긴 것이지 이 프로그램이 푼 것이 아니다. */
const OPEN_W = [0.195, 0.27, 0.45];
const VS_OPEN = {};
(function () {
  const def = (me, op, v, b, c) => { VS_OPEN[me * 5 + op] = { v: chart(v), b: chart(b), c: c ? chart(c) : null }; };
  def(1, 0, 'AA KK QQ AKs AKo JJ:.7 AQs:.7 TT:.4',
    'A5s:.7 A4s:.5 KQs:.4 AJs:.35 AQo:.4 KJs:.3 ATs:.3 76s:.25 65s:.25 QJs:.15 JTs:.15 KQo:.15',
    'JJ:.3 TT:.6 99 88 77 AQs:.3 AJs:.65 KQs:.6 ATs:.6 KJs:.6 QJs:.8 JTs:.8 66:.7 KTs:.5 T9s:.5 AQo:.5 55:.4 QTs:.4 98s:.3 44:.2');
  def(2, 0, 'AA KK QQ AKs AKo JJ:.6 AQs:.6 TT:.35',
    'A5s:.7 A4s:.55 A3s:.3 KQs:.3 AQo:.35 KJs:.25 ATs:.25 76s:.25 65s:.25 K9s:.2 87s:.2 54s:.2 QJs:.15 JTs:.15 T9s:.15 KQo:.15',
    'JJ:.4 TT:.65 99 88 77 AQs:.4 AJs ATs:.75 KQs:.7 KJs:.75 QJs:.85 JTs:.85 66 KTs:.7 QTs:.7 T9s:.8 55 AQo:.65 98s:.7 44:.7 87s:.5 76s:.45 33:.5 22:.5 A9s:.4 KQo:.45 J9s:.3 65s:.3 AJo:.3');
  def(2, 1, 'AA KK QQ AKs AKo JJ:.8 AQs:.8 TT:.55 AQo:.45 KQs:.45 AJs:.4 99:.25',
    'A5s:.75 A4s:.6 A3s:.45 A2s:.3 KJs:.3 ATs:.3 KTs:.3 K9s:.3 76s:.3 65s:.3 54s:.3 KQo:.3 87s:.25 AJo:.25 QJs:.2 Q9s:.2 JTs:.2 J9s:.2 T9s:.2 98s:.2 A9s:.2 A8s:.2 KJo:.1',
    'JJ:.2 TT:.45 99:.75 88 77 AQs:.2 AJs:.6 ATs:.7 KQs:.55 KJs:.7 QJs:.8 JTs:.8 66 KTs:.7 QTs:.8 T9s:.8 55 AQo:.55 98s:.8 44 A9s:.6 87s:.7 KQo:.6 A8s:.5 76s:.6 33:.8 22:.8 AJo:.5 J9s:.5 K9s:.5 65s:.5 Q9s:.4 T8s:.4 A7s:.3 KJo:.3 54s:.3 ATo:.25 A5s:.2');
  def(3, 0, 'AA KK QQ AKs AKo JJ AQs TT:.6 KQs:.5 AJs:.4',
    'A5s:.7 A4s:.5 AQo:.5 KJs:.35 ATs:.3 99:.3 QJs:.2 JTs:.2 KTs:.2 T9s:.15 76s:.15 65s:.15',
    'TT:.3 99:.5 88:.5 AJs:.4 KQs:.4 77:.4 QJs:.4 JTs:.4 ATs:.3 KJs:.3 66:.3 AQo:.2');
  def(3, 1, 'AA KK QQ AKs AKo JJ AQs TT:.8 AQo:.7 KQs:.7 AJs:.65 99:.45',
    'A5s:.8 A4s:.6 KJs:.5 ATs:.5 KTs:.35 QJs:.35 A3s:.3 JTs:.3 88:.3 KQo:.3 AJo:.25 T9s:.2 76s:.2 65s:.2 A9s:.2 98s:.15',
    '99:.4 88:.5 77:.5 AJs:.25 QJs:.4 JTs:.4 ATs:.3 KJs:.3 66:.4 KTs:.3 T9s:.3 55:.3 AQo:.15');
  def(3, 2, 'AA KK QQ AKs AKo JJ AQs TT AJs KQs AQo 99:.8 ATs:.8 KJs:.75 AJo:.6 KQo:.55 88:.5',
    'A5s:.8 A4s:.7 KTs:.6 QJs:.6 JTs:.55 A3s:.5 A9s:.5 QTs:.45 A2s:.4 A8s:.4 T9s:.4 K9s:.35 77:.35 98s:.3 87s:.3 76s:.3 65s:.3 A7s:.3 ATo:.3 KJo:.3 54s:.25 66:.25 Q9s:.2 J9s:.2',
    '88:.4 77:.5 66:.5 55:.45 JTs:.35 T9s:.35 KTs:.3 QJs:.3 QTs:.3 98s:.3 44:.3 KJs:.2 A9s:.2 ATs:.15 33:.2 22:.2');
  def(4, 0, 'AA KK QQ AKs AKo:.9 JJ:.6 AQs:.5 TT:.25',
    'A5s:.6 A4s:.5 KQs:.3 AJs:.25 AQo:.25 76s:.25 65s:.25 KJs:.2 ATs:.2 87s:.2 54s:.2 K9s:.15 QJs:.15 JTs:.15 T9s:.15 98s:.15 KQo:.1');
  def(4, 1, 'AA KK QQ AKs AKo JJ:.8 AQs:.75 TT:.45 AQo:.4 KQs:.4 AJs:.4',
    'A5s:.7 A4s:.6 A3s:.4 A2s:.3 KJs:.3 ATs:.3 87s:.3 76s:.3 65s:.3 54s:.3 KTs:.25 QJs:.25 JTs:.25 T9s:.25 98s:.25 KQo:.25 K9s:.2 AJo:.2 Q9s:.15 J9s:.15 86s:.15 75s:.15 K5s:.15 K4s:.1');
  const wide = 'A5s:.6 A4s:.6 A3s:.5 A2s:.45 KTs:.4 QJs:.4 JTs:.4 A9s:.35 QTs:.35 T9s:.35 98s:.35 87s:.35 76s:.35 65s:.35 54s:.35 K9s:.3 J9s:.3 A8s:.3 A7s:.3 A6s:.3 T8s:.25 Q9s:.25 ATo:.25 KJo:.25 97s:.2 86s:.2 75s:.2 64s:.2 53s:.2 K8s:.2 K7s:.2 K6s:.2 K5s:.2 Q8s:.2 J8s:.2 QJo:.15 43s:.15 K4s:.15 K3s:.15 K2s:.15 A9o:.1';
  def(4, 2, 'AA KK QQ AKs AKo JJ AQs TT:.8 AQo:.75 AJs:.75 KQs:.7 99:.5 ATs:.5 KJs:.5 AJo:.4 KQo:.4 88:.3', wide);
  def(4, 3, 'AA KK QQ AKs AKo JJ AQs TT:.9 AQo:.8 AJs:.8 KQs:.75 99:.6 ATs:.6 KJs:.55 AJo:.5 KQo:.5 88:.35', wide);
})();
/* 콜하기 좋은 순서(플랍에서 잘 풀리는 패: 페어·무늬 있는 연결 패 먼저) / 3벳을 콜하는 순서 */
const CALL_ORDER = orderOf('JJ TT 99 88 77 AQs AJs KQs ATs KJs QJs JTs 66 55 KTs QTs T9s 98s 44 33 22 A9s 87s 76s A5s A4s J9s A8s 65s AQo K9s T8s A7s A3s A2s 54s A6s Q9s 97s KQo 86s AJo 75s K8s 64s KJo K7s J8s Q8s ATo 53s QJo K6s T7s K5s 96s 85s 43s KTo K4s QTo JTo K3s K2s Q7s Q6s J7s');
const CALL3_ORDER = orderOf('QQ JJ TT AQs AKo 99 AJs KQs AKs 88 ATs KJs QJs JTs 77 T9s 66 KTs QTs 98s AQo 55 87s 76s A9s 44 65s J9s A5s A4s K9s 33 22 54s A8s T8s Q9s KQo AJo A7s A3s A2s A6s 97s 86s 75s KJo ATo QJo K8s 64s K7s J8s Q8s 53s KTo QTo JTo K6s K5s');
const FOUR_V = chart('AA KK AKs QQ:.6 AKo:.6'), FOUR_B = chart('A5s:.4 A4s:.3 KQs:.15 AQo:.12 KJs:.1 ATs:.1 AJo:.06');
const FIVE_V = chart('KK AA:.65 AKs:.7 QQ:.35 AKo:.35'), FIVE_B = chart('A5s:.15 A4s:.1');
const CALL4 = chart('AA:.35 QQ:.6 AKs:.3 JJ:.6 AKo:.45 AQs:.5 TT:.4 KQs:.3 AJs:.2 99:.2');
const COLD4_V = chart('AA KK AKs:.6 QQ:.4 AKo:.25'), COLD_C3 = chart('QQ:.5 JJ:.4 AKs:.3 AKo:.3 AQs:.25 TT:.25');
const SQZ_CALL = chart('JJ:.8 TT:.8 99:.7 AQs:.8 AJs:.6 KQs:.6 88:.6 77:.5 QJs:.5 JTs:.5 ATs:.4 KJs:.4 AQo:.4 66:.4 T9s:.4 55:.3 98s:.3');
const COLD5 = chart('AA KK:.9 AKs:.25');

/* ───────────── 조율값 ─────────────
 * tests/train.js 가 옛 성격들과 착취형 상대들의 풀을 상대로 자가 대국하며 맞춘 값(균형 계산이 아니라 조율한 어림값이다).
 * 예외: 방어 폭(mdf · mdfSmall · mdfOOP · mdfEq)과 상대 성향 층의 한계(xDefLo · xDefHi 등)는 조율이 아니라 설계로 정한 값이다(머리말 (다)·(라)). */
const TUNE = {
  icm: 1, icmCall: 7, icmJam: 1.7, icmPush: 1.5,      // 상금 판단을 쓸 것인가, 올인을 받는 폭 · 먼저 거는 폭 · 상대의 부담만큼 넓히는 폭을 움직이는 세기
  tab: 1, tOpen: 1, tSB: 1, tBB: 1, tCold: 1, t3: 1, tLimp: 1, tNash: 1, tabBB: 0.65, tabCall: 1, tab3: 1, sbLimp: 1, tabOpen: 1,      // 프리플랍 표(pre.js)를 쓸 것인가, 표의 콜 폭에 곱하는 값(빅 블라인드 · 그 밖의 자리 · 3벳을 받았을 때), 스몰 블라인드 림프 폭
  open: 1, openSB: 0.42, openHU: 0.8, v3: 1, b3: 1, call: 1, bbNeed: 0.005, v4: 1, b4: 1, c3ip: 0.5, c3oop: 0.43, jamNeed: 0.015, reshove: 0.55,
  cont: [0, 0.9, 0.85, 0.8], early: [0, 0.07, 0.035, 0], vShift: 0,
  bl: [0, 1.6, 1.3, 1], mbl: [0, 1.5, 1.2, 0.8], real: [0, 1.5, 1.3, 1.1], oopR: 1.08, noIni: 0.7, cRA: 1, thinIP: 0.8, thinOOP: 0.55,
  mdf: [0, 0.55, 0.5, 0.7], mdfOOP: 0.9, mdfSmall: 0.85, mdfRaise: 0.6, mdfEq: [0, 1, 1, 0.55], callM: [0, 0.01, 0.02, 0.03], callM2: 0.03, implied: 0.05,
  raiseV: [0, 0.8, 0.82, 0.85], brRatio: [0, 0.6, 0.4, 0.2], slow: 0.2, lead: 0.22, mc: 240, adapt: 1, x3: 1.6, xSteal: 0.6, xBl: 0.9, xSt: 0.5, xDef: 0.3, xDefB: 0.6, xDefLo: 0.75, xDefHi: 1.4, airMax: 1.5,
  /* 레인지 추적 모형 */
  eps: 0.04, kDef: [0, 0.85, 0.8, 0.75], airCut: 0.36, rf: [0, 0.1, 0.09, 0.08],
};
/* 평균적인 사람(= 이 AI 자신의 평균)의 공개 통계. 상대의 통계를 이것과 견주어 "평균보다 얼마나 넓은가/공격적인가"를 잰다 */
const BASE = { vpip: 0.28, pfr: 0.2, tb: 0.07, fold: 0.57, bet: 0.355, betS: [0, 0.36, 0.38, 0.33], af: 2.6, f3: 0.58 };

/* ───────────── 성격 ─────────────
 * 서로 다른 사람으로 느껴지도록 콜링 스테이션·승부사·바위는 뼈대에서 더 멀리 벗어나게 했다. 머리말의 '측정' 값은 그렇게 넓히기 전의 성격으로 잰 것이다.
 * 네 사람 모두 같은 뼈대(위의 차트와 레인지 계산)를 쓰고, 아래 배율만큼만 벗어난다. 1 = 뼈대 그대로.
 *   loose   먼저 여는 폭            call    레이즈를 콜하는 폭         v3 / b3   값 / 블러프 리레이즈 폭
 *   limp    먼저 열 패 가운데 림프로 돌리는 몫(앞자리 기준)   limpX  그 밖에 림프로 더 들어오는 폭   complete  스몰 블라인드에서 콜로 채우는 폭
 *   bluff   블러프 몫                value   값 베팅 문턱을 올리는(+)/내리는(-) 정도    cbet  연속 베팅 몫
 *   defend  베팅을 받았을 때 지키는 폭(최소 방어 빈도 대비)     raise   베팅에 레이즈하는 몫    callMargin  콜에 더 필요한 승산
 *   trap / over / act  강한 패로 숨기 · 팟보다 큰 베팅 · 뜸 들이기 빈도,   size 베팅 크기,   noise 판단의 흔들림,   adapt 상대 성향을 참고하는 정도,   tempo 행동 속도
 * open[k] 는 뒤에 k 명 남았을 때 실제로 여는 폭(1 = 스몰 블라인드 … 4 = 맨 앞자리)으로, loose 에서 계산해 둔 참고값이다. */
const mkP = o => {
  const P = Object.assign({ loose: 1, call: 1, v3: 1, b3: 1, limp: 0, limpX: 0, complete: 0, bluff: 1, value: 0, cbet: 1, defend: 1, raise: 1, callMargin: 0,
    trap: 0.1, over: 0.06, act: 0.05, size: 1, noise: 0.015, adapt: 1, tempo: 1 }, o);
  P.open = [0, TUNE.openSB, OPEN_W[2], OPEN_W[1], OPEN_W[0]].map(w => +(w * P.loose).toFixed(3));
  return P;
};
const PERSONAS = [
  mkP({ id: 'tag', title: '정석파', desc: '자리와 패를 가려 들어오고, 들어오면 정석대로 밀어붙인다. 빈틈이 가장 적다.',
    loose: 0.97, b3: 0.9, bluff: 0.95, trap: 0.1, over: 0.05, tempo: 0.95, act: 0.06 }),
  mkP({ id: 'station', title: '콜링 스테이션', desc: '남들보다 조금 더 따라 들어오고 좀처럼 접지 않는다. 먼저 치는 일은 적지만, 치면 진짜다.',
    loose: 1.08, limp: 0.6, limpX: 0.07, complete: 0.25, call: 1.45, v3: 0.8, b3: 0.3, bluff: 0.45, cbet: 0.75, defend: 1.22, raise: 0.65, callMargin: -0.022,
    trap: 0.22, over: 0.02, act: 0.02, size: 0.95, noise: 0.025, adapt: 0.6, tempo: 1 }),
  mkP({ id: 'lag', title: '승부사', desc: '넓게 열고 자주 리레이즈하며 쉬지 않고 압박한다. 큰 베팅의 절반은 블러프일 수 있다.',
    loose: 1.38, call: 1.12, v3: 1.15, b3: 1.9, bluff: 1.5, value: -0.015, cbet: 1.2, defend: 1.06, raise: 1.45,
    trap: 0.12, over: 0.24, act: 0.1, size: 1.12, noise: 0.02, tempo: 0.85 }),
  mkP({ id: 'nit', title: '바위', desc: '좋은 패가 아니면 들어오지 않고, 블러프도 드물다. 이 사람이 크게 치면 진짜다.',
    loose: 0.62, call: 0.65, v3: 0.88, b3: 0.25, bluff: 0.5, value: 0.02, cbet: 0.85, defend: 0.86, raise: 0.8, callMargin: 0.01,
    trap: 0.18, over: 0.02, act: 0.03, noise: 0.015, adapt: 0.7, tempo: 1.15 }),
  /* 9인 테이블에서 더 앉는 네 사람: 위 네 성격 사이의 어딘가 */
  mkP({ id: 'station', title: '느슨한 레귤러', desc: '이것저것 따라 들어오지만 포스트플랍에서는 접을 줄 안다.',
    loose: 1.1, limp: 0.25, call: 1.15, v3: 0.95, b3: 0.7, bluff: 0.8, cbet: 0.95, defend: 1.06, raise: 0.9, trap: 0.15, over: 0.04, act: 0.05, noise: 0.02, adapt: 0.8, tempo: 1 }),
  mkP({ id: 'tag', title: '조용한 정석파', desc: '눈에 띄지 않지만 빈틈이 적다.',
    loose: 0.92, b3: 1, bluff: 1, trap: 0.12, over: 0.05, tempo: 1.02, act: 0.05 }),
  mkP({ id: 'lag', title: '거친 승부사', desc: '자주 올리고 크게 친다.',
    loose: 1.12, call: 1.02, v3: 1.05, b3: 1.25, bluff: 1.2, cbet: 1.08, defend: 1.03, raise: 1.18, trap: 0.1, over: 0.12, act: 0.08, size: 1.1, noise: 0.02, tempo: 0.92 }),
  mkP({ id: 'nit', title: '신중한 바위', desc: '좋은 패를 기다리지만, 들어오면 끝까지 지켜본다.',
    loose: 0.82, call: 0.88, v3: 0.92, b3: 0.55, bluff: 0.72, value: 0.01, cbet: 0.95, defend: 0.95, raise: 0.88, trap: 0.2, over: 0.02, act: 0.03, noise: 0.015, adapt: 0.7, tempo: 1.1 }),
];
/* 성격을 주지 않았을 때(사람 자리의 자동 플레이 등): 뼈대 그대로 */
const NEUTRAL = mkP({ id: 'neutral', title: '보통', desc: '뼈대 전략 그대로 친다.' });
const LEGACY = new WeakMap();
/* style → 성격. 옛 형식 {aggr, tight} 은 뼈대를 그만큼 공격적/신중하게 비튼다. */
function personaOf(style) {
  if (!style) return NEUTRAL;
  if (style.open && style.loose !== undefined) return style;
  let P = LEGACY.get(style);
  if (!P) {
    const ag = clamp(style.aggr == null ? 1 : +style.aggr || 1, 0.5, 1.6), ti = clamp((+style.tight || 0) / 0.03, -1.5, 1.5);
    P = mkP({ id: 'legacy', title: '보통', desc: '', loose: 1 - 0.12 * ti, call: 1 - 0.12 * ti, b3: clamp(ag, 0.5, 1.5), bluff: clamp(ag, 0.6, 1.4),
      cbet: clamp(0.6 + 0.4 * ag, 0.8, 1.2), raise: clamp(ag, 0.7, 1.3), callMargin: 0.008 * ti });
    LEGACY.set(style, P);
  }
  return P;
}

/* ───────────── 판 읽기: 공개 정보만으로 모두의 레인지를 따라간다 ─────────────
 * 추적기 T 는 hand.history 를 처음부터 다시 따라가며(공개 정보만) 좌석마다 "들고 있을 법한 패"의 가중치를 고친다.
 *   프리플랍: 169종 가중치 w169[seat].  행동 하나마다 "뼈대 전략이라면 그 패로 그 행동을 할 빈도"를 곱한다(그 사람의 공개 통계로 폭을 보정).
 *   플랍 이후: 1326 조합 가중치 w[seat].  그 사람 레인지 안에서의 순위(위에서 몇 %)와 드로 여부로 베팅·콜·레이즈·체크의 빈도를 어림해 곱한다.
 * 남의 패(player.cards)와 덱은 읽지 않는다. 내 레인지도 같은 방식으로 따라간다(남들이 보는 나). */
const gauss = rng => (rng() + rng() + rng() - 1.5) * 2;      // 평균 0, 표준편차 약 1
const PLAN = new WeakMap();        // hand → 좌석별 "이번 판의 기분"(판 내내 유지되는 난수). 거리마다 마음이 바뀌지 않게 한다
function planOf(hand, seat, rng) {
  let m = PLAN.get(hand);
  if (!m) PLAN.set(hand, m = []);
  return m[seat] || (m[seat] = { trap: rng(), bluffy: rng(), size: rng() });
}
/* 보드의 성격: wet(드로가 많은 정도 0~1), paired, top(가장 높은 랭크), scare(막 깔린 카드가 겁나는 카드인가) */
function texture(board, nb) {
  const sc = [0, 0, 0, 0]; let mask = 0, paired = false, top = 0;
  for (let i = 0; i < nb; i++) { const c = board[i], r = c % 13; sc[(c / 13) | 0]++; if (mask & (1 << r)) paired = true; mask |= 1 << r; if (r > top) top = r; }
  const ms = Math.max(sc[0], sc[1], sc[2], sc[3]);
  const flushy = ms >= 3 ? 1 : ms === 2 && nb < 5 ? 0.5 : 0;
  let near = 0, last = -9;
  for (let r = 0; r < 13; r++) if (mask & (1 << r)) { if (r - last <= 2) near++; last = r; }
  const conn = clamp(near / 2, 0, 1), lc = board[nb - 1], lr = lc % 13;
  let scare = false;
  if (nb > 3) {
    let prevTop = 0; for (let i = 0; i < nb - 1; i++) prevTop = Math.max(prevTop, board[i] % 13);
    scare = (lr > prevTop && lr >= 9) || sc[(lc / 13) | 0] === 3;
  }
  return { wet: clamp(flushy * 0.6 + conn * 0.5, 0, 1), paired, top, scare, mono: ms >= 3 };
}

/* 작업 공간. 한 번에 한 판(가장 최근에 판단을 요청한 판)이 쓴다. 다른 판이 끼어들면 그 판의 추적기를 처음부터 다시 만든다. */
const WS = { w169: [], w: [], sc: [null, 0, 0, 0].map(x => x === null ? null : { score: new Int32Array(1326), ord: new Int16Array(1326), draw: new Uint8Array(1326), m: 0, tex: null }) };
let OWNER = null;
const TR = new WeakMap();
const KEY = new Float64Array(1326), STAMP = new Int32Array(52), REST = new Uint8Array(52);
const SCR = [null, null, null, null, null, [0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]];
const B_SUIT = [0, 0, 0, 0];
let stamp = 0;
/* 드로: 0 없음, 1 것샷, 2 플러시 드로·양방 스트레이트 드로, 3 둘 다 */
function drawOf(a, b, bMask) {
  const sa = (a / 13) | 0, sb = (b / 13) | 0;
  const fd = B_SUIT[sa] + 1 + (sb === sa ? 1 : 0) === 4 || (sb !== sa && B_SUIT[sb] + 1 === 4);
  const mask = bMask | (1 << (a % 13)) | (1 << (b % 13));
  let sd = 0;
  if (STR[mask] < 0) for (let r = 0; r < 13; r++) { const bit = 1 << r; if (!(mask & bit) && STR[mask | bit] >= 0 && STR[bMask | bit] < 0) sd++; }
  return fd && sd ? 3 : fd || sd >= 2 ? 2 : sd ? 1 : 0;
}
function pickCum(cum, m, x) { let lo = 0, hi = m - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] > x) hi = mid; else lo = mid + 1; } return lo; }

/* 그 사람의 공개 통계 → 평균 대비 배율(추적 모형이 그 사람의 레인지 폭을 가늠할 때 쓴다) */
function popMods(nt) {
  return { nt,
    loose: clamp(nt.pfr / BASE.pfr, 0.55, 3.6), call: clamp((nt.vpip - nt.pfr + 0.03) / (BASE.vpip - BASE.pfr + 0.03), 0.55, 3.5),
    v3: clamp(nt.threeBet / BASE.tb, 0.5, 5), b3: clamp(nt.threeBet / BASE.tb, 0.5, 5),
    limp: 0, limpX: 0.16, complete: 0.3,
    air: clamp(0.5 * nt.bet / BASE.bet + 0.5 * nt.af / BASE.af, 0.5, TUNE.airMax),          // 레이즈의 허공 몫(거리 구분 없이)
    airS: nt.betSt.map((b, k) => k ? clamp(Math.min(b / BASE.betS[k], 0.5 * nt.bet / BASE.bet + 0.5 * nt.af / BASE.af), 0.5, TUNE.airMax) : 1),          // 먼저 베팅할 때의 허공 몫: 그 거리에서 평소 얼마나 자주 베팅하는가
 sticky: clamp((1 - nt.fold) / (1 - BASE.fold), 0.7, 1.6),
  };
}
const MODS = new WeakMap();        // 판마다 한 번만 읽는 상대 성향(판 도중에 통계가 바뀌어도, 추적기를 다시 만들어도 같은 값을 쓴다)
function newTracker(hand) {
  const n = hand.n, ps = hand.players;
  let mods = MODS.get(hand); if (!mods) MODS.set(hand, mods = (hand.notes0 || ps.map(notes)).map(popMods));
  while (WS.w169.length < n) { WS.w169.push(new Float32Array(169)); WS.w.push(new Float32Array(1326)); }
  const T = { hand, n, k: 0, st: 0, w169: WS.w169, w: WS.w, sc: [null, null, null, null], expanded: false,
    pos: new Array(n).fill(0), ex: new Array(n).fill(0), postIdx: new Array(n).fill(0), inH: ps.map(p => !!p.inHand), count: 0,
    sbSeat: hand.sbDead ? -1 : hand.sbSeat, mods, stack: hand.startChips,
    bet: new Array(n).fill(0), put: new Array(n).fill(0), folded: new Array(n).fill(false), allIn: new Array(n).fill(false),
    moved: new Array(n).fill(false), chk: new Array(n).fill(false), lvl: new Array(n).fill(0), limped: new Array(n).fill(false), calledLvl: new Array(n).fill(0), baseW: new Array(n).fill(0.3),
    pot: 0, cur: hand.bb, prevCur: 0, rz: 0, limpers: 0, callers: 0, agg: -1, ini: -1, lastAdd: 0, pure: true, ante: hand.ante || 0 };
  if (T.ante) { T.put[hand.bbSeat] += T.ante; T.pot += T.ante; }      // 빅 블라인드 앤티: 이미 팟에 들어간 죽은 돈
  for (let s = 0; s < n; s++) { WS.w169[s].fill(1); if (T.inH[s]) T.count++; }
  let i = 0;
  for (let k = 1; k <= n; k++) { const s = (hand.bbSeat + k) % n; if (T.inH[s]) { const q = 5 - T.count + i++; T.pos[s] = Math.max(0, q); T.ex[s] = Math.max(0, -q); } }      // ex = 5인보다 많을 때 HJ 앞으로 몇 자리나 더 이른가
  i = 0;
  for (let k = 1; k <= n; k++) { const s = (hand.dealer + k) % n; if (T.inH[s]) T.postIdx[s] = i++; }
  return T;
}
function tracker(hand) {
  let T = TR.get(hand);
  if (!T || OWNER !== T) { T = newTracker(hand); TR.set(hand, T); OWNER = T; }
  const H = hand.history;
  while (T.k < H.length) step(T, H[T.k++]);
  if (hand.street > T.st) advance(T, hand.street);
  return T;
}
function advance(T, st) {
  T.ini = T.agg; T.agg = -1; T.st = st;
  T.bet.fill(0); T.moved.fill(false); T.chk.fill(false);
  T.cur = 0; T.prevCur = 0; T.rz = 0; T.lastAdd = 0;
  if (!T.expanded) {               // 프리플랍 레인지(169종)를 조합(1326)으로 편다
    T.expanded = true;
    for (let s = 0; s < T.n; s++) { if (!T.inH[s]) continue; const W = T.w[s], C = T.w169[s]; for (let i = 0; i < 1326; i++) W[i] = C[CCLS[i]]; }
  }
}
/* 남은 사람 모두의 칩보다 크게 올렸는가: 제 칩이 남아 있어도 받는 쪽에게는 올인이다 */
function covers(T, s, to) { for (let o = 0; o < T.n; o++) if (o !== s && T.inH[o] && !T.folded[o] && !T.allIn[o] && T.stack[o] - T.put[o] + T.bet[o] > to) return false; return true; }
/* 그 사람이 이기면 가져갈 수 있는 팟(남이 낸 칩은 자기 칩만큼까지만 센다) */
function winnable(T, s) { let v = 0; for (let o = 0; o < T.n; o++) v += Math.min(T.put[o], T.stack[s]); return v; }
function step(T, h) {
  const s = h.seat;
  if (h.type === 'sb' || h.type === 'bb') { T.bet[s] = h.to; T.put[s] += h.amount; T.pot += h.amount; if (h.allIn) T.allIn[s] = true; return; }
  if (h.street > T.st) advance(T, h.street);
  if (h.type !== 'fold') { if (h.street === 0) updatePre(T, s, h); else updatePost(T, s, h); }
  if (h.type === 'fold') T.folded[s] = true;
  else if (h.type === 'check') T.chk[s] = true;
  else {
    T.pot += h.amount; T.put[s] += h.amount; T.bet[s] = h.to; const jam = h.allIn || h.type === 'raise' && covers(T, s, h.to); if (jam) T.allIn[s] = true;
    if (h.type === 'raise') {
      T.rz++; T.prevCur = T.cur; T.cur = h.to; T.agg = s; T.lastAdd = h.amount; T.callers = 0;
      if (h.street === 0) { T.lvl[s] = T.rz; if (!jam) T.pure = false; }
    } else if (h.street === 0) {
      if (T.rz === 0) { T.limpers++; T.limped[s] = true; } else { T.callers++; T.calledLvl[s] = T.rz; }
      if (!jam) T.pure = false;
    }
  }
  T.moved[s] = true;
}

/* ───────────── 프리플랍 표 (pre.js) ─────────────
 * 8명 판과 둘만 앉은 판의 깊이별 표(4~100BB, 빅 블라인드 앤티가 있는 판 · 없는 판). 학습 자료의 표를 옮긴 것이고 이 프로그램이 푼 것이 아니다.
 * 표는 "그 행동을 절반 넘게 하는 패"만 적혀 있어 섞어 치는 빈도는 없다: 두 깊이 사이는 로그 눈금으로 섞고, 성격과 상대 통계는 폭을 줄이고 늘리는 데 쓴다.
 * 자리는 뒤에 남은 사람 수로 맞춘다(0 UTG … 5 BTN · 6 SB · 7 BB). 5인 테이블의 맨 앞자리는 8명 판의 HJ 와 같고, 9인의 맨 앞자리는 UTG 표를 조금 좁혀 쓴다.
 * 표에 없는 상황(림퍼가 있는 판, 콜드 4벳, 여럿이 얽힌 판 …)과 올인을 받는 판단은 아래의 옛 차트와 승률 계산이 맡는다. pre.js 가 없으면 전부 옛 차트로 친다. */
const PT = root.PRE_T || (function () { try { return typeof require === 'function' ? require('./pre.js') : null; } catch (e) { return null; } })();
let PTAB = null, NASH = null;
const K_OPEN = 0, K_VSOPEN = 1, K_VSLIMP = 2, K_VS3 = 3, K_SQZ = 4, K_LIMPR = 5;
(function () {
  if (!PT || !PT.T) { if (typeof console !== 'undefined') console.warn('engine.js: 프리플랍 표(js/pre.js)를 찾지 못해 옛 차트로 칩니다.'); return; }
  const A64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+/', dec = new Uint8Array(128);
  for (let i = 0; i < 64; i++) dec[A64.charCodeAt(i)] = i;
  PTAB = {};
  for (const key in PT.T) {
    const o = PT.T[key], d = Object.keys(o).map(Number).sort((a, b) => a - b), r = {};
    for (const D of d) r[D] = o[D].map(x => { const c = new Uint8Array(169), s = x[5]; for (let i = 0; i < 169; i++) c[i] = dec[s.charCodeAt((i / 3) | 0)] >> (2 * (i % 3)) & 3; return { k: x[0], h: x[1], v: x[2], size: x[3], os: x[4], c }; });
    PTAB[key] = { d, r };
  }
  if (PT.N) {
    const bits = s => { const c = new Uint8Array(169); for (let i = 0; i < 169; i++) c[i] = dec[s.charCodeAt((i / 6) | 0)] >> (i % 6) & 1; return c; };
    const d = Object.keys(PT.N).map(Number).sort((a, b) => a - b), j = {}, c = {};
    for (const D of d) { j[D] = PT.N[D].j.map(bits); c[D] = {}; for (const k in PT.N[D].c) c[D][k] = bits(PT.N[D].c[k]); }
    NASH = { d, j, c };
  }
})();
/* 마지막 preStrategy 가 표로 정했는가(on), 그 레이즈의 크기(size BB, 0 = 올인뿐), 상대가 올렸다고 표가 가정한 크기(os), 패마다 올인으로 올리는 빈도(J ≤ SR) */
const TAB = { on: false, size: 0, os: 0, J: new Float32Array(169) };
function tabRow(rows, kind, h, v, lim) {
  let best = null, bd = 1e9;
  if (rows) for (const r of rows) { if (r.k !== kind) continue; const d = Math.abs(r.h - h) * 3 + (v < 0 ? 0 : Math.abs(r.v - v)); if (d < bd) { bd = d; best = r; } }
  return bd <= lim ? best : null;
}
const braket = (d, x) => { let i = 0; while (i < d.length - 2 && d[i + 1] <= x) i++; return i; };
/* 그 깊이의 표에서 (상황, 내 자리, 상대 자리)에 가장 가까운 줄을 찾아 SR · SC · TAB.J 를 채운다. 위아래 깊이에 다 있으면 섞는다. 없으면 false */
function tabFill(key, eff, kind, h, v, lim) {
  const V = PTAB[key]; if (!V) return false;
  const d = V.d, i = braket(d, eff); let a = tabRow(V.r[d[i]], kind, h, v, lim), b = tabRow(V.r[d[i + 1]], kind, h, v, lim), t = clamp(Math.log(eff / d[i]) / Math.log(d[i + 1] / d[i]), 0, 1);
  if (!a && !b) return false;
  if (!a) { if (t < 0.34) return false; a = b; } else if (!b) { if (t > 0.66) return false; b = a; }      // 한쪽 깊이에만 있는 줄은 그 깊이 가까이에서만 쓴다
  const ca = a.c, cb = b.c, J = TAB.J, u = 1 - t;
  for (let k = 0; k < 169; k++) { const x = ca[k], y = cb[k]; SR[k] = (x >= 2 ? u : 0) + (y >= 2 ? t : 0); SC[k] = (x === 1 ? u : 0) + (y === 1 ? t : 0); J[k] = (x === 3 ? u : 0) + (y === 3 ? t : 0); }
  const near = t < 0.5 ? a : b, far = t < 0.5 ? b : a;
  TAB.size = near.size || (near === far ? 0 : t > 0.25 && t < 0.75 ? far.size : 0); TAB.os = near.os || far.os; TAB.on = true;
  return true;
}
/* 레인지 out 의 폭을 k 배로: 줄일 때는 order 의 뒤(나쁜 패)부터 덜어 내고, 늘릴 때는 order 의 앞(좋은 패)부터 채운다. used[c] 는 그 패가 이미 다른 행동에 쓰인 빈도 */
function scaleBy(out, k, order, used) {
  if (k > 0.995 && k < 1.005) return;
  let m = massOf(out); const target = m * k;
  if (k < 1) for (let i = order.length - 1; i >= 0 && m > target + 1e-6; i--) { const c = order[i]; if (out[c] <= 0) continue; const n = CLS_N[c], cut = Math.min(out[c], (m - target) / n); out[c] -= cut; m -= cut * n; }
  else for (let i = 0; i < order.length && m < target - 1e-6; i++) { const c = order[i], cap = used ? 1 - used[c] : 1; if (out[c] >= cap) continue; const n = CLS_N[c], g = Math.min(cap - out[c], (target - m) / n); out[c] += g; m += g * n; }
}
const TV = new Float32Array(169), TBL = new Float32Array(169);
/* 리레이즈 레인지 SR 을 값(위쪽)과 블러프(나머지)로 갈라 각각 kv · kb 배로. 블러프를 늘릴 때는 콜하던 패의 아래쪽을 돌려쓴다(콜할 패가 없으면 오픈 서열에서) */
function scaleRaise(kv, kb, top) {
  for (let k = 0; k < 169; k++) { const v = PCT_MID[k] <= top; TV[k] = v ? SR[k] : 0; TBL[k] = v ? 0 : SR[k]; }
  scaleBy(TV, kv, PRE_RANK, TBL);
  if (kb < 1) for (let k = 0; k < 169; k++) TBL[k] *= kb;
  else if (kb > 1.005) {
    let add = massOf(TBL) * (kb - 1);
    for (let i = CALL_ORDER.length - 1; i >= 0 && add > 1e-6; i--) { const c = CALL_ORDER[i]; if (SC[c] <= 0 || TV[c] + TBL[c] >= 1) continue; const n = CLS_N[c], g = Math.min(SC[c], 1 - TV[c] - TBL[c], add / n); TBL[c] += g; SC[c] -= g; add -= g * n; }
    for (let i = 0; i < 169 && add > 1e-6; i++) { const c = PRE_RANK[i]; if (PCT_MID[c] <= top || TV[c] + TBL[c] + SC[c] >= 1) continue; const n = CLS_N[c], g = Math.min(1 - TV[c] - TBL[c] - SC[c], add / n); TBL[c] += g; add -= g * n; }
  }
  const J = TAB.J, all = TAB.size <= 0;
  for (let k = 0; k < 169; k++) { const r = Math.min(1, TV[k] + TBL[k]); SR[k] = r; J[k] = all ? r : Math.min(J[k], r); if (SC[k] > 1 - r) SC[k] = 1 - r; }
}
const tpos = (T, s) => 3 + T.pos[s] - T.ex[s];
function nashFill(out, arr, eff, pick) {
  const d = NASH.d, i = braket(d, eff), a = pick(arr[d[i]]), b = pick(arr[d[i + 1]]); if (!a || !b) return false;
  const t = clamp((eff - d[i]) / (d[i + 1] - d[i]), 0, 1);
  for (let k = 0; k < 169; k++) out[k] = a[k] * (1 - t) + b[k] * t;
  return true;
}
const NASH_TOP = 9.5;                // 앤티가 있는 판에서 이 깊이(BB) 이하는 올인 아니면 폴드(표의 균형)
function tabStrategy(c, M, T) {
  const TU = TUNE, eff = c.eff, key = (c.hu ? 'h' : '') + (T.ante > 0 ? 'a' : 'n'), h = tpos(T, c.seat), h0 = Math.max(0, h), early = h < 0 ? Math.pow(0.88, -h) : 1;
  if (c.rz === 0) {
    if (c.toCall > 0 && !c.limpers && c.pos < 4) {             // 처음 여는 자리
      if (!(c.isSB ? TU.tSB : TU.tOpen)) return null;
      if (eff <= NASH_TOP) {
        if (!TU.tNash || !(T.ante > 0) || !NASH || !nashFill(SR, NASH.j, eff, a => a[Math.min(6, h0)])) return null;
        scaleBy(SR, clamp(M.loose, 0.6, 1.5) * early, JAM_ORDER); TAB.J.set(SR); TAB.size = 0; TAB.os = 0; TAB.on = true;
        return 'jam';
      }
      if (!tabFill(key, eff, K_OPEN, h0, -1, 0)) return null;
      const lim = c.isSB ? 0 : M.limp * (c.pos === 0 ? 1 : c.pos === 1 ? 0.8 : 0.55), kl = M.loose * TU.open * TU.tabOpen * early;
      if (c.isSB) { scaleBy(SC, clamp(Math.pow(M.loose, 0.7) * Math.pow(M.call, 0.3), 0.6, 1.4), PRE_RANK, SR); if (TU.sbLimp !== 1) scaleBy(SC, TU.sbLimp, PRE_RANK, SR); }
      else if (lim > 0 || M.limpX > 0) { TV.set(SR); scaleBy(TV, kl * (1 + M.limpX / Math.max(0.05, massOf(SR) / 1326)), PRE_RANK); }
      scaleBy(SR, kl * (1 - lim), PRE_RANK, c.isSB ? SC : null);
      if (!c.isSB && (lim > 0 || M.limpX > 0)) for (let k = 0; k < 169; k++) SC[k] = Math.max(0, TV[k] - SR[k]);
      const J = TAB.J, all = TAB.size <= 0; for (let k = 0; k < 169; k++) { if (all || J[k] > SR[k]) J[k] = SR[k]; if (SC[k] > 1 - SR[k]) SC[k] = 1 - SR[k]; }
      return all ? 'jam' : 'open';
    }
    if (c.toCall <= 0 && c.sbLimp && c.limpers === 1) {       // 스몰 블라인드의 림프를 받은 빅 블라인드
      if (!TU.tLimp || !tabFill(key, eff, K_VSLIMP, 7, 6, 0)) return null;
      SC.fill(0); scaleRaise(Math.pow(M.loose, 0.8), M.loose * Math.pow(M.b3, 0.3), 0.12);
      return TAB.size <= 0 ? 'jam' : 'iso';
    }
    return null;
  }
  if (c.raiser < 0) return null;
  const v = Math.max(0, tpos(T, c.raiser));
  if (c.rz === 1) {
    if (c.limpers > (c.myLimp ? 1 : 0)) return null;
    const rk = T.mods[c.raiser].loose;
    if (c.myLimp) {                                            // 림프한 스몰 블라인드가 빅 블라인드의 레이즈를 받았다
      if (!TU.tLimp || !c.isSB || c.callers || v !== 7 || !tabFill(key, eff, K_LIMPR, 6, 7, 0)) return null;
      const sz = TAB.os > 0 ? clamp(TAB.os / Math.max(2, c.sizeBB), 0.5, 1.25) : 1;
      scaleBy(SC, clamp(M.call * Math.pow(sz, 1.3), 0.4, 1.5), CALL_ORDER, SR); scaleRaise(M.v3, M.b3, 0.1);
      return TAB.size <= 0 ? 'jam' : '3bet';
    }
    if (c.callers > 1 || !(c.pos === 4 ? TU.tBB : TU.tCold)) return null;
    if (!(T.ante > 0) && eff > 17 && eff < 28) return null;      // 앤티 없는 20~25BB: 표의 작은 3벳은 이 깊이에서 뒤를 살리지 못한다(대국으로 확인) → 올인 중심의 옛 표
    if (!(c.callers ? tabFill(key, eff, K_SQZ, h0, v, 7) : tabFill(key, eff, K_VSOPEN, h0, v, h0 >= 6 ? 2 : 5))) return null;
    const sz = TAB.os > 0 ? clamp(TAB.os / Math.max(2, c.sizeBB), 0.45, 1.25) : 1;
    scaleBy(SC, clamp(M.call * TU.call * Math.pow(rk, 0.5) * Math.pow(sz, 1.3) * early * (c.pos === 4 ? TU.tabBB : TU.tabCall), 0.2, 1.6), CALL_ORDER, SR);
    scaleRaise(M.v3 * TU.v3 * Math.pow(rk, 0.8), M.b3 * TU.b3 * Math.pow(rk, 0.3) * Math.pow(sz, 0.7) * early, 0.075);
    return TAB.size <= 0 ? 'jam' : c.callers ? 'squeeze' : '3bet';
  }
  if (c.rz === 2 && c.myLvl === 1 && !c.callers) {            // 내가 연 판에 3벳을 맞았다
    if (!TU.t3 || !tabFill(key, eff, K_VS3, h0, v, 6)) return null;
    const rk = T.mods[c.raiser].v3, sz = TAB.os > 0 ? clamp(TAB.os / Math.max(4, c.sizeBB), 0.5, 1.3) : 1;
    scaleBy(SC, clamp(Math.pow(M.call, 0.6) * Math.pow(rk, 0.5) * Math.pow(sz, 1.3) * TU.tab3, 0.3, 1.6), CALL3_ORDER, SR);
    scaleRaise(M.v3 * TU.v4 * Math.pow(rk, 0.9), M.b3 * TU.b4 * Math.pow(rk, 0.4), 0.05);
    return TAB.size <= 0 ? 'jam' : '4bet';
  }
  return null;
}

/* ───────────── 프리플랍 전략 ─────────────
 * preCtx: 추적기의 상태에서 그 좌석이 지금 맞닥뜨린 상황을 뽑는다(내 판단에도, 남의 행동을 해석할 때도 같은 것을 쓴다).
 * preStrategy: 그 상황에서 169종 각각의 레이즈 빈도 SR, 콜 빈도 SC 를 채우고 레이즈의 종류를 돌려준다. */
const CTX = {};
function preCtx(T, s) {
  const c = CTX, bb = T.hand.bb, left = T.stack[s] - T.put[s];
  let big = 0, behind = 0, liveN = 0, nAllIn = 0, mask = 0, rivals = 0;
  for (let o = 0; o < T.n; o++) {
    if (o === s || !T.inH[o] || T.folded[o]) continue;
    liveN++; if (T.stack[o] > big) big = T.stack[o];
    if (T.allIn[o]) { nAllIn++; if (T.pos[o] < T.pos[s]) mask |= 1 << T.pos[o]; } else { rivals++; if (!T.moved[o]) behind++; }
  }
  c.seat = s; c.pos = T.pos[s]; c.ex = T.ex[s]; c.isSB = T.sbSeat === s; c.hu = T.count === 2;
  c.rz = T.rz; c.toCall = Math.max(0, Math.min(T.cur - T.bet[s], left)); c.left = left; c.pot = winnable(T, s); c.price = c.toCall / (c.pot + c.toCall || 1);
  c.eff = Math.min(T.stack[s], big) / bb; c.behind = behind; c.liveN = liveN; c.nAllIn = nAllIn; c.mask = mask;
  c.limpers = T.limpers; c.sbLimp = T.limpers === 1 && T.sbSeat >= 0 && T.limped[T.sbSeat]; c.callers = T.callers;
  c.raiser = T.agg; c.rPos = T.agg >= 0 ? T.pos[T.agg] : -1;
  /* 올인을 받았거나, 받으면 내 칩이 다 들어가거나 거의 묶이는 큰 레이즈 */
  c.commit = T.agg >= 0 && c.toCall > 0 && !T.allIn[T.agg] && c.toCall < left && c.toCall >= 0.4 * left && c.toCall > 6 * bb;
  c.jamFaced = T.agg >= 0 && c.toCall > 0 && (T.allIn[T.agg] || c.toCall >= left || c.commit);
  c.pure = T.pure; c.callBB = Math.min(T.cur, T.stack[s]) / bb;
  c.myLvl = T.lvl[s]; c.myLimp = T.limped[s]; c.myCall = T.calledLvl[s] > 0; c.baseW = T.baseW[s];
  c.ip = T.agg >= 0 && T.postIdx[s] > T.postIdx[T.agg];
  c.sizeBB = T.cur / bb; c.canRaise = left > c.toCall && rivals > 0;
  return c;
}
const SR = new Float32Array(169), SC = new Float32Array(169), TA_ = new Float32Array(169), EQV = new Float32Array(169), EQW = new Float32Array(169);
const openWidth = c => c.hu ? TUNE.openHU : c.pos >= 3 ? (c.isSB ? TUNE.openSB : 0.58) : OPEN_W[c.pos] * Math.pow(0.86, c.ex || 0);      // 9인의 UTG 약 11%
const maxInto = (dst, src) => { for (let k = 0; k < 169; k++) if (src[k] > dst[k]) dst[k] = src[k]; };
const capInto = (dst, src, used) => { for (let k = 0; k < 169; k++) dst[k] = Math.min(src[k], 1 - used[k]); };
/* 빅 블라인드의 방어: 연 사람의 (추정) 레인지를 상대로 한 승률 × 실현율이 팟 오즈를 넘는 패는 콜 */
function oddsCall(out, c, T, M, adj) {
  eqAll(EQV, T.w169[c.raiser]);
  const need = c.price + TUNE.bbNeed + 0.03 * c.callers + 0.02 * c.behind - clamp(0.07 * (M.call - 1), -0.05, 0.12) - adj, ipb = c.ip ? 0.1 : 0;
  for (let k = 0; k < 169; k++) { const x = EQV[k] * Math.min(1.02, REAL[k] + ipb) - need; out[k] = Math.min(x >= 0.02 ? 1 : x <= -0.02 ? 0 : (x + 0.02) / 0.04, 1 - SR[k]); }
}
/* 올인(또는 그에 준하는 큰 레이즈)을 받았다: 표를 쓸 수 있는 꼴이면 푸시/폴드 균형표, 아니면 상대의 추정 레인지 상대로 팟 오즈 */
function vsJam(c, M, T) {
  const mod = T.mods[c.raiser];
  const tabs = PTAB && TUNE.tab, sane = mod.loose > 0.7 && mod.loose < 1.45, kc = M.call > 1 ? 1 + 0.3 * (M.call - 1) : 1 - 0.3 * (1 - M.call);
  if (tabs && T.ante > 0 && NASH && c.pure && c.nAllIn === 1 && c.mask > 0 && c.callBB <= NASH_TOP + 1 && sane && TUNE.tNash && nashFill(SC, NASH.c, c.callBB, a => a[Math.max(1, Math.min(7, tpos(T, c.seat))) * 8 + Math.max(0, Math.min(6, tpos(T, c.raiser)))])) scaleBy(SC, kc, JAM_ORDER);
  else if (c.pure && c.mask > 0 && c.callBB <= (tabs ? T.ante > 0 ? 0 : NASH_TOP : 20.5) && PFT && sane) pfFill(SC, c.callBB, (1 << c.pos) - 1 + c.mask, M.call > 1 ? 1 + 0.3 * (M.call - 1) : 1 - 0.3 * (1 - M.call));
  else {
    eqAll(EQV, T.w169[c.raiser]);
    if (c.nAllIn > 1) for (let o = 0; o < T.n; o++) {       // 올인한 사람이 여럿: 각각을 이길 확률의 곱으로 어림
      if (o === c.raiser || o === c.seat || !T.inH[o] || T.folded[o] || !T.allIn[o]) continue;
      eqAll(EQW, T.w169[o]); for (let k = 0; k < 169; k++) EQV[k] = Math.min(EQV[k], EQV[k] * EQW[k] * 1.3);
    }
    /* 아직 칩이 남은 사람의 큰 레이즈: 콜만 하고 남길 칩이 없으니 다 넣는 값으로 따진다 */
    const more = c.commit ? Math.max(0, Math.min(T.stack[c.raiser], T.stack[c.seat]) - T.put[c.raiser]) : 0, price = c.commit ? c.left / (c.pot + c.left + more) : c.price;
    const need = price + TUNE.jamNeed + 0.02 * c.behind + (M.callMargin || 0);
    const again = c.canRaise && c.behind + c.callers > 0;   // 뒤에 사람이 남았으면 아주 강한 패는 다시 올인해 고립시킨다
    for (let k = 0; k < 169; k++) {
      const x = EQV[k] - need, g = x >= 0.015 ? 1 : x <= -0.015 ? 0 : (x + 0.015) / 0.03;
      if (c.commit && c.canRaise || again && EQV[k] >= 0.62) SR[k] = g; else SC[k] = g;
    }
  }
  return 'jam';
}
/* ───────────── 토너먼트의 상금 (ICM) ─────────────
 * hand.icm = { prizes: [1위 상금, 2위 …], others: [이 테이블 밖에 남은 사람들의 칩] } 이 있으면(game.js 가 상금권이 가까울 때 붙인다) 칩을 다 걸거나 크게 거는
 * 판단을 칩이 아니라 상금 기대값(Malmuth-Harville: 칩 비율대로 1위를 뽑고, 남은 사람끼리 다시 2위를 뽑고 …)으로 따진다.
 * icmTax = 그 승부를 받으려면 칩으로 셈한 것보다 승률이 얼마나 더 있어야 하는가(0~0.3). 탈락하면 지금 순위의 상금만 받는다. 남은 사람이 12명을 넘으면 따지지 않는다. */
const ICM_N = 12, IST = new Float64Array(ICM_N), IUSED = new Uint8Array(ICM_N);
function icmEV(n, prizes, me) {
  const K = Math.min(prizes.length, n), st = IST; let total = 0; for (let i = 0; i < n; i++) total += st[i];
  if (!(st[me] > 0)) return prizes[n - 1] || 0;
  const rec = (k, S, p) => {
    let ev = p * st[me] / S * prizes[k];
    if (k + 1 < K) for (let j = 0; j < n; j++) { if (IUSED[j] || j === me || st[j] <= 0) continue; IUSED[j] = 1; ev += rec(k + 1, S - st[j], p * st[j] / S); IUSED[j] = 0; }
    return ev;
  };
  return rec(0, total, 1);
}
/* 좌석 me 가 vill 을 상대로 risk 를 더 걸어 gain 을 따내는 승부(이기면 vill 은 vcall 을 더 잃는다) */
function icmTax(hand, T, me, vill, risk, gain, vcall) {
  const I = hand.icm; if (!I || !I.prizes || !(risk > 0) || vill < 0 || vill === me) return 0;
  const memo = T.icmMemo || (T.icmMemo = new Map()), key = me + '|' + vill + '|' + Math.round(risk) + '|' + Math.round(gain) + '|' + T.k;
  if (memo.has(key)) return memo.get(key);
  let n = 0, im = -1, iv = -1; const st = IST;
  for (let o = 0; o < T.n && n < ICM_N; o++) { if (!T.inH[o]) continue; if (o === me) im = n; if (o === vill) iv = n; st[n++] = T.stack[o] - T.put[o]; }
  const base = n; for (let i = 0; i < I.others.length && n < ICM_N; i++) if (I.others[i] > 0) st[n++] = I.others[i];
  let tax = 0;
  if (im >= 0 && iv >= 0 && base + I.others.length <= ICM_N && n >= 2) {
    const a = st[im], b = st[iv], pot = T.pot;
    st[iv] = b + pot; const F = icmEV(n, I.prizes, im);
    st[im] = Math.max(0, a - risk); st[iv] = b + pot + Math.min(risk, a); const L = icmEV(n, I.prizes, im);
    st[im] = a + gain; st[iv] = Math.max(0, b - (vcall || 0));
    let W; if (st[iv] <= 0) { st[iv] = st[n - 1]; const m = iv === n - 1 ? im : im === n - 1 ? iv : im; W = icmEV(n - 1, I.prizes, m); } else W = icmEV(n, I.prizes, im);      // 상대가 탈락하면 한 사람 줄어든 판
    if (W > L + 1e-9) tax = clamp((F - L) / (W - L) - risk / (risk + gain), 0, 0.3);
  }
  memo.set(key, tax); return tax;
}
/* 프리플랍 레인지에 상금 판단을 입힌다: 올인을 받는 폭은 내 부담만큼 줄이고, 먼저 거는 폭은 내 부담만큼 줄이되 받아야 하는 상대의 부담만큼은 넓힌다(칩이 많을수록 밀어붙이기 좋다) */
function icmPre(c, T) {
  const hand = T.hand, me = c.seat, TU = TUNE;
  if (c.jamFaced) {
    const tax = icmTax(hand, T, me, c.raiser, c.commit ? c.left : c.toCall, c.pot, 0); if (tax <= 0.002) return;
    const k = clamp(1 - TU.icmCall * tax, 0.2, 1); scaleBy(SC, k, JAM_ORDER); scaleBy(SR, k, JAM_ORDER); return;
  }
  const w = clamp((32 - c.eff) / 16, 0, 1); if (w <= 0) return;      // 칩이 깊으면 한 번의 레이즈에 대회가 걸리지 않는다
  let v = -1, big = 0; for (let o = 0; o < T.n; o++) { if (o === me || !T.inH[o] || T.folded[o] || T.allIn[o]) continue; const x = T.stack[o] - T.put[o]; if (x > big) { big = x; v = o; } }
  if (v < 0) return;
  const risk = Math.min(c.left, big + T.bet[v] - T.bet[me]), mine = icmTax(hand, T, me, v, risk, T.pot + risk, risk), theirs = icmTax(hand, T, v, me, risk, T.pot + risk, risk);
  const k = 1 + (clamp((1 - TU.icmJam * mine) * (1 + TU.icmPush * theirs), 0.4, 1.4) - 1) * w;
  if (Math.abs(k - 1) < 0.01) return;
  scaleBy(SR, k, c.rz === 0 ? PRE_RANK : JAM_ORDER, SC); const J = TAB.J; if (TAB.on) for (let q = 0; q < 169; q++) if (J[q] > SR[q]) J[q] = SR[q];
  if (c.toCall > 0) scaleBy(SC, clamp(1 - TU.icmCall * 0.4 * mine * w, 0.4, 1), CALL_ORDER);
  for (let q = 0; q < 169; q++) if (SC[q] > 1 - SR[q]) SC[q] = 1 - SR[q];
}
function preStrategy(c, M, T) { const kind = preBase(c, M, T); if (T.hand.icm && TUNE.icm) icmPre(c, T); return kind; }
function preBase(c, M, T) {
  const TU = TUNE, eff = c.eff;
  SR.fill(0); SC.fill(0); TAB.on = false;
  if (c.jamFaced || c.rz >= 4) return vsJam(c, M, T);
  if (c.rz === 0 && c.toCall > 0 && c.toCall >= c.left) { fillOrder(SC, JAM_ORDER, clamp(1.35 - 1.6 * c.price, 0.5, 1) * 1326); return 'jam'; }      // 블라인드만큼도 안 남았다: 웬만하면 넣는다
  if (PTAB && TUNE.tab) { const kind = tabStrategy(c, M, T); if (kind) return kind; SR.fill(0); SC.fill(0); TAB.on = false; }
  if (c.rz === 0) {
    if (c.toCall <= 0) {                                     // 빅 블라인드의 선택권: 림퍼를 레이즈할 것인가
      const w = (c.sbLimp ? 0.34 : 0.14 / (1 + 0.3 * Math.max(0, c.limpers - 1))) * M.loose;
      if (eff <= PF_TOP) { fillOrder(SR, JAM_ORDER, w * 0.9 * 1326); return 'jam'; }
      fillPre(SR, w, 0.12); return 'iso';
    }
    if (eff <= PF_TOP && !c.limpers && c.pos < 4) { pfFill(SR, eff, (1 << c.pos) - 1, M.loose * Math.pow(0.9, c.ex || 0)); return 'jam'; }
    let w = openWidth(c) * M.loose * TU.open;
    if (eff < 40) w *= 0.88 + 0.12 * clamp((eff - 15) / 25, 0, 1);
    if (c.limpers) w *= Math.max(0.5, 0.85 - 0.13 * (c.limpers - 1));
    if (eff <= PF_TOP) { fillOrder(SR, JAM_ORDER, w * 0.75 * 1326); return 'jam'; }        // 짧은 스택으로 림퍼를 만났다
    const lim = c.limpers || c.isSB ? 0 : M.limp * (c.pos === 0 ? 1 : c.pos === 1 ? 0.8 : 0.55);   // 먼저 열 패 가운데 림프로 돌리는 몫
    fillPre(SR, w * (1 - lim), 0.1);
    if (c.limpers) { fillOrder(TA_, CALL_ORDER, (c.isSB ? 0.4 : 0.12 + 0.03 * Math.min(3, c.limpers)) * M.call * 1326, SR); SC.set(TA_); }
    else {
      const extra = c.isSB && !c.hu ? M.complete : lim > 0 || M.limpX > 0 ? M.limpX : 0;
      if (extra > 0 || lim > 0) { fillPre(TA_, w + extra, 0.1); for (let k = 0; k < 169; k++) SC[k] = Math.max(0, TA_[k] - SR[k]); }
    }
    return 'open';
  }
  if (c.rz === 1) {
    const rk = T.mods[c.raiser].loose;                       // 연 사람이 평균보다 얼마나 넓게 여는가(공개 통계)
    const sz = clamp((c.rPos === 3 ? 3 : 2.5) / Math.max(2, c.sizeBB), 0.45, 1.25);
    if (c.myLimp) {                                          // 림프했다가 레이즈를 맞았다
      fillPre(SR, 0.022 * M.v3 * rk, 0.2);
      fillOrder(TA_, CALL_ORDER, 0.09 * 1326 * M.call * sz * clamp(0.3 / Math.max(0.05, c.price), 0.5, 1.6), SR); SC.set(TA_);
      return eff <= 30 ? 'jam' : '3bet';
    }
    if (eff <= PF_TOP) {                                     // 짧은 스택: 다시 올인하거나 접는다
      const w = clamp(OPEN_W[Math.min(2, c.rPos)] * (c.rPos >= 3 ? 1.4 : 1) * rk * TU.reshove * Math.sqrt(11 / Math.max(4, eff)), 0.03, 0.65) * M.v3;
      fillOrder(SR, JAM_ORDER, w * 1326);
      if (c.pos === 4 && c.price <= 0.34) oddsCall(SC, c, T, M, -0.07);
      return 'jam';
    }
    const ch = VS_OPEN[c.pos * 5 + Math.min(3, c.rPos)] || VS_OPEN[5], shallow = eff <= 28;
    fillCut(SR, ch.v, M.v3 * TU.v3 * Math.pow(rk, 0.8) * (shallow ? 1.5 : 1) * (c.callers ? 0.95 : 1), JAM_ORDER);
    fillMix(TA_, ch.b, M.b3 * TU.b3 * Math.pow(rk, 0.3) * Math.pow(sz, 0.7) * (shallow ? 0.5 : 1) * (c.callers ? 0.8 : 1)); maxInto(SR, TA_);
    if (c.pos === 4 || !ch.c) oddsCall(SC, c, T, M, (shallow ? -0.03 : 0) - (c.pos === 4 ? 0 : 0.05));
    else {
      fillCut(TA_, ch.c, M.call * TU.call * Math.pow(rk, 0.5) * sz * (shallow ? 0.55 : eff < 50 ? 0.8 : 1) * (1 + 0.12 * c.callers), CALL_ORDER);
      capInto(SC, TA_, SR);
    }
    return shallow ? 'jam' : c.callers ? 'squeeze' : '3bet';
  }
  const rk = T.mods[c.raiser].v3;                            // 리레이즈한 사람이 평균보다 얼마나 자주 리레이즈하는가
  if (c.rz === 2) {
    if (c.myLvl === 1) {                                     // 내가 연 판에 3벳을 맞았다
      const jam = eff <= 45, ref = c.ip ? 0.35 : 0.3;
      fillCut(SR, FOUR_V, M.v3 * TU.v4 * Math.pow(rk, 0.9) * (jam ? 1.5 : 1), JAM_ORDER);
      if (!jam) { fillMix(TA_, FOUR_B, M.b3 * TU.b4 * Math.pow(rk, 0.4)); maxInto(SR, TA_); }
      const share = (c.ip ? TU.c3ip : TU.c3oop) * Math.pow(clamp(ref / Math.max(0.05, c.price), 0.5, 1.5), 1.3) * Math.pow(rk, 0.5) * Math.pow(M.call, 0.6) * (jam ? 0.5 : 1);
      fillOrder(TA_, CALL3_ORDER, Math.max(0, share * c.baseW * M.loose * 1326 - massOf(SR)), SR); SC.set(TA_);
      return jam ? 'jam' : '4bet';
    }
    fillCut(SR, COLD4_V, M.v3 * Math.pow(rk, 0.7), JAM_ORDER);
    fillCut(TA_, c.myCall ? SQZ_CALL : COLD_C3, Math.pow(M.call, 0.6) * Math.pow(clamp(0.3 / Math.max(0.05, c.price), 0.4, 1.6), 1.2) * Math.pow(rk, 0.5), null); capInto(SC, TA_, SR);
    return eff <= 50 ? 'jam' : '4bet';
  }
  if (c.myLvl === 2) {                                       // 내 3벳에 4벳을 맞았다
    fillCut(SR, FIVE_V, M.v3 * Math.pow(rk, 0.9) * (eff <= 60 ? 1.4 : 1), JAM_ORDER);
    fillMix(TA_, FIVE_B, M.b3); maxInto(SR, TA_);
    fillCut(TA_, CALL4, Math.pow(M.call, 0.5) * Math.pow(clamp(0.28 / Math.max(0.05, c.price), 0.4, 1.6), 1.3) * Math.pow(rk, 0.5) * (eff <= 60 ? 0.4 : 1), null); capInto(SC, TA_, SR);
  } else fillCut(SR, COLD5, M.v3 * Math.pow(rk, 0.7), JAM_ORDER);
  return 'jam';
}
/* 남이 한 프리플랍 행동 하나를 그 사람의 레인지에 반영한다 */
function updatePre(T, s, h) {
  const c = preCtx(T, s), W = T.w169[s], e = TUNE.eps;
  if (T.rz === 0 && h.type === 'raise') T.baseW[s] = c.toCall <= 0 ? 0.2 : openWidth(c);
  preStrategy(c, T.mods[s], T);
  if (h.type === 'raise' && TAB.on && TAB.size > 0) {        // 표에는 작게 올리는 패와 올인하는 패가 따로 있다: 어느 쪽이었는지에 따라 읽는다(사람은 표와 다르게 고르기도 하니 반대쪽도 조금 남긴다)
    const J = TAB.J, jam = h.allIn || h.to >= 0.6 * T.stack[s];
    for (let k = 0; k < 169; k++) { const j = J[k], r = SR[k] - j; W[k] *= e + (1 - e) * (jam ? j + 0.35 * r : r + 0.15 * j); }
  } else if (h.type === 'raise') for (let k = 0; k < 169; k++) W[k] *= e + (1 - e) * SR[k];
  else if (h.type === 'call') for (let k = 0; k < 169; k++) W[k] *= e + (1 - e) * SC[k];
  else for (let k = 0; k < 169; k++) W[k] *= e + (1 - e) * (1 - SR[k]);     // 체크(빅 블라인드): 레이즈할 패는 아니었다
}
/* 그 블라인드 단계에서 금액을 맞추는 단위: 빅 블라인드의 절반을 넘지 않는 가장 큰 "칩다운" 수(1 · 2.5 · 5 × 10ⁿ, 5의 배수).
 *   BB 20 → 10,  30·40 → 10,  60·80 → 25,  100~160 → 50,  200~400 → 100,  500~800 → 250,  1,000 → 500,  2,000 → 1,000 …
 * chip(팟을 나누는 최소 칩 단위)의 배수가 아니면 chip 을 쓴다(아주 작은 블라인드). */
const NICE = [1, 5, 10, 25];
function unitOf(bb, chip) {
  const lim = bb / 2; let u = 1;
  for (let m = 1; m <= 1e9; m *= 10) { let stop = false; for (const k of (m === 1 ? NICE : [5, 10, 25])) { const v = k * m; if (v > lim) { stop = true; break; } u = v; } if (stop) break; }
  chip = chip || 1;
  return u % chip === 0 ? u : chip;
}
/* 칩 더미가 자연스럽게 보이는 금액으로 다듬는다: 작을 땐 단위 하나(약 반 BB), 커질수록 그 2배 · 5배 · 10배 단위 */
function tidy(x, bb, u) {
  const step = x < 10 * bb ? u : x < 30 * bb ? 2 * u : x < 100 * bb ? 5 * u : 10 * u;
  return Math.max(step, Math.round(x / step) * step);
}
/* 올인은 받아 줄 수 있는 가장 큰 상대의 스택까지만 민다(그보다 많이 내밀어 봐야 돌려받는다) */
function coverTo(hand, seat, L) {
  let cover = 0;
  for (const o of hand.players) if (o.seat !== seat && o.inHand && !o.folded && !o.allIn && o.chips + o.bet > cover) cover = o.chips + o.bet;
  if (cover >= L.maxTo || cover <= 0) return L.maxTo;
  const u = unitOf(hand.bb, hand.chip), to = Math.max(L.minTo, Math.ceil(cover / u) * u);
  return to >= L.maxTo - hand.bb ? L.maxTo : to;
}
/* 상대 성향을 살짝 이용하는 층(프리플랍): 공개 통계(Engine.notes)만 보고, 정해진 폭 안에서만 움직인다.
 *   · 3벳에 유난히 잘 접는 사람이 열었으면 블러프 3벳을 늘리고(최대 1.8배), 잘 안 접으면 줄인다(최소 0.5배)
 *   · 뒤에 남은 사람들이 유난히 타이트하면 조금 더 넓게 연다(최대 1.15배) */
const XM = {};
function exploitPre(P, c, T, hand, seat) {
  const TU = TUNE, ad = P.adapt * TU.adapt;
  Object.assign(XM, P);
  if (ad <= 0) return XM;
  if (c.rz === 1 && c.raiser >= 0 && !c.myLimp) {
    const f = notes(hand.players[c.raiser]).foldTo3 / BASE.f3 - 1;
    XM.b3 = P.b3 * clamp(1 + TU.x3 * f * ad, 0.5, 1.8); XM.v3 = P.v3 * clamp(1 - 0.4 * f * ad, 0.9, 1.15);
  } else if (c.rz === 0 && !c.limpers && c.toCall > 0) {
    let v = 0, n = 0;
    for (let k = 1; k < T.n; k++) { const o = (seat + k) % T.n; if (!T.inH[o] || T.folded[o] || T.moved[o]) continue; v += notes(hand.players[o]).vpip; n++; }
    if (n) XM.loose = P.loose * clamp(1 + TU.xSteal * (1 - v / n / BASE.vpip) * ad, 0.92, 1.15);
  }
  return XM;
}
function preflop(hand, seat, P, L, rng, plan, T) {
  const me = hand.players[seat], bb = hand.bb, c = preCtx(T, seat), kind = preStrategy(c, exploitPre(P, c, T, hand, seat), T);
  const k = clsOf(me.cards[0], me.cards[1]), pct = PCT_MID[k], stack = me.chips + me.bet, toCall = L.toCall;
  let r = SR[k], cl = SC[k];
  if (!L.canRaise) { cl = Math.min(1, cl + r); r = 0; }
  const u = rng(), stake = clamp(toCall / stack, 0, 1), edge = Math.min(r + cl, 1 - r - cl);     // edge > 0: 섞어 치는 경계의 패
  if (u >= r + cl) {
    if (toCall <= 0) return { type: 'check', line: 'bb-check', easy: true };
    const near = edge > 0.02 || (c.rz >= 1 && pct < 0.12);
    return { type: 'fold', line: c.rz === 0 ? 'fold-pre' : c.jamFaced ? 'fold-allin' : c.rz === 1 ? 'fold-raise' : c.rz === 2 ? 'fold-3bet' : 'fold-4bet',
      easy: !near, hard: near ? 0.3 + 0.4 * stake : 0, stake: near ? stake * 0.6 : 0 };
  }
  if (u >= r) {
    if (toCall <= 0) return { type: 'check', line: 'bb-check', easy: true };
    const line = c.jamFaced ? 'call-allin' : c.rz === 0 ? (toCall <= bb / 2 ? 'complete' : 'limp') : c.rz === 1 ? 'call-raise' : c.rz === 2 ? 'call-3bet' : 'call-4bet';
    return { type: 'call', line, stake, hard: c.rz === 0 ? 0 : clamp(0.15 + (edge > 0.02 ? 0.3 : 0) + stake, 0, 0.9) };
  }
  /* 최상급 패로 가끔은 콜만 해서 숨는다 */
  if (c.rz === 1 && pct < 0.012 && !c.callers && c.eff > 60 && toCall > 0 && plan.trap < P.trap * 0.5) return { type: 'call', line: 'trap-call', tell: 'act', stake };
  let to, line;
  if (TAB.on && kind !== 'jam' && SR[k] > 0 && rng() < TAB.J[k] / SR[k]) { to = L.maxTo; line = c.rz === 0 ? 'push' : c.rz === 1 ? '3bet-jam' : '4bet-jam'; return finish(coverTo(hand, seat, L)); }
  if (TAB.on && kind !== 'jam' && TAB.size > 0) {             // 표가 정한 크기(상대가 표와 다르게 올렸으면 그 비율만큼 맞춘다)
    const f = c.rz >= 1 && TAB.os > 0 ? clamp(c.sizeBB / TAB.os, 0.85, 1.7) : 1;
    to = bb * TAB.size * f + (kind === 'squeeze' ? 0 : c.callers * hand.currentBet);
    line = kind === 'open' ? 'open' : kind === 'iso' ? 'iso' : kind === '4bet' ? (SR[k] < 0.999 && pct > 0.03 ? '4bet-bluff' : '4bet') : kind === 'squeeze' ? 'squeeze' : pct > 0.06 && c.rPos < 2 || pct > 0.11 ? '3bet-bluff' : '3bet';
    to = clamp(tidy(to, bb, unitOf(bb, hand.chip)), L.minTo, L.maxTo);
    if (to >= 0.42 * stack || L.maxTo - to < 3 * bb) { to = coverTo(hand, seat, L); line += '-jam'; }
    return finish(to);
  }
  if (kind === 'jam') { to = L.maxTo; line = c.rz === 0 ? 'push' : c.jamFaced ? 'reshove' : c.rz === 1 ? '3bet-jam' : c.rz === 2 ? '4bet-jam' : '5bet-jam'; }
  else if (kind === 'open') { to = bb * ((c.eff <= 32 ? 2 : c.isSB && !c.hu ? 3 : 2.5) + c.limpers + (c.limpers && c.isSB ? 0.5 : 0)); line = c.limpers ? 'iso' : 'open'; }
  else if (kind === 'iso') { to = bb * (c.sbLimp ? 3 : 3.5 + c.limpers); line = 'iso'; }
  else if (kind === '4bet') { to = hand.currentBet * (c.ip ? 2.2 : 2.5); line = SR[k] < 0.999 && pct > 0.03 ? '4bet-bluff' : '4bet'; }
  else { to = hand.currentBet * (c.ip ? 3 : 4) + c.callers * hand.currentBet; line = kind === 'squeeze' ? 'squeeze' : pct > 0.06 && c.rPos < 2 || pct > 0.11 ? '3bet-bluff' : '3bet'; }
  to = clamp(tidy(to, bb, unitOf(bb, hand.chip)), L.minTo, L.maxTo);
  if (kind === 'jam' || to >= 0.36 * stack || L.maxTo - to < 3 * bb) { to = coverTo(hand, seat, L); if (kind !== 'jam') line += '-jam'; }
  return finish(to);
  function finish(to) {
    const st2 = clamp((to - me.bet) / stack, 0, 1);
    return { type: 'raise', to, line, stake: c.rz >= 1 || to === L.maxTo ? st2 : 0, hard: c.rz >= 2 ? 0.4 : to === L.maxTo ? 0.5 : edge > 0.02 ? 0.2 : 0 };
  }
}

/* ───────────── 플랍 이후: 레인지 추적 ───────────── */
const nextStamp = () => { if (++stamp > 2e9) { stamp = 1; STAMP.fill(0); } return stamp; };
/* 그 거리의 공개 정보: 가능한 모든 조합의 족보 점수(score), 약한 것부터의 순서(ord), 드로 표지(draw), 보드 성격(tex).
 * draw 비트: 0~3 = 드로 세기, 4 = 백도어 플러시(플랍), 8 = 오버카드 둘 */
function buildStreet(T, st) {
  const X = WS.sc[st], board = T.hand.board, nb = st + 2, h = SCR[2 + nb], score = X.score, draw = X.draw, id = nextStamp();
  let bMask = 0, top = 0, m = 0;
  B_SUIT[0] = B_SUIT[1] = B_SUIT[2] = B_SUIT[3] = 0;
  for (let i = 0; i < nb; i++) { const c = board[i]; STAMP[c] = id; h[2 + i] = c; bMask |= 1 << (c % 13); B_SUIT[(c / 13) | 0]++; if (c % 13 > top) top = c % 13; }
  for (let i = 0; i < 1326; i++) {
    const a = CA[i], b = CB[i];
    if (STAMP[a] === id || STAMP[b] === id) { score[i] = -1; draw[i] = 0; continue; }
    h[0] = a; h[1] = b;
    const s = evalHand(h); score[i] = s; KEY[m++] = s * 2048 + i;
    let f = 0;
    if (nb < 5) { f = drawOf(a, b, bMask); if (nb === 3 && ((a / 13) | 0) === ((b / 13) | 0) && B_SUIT[(a / 13) | 0] === 1) f |= 4; if (a % 13 > top && b % 13 > top) f |= 8; }
    draw[i] = f;
  }
  KEY.subarray(0, m).sort();
  for (let q = 0; q < m; q++) X.ord[q] = KEY[q] % 2048;
  X.m = m; X.tex = texture(board, nb);
  return T.sc[st] = X;
}
/* 값으로 베팅하는 몫(레인지의 위에서부터)과 값 하나당 블러프의 비: 팟의 f 배 베팅이 콜하는 쪽을 무차별하게 만드는 비율 f/(1+f) 에서 출발 */
const valueFrac = (f, st) => clamp(0.5 / (1 + f) * (st === 1 ? 1.3 : st === 2 ? 1.15 : 1), 0.08, 0.6);
const bluffRatio = (f, st) => f / (1 + f) * TUNE.bl[st];
/* 남이 한 플랍 이후 행동 하나를 그 사람의 레인지에 반영한다. pr = 그 사람 레인지 안에서의 순위(0 = 가장 약함 … 1 = 가장 강함) */
function updatePost(T, s, h) {
  const st = h.street, X = T.sc[st] || buildStreet(T, st), W = T.w[s], ord = X.ord, m = X.m, D = X.draw, TU = TUNE, mod = T.mods[s], e = TU.eps;
  let tot = 0, cum = 0;
  for (let q = 0; q < m; q++) tot += W[ord[q]];
  if (!(tot > 0)) return;
  const pot = Math.max(1, winnable(T, s)), toCall = Math.max(0, Math.min(T.cur - T.bet[s], T.stack[s] - T.put[s])), early = st < 3;
  if (toCall <= 0) {
    const ini = T.ini === s, bet = h.type === 'raise';
    const toIni = T.ini >= 0 && T.ini !== s && !T.folded[T.ini] && !T.allIn[T.ini] && !T.moved[T.ini];
    if (!bet && toIni) return;                               // 앞 거리에 친 사람에게 넘기는 체크는 아무것도 말해 주지 않는다
    const f = bet ? h.amount / pot : ini ? 0.5 : 0.6, vf = valueFrac(f, st), low = TU.airCut, small = f <= 0.42;
    const pa = clamp(vf * 0.85 * f / (1 + f) * TU.mbl[st] / low * mod.airS[st] * (ini ? 1 : 0.7), 0.03, 0.62);
    const pm = small ? (ini && st === 1 ? 0.5 : 0.2) : 0.07, pd2 = early ? (ini ? 0.6 : 0.45) : 0, pd1 = early ? 0.28 : 0;
    const cv = st === 1 ? 0.3 : st === 2 ? 0.25 : 0.2;
    for (let q = 0; q < m; q++) {
      const i = ord[q], w = W[i]; if (w === 0) continue;
      const pr = (cum + 0.5 * w) / tot; cum += w;
      let x;
      if (pr >= 1 - vf) x = bet ? (small && pr > 0.93 ? 0.6 : 0.88) : 1 - cv;
      else { const d = D[i] & 3; x = pr < low ? pa : pm; if (d >= 2) { if (pd2 > x) x = pd2; } else if (d === 1 && pd1 > x) x = pd1; }
      W[i] = w * (bet ? e + (1 - e) * x : 1 - (1 - e) * x);
    }
    return;
  }
  const price = toCall / (pot + toCall), lvl = T.rz;
  const mdf = clamp(1 - Math.min(T.lastAdd, T.stack[s] - T.put[s] + T.bet[s]) / pot, 0.1, 0.95), dd = clamp(mdf * TU.kDef[st] * mod.sticky, 0.06, 0.97);
  const rf = TU.rf[st] * (lvl >= 2 ? 0.5 : 1);
  if (h.type === 'call') {
    const pRT = st === 3 ? 0.7 : 0.45, pd2 = early ? (price <= 0.34 ? 0.85 : 0.5) : 0, pd1 = early ? (price <= 0.26 ? 0.4 : 0.15) : 0, fl = Math.min(0.3, 0.05 * mod.sticky * mod.sticky);
    for (let q = 0; q < m; q++) {
      const i = ord[q], w = W[i]; if (w === 0) continue;
      const pr = (cum + 0.5 * w) / tot; cum += w;
      let x;
      if (pr >= 1 - rf) x = 1 - pRT;
      else if (pr >= 1 - dd) x = 1;
      else { const d = D[i] & 3, g = 1 - (1 - dd - pr) / 0.1; x = g > fl ? g : fl; if (d >= 2) { if (pd2 > x) x = pd2; } else if (d === 1 && pd1 > x) x = pd1; }
      W[i] = w * (e + (1 - e) * x);
    }
    return;
  }
  /* 레이즈: 레인지의 꼭대기 + 드로 조금 + 아주 드물게 맨손 */
  const air = (lvl >= 2 ? 0.006 : 0.03) * mod.air, dr = early ? (lvl >= 2 ? 0.08 : 0.3) : 0;
  const rf2 = Math.min(0.5, rf * (h.allIn ? 1.5 : 1) * (mod.air > 1 ? Math.sqrt(mod.air) : 1));
  for (let q = 0; q < m; q++) {
    const i = ord[q], w = W[i]; if (w === 0) continue;
    const pr = (cum + 0.5 * w) / tot; cum += w;
    let x;
    if (pr >= 1 - rf2) x = 1;
    else { const d = D[i] & 3; x = d === 3 ? dr * 1.5 : d === 2 ? dr : air; if (pr >= 1 - 2.2 * rf2) { const g = 1 - (1 - rf2 - pr) / (1.2 * rf2); if (g > x) x = g; } }
    W[i] = w * (e + (1 - e) * x);
  }
}

/* ───────────── 플랍 이후: 내 패와 레인지 견주기 ───────────── */
const CUMW = [0, 1, 2, 3].map(() => new Float64Array(1326)), PICK = new Int32Array(4), OTOT = new Float64Array(4), OCUM = new Float64Array(4);
/* 내 패가 상대들의 레인지를 상대로: ahead = 지금 앞서 있을 확률, eq = 끝까지 갔을 때의 승산(몬테카를로; 리버는 정확히),
 * block = 상대 레인지의 위쪽 topX 를 내 카드가 얼마나 막고 있는가(1 = 보통) */
function analyze(T, X, hand, seat, opps, rng, topX) {
  const me = hand.players[seat], a = me.cards[0], b = me.cards[1], board = hand.board, nb = board.length;
  const ord = X.ord, m = X.m, score = X.score, mi = CIDX[a * 52 + b], my = score[mi], k = Math.min(opps.length, 4);
  let ahead = 1, block = 1;
  for (let j = 0; j < k; j++) {
    const W = T.w[opps[j].seat], cum = CUMW[j]; let tot = 0, win = 0, raw = 0;
    for (let q = 0; q < m; q++) {
      const i = ord[q]; let w = W[i]; raw += w;
      if (w > 0) { const x = CA[i], y = CB[i]; if (x === a || x === b || y === a || y === b) w = 0; else { const s = score[i]; if (s < my) win += w; else if (s === my) win += 0.5 * w; } }
      tot += w; cum[q] = tot;
    }
    OTOT[j] = tot; ahead *= tot > 0 ? win / tot : 0.5;
    if (j === 0 && topX > 0 && raw > 0) {                  // 블로커: 상대 레인지 위쪽 topX 가운데 내 카드와 겹쳐 사라진 몫
      let acc = 0, gone = 0; const lim = raw * topX;
      for (let q = m - 1; q >= 0 && acc < lim; q--) { const i = ord[q], w = W[i]; if (w > 0) { acc += w; const x = CA[i], y = CB[i]; if (x === a || x === b || y === a || y === b) gone += w; } }
      block = acc > 0 ? clamp(gone / acc / 0.085, 0.3, 2.2) : 1;
    }
  }
  let eq = ahead;
  if (nb < 5) {
    const id0 = nextStamp(); let nr = 0;
    STAMP[a] = id0; STAMP[b] = id0; for (let i = 0; i < nb; i++) STAMP[board[i]] = id0;
    for (let c = 0; c < 52; c++) if (STAMP[c] !== id0) REST[nr++] = c;
    const need = 5 - nb, g = SCR[7], iters = Math.round(TUNE.mc * (k > 2 ? 0.6 : k > 1 ? 0.8 : 1));
    for (let i = 0; i < nb; i++) g[2 + i] = board[i];
    let sum = 0, cnt = 0;
    for (let it = 0; it < iters; it++) {
      const id = nextStamp(); let ok = true;
      for (let j = 0; j < k; j++) {
        const cum = CUMW[j], tot = OTOT[j]; let tries = 0, idx;
        if (!(tot > 0)) { ok = false; break; }
        do { idx = ord[pickCum(cum, m, rng() * tot)]; } while ((STAMP[CA[idx]] === id || STAMP[CB[idx]] === id) && ++tries < 8);
        if (tries >= 8) { ok = false; break; }
        STAMP[CA[idx]] = id; STAMP[CB[idx]] = id; PICK[j] = idx;
      }
      if (!ok) continue;
      for (let x = 0; x < need; x++) { let c; do { c = REST[(rng() * nr) | 0]; } while (STAMP[c] === id); STAMP[c] = id; g[2 + nb + x] = c; }
      g[0] = a; g[1] = b;
      const ms = evalHand(g);
      let res = 1;
      for (let j = 0; j < k; j++) {
        g[0] = CA[PICK[j]]; g[1] = CB[PICK[j]];
        const s = evalHand(g);
        if (s > ms) { res = 0; break; }
        if (s === ms) res = 0.5;
      }
      sum += res; cnt++;
    }
    if (cnt) eq = sum / cnt;
  }
  let below = 0;
  for (let lo = 0, hi = m; ;) { if (lo >= hi) { below = lo; break; } const mid = (lo + hi) >> 1; if (score[ord[mid]] < my) lo = mid + 1; else hi = mid; }
  return { eq, ahead, my, mi, block, made: below / m, draw: X.draw[mi] };
}
/* 남들이 보는 내 레인지를 상대 레인지에 견준다(한 번 훑기). R 에 문턱을 넣어 부르면 몫들을 채워 돌려준다:
 *   tot 내 레인지 전체,  vBig / vSmall 큰 / 작은 크기로 값 베팅할 만한 몫,  vRaise 값 레이즈할 만한 몫,
 *   b1 · b2 · b3 블러프 후보(좋은 드로 → 약한 드로·백도어 → 쇼다운 가치 없는 패),  ra 레인지끼리의 우열(0.5 = 대등),
 *   aMine 같은 잣대로 잰 내 패,  above 내 패보다 지키기 좋은 패의 몫(최소 방어 빈도용) */
const RS = { tBig: 2, tSmall: 2, tRaise: 2, tAir: 0.4, tot: 0, vBig: 0, vSmall: 0, vRaise: 0, b1: 0, b2: 0, b3: 0, ra: 0.5, aMine: 0, above: 0 };
const DRAW_BONUS = [0, 0.08, 0.25, 0.35];
function rangeStats(T, X, seat, opps, my, mi, st) {
  const R = RS, ord = X.ord, m = X.m, score = X.score, D = X.draw, Wm = T.w[seat], k = Math.min(opps.length, 4), river = st === 3;
  const W0 = T.w[opps[0].seat], W1 = k > 1 ? T.w[opps[1].seat] : null, W2 = k > 2 ? T.w[opps[2].seat] : null, W3 = k > 3 ? T.w[opps[3].seat] : null;
  let t0 = 0, t1 = 0, t2 = 0, t3 = 0, aMine = 1;
  for (let j = 0; j < k; j++) {
    const W = T.w[opps[j].seat]; let tot = 0, win = 0;
    for (let q = 0; q < m; q++) { const i = ord[q], w = W[i]; tot += w; const s = score[i]; if (s < my) win += w; else if (s === my) win += 0.5 * w; }
    if (j === 0) t0 = tot; else if (j === 1) t1 = tot; else if (j === 2) t2 = tot; else t3 = tot;
    aMine *= tot > 0 ? win / tot : 0.5;
  }
  const dvMine = aMine + (river ? 0 : DRAW_BONUS[D[mi] & 3]);
  let c0 = 0, c1 = 0, c2 = 0, c3 = 0, tot = 0, vBig = 0, vSmall = 0, vRaise = 0, b1 = 0, b2 = 0, b3 = 0, ra = 0, above = 0;
  const tBig = R.tBig, tSmall = R.tSmall, tRaise = R.tRaise, tAir = R.tAir;
  for (let q = 0; q < m; q++) {
    const i = ord[q], w0 = W0[i];
    let a = t0 > 0 ? (c0 + 0.5 * w0) / t0 : 0.5; c0 += w0;
    if (W1) { const w = W1[i]; a *= t1 > 0 ? (c1 + 0.5 * w) / t1 : 0.5; c1 += w; }
    if (W2) { const w = W2[i]; a *= t2 > 0 ? (c2 + 0.5 * w) / t2 : 0.5; c2 += w; }
    if (W3) { const w = W3[i]; a *= t3 > 0 ? (c3 + 0.5 * w) / t3 : 0.5; c3 += w; }
    const wm = Wm[i]; if (wm === 0) continue;
    tot += wm; ra += wm * a;
    const d = D[i], dr = d & 3;
    if (a >= tRaise) vRaise += wm;
    if (a >= tBig) vBig += wm; else if (a >= tSmall) vSmall += wm;
    else if (river) { if (a < 0.12) b1 += wm; else if (a < tAir) b2 += wm; }
    else if (dr >= 2) b1 += wm; else if (a < tAir) { if (dr === 1 || d & 12) b2 += wm; else b3 += wm; }
    if (a + (river ? 0 : DRAW_BONUS[dr]) > dvMine) above += wm;
  }
  R.tot = tot; R.vBig = vBig; R.vSmall = vSmall; R.vRaise = vRaise; R.b1 = b1; R.b2 = b2; R.b3 = b3; R.ra = tot > 0 ? ra / tot : 0.5; R.aMine = aMine; R.above = tot > 0 ? above / tot : 0.5;
  return R;
}
const MENU = [0.33, 0.5, 0.66, 0.75, 1, 1.25, 1.5];
const snap = f => { let best = MENU[0]; for (const x of MENU) if (Math.abs(x - f) < Math.abs(best - f)) best = x; return best; };

/* ───────────── 플랍 이후의 판단 ───────────── */
function postflop(hand, seat, P, L, rng, plan, T) {
  const ps = hand.players, me = ps[seat], bb = hand.bb, n = hand.n, st = hand.street, TU = TUNE;
  const pot = hand.potFor(seat), toCall = L.toCall, opps = [], actors = [];
  for (let k = 1; k < n; k++) { const o = ps[(seat + k) % n]; if (o.inHand && !o.folded) { opps.push(o); if (!o.allIn) actors.push(o); } }
  const nOpp = opps.length, X = T.sc[st] || buildStreet(T, st), tex = X.tex;
  /* 자리와 주도권: 버튼 왼쪽부터 행동하므로 그 순서의 마지막이면 포지션이 있다. 앞 거리에 마지막으로 친 사람이 주도권을 쥔다 */
  let last = -1, yet = 0;
  for (let k = 1; k <= n; k++) { const s = (hand.dealer + k) % n, o = ps[s]; if (o.inHand && !o.folded && !o.allIn) last = s; }
  for (const o of actors) if (!o.acted) yet++;
  const ip = last === seat, ini = T.ini === seat, io = T.ini >= 0 && !ini ? ps[T.ini] : null;
  const toIni = !!io && !io.folded && !io.allIn && !io.acted;
  let deep = 0; for (const o of actors) deep = Math.max(deep, o.chips + o.bet - me.bet);
  const eff = Math.max(0, Math.min(me.chips, deep)), spr = eff / Math.max(1, pot), start = me.chips + me.total;
  /* 상대 성향에 따른 작은 보정(공개 통계, 폭이 정해져 있다): 잘 접는 상대에겐 블러프를 조금 더, 안 접는 상대에겐 값 베팅을 조금 더 얇게 */
  let fo = 0, ag = 0;
  for (const o of opps) { const nt = notes(o); fo += nt.fold / BASE.fold - 1; ag += 0.5 * (nt.bet / BASE.bet + nt.af / BASE.af) - 1; }
  fo = fo / nOpp * P.adapt * TU.adapt; ag = ag / nOpp * P.adapt * TU.adapt;
  const xBluff = clamp(1 + TU.xBl * fo, 0.7, 1.35), xSticky = clamp(1 - TU.xSt * fo, 0.88, 1.12), xDefAll = clamp(1 + TU.xDef * ag, 0.85, 1.15);
  const multi = nOpp === 1 ? 1 : nOpp === 2 ? 0.45 : 0.2;
  const cont = f => clamp(TU.cont[st] * xSticky / (1 + f), 0.1, 0.95);       // 이 크기의 베팅을 상대가 받아 줄 몫
  const thrV = f => 1 - cont(f) / 2 - TU.early[st] + 0.04 * (nOpp - 1) + P.value + TU.vShift;
  const R = RS, lvl = hand.raises, unit = unitOf(bb, hand.chip);
  const betTo = (f, line, extra) => {                        // 팟의 f 배만큼 베팅/레이즈. 남는 칩이 어정쩡하면 올인
    let to = clamp(tidy(hand.currentBet + Math.max(hand.minRaise, (pot + toCall) * f * P.size), bb, unit), L.minTo, L.maxTo);
    if (L.maxTo - to < 0.35 * (pot + toCall + 2 * (to - hand.currentBet))) to = L.maxTo;
    if (to === L.maxTo) to = coverTo(hand, seat, L);
    return Object.assign({ type: 'raise', to, line, stake: clamp((to - me.bet) / start, 0, 1) }, extra);
  };

  /* ── 내 앞에 베팅이 없다 ── */
  T.eq = 0.5; T.made = 0.5; T.draw = 0;
  if (toCall <= 0) {
    if (!L.canRaise) return { type: 'check', line: 'check', easy: true };
    /* 크기: 마른 플랍은 작게(레인지 전체로), 젖은 보드와 턴·리버는 크게(양극단), 스택을 다 넣을 계획이면 남은 거리에 고르게 */
    let fS = 0.33, fB = st === 1 ? (spr <= 3 ? (tex.wet >= 0.55 ? 0.5 : 0.33) : tex.wet >= 0.6 ? 0.66 : tex.wet >= 0.3 ? 0.5 : 0.33) : st === 2 ? (tex.wet >= 0.5 ? 0.75 : 0.66) : plan.size > 0.5 ? 1 : 0.75;
    let over = false;
    if (st >= 2 && ini && nOpp === 1 && spr >= 1.6 && plan.size > 1 - P.over * (tex.scare ? 0.6 : 1.4)) { fB = st === 2 ? 1.25 : 1.5; over = true; }
    const geo = (Math.pow(1 + 2 * spr, 1 / (4 - st)) - 1) / 2;
    if (st === 3 ? spr <= 1.35 : geo > fB && geo <= 1.1) fB = st === 3 ? Math.max(fB, spr) : snap(geo);
    if (fB < fS) fS = fB;
    R.tBig = thrV(fB); R.tSmall = fB > fS ? thrV(fS) : R.tBig; R.tRaise = 2; R.tAir = st === 3 ? 0.3 : 0.42;
    const A = analyze(T, X, hand, seat, opps, rng, st === 3 ? cont(fB) : 0);
    rangeStats(T, X, seat, opps, A.my, A.mi, st);
    T.eq = A.eq; T.made = A.made; T.draw = A.draw & 3;
    const s = (st === 3 ? A.ahead : 0.5 * (A.ahead + A.eq)) + gauss(rng) * P.noise, dr = A.draw & 3;
    if (TU.debug) T.dbg = { s, ahead: A.ahead, eq: A.eq, tBig: R.tBig, tSmall: R.tSmall, fB, fS, vBig: R.vBig / R.tot, vSmall: R.vSmall / R.tot, b1: R.b1 / R.tot, b2: R.b2 / R.tot, b3: R.b3 / R.tot, ra: R.ra, aMine: R.aMine, ini, toIni, ip, spr };
    const X2 = st === 3 ? T.sc[2] : null, busted = !!X2 && (X2.draw[A.mi] & 3) >= 2 && A.my < 4 * CAT_DIV;      // 턴까지 쫓던 드로가 안 들어왔다
    if (s >= R.tBig) {
      const nuts = s >= R.tBig + 0.1;
      if (toIni && rng() >= TU.lead) return { type: 'check', line: 'check-to-raiser' };
      if (nuts && A.made >= 0.95 && tex.wet < 0.45 && nOpp === 1 && st < 3 && plan.trap < P.trap) return { type: 'check', line: 'trap', tell: 'act' };
      return betTo(fB, 'value', { hard: nuts ? 0.15 : 0.3, tell: nuts && rng() < P.act ? 'act' : undefined });
    }
    const pThin = (ip ? TU.thinIP : TU.thinOOP) * (toIni ? 0.15 : 1);
    if (s >= R.tSmall) {
      if (rng() < pThin) return betTo(fS, 'thin-value', { hard: 0.35 });
      return { type: 'check', line: toIni ? 'check-to-raiser' : 'check-medium' };
    }
    /* 블러프: 값 베팅할 몫에 크기가 정하는 비율만큼만, 드로·백도어·쇼다운 가치 없는 패의 차례로 채운다 */
    const aN = R.aMine, cls = st === 3 ? (aN < 0.12 ? 1 : aN < R.tAir ? 2 : 0) : dr >= 2 ? 1 : aN < R.tAir ? (dr === 1 || A.draw & 12 ? 2 : 3) : 0;
    if (cls && !toIni) {
      const mult = P.bluff * xBluff * multi * (ini ? (st === 1 ? P.cbet * (1 + 2 * TU.cRA * (R.ra - 0.5)) : 1) : TU.noIni) * (plan.bluffy < 0.5 ? 1.15 : 0.85);
      const Bb = R.vBig * bluffRatio(fB, st) * mult, Bs = R.vSmall * pThin * bluffRatio(fS, st) * mult, B = Bb + Bs;
      let p = cls === 1 ? B / (R.b1 || 1e-9) : cls === 2 ? (B - R.b1) / (R.b2 || 1e-9) : (B - R.b1 - R.b2) / (R.b3 || 1e-9);
      if (st === 3) p *= 0.6 + 0.4 * A.block;                // 상대가 콜할 패를 막고 있으면 더 자주
      if (p > 0 && rng() < p) {
        const line = st === 1 && ini ? 'cbet' : st < 3 && dr >= 2 ? 'semi-bluff' : ini ? 'barrel' : st === 3 && busted ? 'bluff-missed' : ip && yet === 0 ? 'stab' : st === 3 ? 'bluff' : 'probe';
        return betTo(B > 0 && rng() < Bb / B ? fB : fS, line, { hard: st === 3 ? 0.6 : 0.3 });
      }
    }
    return { type: 'check', line: toIni ? 'check-to-raiser' : 'check', easy: A.eq < 0.35 };
  }

  /* ── 베팅을 받았다 ── */
  const price = toCall / (pot + toCall), stake = clamp(toCall / start, 0, 1), allInCall = toCall >= me.chips;
  const canR = L.canRaise && lvl < 4;
  R.tRaise = TU.raiseV[st] + 0.04 * (lvl - 1) + 0.03 * (nOpp - 1); R.tBig = R.tSmall = 2; R.tAir = 0.15;
  const faced = Math.min(T.lastAdd, me.chips + me.bet), mdf = clamp(1 - faced / Math.max(1, pot), 0.05, 0.95);      // 내 칩보다 큰 베팅은 내 칩만큼의 베팅이다
  const A = analyze(T, X, hand, seat, opps, rng, st === 3 ? 0.4 : 0);
  rangeStats(T, X, seat, opps, A.my, A.mi, st);
  T.eq = A.eq; T.made = A.made; T.draw = A.draw & 3;
  const s = (st === 3 ? A.ahead : 0.5 * (A.ahead + A.eq)) + gauss(rng) * P.noise, dr = A.draw & 3;
  const fR = (ip ? 0.55 : 0.7) + (tex.wet > 0.5 && st < 3 ? 0.1 : 0);
  if (TU.debug) T.dbg = { s, ahead: A.ahead, eq: A.eq, tRaise: R.tRaise, price, mdf, above: R.above, vRaise: R.vRaise / R.tot, b1: R.b1 / R.tot, aMine: R.aMine, ip, spr, lvl };
  if (canR && s >= R.tRaise && (st === 3 || A.eq >= R.tRaise - 0.08)) {
    const slow = st < 3 && tex.wet < 0.45 && lvl === 1 && (plan.trap < P.trap * 1.5 || rng() < TU.slow / P.raise);   // 마른 보드에서는 콜로 힘을 숨기기도 한다
    if (!slow) return betTo(fR, 'raise-value', { hard: 0.3, tell: rng() < P.act * 1.5 ? 'act' : undefined });
    return { type: 'call', line: 'slowplay', stake, hard: 0.2 };
  }
  if (canR && lvl === 1 && nOpp <= 2 && spr >= 1 && !allInCall) {            // 블러프 레이즈: 값 레이즈할 몫에 맞춰, 좋은 드로(리버는 블로커)로
    const B = R.vRaise * TU.brRatio[st] * P.bluff * P.raise * xBluff * (nOpp === 1 ? 1 : 0.5);
    if (st < 3 && dr >= 2) { if (rng() < B / (R.b1 || 1e-9) * (dr === 3 ? 1.3 : 0.9)) return betTo(fR, 'semi-raise', { hard: 0.6 }); }
    else if (st === 3 && nOpp === 1 && R.aMine < 0.15 && rng() < B / (R.b1 || 1e-9) * (0.4 + 0.6 * A.block)) return betTo(fR + 0.1, 'bluff-raise', { hard: 0.8 });
  }
  /* 콜: 상대의 베팅 레인지를 상대로 한 승산이 팟 오즈를 넘는가 */
  const strongDraw = dr >= 2 && st < 3;
  const itax = hand.icm && TU.icm && T.agg >= 0 && (allInCall || stake >= 0.25) ? icmTax(hand, T, seat, T.agg, L.toCall, hand.potFor(seat), 0) * (allInCall ? 1 : clamp(2 * stake, 0, 1)) : 0;      // 토너먼트: 칩을 크게 거는 콜은 상금으로 따진 만큼 더 이겨야 한다
  const margin = (allInCall ? 0.01 + P.callMargin : TU.callM[st] + 0.03 * yet + (lvl >= 2 ? TU.callM2 : 0) - (strongDraw && spr >= 1.5 ? TU.implied : 0) + P.callMargin) + itax;
  /* 플랍·턴의 콜은 남은 거리에서 그 승산을 다 건지지 못한다(특히 자리 없이, 드로 없는 약한 패로): 필요한 승산을 그만큼 올려 잡는다 */
  const need = price * (allInCall || st === 3 || strongDraw ? 1 : TU.real[st] * (ip ? 1 : TU.oopR)) + margin, hard = clamp(1 - Math.abs(A.eq - need) / 0.15, 0, 1);
  if (A.eq >= need) return { type: 'call', line: dr >= 2 && A.ahead < 0.4 ? 'call-draw' : 'call', stake, hard };
  /* 최소 방어 빈도: 승산 어림이 틀렸더라도(상대가 예상보다 자주 블러프해도) 내 레인지의 위쪽은 지킨다 */
  let callers = 0; for (const o of actors) if (o.acted && o.bet === hand.currentBet && o.seat !== T.agg) callers++;
  /* 지키는 몫 = 최소 방어 빈도 × 거리별 기본 비율 × (베팅한 사람이 평소 얼마나 자주 베팅하는가). 자주 베팅하는 사람일수록 그 베팅에는 허공이 많으므로
   * 최소 방어 빈도 가까이까지 지키고(위로 TU.xDefHi 배, 그래도 MDF 의 92% 를 넘지 않는다), 좀처럼 베팅하지 않는 사람에게는 덜 지킨다(아래로 TU.xDefLo 배). */
  const bt = T.agg >= 0 && T.agg !== seat ? T.mods[T.agg].nt : null;
  const agAll = bt ? 0.5 * (Math.min(2.6, bt.bet / BASE.bet) + Math.min(2.6, bt.af / BASE.af)) : 1;
  const agB = bt ? ((lvl >= 2 ? agAll : Math.min(agAll, bt.betSt[st] / BASE.betS[st])) - 1) * P.adapt * TU.adapt : 0;      // 전체적으로도, 이 거리에서도 평균보다 자주 치는 사람에게만 넓힌다      // 그 거리에서(레이즈면 전체적으로) 평균보다 얼마나 자주 치는가
  const xDefend = bt ? clamp(1 + TU.xDefB * agB, TU.xDefLo, TU.xDefHi) : xDefAll;
  /* 작은 베팅일수록 최소 방어 빈도에 바짝 붙는다(팟의 ¼ 이하면 TU.mdfSmall, 팟의 0.6배부터는 거리별 기본 비율): 싸게 받는 콜은 틀려도 잃는 것이 적고,
   * 작은 베팅에 접어 주는 버릇은 아무 패로나 찔러 보는 상대에게 그대로 털린다. */
  const fBet = faced / Math.max(1, pot - faced), kS = clamp((0.6 - fBet) / 0.35, 0, 1), kBase = lvl >= 2 ? TU.mdf[st] * TU.mdfRaise : TU.mdf[st] + Math.max(0, TU.mdfSmall - TU.mdf[st]) * kS;
  const share = mdf * Math.min(0.92, kBase * (ip ? 1 : TU.mdfOOP) * P.defend * xDefend) / (1 + 0.7 * yet) * (callers ? 0.3 : 1) * (nOpp > 1 ? 0.8 : 1);
  if (R.above <= share && A.eq >= price * TU.mdfEq[st]) return { type: 'call', line: 'bluff-catch', stake, hard: 0.8 };
  if (price <= 0.15 && A.eq >= price) return { type: 'call', line: 'call-cheap', stake, hard: 0.2 };
  return { type: 'fold', line: 'fold', hard, stake: stake * hard, easy: hard < 0.15 };
}

/* ───────────── 컴퓨터 상대의 판단 ─────────────
 * 자기 패와 공개 정보만 본다. 반환: { type, to?, eq, thinkMs, line, tell } */
function decide(hand, seat, style, rng) {
  rng = rng || Math.random;
  const P = personaOf(style), me = hand.players[seat], L = hand.legal(seat);
  const plan = planOf(hand, seat, rng), T = tracker(hand);
  let a = hand.board.length ? postflop(hand, seat, P, L, rng, plan, T) : preflop(hand, seat, P, L, rng, plan, T);
  if (a.type === 'fold' && L.toCall > 0 && L.toCall <= hand.potFor(seat) * (hand.board.length ? 0.02 : 0.11)) a = { type: 'call', line: 'call-cheap', easy: true };      // 거의 공짜인 콜(플랍 앞 9분의 1, 뒤 50분의 1)은 아무 패로나 받는다
  /* 어떤 경우에도 말이 되는 행동만 내보낸다 */
  let type = a.type, to;
  if (type === 'raise') {
    if (!L.canRaise) type = L.toCall > 0 ? 'call' : 'check';
    else {
      to = clamp(a.to, L.minTo, L.maxTo);
      if (to < L.maxTo) { const u = unitOf(hand.bb, hand.chip); to = Math.round(to / u) * u; if (to < L.minTo) to = Math.min(L.maxTo, Math.ceil(L.minTo / u) * u); if (to > L.maxTo) to = L.maxTo; }
      if (L.maxTo - to < hand.bb) to = L.maxTo;          // 칩 한두 개만 남기는 베팅은 하지 않는다
    }
  }
  if (type === 'call' && L.toCall <= 0) type = 'check';
  if (type === 'fold' && L.toCall <= 0) type = 'check';  // 공짜로 볼 수 있으면 절대 접지 않는다
  if (type === 'check' && L.toCall > 0) type = 'fold';
  /* 고민 시간: 뻔하면 바로, 큰돈이 걸린 아슬아슬한 판단은 오래 */
  const hard = a.hard || 0, stake = a.stake || 0;
  let ms = 520 + 420 * rng() + 1500 * hard * (0.5 + rng()) + 1900 * stake * (0.4 + 0.8 * rng()), tell = a.tell || 'normal';
  if (type === 'raise') ms += 300 + 500 * rng();         // 칩을 세어 내미는 시간
  if (a.easy && tell === 'normal') { ms = 400 + 380 * rng(); tell = 'snap'; }
  if (tell === 'act') ms = 2600 + 1700 * rng();          // 강한 패로 일부러 고민하는 척
  else if (rng() < 0.05) ms += 900 + 1200 * rng();       // 가끔 딴생각
  ms = clamp(Math.round(ms * P.tempo), 400, 4500);
  if (tell === 'normal' && ms >= 2800) tell = 'tank';
  const post = hand.board.length > 0;
  const out = { type, eq: post ? clamp(T.eq || 0, 0, 1) : 1 - prePct(me.cards[0], me.cards[1]), thinkMs: ms, line: a.line || type, tell };
  if (type === 'raise') out.to = to;
  if (post) { out.made = T.made; out.draw = T.draw; }
  return out;
}

/* 복기용: 같은 자리에서 뼈대 전략이 무엇을 얼마나 자주 고르는지. 판의 기분(plan)도 매번 새로 뽑는다. 판의 상태는 건드리지 않는다 */
function advise(hand, seat, n, rng) {
  const keep = PLAN.get(hand), p = { fold: 0, check: 0, call: 0, raise: 0 }; let eq = 0, size = 0;
  for (let i = 0; i < n; i++) { PLAN.delete(hand); const d = decide(hand, seat, NEUTRAL, rng); p[d.type]++; eq += d.eq; if (d.type === 'raise') size += d.to; }
  if (keep) PLAN.set(hand, keep); else PLAN.delete(hand);
  if (p.raise) size /= p.raise;
  for (const k in p) p[k] /= n;
  return { p, eq: eq / n, size };
}
/* 크게 잃고 욱한 사람(t = 0~1): 넓게 들어오고, 더 자주 더 크게 올리고, 생각은 짧아진다. 같은 t 는 한 번만 만든다 */
const HOT = new WeakMap();
/* 실력 조절(사다리): g < 0 이면 그 성격의 허술함을 키우고(더 따라 들어오고, 덜 접고, 판단이 흔들리고, 상대를 덜 읽는다), g > 0 이면 뼈대 전략 쪽으로 다가가며 상대를 더 읽는다.
 * 남의 패를 보는 일은 어느 쪽에도 없다. g 는 -1 ~ +1, 0 이면 그대로 */
const GRADED = new WeakMap();
function graded(style, g) {
  g = Math.round(clamp(g || 0, -1, 1) * 20) / 20; if (!g || !style || style.loose === undefined) return style;
  let m = GRADED.get(style); if (!m) GRADED.set(style, m = {});
  if (m[g]) return m[g];
  const o = Object.assign({}, style);
  if (g < 0) { const w = -g;
    Object.assign(o, { loose: style.loose * (1 + 0.16 * w), call: style.call * (1 + 0.3 * w), limp: Math.min(0.8, style.limp + 0.3 * w), complete: Math.min(0.6, style.complete + 0.2 * w), b3: style.b3 * (1 - 0.3 * w), bluff: style.bluff * (1 - 0.3 * w),
      defend: style.defend * (1 + 0.1 * w), raise: style.raise * (1 - 0.15 * w), callMargin: style.callMargin - 0.02 * w, noise: style.noise + 0.03 * w, adapt: style.adapt * (1 - 0.6 * w) });
  } else {
    for (const k of ['loose', 'call', 'v3', 'b3', 'limp', 'limpX', 'complete', 'bluff', 'value', 'cbet', 'defend', 'raise', 'callMargin', 'size']) o[k] = style[k] + (NEUTRAL[k] - style[k]) * 0.5 * g;
    o.noise = style.noise * (1 - 0.5 * g); o.adapt = Math.max(style.adapt, 1) * (1 + 0.25 * g);
  }
  return m[g] = mkP(o);
}
function tilted(style, t) {
  t = Math.round(clamp(t || 0, 0, 1) * 4) / 4; if (!t || !style || style.loose === undefined) return style;
  let m = HOT.get(style); if (!m) HOT.set(style, m = {});
  return m[t] || (m[t] = mkP(Object.assign({}, style, { loose: style.loose * (1 + 0.45 * t), call: style.call * (1 + 0.35 * t), v3: style.v3 * (1 + 0.25 * t), b3: style.b3 * (1 + 0.8 * t), bluff: style.bluff * (1 + 0.6 * t),
    cbet: style.cbet * (1 + 0.15 * t), defend: style.defend * (1 + 0.15 * t), raise: style.raise * (1 + 0.4 * t), callMargin: style.callMargin - 0.02 * t, size: style.size * (1 + 0.18 * t), noise: style.noise + 0.02 * t, tempo: style.tempo * (1 - 0.3 * t) })));
}

/* ───────────── 차트 앱(charts.js)용, 읽기만 한다 ─────────────
 * 뼈대 전략(NEUTRAL)이 그 자리에서 시작 패 169종을 얼마나 자주 올리고(r) 따라가는가(c), 0~1. 나머지는 접는다(free 면 체크). 번호 [hi*13+lo] 같은 무늬·페어, [lo*13+hi] 다른 무늬.
 * 표를 따로 적어 두지 않는다: 판단에 쓰는 step → preCtx → preStrategy 를 그대로 불러 OPEN_W · VS_OPEN · gto.js 의 값이 나온다. 작업 공간을 따로 써서 진행 중인 판의 추적기는 건드리지 않는다.
 *   chartOf({ n, pos, stack, vs, jam })   가상의 판. 자리(pos, vs)는 프리플랍에 말하는 차례(0 = 맨 앞 … n-1 = 빅 블라인드), stack 은 모두의 BB.
 *        vs 없음 = 앞에서 모두 접었다 · vs < pos = 그 사람이 열었다 · vs > pos = 내가 열었더니 그 사람이 다시 올렸다.  jam = 모두 올인 아니면 폴드(짧은 스택)
 *   chartOf({ hand, seat[, plain] })      진행 중인 판에서 그 좌석이 맞은 프리플랍 상황. 이미 지나갔으면 마지막으로 고르던 때로 돌아가 본다. 고를 일이 없었으면 null.
 *        상대들의 공개 통계까지 셈한 값이다(복기의 추천과 같다). plain 이면 모두가 평균이라 치고
 * 함께 돌려주는 것: kind 레이즈의 종류('jam' = 올인), free 공짜로 볼 수 있나, rz 앞에서 오른 횟수, raiser 마지막에 올린 좌석, allIn 그 사람이 다 걸었나, to 그 금액(BB), limpers, callers, eff 유효 스택(BB), due 아직 고를 차례가 남았나 */
const CW = { w169: [], w: [] }, PLAIN = { vpip: BASE.vpip, pfr: BASE.pfr, threeBet: BASE.tb, bet: BASE.bet, betSt: BASE.betS, fold: BASE.fold, af: BASE.af };
function mockHand(o) {
  const n = o.n, bb = 20, S = Math.round(o.stack * bb), me = o.pos, v = o.vs, L = [], bet = new Array(n).fill(0);
  const put = (seat, type, to) => { to = Math.min(to, S); L.push({ street: 0, seat, type, amount: to - bet[seat], to, allIn: to >= S, frac: 0 }); bet[seat] = to; };
  const size = s => { if (PTAB && TUNE.tab && tabFill((n === 2 ? 'h' : '') + (o.ante ? 'a' : 'n'), o.stack, K_OPEN, Math.max(0, 8 - n + s - (n === 2 ? 1 : 0)), -1, 0) && TAB.size > 0) return TAB.size; return o.stack <= 32 ? 2 : s === n - 2 && n > 2 ? 3 : 2.5; };      // 표가 그 자리에서 여는 크기
  const open = s => o.jam ? S : bb * size(s), first = v === undefined ? me : Math.min(me, v);
  put(n - 2, 'sb', bb / 2); put(n - 1, 'bb', bb);
  for (let i = 0; i < first; i++) put(i, 'fold', bet[i]);
  if (v !== undefined) {
    put(first, 'raise', open(first));
    for (let i = first + 1; i < Math.max(me, v); i++) put(i, 'fold', bet[i]);
    if (v > me) { put(v, 'raise', open(me) * (v < n - 2 || n > 2 && me === n - 2 ? 3 : 4)); for (let i = v + 1; i < n; i++) put(i, 'fold', bet[i]); }      // 자리가 있으면 3배, 없으면 4배(preflop 과 같다)
  }
  return { n, bb, players: bet.map(() => ({ inHand: true })), notes0: bet.map(() => PLAIN), startChips: bet.map(() => S), history: L, board: [], street: 0, sbDead: false, sbSeat: n - 2, bbSeat: n - 1, dealer: Math.max(0, n - 3), ante: o.ante ? bb : 0, mine: v !== undefined && v > me ? open(me) / bb : 0 };
}
function chartOf(o) { const t0 = TUNE.tab; if (o.jam && !o.ante) TUNE.tab = 0; try { return chartOf1(o); } finally { TUNE.tab = t0; } }      // 앤티 없는 올인 표(jam)는 gto.js 의 균형표 그대로 보여 준다
function chartOf1(o) {
  const H = o.hand || mockHand(o), s = o.hand ? o.seat : o.pos, L = H.history.filter(h => h.street === 0);
  let end = L.length, due = true;
  if (o.hand) {
    let k = L.length - 1; while (k >= 0 && !(L[k].seat === s && L[k].type !== 'sb' && L[k].type !== 'bb')) k--;      // 내가 마지막으로 고른 때
    const p = H.players[s], again = L.slice(k + 1).some(h => h.type === 'raise');
    due = H.street === 0 && H.live().length > 1 && !p.folded && !p.allIn && (k < 0 || again);
    if (!due) { if (k < 0) return null; end = k; }
  }
  const a = WS.w169, b = WS.w; let T; WS.w169 = CW.w169; WS.w = CW.w;
  try { T = newTracker(H); } finally { WS.w169 = a; WS.w = b; }
  if (o.plain) T.mods = T.mods.map(() => popMods(PLAIN));
  for (let k = 0; k < end; k++) step(T, L[k]);
  const c = preCtx(T, s); let kind;
  if (o.jam && c.rz === 0 && !(o.ante && PTAB && TUNE.tab)) { SC.fill(0); pfFill(SR, o.stack, (1 << c.pos) - 1, Math.pow(0.9, c.ex)); kind = 'jam'; }
  else kind = preStrategy(c, o.hand && !o.plain ? exploitPre(NEUTRAL, c, T, H, s) : NEUTRAL, T);
  const r = SR.slice(), q = SC.slice(), j = TAB.on ? TAB.J.slice() : kind === 'jam' ? SR.slice() : new Float32Array(169), free = c.toCall <= 0, cheap = !free && c.toCall <= c.pot * 0.11;      // decide 와 같은 마무리: 더 올릴 수 없으면 콜로, 거의 공짜면 다 받는다
  for (let k = 0; k < 169; k++) { if (!c.canRaise) { q[k] = Math.min(1, q[k] + r[k]); r[k] = 0; } if (cheap) q[k] = 1 - r[k]; else if (free) q[k] = 0; }
  for (let k = 0; k < 169; k++) if (j[k] > r[k]) j[k] = r[k];
  return { r, c: q, j, mine: H.mine || 0, kind, free, due, rz: c.rz, raiser: c.raiser, allIn: c.raiser >= 0 && T.allIn[c.raiser], to: T.cur / H.bb, limpers: c.limpers, callers: c.callers, eff: c.eff };
}

root.Engine = { chart: chartOf, advise, renote, tilted, graded, RANKS, SUITS, HAND_NAMES, evalHand, category, handName, ranked, bestFive, equity, newDeck, Hand, decide, PERSONAS, NEUTRAL, prePct, notes, PRE_ORDER,
  /* 시험·학습용(게임 코드는 쓰지 않는다) */
  _icm: (stacks, prizes, me) => { for (let i = 0; i < stacks.length; i++) IST[i] = stacks[i]; IUSED.fill(0); return icmEV(stacks.length, prizes, me); },      // 검사용: 상금 기대값
  _tune: o => { if (o) for (const k in o) TUNE[k] = Array.isArray(o[k]) ? o[k].slice() : o[k]; return TUNE; },
  _dbg: hand => (TR.get(hand) || {}).dbg,
  _range: (hand, seat, nb) => {
    const T = tracker(hand);
    const pre = Float32Array.from(T.w169[seat]);
    if (!T.expanded) return { combos: null, classes: pre, pre };
    const w = Float32Array.from(T.w[seat]), dead = new Uint8Array(52);
    for (const c of hand.board.slice(0, nb)) dead[c] = 1;
    for (let i = 0; i < 1326; i++) if (dead[CA[i]] || dead[CB[i]]) w[i] = 0;
    return { combos: w, classes: null, pre };
  },
  _gto: { EQM, JAM_ORDER, pfFill, hasTables: !!PFT, clsOf }, _unit: unitOf };
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined' && module.exports) module.exports = (typeof window !== 'undefined' ? window : globalThis).Engine;
