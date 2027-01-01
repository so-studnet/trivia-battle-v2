import type { TriviaCard } from "@/lib/domain/game";
import data from "@/data/trivia.json";

/** 出題に使う雑学（880問。本当とウソがほぼ半分ずつ。difficulty は作成時の見積もり） */
export const TRIVIA: readonly TriviaCard[] = data as TriviaCard[];

const byId = new Map(TRIVIA.map((c) => [c.id, c]));

export function getCard(id: number | null | undefined): TriviaCard | null {
  return id == null ? null : (byId.get(id) ?? null);
}
