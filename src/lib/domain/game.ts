// 雑学カードバトルのルール（純粋関数）。
// 画面や通信から切り離してあり、Vitest でテストする。
// 部屋の状態（RoomState）は Supabase の trivia_battle_rooms.state(jsonb) にそのまま保存される。

export type Seat = "A" | "B"; // A = ホスト, B = ゲスト
export type FirstPlayerMode = Seat | "random";
export type Bet = 1 | 2 | 3;

export const MIN_TARGET = 1;
export const MAX_TARGET = 10;
export const DEFAULT_TARGET = 8;
export const HAND_SIZE = 4;
export const BETS: readonly Bet[] = [1, 2, 3];

/**
 * 自信度（賭け方）ごとの点数。当たれば回答者に win、外れれば出題者に lose が入る。
 * 外れたときの点を当たりより速く増やしているので、手ごたえに合った自信度を選ぶのが一番得になる
 * （手ごたえ 67% 未満なら「自信無し」、67〜80% なら「自信あり」、80% 以上なら「自信大あり」）。
 */
export const BET_TABLE: Record<Bet, { label: string; win: number; lose: number }> = {
  1: { label: "自信無し", win: 1, lose: 1 },
  2: { label: "自信あり", win: 2, lose: 3 },
  3: { label: "自信大あり", win: 3, lose: 7 },
};

/**
 * この時刻より前の回答は、以前のルール（当たっても外れても賭けた点数）で点が入っていた。
 * 成績の「回答で得た点・相手に渡した点」を正しく計算するために使う。
 */
export const BET_TABLE_SINCE = "2026-12-31T11:00:00Z";

/** その回答で入った点（当たりなら回答者に、外れなら出題者に） */
export function betPoints(bet: Bet | number, correct: boolean, answeredAt?: string): number {
  if (answeredAt && answeredAt < BET_TABLE_SINCE) return bet;
  const t = BET_TABLE[bet as Bet];
  if (!t) return bet;
  return correct ? t.win : t.lose;
}
/** 引き直し（1試合に1人あたり）と、試合開始時に入れ替えられる枚数（1人あたり）の範囲と初期値 */
export const MAX_REDRAWS = 4;
export const DEFAULT_REDRAWS = 2;
export const MAX_OPENING_SWAPS = 4;
export const DEFAULT_OPENING_SWAPS = 2;

/** 問題の難しさ（1 = かんたん, 2 = ふつう, 3 = むずかしい） */
export type Difficulty = 1 | 2 | 3;
export const DIFFICULTY_LABELS: Record<Difficulty, string> = { 1: "かんたん", 2: "ふつう", 3: "むずかしい" };
/** 部屋の設定「出題する問題」の選択肢（この難しさ以上の問題を配る） */
export const MIN_DIFFICULTY_OPTIONS: readonly { value: Difficulty; label: string }[] = [
  { value: 1, label: "すべて" },
  { value: 2, label: "ふつう以上" },
  { value: 3, label: "むずかしいだけ" },
];
export const DEFAULT_MIN_DIFFICULTY: Difficulty = 2;

/**
 * 難しさの数値（1〜100）と、実際の回答による補正。
 *
 * 1. 難しさごとの「前提の正答率」：問題に付けた難しさ（見積もり）ごとに、全問題の実際の回答を合計して求める。
 *    回答が少ないうちは初めの前提（かんたん85%・ふつう65%・むずかしい45%）に近く、
 *    LEVEL_WEIGHT 回を超えるあたりから実際の正答率に近づく。
 * 2. 問題ごとの正答率：その問題の実際の回答を、前提の正答率 CROWD_WEIGHT 回ぶんと混ぜる。
 * 3. 難易度 = 100 − 正答率(%)（1〜100）。25 未満ならかんたん、45 未満ならふつう、それ以上ならむずかしい。
 */
export const PRIOR_RATE: Record<Difficulty, number> = { 1: 0.85, 2: 0.65, 3: 0.45 };
export const LEVEL_WEIGHT = 50;
export const CROWD_WEIGHT = 10;
export const SCORE_EASY_BELOW = 25;
export const SCORE_HARD_FROM = 45;

