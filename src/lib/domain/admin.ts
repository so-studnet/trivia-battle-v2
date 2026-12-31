// 管理者画面の集計（純粋関数）。数字はサーバー（trivia_battle_admin_dashboard）でまとめ、
// 問題文・ジャンルなどアプリが持つ情報と合わせて、表に出す形にする。
import { GENRES, type Genre, type TriviaCard } from "./game";

export interface AdminQuestionRaw {
  cardId: number;
  answers: number;
  correct: number;
  guessedTrue: number;
  betSum: number;
  offered: number;
  picked: number;
  lastAnsweredAt: string | null;
}

export interface AdminDashboard {
  generatedAt: string;
  overview: {
    players: number;
    activePlayers7: number;
    activePlayers30: number;
    games: number;
    answers: number;
    offers: number;
    feedback: number;
    openRooms: number;
  };
  daily: { day: string; games: number; answers: number; players: number; newPlayers: number }[];
  questions: AdminQuestionRaw[];
  players: {
    nickname: string;
    email: string | null; // 伏せたもの
    games: number;
    wins: number;
    answers: number;
    correct: number;
    asked: number;
    fooled: number;
    seen: number;
    createdAt: string;
    lastActiveAt: string | null;
  }[];
  feedback: { createdAt: string; nickname: string | null; email: string | null; message: string; page: string | null }[];
}

/** 要確認とみなす回答数の下限と、正答率のしきい値 */
export const REVIEW_MIN_ANSWERS = 10;
export const REVIEW_HIGH = 0.9;
export const REVIEW_LOW = 0.2;

export type ReviewFlag = "too_easy" | "too_hard" | null;

export interface QuestionRow {
  card: TriviaCard;
  answers: number;
  correct: number;
  correctRate: number | null;
  guessedTrueRate: number | null;
  avgBet: number | null;
  offered: number;
  picked: number;
  pickRate: number | null;
  lastAnsweredAt: string | null;
  flag: ReviewFlag;
}

function ratio(a: number, b: number): number | null {
  return b > 0 ? a / b : null;
}

export function reviewFlag(answers: number, correctRate: number | null): ReviewFlag {
  if (answers < REVIEW_MIN_ANSWERS || correctRate === null) return null;
  if (correctRate >= REVIEW_HIGH) return "too_easy";
  if (correctRate <= REVIEW_LOW) return "too_hard";
  return null;
}

/** すべての問題（記録のない問題も含む）を、集計の数字と合わせた行にする */
export function questionRows(raw: readonly AdminQuestionRaw[], cards: readonly TriviaCard[]): QuestionRow[] {
  const byId = new Map(raw.map((q) => [q.cardId, q]));
  return cards.map((card) => {
    const q = byId.get(card.id);
    const answers = q?.answers ?? 0;
    const correct = q?.correct ?? 0;
    const correctRate = ratio(correct, answers);
    return {
      card,
      answers,
      correct,
      correctRate,
      guessedTrueRate: ratio(q?.guessedTrue ?? 0, answers),
      avgBet: ratio(q?.betSum ?? 0, answers),
      offered: q?.offered ?? 0,
      picked: q?.picked ?? 0,
      pickRate: ratio(q?.picked ?? 0, q?.offered ?? 0),
      lastAnsweredAt: q?.lastAnsweredAt ?? null,
      flag: reviewFlag(answers, correctRate),
    };
  });
}

export interface GenreRow {
  genre: Genre;
  label: string;
  questions: number;
  answers: number;
  correctRate: number | null;
  pickRate: number | null;
}

export function genreRows(rows: readonly QuestionRow[]): GenreRow[] {
  return GENRES.map(({ id, label }) => {
    const list = rows.filter((r) => r.card.genre === id);
    const answers = list.reduce((s, r) => s + r.answers, 0);
    const correct = list.reduce((s, r) => s + r.correct, 0);
    const offered = list.reduce((s, r) => s + r.offered, 0);
    const picked = list.reduce((s, r) => s + r.picked, 0);
    return {
      genre: id,
      label,
      questions: list.length,
      answers,
      correctRate: ratio(correct, answers),
      pickRate: ratio(picked, offered),
    };
  });
}

export type SortKey = "id" | "answers" | "correctRate" | "pickRate" | "avgBet";

/** 並べ替え。値のない（記録のない）問題は、向きに関係なく最後に置く */
export function sortRows(rows: readonly QuestionRow[], key: SortKey, desc: boolean): QuestionRow[] {
  const value = (r: QuestionRow): number | null => (key === "id" ? r.card.id : r[key]);
  return [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null && vb === null) return a.card.id - b.card.id;
    if (va === null) return 1;
    if (vb === null) return -1;
    return (desc ? vb - va : va - vb) || a.card.id - b.card.id;
  });
}

export interface QuestionFilter {
  genre: Genre | "all";
  answer: "all" | "true" | "false";
  minAnswers: number;
  onlyFlagged: boolean;
  search: string;
}

export function filterRows(rows: readonly QuestionRow[], f: QuestionFilter): QuestionRow[] {
  const q = f.search.trim();
  return rows.filter(
    (r) =>
      (f.genre === "all" || r.card.genre === f.genre) &&
      (f.answer === "all" || r.card.isTrue === (f.answer === "true")) &&
      r.answers >= f.minAnswers &&
      (!f.onlyFlagged || r.flag !== null) &&
      (!q || r.card.text.includes(q) || String(r.card.id) === q),
  );
}
