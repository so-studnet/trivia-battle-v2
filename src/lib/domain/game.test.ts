import { describe, expect, it } from "vitest";
import {
  type Action,
  type Genre,
  HAND_SIZE,
  type RoomState,
  type RuleContext,
  type Seat,
  type TriviaCard,
  BET_TABLE,
  betPoints,
  cleanHands,
  difficultyModel,
  difficultyScore,
  levelOfScore,
  difficultyOverrides,
  initialRoomState,
  normalizeRoomState,
  reduce,
  refillHand,
} from "./game";

const GENRE_LIST: Genre[] = ["animals", "space", "science", "body", "geography", "history", "food", "culture"];

function makeCards(n: number, genres: Genre[] = GENRE_LIST): TriviaCard[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    text: `雑学${i + 1}`,
    isTrue: (i + 1) % 2 === 1, // 奇数が本当
    explanation: `解説${i + 1}`,
    genre: genres[i % genres.length],
    difficulty: 2 as const,
  }));
}

const cards = makeCards(40);

function seq(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}

let clock = 1000;
const ctx: RuleContext = {
  cards,
  random: () => 0,
  hasGuest: true,
  now: () => ++clock,
  newId: () => "game-1",
};

function apply(state: RoomState, steps: [Seat, Action][], c: RuleContext = ctx): RoomState {
  return steps.reduce((s, [seat, action]) => {
    const next = reduce(s, seat, action, c);
    if (!next) throw new Error(`拒否された: ${seat} ${JSON.stringify(action)}`);
    return next;
  }, state);
}

/** 対戦を始めた直後（試合開始時の入れ替えの時間）の状態 */
function opening(firstPlayer: "A" | "B" = "A", targetScore = 3, c: RuleContext = ctx): RoomState {
  return apply(
    initialRoomState(),
    [
      ["A", { type: "updateSettings", settings: { firstPlayer, targetScore } }],
      ["A", { type: "setReady", ready: true }],
      ["B", { type: "setReady", ready: true }],
      ["A", { type: "start" }],
    ],
    c,
  );
}

/** 対戦を始め、2人とも入れ替えずに最初の出題に進んだ状態 */
function started(firstPlayer: "A" | "B" = "A", targetScore = 3, c: RuleContext = ctx): RoomState {
  return apply(
    opening(firstPlayer, targetScore, c),
    [
      ["A", { type: "openingSwap", cardIds: [] }],
      ["B", { type: "openingSwap", cardIds: [] }],
    ],
    c,
  );
}

/** 1ターン進める（出題者は手札の先頭を出し、回答者は「本当」と答える） */
function playTurn(s: RoomState, bet: 1 | 2 | 3 = 1, c: RuleContext = ctx): RoomState {
  const g = s.game!;
  const q = g.questioner;
  const guesser = q === "A" ? "B" : "A";
  let next = apply(
    s,
    [
      [q, { type: "selectCard", cardId: g.hands[q][0] }],
      [guesser, { type: "guess", answer: true, bet }],
    ],
    c,
  );
  if (next.game!.phase === "result") {
    next = apply(next, [["A", { type: "next" }], ["B", { type: "next" }]], c);
  }
  return next;
}