export type CardStatsMap = Record<string, readonly [number, number]>;

export interface DifficultyModel {
  /** 難しさ（見積もり）ごとの実際の回答と、補正した前提の正答率 */
  levels: Record<Difficulty, { questions: number; answers: number; correct: number; rate: number }>;
}

export function difficultyModel(cards: readonly TriviaCard[], stats: CardStatsMap | undefined): DifficultyModel {
  const levels = {} as DifficultyModel["levels"];
  for (const d of [1, 2, 3] as const) levels[d] = { questions: 0, answers: 0, correct: 0, rate: PRIOR_RATE[d] };
  for (const c of cards) {
    const l = levels[c.difficulty] ?? levels[2];
    l.questions += 1;
    const st = stats?.[String(c.id)];
    if (st) {
      l.answers += st[0];
      l.correct += st[1];
    }
  }
  for (const d of [1, 2, 3] as const) {
    const l = levels[d];
    l.rate = (l.correct + LEVEL_WEIGHT * PRIOR_RATE[d]) / (l.answers + LEVEL_WEIGHT);
  }
  return { levels };
}

/** 問題の推定正答率（0〜1） */
export function estimatedRate(model: DifficultyModel, card: TriviaCard, stat?: readonly [number, number]): number {
  const prior = (model.levels[card.difficulty] ?? model.levels[2]).rate;
  const [n, ok] = stat ?? [0, 0];
  return (ok + CROWD_WEIGHT * prior) / (n + CROWD_WEIGHT);
}

/** 難易度（1〜100。大きいほど難しい） */
export function difficultyScore(model: DifficultyModel, card: TriviaCard, stat?: readonly [number, number]): number {
  return Math.min(100, Math.max(1, Math.round((1 - estimatedRate(model, card, stat)) * 100)));
}

export function levelOfScore(score: number): Difficulty {
  if (score < SCORE_EASY_BELOW) return 1;
  if (score < SCORE_HARD_FROM) return 2;
  return 3;
}

/** 実際の回答で補正した難しさのうち、問題に付けた難しさと違うものだけを返す（対戦の状態に保存する） */
export function difficultyOverrides(
  cards: readonly TriviaCard[],
  stats: CardStatsMap | undefined,
): Record<string, Difficulty> {
  const out: Record<string, Difficulty> = {};
  if (!stats) return out;
  const model = difficultyModel(cards, stats);
  for (const c of cards) {
    const level = levelOfScore(difficultyScore(model, c, stats[String(c.id)]));
    if (level !== c.difficulty) out[String(c.id)] = level;
  }
  return out;
}

export function isDifficulty(v: unknown): v is Difficulty {
  return v === 1 || v === 2 || v === 3;
}

export type Genre =
  | "animals"
  | "space"
  | "science"
  | "body"
  | "geography"
  | "history"
  | "food"
  | "culture";

export const GENRES: readonly { id: Genre; label: string }[] = [
  { id: "animals", label: "生き物" },
  { id: "space", label: "宇宙・地球" },
  { id: "science", label: "科学" },
  { id: "body", label: "人体" },
  { id: "geography", label: "地理" },
  { id: "history", label: "歴史" },
  { id: "food", label: "食べ物" },
  { id: "culture", label: "文化・スポーツ" },
];

export function genreLabel(genre: string): string {
  return GENRES.find((g) => g.id === genre)?.label ?? genre;
}

export interface TriviaCard {
  id: number;
  text: string;
  isTrue: boolean;
  explanation: string;
  genre: Genre;
  /** 問題を作ったときに見積もった難しさ。実際の回答が集まると対戦ごとに補正される */
  difficulty: Difficulty;
}

