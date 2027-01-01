import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { TriviaCard } from "./domain/game";
import { buildQuestionsSql } from "./questions-sql";
import { TRIVIA } from "./trivia";

describe("buildQuestionsSql", () => {
  it("シングルクォートを正しくエスケープする", () => {
    const sql = buildQuestionsSql([
      { id: 2, text: "It's", isTrue: true, explanation: "a'b", genre: "animals", difficulty: 3 },
      { id: 1, text: "x", isTrue: false, explanation: "y", genre: "food", difficulty: 1 },
    ] as TriviaCard[]);
    expect(sql).toContain("(2, 'animals', true, 'It''s', 'a''b', 3)");
    // ID の順に並ぶ
    expect(sql.indexOf("(1, 'food'")).toBeLessThan(sql.indexOf("(2, 'animals'"));
    expect(sql).toContain("not in (1, 2);");
  });

  it("supabase/questions.sql が今の問題データと一致している（問題を変えたら npm run questions:sql）", () => {
    const file = readFileSync(new URL("../../supabase/questions.sql", import.meta.url), "utf8");
    expect(file).toBe(buildQuestionsSql(TRIVIA));
  });
});