describe("ロビー", () => {
  it("勝利に必要な点数の初期値は8点", () => {
    expect(initialRoomState().settings.targetScore).toBe(8);
  });

  it("両者が準備完了ならホストが開始でき、2人に手札が配られて入れ替えの時間になる", () => {
    const s = opening("B");
    expect(s.game?.phase).toBe("opening");
    expect(s.game?.questioner).toBe("B");
    expect(s.game?.id).toBe("game-1");
    expect(s.game?.hands.B).toHaveLength(HAND_SIZE);
    expect(s.game?.hands.A).toHaveLength(HAND_SIZE);
    expect(new Set([...s.game!.hands.A, ...s.game!.hands.B]).size).toBe(HAND_SIZE * 2);
  });

  it("入れ替えの枚数が0なら、入れ替えの時間はなく先攻だけに配られる", () => {
    const s = apply(initialRoomState(), [
      ["A", { type: "updateSettings", settings: { firstPlayer: "A", targetScore: 3, openingSwaps: 0 } }],
      ["A", { type: "setReady", ready: true }],
      ["B", { type: "setReady", ready: true }],
      ["A", { type: "start" }],
    ]);
    expect(s.game?.phase).toBe("select");
    expect(s.game?.hands.A).toHaveLength(HAND_SIZE);
    expect(s.game?.hands.B).toHaveLength(0);
  });

  it("ゲストは開始できず、準備ができていなければ開始できない", () => {
    let s = apply(initialRoomState(), [["A", { type: "setReady", ready: true }]]);
    expect(reduce(s, "A", { type: "start" }, ctx)).toBeNull();
    s = apply(s, [["B", { type: "setReady", ready: true }]]);
    expect(reduce(s, "B", { type: "start" }, ctx)).toBeNull();
  });

  it("ゲストがいなければ開始できない", () => {
    const s = { ...initialRoomState(), ready: { A: true, B: true } };
    expect(reduce(s, "A", { type: "start" }, { ...ctx, hasGuest: false })).toBeNull();
  });

  it("設定はホストだけが変えられ、目標点は1〜10に収まる", () => {
    const s0 = initialRoomState();
    expect(
      reduce(s0, "B", { type: "updateSettings", settings: { firstPlayer: "A", targetScore: 5 } }, ctx),
    ).toBeNull();
    const s1 = reduce(s0, "A", { type: "updateSettings", settings: { firstPlayer: "B", targetScore: 99 } }, ctx);
    expect(s1?.settings).toEqual({ firstPlayer: "B", targetScore: 10, redraws: 2, openingSwaps: 2, minDifficulty: 2 });
  });

  it("設定を変えるとゲストの準備完了が外れる", () => {
    const s = apply(initialRoomState(), [
      ["A", { type: "setReady", ready: true }],
      ["B", { type: "setReady", ready: true }],
      ["A", { type: "updateSettings", settings: { firstPlayer: "A", targetScore: 5 } }],
    ]);
    expect(s.ready).toEqual({ A: true, B: false });
  });

  it("ランダムの先攻は開始時に決まる", () => {
    const base = { ...initialRoomState(), ready: { A: true, B: true } };
    expect(reduce(base, "A", { type: "start" }, { ...ctx, random: () => 0.1 })?.game?.questioner).toBe("A");
    expect(reduce(base, "A", { type: "start" }, { ...ctx, random: () => 0.9 })?.game?.questioner).toBe("B");
  });

  it("元の state を変更しない", () => {
    const s = initialRoomState();
    const copy = structuredClone(s);
    reduce(s, "A", { type: "setReady", ready: true }, ctx);
    expect(s).toEqual(copy);
  });
});