export interface Settings {
  firstPlayer: FirstPlayerMode;
  targetScore: number;
  /** ターン中の引き直し（1試合に1人あたりの回数） */
  redraws: number;
  /** 試合開始時（最初の出題の前）に入れ替えられる枚数（1人あたり）。0 なら入れ替えの時間はない */
  openingSwaps: number;
  /** 配る問題の難しさの下限（足りなくなったら下の難しさの問題も配る） */
  minDifficulty: Difficulty;
}

export interface Turn {
  round: number;
  cardId: number;
  questioner: Seat;
  guess: boolean; // 回答者の答え（true = 本当）
  bet: Bet; // 自信度（1 = 自信無し, 2 = 自信あり, 3 = 自信大あり）
  correct: boolean;
  /** 入った点（以前の対戦の記録にはない） */
  points?: number;
  scorer: Seat; // 点が入った人（正解なら回答者、不正解なら出題者）
  /** 出題者が選んだときに手札にあったカード（選んだカードも含む）。集計の「選ばれやすさ」に使う */
  offered?: number[];
}

/** opening = 試合開始時の入れ替え（2人同時）, select = 出題を選ぶ, guess = 回答, result = 結果, over = 試合終了 */
export type Phase = "opening" | "select" | "guess" | "result" | "over";

/**
 * 対戦開始時にサーバーから受け取る、2人の「出会った問題」の情報。
 * 出会った問題（手札に配られた・出題された）は、できるだけ二度と配らない。
 */
export interface DealInfo {
  /** 2人のどちらかが出会ったことのある問題と、最後に出会った時刻（ミリ秒） */
  seenAt: Record<string, number>;
  /** 前の対戦から持ち越した手札（新しい相手がまだ出会っていないものだけ） */
  hands: Record<Seat, number[]>;
  /** 問題ごとの実際の回答数と正解数（難しさの補正に使う） */
  cardStats?: Record<string, [number, number]>;
}

export interface Game {
  id: string; // 対戦ごとの ID（成績の記録に使う）
  startedAt: number;
  round: number;
  firstPlayer: Seat;
  questioner: Seat;
  phase: Phase;
  scores: Record<Seat, number>;
  /**
   * それぞれの手札。出題で使わなかったカードは手札に残り、
   * 次に出題者になったときに足りない分だけ補充する（対戦が終わっても次の対戦に持ち越す）。
   */
  hands: Record<Seat, number[]>;
  /** 2人のどちらかが出会った問題と、その時刻。ここにある問題は新しく配らない */
  seenAt: Record<string, number>;
  cardId: number | null; // 出題中のカード
  /** 出題中のカードを選んだときの手札（選んだカードと、このターンに捨てたカードも含む） */
  offered?: number[];
  /** 残りの引き直しの回数 */
  redrawsLeft?: Record<Seat, number>;
  /** 試合開始時の入れ替えで、まだ入れ替えられる枚数 */
  openingLeft?: Record<Seat, number>;
  /** 試合開始時の入れ替えを終えた人（2人そろうと最初の出題に進む） */
  openingDone?: Seat[];
  /** 配る問題の難しさの下限（対戦開始時の設定） */
  minDifficulty?: Difficulty;
  /** 実際の回答で補正した難しさ（問題に付けた難しさと違うものだけ） */
  levels?: Record<string, Difficulty>;
  /** このターンに捨てたカード（出題を選ぶと offered に入れて空にする） */
  discarded?: number[];
  acks: Seat[]; // 結果画面で「次へ」を押した人
  history: Turn[];
  winner: Seat | null;
}

export interface RoomState {
  ready: Record<Seat, boolean>;
  settings: Settings;
  game: Game | null;
}

export type Action =
  | { type: "setReady"; ready: boolean }
  | { type: "updateSettings"; settings: Pick<Settings, "firstPlayer" | "targetScore"> & Partial<Settings> }
  | { type: "start" }
  | { type: "selectCard"; cardId: number }
  | { type: "redraw"; cardId: number }
  | { type: "openingSwap"; cardIds: number[] }
  | { type: "guess"; answer: boolean; bet: Bet }
  | { type: "next" }
  | { type: "rematch" };

