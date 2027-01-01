import { describe, expect, it } from "vitest";
import { type AdminQuestionRaw, cardStatsOf, difficultyRows, filterRows, genreRows, questionRows, reviewFlag, sortRows } from "./admin";
import { difficultyModel, levelOfScore, type TriviaCard } from "./game";

const cards: TriviaCard[] = [
  { id: 1, text: "タコの心臓", isTrue: true, explanation: "", genre: "animals", difficulty: 2 },
  { id: 2, text: "月の重さ", isTrue: false, explanation: "", genre: "space", difficulty: 2 },
  { id: 3, text: "イカの足", isTrue: false, explanation: "", genre: "animals", difficulty: 2 },
];

const raw: AdminQuestionRaw[] = [
  { cardId: 1, answers: 10, correct: 9, guessedTrue: 9, betSum: 25, offered: 20, picked: 10, lastAnsweredAt: "2026-12-30" },
  { cardId: 2, answers: 4, correct: 0, guessedTrue: 4, betSum: 4, offered: 8, picked: 4, lastAnsweredAt: null },
  { cardId: 999, answers: 3, correct: 3, guessedTrue: 0, betSum: 3, offered: 0, picked: 0, lastAnsweredAt: null },
];

describe("questionRows", () => {
  const rows = questionRows(raw, cards);

  it("アプリのすべての問題を行にし、消した問題の記録は無視する", () => {
    expect(rows.map((r) => r.card.id)).toEqual([1, 2, 3]);
  });

  it("正答率・「本当」と答えた割合・平均賭け点・選ばれやすさを計算する", () => {
    expect(rows[0]).toMatchObject({ answers: 10, correctRate: 0.9, guessedTrueRate: 0.9, avgBet: 2.5, pickRate: 0.5 });
  });

  it("記録のない問題は値を null にする", () => {
    expect(rows[2]).toMatchObject({ answers: 0, correctRate: null, avgBet: null, pickRate: null, flag: null });
  });

  it("回答が10回以上で正答率が極端なものに印をつける", () => {
    expect(rows[0].flag).toBe("too_easy");
    expect(rows[1].flag).toBeNull(); // 正答率0%でも回答4回なのでまだつけない
    expect(reviewFlag(10, 0.2)).toBe("too_hard");
    expect(reviewFlag(10, 0.5)).toBeNull();
  });
});

describe("genreRows", () => {
  it("ジャンルごとに合計する", () => {
    const g = genreRows(questionRows(raw, cards));
    expect(g.find((x) => x.genre === "animals")).toMatchObject({ questions: 2, answers: 10, correctRate: 0.9, pickRate: 0.5 });
    expect(g.find((x) => x.genre === "history")).toMatchObject({ questions: 0, answers: 0, correctRate: null });
  });
});

describe("sortRows / filterRows", () => {
  const rows = questionRows(raw, cards);

  it("値のない問題は、並べる向きに関係なく最後になる", () => {
    expect(sortRows(rows, "correctRate", true).map((r) => r.card.id)).toEqual([1, 2, 3]);
    expect(sortRows(rows, "correctRate", false).map((r) => r.card.id)).toEqual([2, 1, 3]);
    expect(sortRows(rows, "id", true).map((r) => r.card.id)).toEqual([3, 2, 1]);
  });

  it("ジャンル・本当/ウソ・回答数・要確認・文字で絞り込む", () => {
    const base = { genre: "all", answer: "all", minAnswers: 0, onlyFlagged: false, search: "" } as const;
    expect(filterRows(rows, { ...base, genre: "animals" }).map((r) => r.card.id)).toEqual([1, 3]);
    expect(filterRows(rows, { ...base, answer: "false" }).map((r) => r.card.id)).toEqual([2, 3]);
    expect(filterRows(rows, { ...base, minAnswers: 5 }).map((r) => r.card.id)).toEqual([1]);
    expect(filterRows(rows, { ...base, onlyFlagged: true }).map((r) => r.card.id)).toEqual([1]);
    expect(filterRows(rows, { ...base, search: "イカ" }).map((r) => r.card.id)).toEqual([3]);
    expect(filterRows(rows, { ...base, search: "2" }).map((r) => r.card.id)).toEqual([2]);
  });
});

describe("難易度", () => {
  const rows = questionRows(raw, cards);

  it("各問題に 1〜100 の難易度と、そこから決まる難しさを付ける", () => {
    for (const r of rows) {
      expect(r.score).toBeGreaterThanOrEqual(1);
      expect(r.score).toBeLessThanOrEqual(100);
      expect(r.level).toBe(levelOfScore(r.score));
    }
    // 回答のない問題は見積もりどおり
    const none = rows.find((r) => r.answers === 0)!;
    expect(none.level).toBe(none.card.difficulty);
  });

  it("並べ替えと難しさでの絞り込みができる", () => {
    const sorted = sortRows(rows, "score", true);
    expect(sorted.map((r) => r.score)).toEqual([...rows.map((r) => r.score)].sort((a, b) => b - a));
    const f = { genre: "all", answer: "all", minAnswers: 0, onlyFlagged: false, search: "" } as const;
    for (const d of [1, 2, 3] as const) {
      expect(filterRows(rows, { ...f, level: d }).every((r) => r.level === d)).toBe(true);
    }
    expect(filterRows(rows, { ...f, level: "all" })).toHaveLength(rows.length);
  });

  it("見積もりごとに実際の正答率と前提をまとめる", () => {
    const model = difficultyModel(cards, cardStatsOf(raw));
    const list = difficultyRows(questionRows(raw, cards, model), model);
    expect(list.map((d) => d.estimate)).toEqual([1, 2, 3]);
    const total = list.reduce((s, d) => s + d.questions, 0);
    expect(total).toBe(cards.length);
    for (const d of list) {
      expect(d.nowLevels[1] + d.nowLevels[2] + d.nowLevels[3]).toBe(d.questions);
      if (d.answers === 0) expect(d.actualRate).toBeNull();
    }
  });
});