describe("ターンの進行", () => {
  it("出題者だけが自分の手札から選べ、選んだカードは手札から消える", () => {
    const s = started("A");
    const card = s.game!.hands.A[0];
    expect(reduce(s, "B", { type: "selectCard", cardId: card }, ctx)).toBeNull();
    const notInHand = cards.find((c) => !s.game!.hands.A.includes(c.id))!.id;
    expect(reduce(s, "A", { type: "selectCard", cardId: notInHand }, ctx)).toBeNull();
    const s2 = reduce(s, "A", { type: "selectCard", cardId: card }, ctx)!;
    expect(s2.game?.phase).toBe("guess");
    expect(s2.game?.cardId).toBe(card);
    expect(s2.game?.hands.A).toHaveLength(HAND_SIZE - 1);
    expect(s2.game?.hands.A).not.toContain(card);
  });

  it("出題したときの手札（選んだカードも含む）が記録に残る", () => {
    const s = started("A", 10);
    const hand = s.game!.hands.A;
    const r = apply(s, [
      ["A", { type: "selectCard", cardId: hand[2] }],
      ["B", { type: "guess", answer: true, bet: 1 }],
    ]);
    expect(r.game!.history[0].offered).toEqual(hand);
    expect(r.game!.history[0].cardId).toBe(hand[2]);
  });

  it("当たれば回答者に、外れれば出題者に、自信度ごとの点が入る（1/1・2/3・3/7）", () => {
    const s = started("A", 30);
    const trueCard = s.game!.hands.A.find((id) => id % 2 === 1)!;
    const play = (answer: boolean, bet: 1 | 2 | 3) =>
      apply(s, [
        ["A", { type: "selectCard", cardId: trueCard }],
        ["B", { type: "guess", answer, bet }],
      ]).game!;
    expect(play(true, 1).scores).toEqual({ A: 0, B: 1 });
    expect(play(false, 1).scores).toEqual({ A: 1, B: 0 });
    expect(play(true, 2).scores).toEqual({ A: 0, B: 2 });
    expect(play(false, 2).scores).toEqual({ A: 3, B: 0 });
    expect(play(true, 3).scores).toEqual({ A: 0, B: 3 });
    expect(play(false, 3).scores).toEqual({ A: 7, B: 0 });
    expect(play(false, 3).history[0]).toMatchObject({ correct: false, scorer: "A", bet: 3, points: 7 });
    expect(play(true, 2).history[0]).toMatchObject({ correct: true, scorer: "B", bet: 2, points: 2 });
  });

  it("手ごたえに合った自信度を選ぶのが一番得になる（期待値の境目は67%と80%）", () => {
    const ev = (bet: 1 | 2 | 3, p: number) => BET_TABLE[bet].win * p - BET_TABLE[bet].lose * (1 - p);
    const best = (p: number) => ([1, 2, 3] as const).reduce((b, x) => (ev(x, p) > ev(b, p) ? x : b), 1 as 1 | 2 | 3);
    expect(best(0.55)).toBe(1);
    expect(best(0.65)).toBe(1);
    expect(best(0.7)).toBe(2);
    expect(best(0.78)).toBe(2);
    expect(best(0.85)).toBe(3);
  });

  it("以前のルールの回答は、賭けた点数のまま数える", () => {
    expect(betPoints(3, false, "2026-11-20T00:00:00Z")).toBe(3);
    expect(betPoints(3, false, "2027-01-05T00:00:00Z")).toBe(7);
    expect(betPoints(2, true)).toBe(2);
  });

  it("回答者以外は回答できず、賭け点は1〜3だけ", () => {
    const s0 = started("A");
    const s = apply(s0, [["A", { type: "selectCard", cardId: s0.game!.hands.A[0] }]]);
    expect(reduce(s, "A", { type: "guess", answer: true, bet: 1 }, ctx)).toBeNull();
    expect(reduce(s, "B", { type: "guess", answer: true, bet: 4 as 1 }, ctx)).toBeNull();
  });

  it("両者が「次へ」を押すと出題者が交代し、新しい出題者の手札が補充される", () => {
    const s = started("A", 10);
    const r = apply(s, [
      ["A", { type: "selectCard", cardId: s.game!.hands.A[0] }],
      ["B", { type: "guess", answer: true, bet: 1 }],
      ["A", { type: "next" }],
    ]);
    expect(r.game?.acks).toEqual(["A"]);
    expect(reduce(r, "A", { type: "next" }, ctx)).toBeNull(); // 2回押しても進まない
    const n = reduce(r, "B", { type: "next" }, { ...ctx, random: seq(0.5, 0.3) })!;
    expect(n.game).toMatchObject({ phase: "select", questioner: "B", round: 2, cardId: null, acks: [] });
    expect(n.game?.hands.B).toHaveLength(HAND_SIZE);
    // A の残り3枚はそのまま手札に残る
    expect(n.game?.hands.A).toEqual(r.game?.hands.A);
    // B の手札は、A の手札・出題済みのカードと重ならない
    const used = new Set([...n.game!.hands.A, s.game!.hands.A[0]]);
    expect(n.game!.hands.B.some((id) => used.has(id))).toBe(false);
  });

  it("2回目の出題では1枚だけ補充される（手札の持ち越し）", () => {
    let s = started("A", 10);
    s = playTurn(s); // A が出題 → B の番
    s = playTurn(s); // B が出題 → A の番
    expect(s.game?.questioner).toBe("A");
    expect(s.game?.hands.A).toHaveLength(HAND_SIZE);
    // 出会った問題は 4（A）+ 4（B）+ 1（A の補充）= 9 枚だけ
    expect(Object.keys(s.game!.seenAt)).toHaveLength(9);
  });

  it("目標点に届いたらその人の勝ちで終わり、もう一度で準備画面に戻る", () => {
    const s = started("A", 3);
    const trueCard = s.game!.hands.A.find((id) => id % 2 === 1)!;
    const over = apply(s, [
      ["A", { type: "selectCard", cardId: trueCard }],
      ["B", { type: "guess", answer: true, bet: 3 }],
    ]);
    expect(over.game?.phase).toBe("over");
    expect(over.game?.winner).toBe("B");
    expect(reduce(over, "A", { type: "next" }, ctx)).toBeNull();

    const again = reduce(over, "A", { type: "rematch" }, ctx)!;
    expect(again.game).toBeNull();
    expect(again.ready).toEqual({ A: false, B: false });
    expect(again.settings.targetScore).toBe(3);
  });

  it("対戦中は準備状態や設定を変えられない", () => {
    const s = started();
    expect(reduce(s, "B", { type: "setReady", ready: false }, ctx)).toBeNull();
    expect(
      reduce(s, "A", { type: "updateSettings", settings: { firstPlayer: "B", targetScore: 5 } }, ctx),
    ).toBeNull();
    expect(reduce(s, "A", { type: "rematch" }, ctx)).toBeNull();
  });
});