export interface RuleContext {
  cards: readonly TriviaCard[];
  random: () => number; // 0 以上 1 未満
  hasGuest: boolean;
  now: () => number;
  newId: () => string;
  /** 対戦開始（start）のときに使う。なければ「2人とも何も出会っていない」として配る */
  deal?: DealInfo;
}

export function initialRoomState(): RoomState {
  return {
    ready: { A: false, B: false },
    settings: {
      firstPlayer: "random",
      targetScore: DEFAULT_TARGET,
      redraws: DEFAULT_REDRAWS,
      openingSwaps: DEFAULT_OPENING_SWAPS,
      minDifficulty: DEFAULT_MIN_DIFFICULTY,
    },
    game: null,
  };
}

export function other(seat: Seat): Seat {
  return seat === "A" ? "B" : "A";
}

export function guesserOf(game: Game): Seat {
  return other(game.questioner);
}

export function clampTarget(value: unknown): number {
  const n = typeof value === "number" ? value : Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return DEFAULT_TARGET;
  return Math.min(MAX_TARGET, Math.max(MIN_TARGET, Math.round(n)));
}

export function clampCount(value: unknown, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(0, Math.round(n)));
}

export function isBet(value: unknown): value is Bet {
  return value === 1 || value === 2 || value === 3;
}

