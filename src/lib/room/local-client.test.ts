import { describe, expect, it } from "vitest";
import { initialRoomState } from "@/lib/domain/game";
import { type LocalDb, adminDashboardOf, maskEmail, recordGame } from "./local-client";
import type { Room } from "./types";

function db(): LocalDb {
  return {
    rooms: {},
    players: {
      a: { id: "a", email: "alice@example.com", nickname: "アリス", savedHand: [] },
      b: { id: "b", email: "b@example.com", nickname: "ボブ", savedHand: [] },
    },
    sessions: {},
    seen: {},
    answers: {},
    games: {},
    feedback: [{ message: "楽しい", playerId: "a", createdAt: "2026-12-31T00:00:00Z" }],
  };
}

const room: Room = {
  id: "r",
  code: "1234",
  version: 3,
  hostId: "a",
  hostName: "アリス",
  guestId: "b",
  guestName: "ボブ",
  closed: false,
  state: {
    ...initialRoomState(),
    game: {
      id: "g1",
      startedAt: 0,
      round: 2,
      firstPlayer: "A",
      questioner: "B",
      phase: "result",
      scores: { A: 0, B: 2 },
      hands: { A: [2, 4], B: [] },
      seenAt: {},
      cardId: null,
      acks: [],
      winner: null,
      history: [
        { round: 1, cardId: 3, questioner: "A", guess: true, bet: 2, correct: true, scorer: "B", offered: [1, 2, 3, 4] },
      ],
    },
  },
};

describe("お試しモードの集計", () => {
  it("手札の記録をつけ、管理者画面のデータをつくる", () => {
    const d = db();
    recordGame(d, room, Date.parse("2026-12-31T03:00:00Z"));
    recordGame(d, room, Date.parse("2026-12-31T03:01:00Z")); // 二重にならない
    const dash = adminDashboardOf(d, Date.parse("2026-12-31T04:00:00Z"));
    expect(dash.overview).toMatchObject({ players: 2, answers: 1, offers: 4, feedback: 1, activePlayers7: 2 });
    expect(dash.questions.find((q) => q.cardId === 3)).toMatchObject({ answers: 1, correct: 1, picked: 1, offered: 1, guessedTrue: 1 });
    expect(dash.questions.find((q) => q.cardId === 1)).toMatchObject({ answers: 0, offered: 1, picked: 0 });
    expect(dash.daily).toEqual([{ day: "2026-12-31", games: 0, answers: 1, players: 2, newPlayers: 0 }]);
    expect(JSON.stringify(dash)).not.toContain("alice@example.com");
    expect(dash.feedback[0]).toMatchObject({ nickname: "アリス", email: "al***@example.com", message: "楽しい" });
  });

  it("メールアドレスを伏せる（SQL と同じ）", () => {
    expect(maskEmail("sou@example.com")).toBe("so***@example.com");
    expect(maskEmail("b@example.com")).toBe("b***@example.com");
    expect(maskEmail("ab@example.com")).toBe("a***@example.com");
    expect(maskEmail(null)).toBeNull();
  });
});