describe("出会った問題と手札の持ち越し", () => {
  it("出会った問題は配らない", () => {
    const seenAt = Object.fromEntries(cards.slice(0, 30).map((c) => [String(c.id), 1]));
    const s = started("A", 3, { ...ctx, deal: { seenAt, hands: { A: [], B: [] } }, random: Math.random });
    expect(s.game!.hands.A.every((id) => id > 30)).toBe(true);
  });

  it("持ち越した手札から始め、足りない分だけ補充する", () => {
    const s = started("A", 3, { ...ctx, deal: { seenAt: { "1": 5, "2": 5, "3": 5 }, hands: { A: [1, 2, 3], B: [] } } });
    expect(s.game!.hands.A.slice(0, 3)).toEqual([1, 2, 3]);
    expect(s.game!.hands.A).toHaveLength(HAND_SIZE);
    expect(s.game!.hands.B).toHaveLength(HAND_SIZE);
    expect(Object.keys(s.game!.seenAt)).toHaveLength(8); // 新しく出会ったのは A の1枚と B の4枚
  });

  it("回答者が出会った問題も記録される", () => {
    const s0 = started("A");
    const card = s0.game!.hands.A[0];
    const s = apply(s0, [
      ["A", { type: "selectCard", cardId: card }],
      ["B", { type: "guess", answer: true, bet: 1 }],
    ]);
    expect(s.game!.seenAt[String(card)]).toBeGreaterThan(0);
  });

  it("新しい問題がなくなったら、この対戦より前に出会った問題を古い順に配る", () => {
    const small = makeCards(10);
    // 1〜10 すべて出会い済み。古い順は 10, 9, 8, ...
    const seenAt = Object.fromEntries(small.map((c) => [String(c.id), 100 - c.id]));
    const r = refillHand({ hands: { A: [], B: [] }, seenAt, startedAt: 1000 }, "A", small, () => 0, 2000);
    expect(r.hands.A).toEqual([10, 9, 8, 7]);
    expect(r.seenAt["10"]).toBe(2000);
  });

  it("同じ対戦の中で出会った問題は、問題が足りなくても配り直さない", () => {
    const small = makeCards(6);
    const seenAt = Object.fromEntries(small.map((c) => [String(c.id), 1500])); // すべてこの対戦中に出会った
    const r = refillHand({ hands: { A: [], B: [1, 2] }, seenAt, startedAt: 1000 }, "A", small, () => 0, 2000);
    expect(r.hands.A).toEqual([3]); // どうしても足りないときだけ1枚
  });

  it("手札のジャンルがなるべくばらける", () => {
    const r = refillHand({ hands: { A: [], B: [] }, seenAt: {}, startedAt: 0 }, "A", cards, Math.random, 1);
    const genres = r.hands.A.map((id) => cards.find((c) => c.id === id)!.genre);
    expect(new Set(genres).size).toBe(HAND_SIZE);
  });

  it("相手の手札にあるカードは配らない", () => {
    const small = makeCards(8);
    const r = refillHand({ hands: { A: [], B: [1, 2, 3, 4] }, seenAt: {}, startedAt: 0 }, "A", small, Math.random, 1);
    expect(r.hands.A.some((id) => id <= 4)).toBe(false);
  });

  it("持ち越しの手札は、存在しない・重複したカードを除く", () => {
    expect(cleanHands({ A: [1, 999, 1, 2], B: [2, 3, "x"] }, cards)).toEqual({ A: [1, 2], B: [3] });
  });

  it("40問を最後まで使っても、1対戦の中で同じ問題は出題されない", () => {
    let s = started("A", 10, { ...ctx, random: Math.random });
    const asked: number[] = [];
    while (s.game!.phase !== "over") {
      const g = s.game!;
      asked.push(g.hands[g.questioner][0]);
      s = playTurn(s, 1, { ...ctx, random: Math.random });
    }
    expect(new Set(asked).size).toBe(asked.length);
  });
});