export function resolveFirstPlayer(mode: FirstPlayerMode, random: () => number): Seat {
  if (mode === "A" || mode === "B") return mode;
  return random() < 0.5 ? "A" : "B";
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * seat の手札を HAND_SIZE 枚まで補充する。
 * 1. 2人とも出会っていない問題から、手札のジャンルがなるべくばらけるように選ぶ
 * 2. 足りなければ、この対戦より前に出会った問題を、出会ったのが古い順に選ぶ
 * 配った問題は seenAt に記録する。元のオブジェクトは変えない。
 */
export function refillHand(
  game: Pick<Game, "hands" | "seenAt" | "startedAt" | "minDifficulty" | "levels">,
  seat: Seat,
  cards: readonly TriviaCard[],
  random: () => number,
  now: number,
): { hands: Record<Seat, number[]>; seenAt: Record<string, number> } {
  if (game.hands[seat].length >= HAND_SIZE) return { hands: game.hands, seenAt: game.seenAt };
  const hand = [...game.hands[seat]];
  const seenAt = { ...game.seenAt };
  const inHands = new Set([...game.hands.A, ...game.hands.B]);
  const genreOf = new Map(cards.map((c) => [c.id, c.genre]));
  const genres = new Set(hand.map((id) => genreOf.get(id)));
  const take = (id: number) => {
    hand.push(id);
    inHands.add(id);
    genres.add(genreOf.get(id));
    seenAt[String(id)] = now;
  };

  // 1. まだ2人とも出会っていない問題（ジャンルがかぶらないものを優先）。
  //    難しさが下限以上のものから配り、足りなければ下限に近い難しさのものから
  const min = game.minDifficulty ?? 1;
  const level = (c: TriviaCard) => game.levels?.[String(c.id)] ?? c.difficulty ?? 2;
  const rank = (c: TriviaCard) => (level(c) >= min ? 0 : min - level(c));
  const fresh = shuffled(
    cards.filter((c) => !(String(c.id) in seenAt) && !inHands.has(c.id)),
    random,
  );
  const topRank = () => Math.min(...fresh.map(rank));
  while (hand.length < HAND_SIZE && fresh.length > 0) {
    const r = topRank();
    const i = fresh.findIndex((c) => rank(c) === r && !genres.has(c.genre));
    const [card] = fresh.splice(i >= 0 ? i : fresh.findIndex((c) => rank(c) === r), 1);
    take(card.id);
  }

  // 2. 足りなければ、この対戦より前に出会った問題を古い順に（難しさが下限以上のものを先に）
  if (hand.length < HAND_SIZE) {
    const old = shuffled(
      cards.filter((c) => {
        const t = seenAt[String(c.id)];
        return t !== undefined && t < game.startedAt && !inHands.has(c.id);
      }),
      random,
    ).sort((a, b) => rank(a) - rank(b) || seenAt[String(a.id)] - seenAt[String(b.id)]);
    for (const card of old) {
      if (hand.length >= HAND_SIZE) break;
      take(card.id);
    }
  }

  // 3. それでも1枚もない（問題が極端に少ない）ときは、手札にないものから
  if (hand.length === 0) {
    const any = cards.find((c) => !inHands.has(c.id));
    if (any) take(any.id);
  }

  return { hands: { ...game.hands, [seat]: hand }, seenAt };
}

/** 持ち越しの手札を、存在するカードだけ・2人で重複なし・最大 HAND_SIZE 枚にそろえる */
export function cleanHands(
  raw: Partial<Record<Seat, unknown>> | undefined,
  cards: readonly TriviaCard[],
): Record<Seat, number[]> {
  const ids = new Set(cards.map((c) => c.id));
  const used = new Set<number>();
  const pick = (list: unknown) => {
    const out: number[] = [];
    for (const id of Array.isArray(list) ? list : []) {
      if (out.length >= HAND_SIZE) break;
      if (typeof id === "number" && ids.has(id) && !used.has(id)) {
        used.add(id);
        out.push(id);
      }
    }
    return out;
  };
  return { A: pick(raw?.A), B: pick(raw?.B) };
}

function startGame(state: RoomState, ctx: RuleContext): Game {
  const firstPlayer = resolveFirstPlayer(state.settings.firstPlayer, ctx.random);
  const startedAt = ctx.now();
  const levels = difficultyOverrides(ctx.cards, ctx.deal?.cardStats);
  const minDifficulty = state.settings.minDifficulty;
  const base = {
    hands: cleanHands(ctx.deal?.hands, ctx.cards),
    seenAt: { ...(ctx.deal?.seenAt ?? {}) },
    startedAt,
    minDifficulty,
    levels,
  };
  // 試合開始時の入れ替えがあるときは、2人とも手札を見てから始めるので両方に配る
  const opening = state.settings.openingSwaps > 0;
  const first = refillHand(base, firstPlayer, ctx.cards, ctx.random, startedAt);
  const { hands, seenAt } = opening
    ? refillHand({ ...base, ...first }, other(firstPlayer), ctx.cards, ctx.random, startedAt)
    : first;
  return {
    id: ctx.newId(),
    startedAt,
    round: 1,
    firstPlayer,
    questioner: firstPlayer,
    phase: opening ? "opening" : "select",
    scores: { A: 0, B: 0 },
    hands,
    seenAt,
    cardId: null,
    redrawsLeft: { A: state.settings.redraws, B: state.settings.redraws },
    openingLeft: { A: state.settings.openingSwaps, B: state.settings.openingSwaps },
    openingDone: [],
    minDifficulty,
    levels,
    discarded: [],
    acks: [],
    history: [],
    winner: null,
  };
}

/** 手札から cardIds を捨てて、同じ枚数を補充する（捨てたカードは出会った問題のままなので、もう配られない） */
function discardAndRefill(
  game: Game,
  seat: Seat,
  cardIds: readonly number[],
  ctx: RuleContext,
  keepDiscarded = true,
): Game {
  const drop = new Set(cardIds);
  const base = { ...game, hands: { ...game.hands, [seat]: game.hands[seat].filter((id) => !drop.has(id)) } };
  const { hands, seenAt } = refillHand(base, seat, ctx.cards, ctx.random, ctx.now());
  return { ...base, hands, seenAt, discarded: keepDiscarded ? [...(game.discarded ?? []), ...cardIds] : game.discarded };
}

/**
 * seat の人が action を行った後の部屋の状態を返す。
 * ルール上できない操作なら null（状態は変えない）。
 * 元の state は変更しない。
 */
export function reduce(
  state: RoomState,
  seat: Seat,
  action: Action,
  ctx: RuleContext,
): RoomState | null {
  const game = state.game;
  switch (action.type) {
    case "setReady": {
      if (game) return null;
      if (seat === "B" && !ctx.hasGuest) return null;
      if (state.ready[seat] === action.ready) return null;
      return { ...state, ready: { ...state.ready, [seat]: action.ready } };
    }
    case "updateSettings": {
      if (game || seat !== "A") return null;
      const mode = action.settings.firstPlayer;
      if (mode !== "A" && mode !== "B" && mode !== "random") return null;
      const settings: Settings = {
        firstPlayer: mode,
        targetScore: clampTarget(action.settings.targetScore),
        redraws: clampCount(action.settings.redraws ?? state.settings.redraws, MAX_REDRAWS, DEFAULT_REDRAWS),
        openingSwaps: clampCount(
          action.settings.openingSwaps ?? state.settings.openingSwaps,
          MAX_OPENING_SWAPS,
          DEFAULT_OPENING_SWAPS,
        ),
        minDifficulty: isDifficulty(action.settings.minDifficulty)
          ? action.settings.minDifficulty
          : state.settings.minDifficulty,
      };
      if (
        settings.firstPlayer === state.settings.firstPlayer &&
        settings.targetScore === state.settings.targetScore &&
        settings.redraws === state.settings.redraws &&
        settings.openingSwaps === state.settings.openingSwaps &&
        settings.minDifficulty === state.settings.minDifficulty
      ) {
        return null;
      }
      // 設定が変わったら、ゲストに確認してもらうため準備完了を外す
      return { ...state, settings, ready: { A: state.ready.A, B: false } };
    }
    case "start": {
      if (game || seat !== "A" || !ctx.hasGuest) return null;
      if (!state.ready.A || !state.ready.B) return null;
      return { ...state, game: startGame(state, ctx) };
    }
    case "selectCard": {
      if (!game || game.phase !== "select" || game.questioner !== seat) return null;
      if (!game.hands[seat].includes(action.cardId)) return null;
      return {
        ...state,
        game: {
          ...game,
          phase: "guess",
          cardId: action.cardId,
          offered: [...game.hands[seat], ...(game.discarded ?? [])],
          discarded: [],
          hands: { ...game.hands, [seat]: game.hands[seat].filter((id) => id !== action.cardId) },
        },
      };
    }
    case "redraw": {
      // ターン中の引き直し：選んだ1枚を捨てて1枚引く
      if (!game || game.phase !== "select" || game.questioner !== seat) return null;
      const left = game.redrawsLeft?.[seat] ?? 0;
      if (left <= 0 || !game.hands[seat].includes(action.cardId)) return null;
      const next = discardAndRefill(game, seat, [action.cardId], ctx);
      return { ...state, game: { ...next, redrawsLeft: { ...(game.redrawsLeft ?? { A: 0, B: 0 }), [seat]: left - 1 } } };
    }
    case "openingSwap": {
      // 試合開始時の入れ替え：最初の出題の前に、2人それぞれが決められた枚数まで1回だけ（0枚なら「このまま」）
      if (!game || game.phase !== "opening") return null;
      const done = game.openingDone ?? [];
      if (done.includes(seat)) return null;
      const left = game.openingLeft?.[seat] ?? 0;
      const ids = [...new Set(action.cardIds)];
      if (ids.length > left || !ids.every((id) => game.hands[seat].includes(id))) return null;
      // 入れ替えで捨てたカードは、その人の手札から選ばれなかったカードとして記録しない（出題の選択ではないため）
      const next = ids.length > 0 ? discardAndRefill(game, seat, ids, ctx, false) : game;
      const openingDone = [...done, seat];
      return {
        ...state,
        game: {
          ...next,
          openingLeft: { ...(game.openingLeft ?? { A: 0, B: 0 }), [seat]: 0 },
          openingDone,
          phase: openingDone.length >= 2 ? "select" : "opening",
        },
      };
    }
    case "guess": {
      if (!game || game.phase !== "guess" || guesserOf(game) !== seat) return null;
      if (!isBet(action.bet) || typeof action.answer !== "boolean") return null;
      const card = ctx.cards.find((c) => c.id === game.cardId);
      if (!card) return null;
      const correct = action.answer === card.isTrue;
      const scorer = correct ? seat : game.questioner;
      const points = correct ? BET_TABLE[action.bet].win : BET_TABLE[action.bet].lose;
      const scores = { ...game.scores, [scorer]: game.scores[scorer] + points };
      const turn: Turn = {
        round: game.round,
        cardId: card.id,
        questioner: game.questioner,
        guess: action.answer,
        bet: action.bet,
        correct,
        points,
        scorer,
        ...(game.offered ? { offered: game.offered } : {}),
      };
      // 1ターンに点が入るのは1人だけなので、目標に届いたらその人の勝ち
      const winner = scores[scorer] >= state.settings.targetScore ? scorer : null;
      return {
        ...state,
        game: {
          ...game,
          scores,
          // 回答者もこの問題に出会った
          seenAt: { ...game.seenAt, [String(card.id)]: ctx.now() },
          history: [...game.history, turn],
          phase: winner ? "over" : "result",
          acks: [],
          winner,
        },
      };
    }
    case "next": {
      if (!game || game.phase !== "result" || game.acks.includes(seat)) return null;
      const acks = [...game.acks, seat];
      if (acks.length < 2) return { ...state, game: { ...game, acks } };
      const questioner = other(game.questioner);
      const { hands, seenAt } = refillHand(game, questioner, ctx.cards, ctx.random, ctx.now());
      return {
        ...state,
        game: {
          ...game,
          round: game.round + 1,
          questioner,
          phase: "select",
          hands,
          seenAt,
          cardId: null,
          acks: [],
        },
      };
    }
    case "rematch": {
      if (!game || game.phase !== "over") return null;
      return { ...state, game: null, ready: { A: false, B: false } };
    }
  }
}

/** DB から読んだ state を安全な形にそろえる（壊れていたら初期値に戻す）。 */
export function normalizeRoomState(raw: unknown): RoomState {
  const base = initialRoomState();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<RoomState>;
  const ready = {
    A: Boolean(r.ready?.A),
    B: Boolean(r.ready?.B),
  };
  const mode = r.settings?.firstPlayer;
  const settings: Settings = {
    firstPlayer: mode === "A" || mode === "B" || mode === "random" ? mode : "random",
    targetScore: clampTarget(r.settings?.targetScore),
    // 以前の部屋には無い設定なので、なければ初期値
    redraws: clampCount(r.settings?.redraws, MAX_REDRAWS, DEFAULT_REDRAWS),
    openingSwaps: clampCount(r.settings?.openingSwaps, MAX_OPENING_SWAPS, DEFAULT_OPENING_SWAPS),
    minDifficulty: isDifficulty(r.settings?.minDifficulty) ? r.settings.minDifficulty : DEFAULT_MIN_DIFFICULTY,
  };
  const g = r.game;
  const game = g && typeof g === "object" && isGame(g) ? g : null;
  return { ready, settings, game };
}

function isSeat(v: unknown): v is Seat {
  return v === "A" || v === "B";
}

function isGame(g: Partial<Game>): g is Game {
  return (
    typeof g.id === "string" &&
    typeof g.startedAt === "number" &&
    typeof g.round === "number" &&
    isSeat(g.questioner) &&
    isSeat(g.firstPlayer) &&
    (g.phase === "opening" || g.phase === "select" || g.phase === "guess" || g.phase === "result" || g.phase === "over") &&
    typeof g.scores?.A === "number" &&
    typeof g.scores?.B === "number" &&
    Array.isArray(g.hands?.A) &&
    Array.isArray(g.hands?.B) &&
    !!g.seenAt &&
    typeof g.seenAt === "object" &&
    Array.isArray(g.acks) &&
    Array.isArray(g.history) &&
    (g.winner === null || isSeat(g.winner))
  );
}
