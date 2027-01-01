// 問題データ（src/data/trivia.json）を、データベースの trivia_battle_questions に入れる SQL を作る。
// データベースに問題文・ジャンル・答えがあると、集計（正答率など）と1本の SQL で合わせて見られる。
// このファイルは scripts/questions-sql.mjs からも読み込むため、相対パス・型だけの import にしている。
import type { TriviaCard } from "./domain/game";

function lit(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

/** 何度実行しても同じ結果になる SQL（追加・更新し、なくなった問題は active = false にする） */
export function buildQuestionsSql(cards: readonly TriviaCard[]): string {
  const rows = [...cards]
    .sort((a, b) => a.id - b.id)
    .map((c) => `  (${c.id}, ${lit(c.genre)}, ${c.isTrue}, ${lit(c.text)}, ${lit(c.explanation)}, ${c.difficulty})`);
  return [
    "-- 自動生成ファイル。手で編集しない。",
    "-- 作り方: npm run questions:sql（src/data/trivia.json から作る）",
    "-- 問題を追加・変更したら、この SQL を Supabase で実行する。何度実行してもよい。",
    "insert into public.trivia_battle_questions (id, genre, is_true, text, explanation, difficulty) values",
    rows.join(",\n"),
    "on conflict (id) do update set",
    "  genre = excluded.genre, is_true = excluded.is_true, text = excluded.text,",
    "  explanation = excluded.explanation, difficulty = excluded.difficulty, active = true, updated_at = now()",
    "where (trivia_battle_questions.genre, trivia_battle_questions.is_true, trivia_battle_questions.text,",
    "       trivia_battle_questions.explanation, trivia_battle_questions.difficulty, trivia_battle_questions.active)",
    "  is distinct from (excluded.genre, excluded.is_true, excluded.text, excluded.explanation, excluded.difficulty, true);",
    "",
    "-- アプリから消した問題は、記録を残したまま active = false にする",
    "update public.trivia_battle_questions set active = false, updated_at = now()",
    `where active and id not in (${cards.map((c) => c.id).sort((a, b) => a - b).join(", ")});`,
    "",
  ].join("\n");
}