describe("引き直しと試合開始時の入れ替え", () => {
  it("初期値は、引き直し1試合2回・開始時の入れ替え2枚", () => {
    const s = opening("A", 10);
    expect(s.settings).toMatchObject({ redraws: 2, openingSwaps: 2 });
    expect(s.game).toMatchObject({ redrawsLeft: { A: 2, B: 2 }, openingLeft: { A: 2, B: 2 }, openingDone: [] });
  });

  it("引き直すと、選んだ1枚を捨てて新しい1枚を引き、回数が減る", () => {
    const s = started("A", 10);
    const [drop] = s.game!.hands.A;
    const r = reduce(s, "A", { type: "redraw", cardId: drop }, ctx)!;
    expect(r.game!.hands.A).toHaveLength(HAND_SIZE);
    expect(r.game!.hands.A).not.toContain(drop);
    expect(r.game!.redrawsLeft).toEqual({ A: 1, B: 2 });
    expect(r.game!.discarded).toEqual([drop]);
    // 捨てたカードは出会った問題のまま（もう配られない）
    expect(r.game!.seenAt[String(drop)]).toBeDefined();
  });

  it("回数を使い切ったら引き直せない。出題者以外・出題後も引き直せない", () => {
    let s = started("A", 10);
    s = reduce(s, "A", { type: "redraw", cardId: s.game!.hands.A[0] }, ctx)!;
    s = reduce(s, "A", { type: "redraw", cardId: s.game!.hands.A[0] }, ctx)!;
    expect(reduce(s, "A", { type: "redraw", cardId: s.game!.hands.A[0] }, ctx)).toBeNull();
    expect(reduce(s, "B", { type: "redraw", cardId: s.game!.hands.A[0] }, ctx)).toBeNull();
    const asked = reduce(s, "A", { type: "selectCard", cardId: s.game!.hands.A[0] }, ctx)!;
    const fresh = started("A", 10);
    expect(reduce(asked, "A", { type: "redraw", cardId: asked.game!.hands.A[0] }, ctx)).toBeNull();
    expect(fresh.game!.redrawsLeft!.A).toBe(2);
  });

  it("試合開始時は、2人それぞれが決められた枚数までまとめて1回だけ入れ替えられる", () => {
    const s = opening("A", 10);
    const [a, b, c] = s.game!.hands.A;
    expect(reduce(s, "A", { type: "openingSwap", cardIds: [a, b, c] }, ctx)).toBeNull(); // 3枚は多すぎる
    expect(reduce(s, "A", { type: "openingSwap", cardIds: [s.game!.hands.B[0]] }, ctx)).toBeNull(); // 相手の札
    const r = reduce(s, "A", { type: "openingSwap", cardIds: [a, b] }, ctx)!;
    expect(r.game!.phase).toBe("opening"); // B がまだ
    expect(r.game!.hands.A).toHaveLength(HAND_SIZE);
    expect(r.game!.hands.A).not.toContain(a);
    expect(r.game!.hands.A).not.toContain(b);
    expect(r.game!.openingLeft).toEqual({ A: 0, B: 2 });
    expect(r.game!.discarded).toEqual([]); // 出題の「選ばれなかった」記録には入れない
    expect(reduce(r, "A", { type: "openingSwap", cardIds: [] }, ctx)).toBeNull(); // 2回目はできない
    // 入れ替えの時間のあいだは、まだ出題できない
    expect(reduce(r, "A", { type: "selectCard", cardId: r.game!.hands.A[0] }, ctx)).toBeNull();
    // B も入れ替えると、最初の出題に進む
    const t = reduce(r, "B", { type: "openingSwap", cardIds: [r.game!.hands.B[0]] }, ctx)!;
    expect(t.game!.phase).toBe("select");
    expect(t.game!.openingDone).toEqual(["A", "B"]);
    expect(t.game!.hands.B).toHaveLength(HAND_SIZE);
    expect(new Set([...t.game!.hands.A, ...t.game!.hands.B]).size).toBe(HAND_SIZE * 2);
    // 入れ替えたあとでも、ターン中の引き直しは使える
    expect(reduce(t, "A", { type: "redraw", cardId: t.game!.hands.A[0] }, ctx)).not.toBeNull();
  });

  it("入れ替えない人は「このまま」（0枚）で終えられる", () => {
    const s = opening("A", 10);
    const r = apply(s, [
      ["B", { type: "openingSwap", cardIds: [] }],
      ["A", { type: "openingSwap", cardIds: [] }],
    ]);
    expect(r.game!.phase).toBe("select");
    expect(r.game!.hands).toEqual(s.game!.hands);
  });

  it("捨てたカードは、そのターンの「手札にあったが選ばれなかった」記録に入る", () => {
    let s = started("A", 10);
    const drop = s.game!.hands.A[0];
    s = reduce(s, "A", { type: "redraw", cardId: drop }, ctx)!;
    const pick = s.game!.hands.A[1];
    s = apply(s, [
      ["A", { type: "selectCard", cardId: pick }],
      ["B", { type: "guess", answer: true, bet: 1 }],
    ]);
    const turn = s.game!.history[0];
    expect(turn.offered).toContain(drop);
    expect(turn.offered).toContain(pick);
    expect(turn.offered).toHaveLength(HAND_SIZE + 1);
    expect(s.game!.discarded).toEqual([]);
  });

  it("0回・0枚に設定すると使えない", () => {
    const s = started("A", 10, ctx);
    const none = apply(initialRoomState(), [
      ["A", { type: "updateSettings", settings: { firstPlayer: "A", targetScore: 10, redraws: 0, openingSwaps: 0 } }],
      ["A", { type: "setReady", ready: true }],
      ["B", { type: "setReady", ready: true }],
      ["A", { type: "start" }],
    ]);
    expect(reduce(none, "A", { type: "redraw", cardId: none.game!.hands.A[0] }, ctx)).toBeNull();
    expect(reduce(none, "A", { type: "openingSwap", cardIds: [none.game!.hands.A[0]] }, ctx)).toBeNull();
    expect(s.game!.redrawsLeft!.A).toBe(2);
  });

  it("設定は0〜4に収まる", () => {
    const r = reduce(
      initialRoomState(),
      "A",
      { type: "updateSettings", settings: { firstPlayer: "A", targetScore: 10, redraws: 9, openingSwaps: -1 } },
      ctx,
    )!;
    expect(r.settings).toMatchObject({ redraws: 4, openingSwaps: 0 });
  });

  it("引き直しの記録がない以前の対戦でも壊れない", () => {
    const s = started("A", 10);
    const old = { ...s, game: { ...s.game!, redrawsLeft: undefined, openingLeft: undefined, discarded: undefined } };
    expect(reduce(old, "A", { type: "redraw", cardId: old.game.hands.A[0] }, ctx)).toBeNull();
    expect(reduce(old, "A", { type: "selectCard", cardId: old.game.hands.A[0] }, ctx)?.game?.phase).toBe("guess");
  });
});

describe("normalizeRoomState", () => {
  it("壊れた値は初期値になる", () => {
    expect(normalizeRoomState(null)).toEqual(initialRoomState());
    expect(normalizeRoomState({ settings: { firstPlayer: "X", targetScore: "7" } })).toEqual({
      ...initialRoomState(),
      settings: { firstPlayer: "random", targetScore: 7, redraws: 2, openingSwaps: 2, minDifficulty: 2 },
    });
    expect(normalizeRoomState({ game: { phase: "select" } }).game).toBeNull();
  });

  it("正しい対戦状態はそのまま残る", () => {
    const s = started();
    expect(normalizeRoomState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});

describe("問題の難しさ", () => {
  // 1〜12 は かんたん・ふつう・むずかしい を順番に
  const mixed: TriviaCard[] = makeCards(12).map((c, i) => ({ ...c, difficulty: ((i % 3) + 1) as 1 | 2 | 3 }));
  const level = (id: number) => mixed.find((c) => c.id === id)!.difficulty;
  const base = { hands: { A: [] as number[], B: [] as number[] }, seenAt: {}, startedAt: 0 };

  it("下限以上の難しさの問題から配る", () => {
    const r = refillHand({ ...base, minDifficulty: 3 }, "A", mixed, () => 0, 1);
    expect(r.hands.A.map(level)).toEqual([3, 3, 3, 3]);
    const n = refillHand({ ...base, minDifficulty: 2 }, "A", mixed, () => 0, 1);
    expect(n.hands.A.every((id) => level(id) >= 2)).toBe(true);
  });

  it("下限以上の問題が足りなければ、まだ出会っていない下の難しさの問題を配る（出会った問題より先）", () => {
    const seenAt = Object.fromEntries(mixed.filter((c) => c.difficulty === 3 && c.id > 3).map((c) => [String(c.id), 0]));
    const r = refillHand({ ...base, seenAt, startedAt: 10, minDifficulty: 3 }, "A", mixed, () => 0, 11);
    // むずかしいでまだ出会っていないのは 3 だけ → 残りは ふつう（下限に近い方）から
    expect(r.hands.A).toContain(3);
    expect(r.hands.A.filter((id) => id !== 3).map(level)).toEqual([2, 2, 2]);
  });

  it("難易度は 1〜100。回答がなければ見積もりどおり（かんたん15・ふつう35・むずかしい55）", () => {
    const m = difficultyModel(mixed, {});
    expect([1, 2, 3].map((id) => difficultyScore(m, mixed[id - 1]))).toEqual([15, 35, 55]);
    expect([15, 24, 25, 44, 45, 100].map(levelOfScore)).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it("問題ごとの回答で難易度が動く（1回外れただけでは大きく変わらない）", () => {
    const m = difficultyModel(mixed, {});
    const easy = mixed[0];
    expect(levelOfScore(difficultyScore(m, easy, [1, 0]))).toBe(1);
    expect(levelOfScore(difficultyScore(m, easy, [10, 2]))).toBe(3); // 10回中2回しか当たらない
    expect(levelOfScore(difficultyScore(m, mixed[2], [15, 15]))).toBe(1); // むずかしいのに15回全部当たる
    expect(difficultyScore(m, easy, [1000, 0])).toBeLessThanOrEqual(100);
    expect(difficultyScore(m, easy, [1000, 1000])).toBeGreaterThanOrEqual(1);
  });

  it("難しさごとの前提の正答率は、全問題の実際の回答で見直される", () => {
    // かんたんの問題 4枚に、合計 100回答・50正解（実際は半分しか当たらない）
    const stats = { "1": [25, 12], "4": [25, 13], "7": [25, 12], "10": [25, 13] } as Record<string, [number, number]>;
    const m = difficultyModel(mixed, stats);
    expect(m.levels[1]).toMatchObject({ questions: 4, answers: 100, correct: 50 });
    expect(m.levels[1].rate).toBeCloseTo((50 + 50 * 0.85) / 150);
    expect(m.levels[2].rate).toBe(0.65); // 回答のない難しさは初めの前提のまま
  });

  it("補正で変わった問題だけを対戦に記録し、配るときに使う", () => {
    const stats = { "1": [10, 1] as [number, number], "2": [1, 1] as [number, number] };
    // 1 は 10回中1回しか当たらないので むずかしい。同じ「かんたん」の前提も下がり、回答のない 4・7・10 は ふつう に
    expect(difficultyOverrides(mixed, stats)).toEqual({ "1": 3, "4": 2, "7": 2, "10": 2 });
    expect(difficultyOverrides(mixed, {})).toEqual({});
    const s = apply(
      initialRoomState(),
      [
        ["A", { type: "updateSettings", settings: { firstPlayer: "A", targetScore: 3, minDifficulty: 3 } }],
        ["A", { type: "setReady", ready: true }],
        ["B", { type: "setReady", ready: true }],
        ["A", { type: "start" }],
      ],
      { ...ctx, cards: mixed, deal: { seenAt: {}, hands: { A: [], B: [] }, cardStats: stats } },
    );
    expect(s.game!.levels).toMatchObject({ "1": 3 });
    expect(s.game!.minDifficulty).toBe(3);
    // かんたんだった 1 も、実際には難しいので「むずかしいだけ」で配られる
    expect([...s.game!.hands.A, ...s.game!.hands.B]).toContain(1);
  });

  it("配る問題の難しさはホストが変えられ、初期値は「ふつう以上」", () => {
    expect(initialRoomState().settings.minDifficulty).toBe(2);
    const s = reduce(
      initialRoomState(),
      "A",
      { type: "updateSettings", settings: { firstPlayer: "A", targetScore: 8, minDifficulty: 3 } },
      ctx,
    );
    expect(s?.settings.minDifficulty).toBe(3);
    expect(
      reduce(initialRoomState(), "A", { type: "updateSettings", settings: { firstPlayer: "A", targetScore: 8, minDifficulty: 9 as 1 } }, ctx)
        ?.settings.minDifficulty ?? 2,
    ).toBe(2);
  });
});
