"use client";
// 管理者画面（/admin）。誰でも開けるため、メールアドレスはサーバーで伏せたものだけを受け取る。
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  type AdminDashboard,
  type QuestionFilter,
  type QuestionRow,
  REVIEW_HIGH,
  REVIEW_LOW,
  REVIEW_MIN_ANSWERS,
  type SortKey,
  filterRows,
  genreRows,
  questionRows,
  sortRows,
} from "@/lib/domain/admin";
import { GENRES, genreLabel } from "@/lib/domain/game";
import { formatRate } from "@/lib/domain/stats";
import { getRoomClient } from "@/lib/room/client";
import { TRIVIA } from "@/lib/trivia";
import { Button, Panel, Spinner, TruthBadge } from "./ui";

type Tab = "overview" | "questions" | "genres" | "players" | "feedback";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "概要" },
  { id: "questions", label: "問題" },
  { id: "genres", label: "ジャンル" },
  { id: "players", label: "プレイヤー" },
  { id: "feedback", label: "フィードバック" },
];

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "short", timeStyle: "short" });
}

export function AdminDashboardView() {
  const [data, setData] = useState<AdminDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("overview");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getRoomClient().getAdminDashboard());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 初回の読み込み
    void load();
  }, [load]);

  const rows = useMemo(() => (data ? questionRows(data.questions, TRIVIA) : []), [data]);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col gap-4 px-4 py-6">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-black">管理者画面</h1>
          <p className="text-xs text-muted">
            雑学カードバトルの集計{data ? `（${fmtDate(data.generatedAt)} 時点）` : ""}
            {getRoomClient().kind === "local" && " ・ お試しモード（このブラウザのデータ）"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/" className="text-sm font-bold text-muted underline underline-offset-2">
            アプリへ
          </Link>
          <Button variant="outline" className="min-h-10 px-4 text-sm" onClick={load} disabled={loading}>
            {loading && <Spinner className="size-4" />}
            再読み込み
          </Button>
        </div>
      </header>

      <nav className="flex gap-1 overflow-x-auto rounded-2xl bg-surface-2 p-1" role="tablist" aria-label="表示する集計">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`min-h-10 shrink-0 rounded-xl px-4 text-sm font-bold transition ${
              tab === t.id ? "bg-surface text-primary shadow" : "text-muted"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {error && (
        <p role="alert" className="rounded-xl bg-false-soft px-3 py-2 text-sm font-bold text-false">
          読み込めませんでした：{error}
        </p>
      )}
      {!data ? (
        loading && (
          <div className="grid flex-1 place-items-center">
            <Spinner className="size-8" />
          </div>
        )
      ) : tab === "overview" ? (
        <Overview data={data} rows={rows} onShowFlagged={() => setTab("questions")} />
      ) : tab === "questions" ? (
        <Questions rows={rows} />
      ) : tab === "genres" ? (
        <Genres rows={rows} />
      ) : tab === "players" ? (
        <Players players={data.players} />
      ) : (
        <Feedback feedback={data.feedback} />
      )}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="flex flex-col rounded-2xl border border-border bg-surface px-4 py-3">
      <span className="text-xs font-bold text-muted">{label}</span>
      <span className="text-2xl font-black tabular-nums">{value}</span>
      {sub && <span className="text-xs text-muted">{sub}</span>}
    </div>
  );
}

function Overview({ data, rows, onShowFlagged }: { data: AdminDashboard; rows: QuestionRow[]; onShowFlagged: () => void }) {
  const o = data.overview;
  const answered = rows.filter((r) => r.answers > 0).length;
  const flagged = rows.filter((r) => r.flag).length;
  return (
    <div className="flex flex-col gap-4" data-testid="admin-overview">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="プレイヤー" value={o.players} sub={`7日以内 ${o.activePlayers7}人・30日以内 ${o.activePlayers30}人`} />
        <Tile label="終わった対戦" value={o.games} sub={`開いている部屋 ${o.openRooms}`} />
        <Tile label="回答" value={o.answers} sub={`出題された問題 ${answered} / ${rows.length}問`} />
        <Tile label="フィードバック" value={o.feedback} sub={`手札の記録 ${o.offers}件`} />
      </div>
      {flagged > 0 && (
        <button
          type="button"
          onClick={onShowFlagged}
          className="rounded-2xl border border-gold/60 bg-gold/10 px-4 py-3 text-left text-sm font-bold"
        >
          ⚠ 要確認の問題が {flagged}問あります（回答{REVIEW_MIN_ANSWERS}回以上で、正答率が{formatRate(REVIEW_HIGH)}以上か
          {formatRate(REVIEW_LOW)}以下）→ 「問題」で確認
        </button>
      )}
      <Panel className="flex flex-col gap-3">
        <div>
          <h2 className="font-bold">日ごとの対戦数</h2>
          <p className="text-xs text-muted">直近30日（日本時間）。棒にふれると、その日の回答数と遊んだ人数が出ます</p>
        </div>
        <DailyChart daily={data.daily} until={data.generatedAt} />
      </Panel>
    </div>
  );
}

/** 直近30日の対戦数（単色の棒グラフ） */
function DailyChart({ daily, until }: { daily: AdminDashboard["daily"]; until: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const days = useMemo(() => {
    const byDay = new Map(daily.map((d) => [d.day, d]));
    const out: AdminDashboard["daily"] = [];
    const today = new Date(new Date(until).getTime() + 9 * 3600_000);
    for (let i = 29; i >= 0; i--) {
      const day = new Date(today.getTime() - i * 86400_000).toISOString().slice(0, 10);
      out.push(byDay.get(day) ?? { day, games: 0, answers: 0, players: 0, newPlayers: 0 });
    }
    return out;
  }, [daily, until]);
  const max = Math.max(1, ...days.map((d) => d.games));
  const shown = hover !== null ? days[hover] : null;
  return (
    <div className="flex flex-col gap-2">
      <p className="min-h-5 text-sm tabular-nums" aria-live="polite">
        {shown ? (
          <>
            <b>{shown.day.slice(5).replace("-", "/")}</b>：対戦 <b>{shown.games}</b> ・ 回答 {shown.answers} ・ 遊んだ人 {shown.players}
          </>
        ) : (
          <span className="text-muted">30日の合計：対戦 {days.reduce((s, d) => s + d.games, 0)}</span>
        )}
      </p>
      <div className="flex h-36 items-end gap-[2px] border-b border-border" onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          <button
            key={d.day}
            type="button"
            className="group flex h-full flex-1 items-end"
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onClick={() => setHover(i)}
            aria-label={`${d.day} 対戦${d.games} 回答${d.answers} 遊んだ人${d.players}`}
          >
            <span
              className={`block w-full rounded-t ${hover === i ? "bg-primary-strong" : "bg-primary"}`}
              style={{ height: d.games ? `${(d.games / max) * 100}%` : "0" }}
            />
          </button>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-muted tabular-nums">
        <span>{days[0].day.slice(5).replace("-", "/")}</span>
        <span>最大 {max}</span>
        <span>{days[days.length - 1].day.slice(5).replace("-", "/")}</span>
      </div>
    </div>
  );
}

const SORTS: { key: SortKey; label: string }[] = [
  { key: "answers", label: "回答数" },
  { key: "correctRate", label: "正答率" },
  { key: "pickRate", label: "選ばれやすさ" },
  { key: "avgBet", label: "平均の自信度" },
  { key: "id", label: "ID" },
];

function toCsv(rows: QuestionRow[]): string {
  const esc = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["id", "genre", "is_true", "text", "answers", "correct_rate", "guessed_true_rate", "avg_bet", "offered", "picked", "pick_rate", "flag"];
  const body = rows.map((r) =>
    [r.card.id, r.card.genre, r.card.isTrue, r.card.text, r.answers, r.correctRate, r.guessedTrueRate, r.avgBet, r.offered, r.picked, r.pickRate, r.flag]
      .map((v) => esc(typeof v === "number" ? Math.round(v * 1000) / 1000 : (v as string | null)))
      .join(","),
  );
  return "\ufeff" + [head.join(","), ...body].join("\n");
}

function Questions({ rows }: { rows: QuestionRow[] }) {
  const [filter, setFilter] = useState<QuestionFilter>({ genre: "all", answer: "all", minAnswers: 0, onlyFlagged: false, search: "" });
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "answers", desc: true });
  const [open, setOpen] = useState<number | null>(null);
  const shown = useMemo(() => sortRows(filterRows(rows, filter), sort.key, sort.desc), [rows, filter, sort]);

  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(shown)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "trivia-battle-questions.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const field = "h-10 rounded-xl border-2 border-border bg-surface px-2 text-sm font-bold outline-none focus:border-primary";
  return (
    <div className="flex flex-col gap-3" data-testid="admin-questions">
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={`${field} min-w-0 flex-1 basis-40`}
          placeholder="問題文・IDで検索"
          value={filter.search}
          onChange={(e) => setFilter({ ...filter, search: e.target.value })}
          aria-label="検索"
        />
        <select className={field} value={filter.genre} onChange={(e) => setFilter({ ...filter, genre: e.target.value as QuestionFilter["genre"] })} aria-label="ジャンル">
          <option value="all">すべてのジャンル</option>
          {GENRES.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
        <select className={field} value={filter.answer} onChange={(e) => setFilter({ ...filter, answer: e.target.value as QuestionFilter["answer"] })} aria-label="答え">
          <option value="all">本当もウソも</option>
          <option value="true">本当だけ</option>
          <option value="false">ウソだけ</option>
        </select>
        <label className="flex items-center gap-1 text-sm font-bold text-muted">
          回答
          <input
            type="number"
            min={0}
            className={`${field} w-16`}
            value={filter.minAnswers}
            onChange={(e) => setFilter({ ...filter, minAnswers: Math.max(0, Number(e.target.value) || 0) })}
          />
          回以上
        </label>
        <label className="flex items-center gap-1 text-sm font-bold">
          <input type="checkbox" checked={filter.onlyFlagged} onChange={(e) => setFilter({ ...filter, onlyFlagged: e.target.checked })} />
          要確認だけ
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 text-sm" role="group" aria-label="並べ替え">
          <span className="font-bold text-muted">並べ替え</span>
          {SORTS.map((s) => {
            const active = sort.key === s.key;
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={active}
                onClick={() => setSort(active ? { key: s.key, desc: !sort.desc } : { key: s.key, desc: s.key !== "id" })}
                className={`rounded-lg px-2 py-1 font-bold ${active ? "bg-primary text-on-primary" : "bg-surface-2 text-muted"}`}
              >
                {s.label}
                {active ? (sort.desc ? " ↓" : " ↑") : ""}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted tabular-nums" data-testid="question-count">
            {shown.length} / {rows.length}問
          </span>
          <Button variant="outline" className="min-h-9 px-3 text-sm" onClick={download}>
            CSV
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-surface-2 text-xs whitespace-nowrap text-muted">
            <tr>
              <th className="px-3 py-2 text-left">ID</th>
              <th className="px-3 py-2 text-left">問題</th>
              <th className="px-3 py-2 text-right">回答</th>
              <th className="px-3 py-2 text-right">正答率</th>
              <th className="px-3 py-2 text-right" title="回答者が「本当」と答えた割合">「本当」と答えた</th>
              <th className="px-3 py-2 text-right" title="1 = 自信無し、2 = 自信あり、3 = 自信大あり">平均の自信度</th>
              <th className="px-3 py-2 text-right" title="手札に来たときに出題者が選んだ割合">選ばれやすさ</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr
                key={r.card.id}
                className="cursor-pointer border-t border-border align-top hover:bg-surface-2"
                onClick={() => setOpen(open === r.card.id ? null : r.card.id)}
              >
                <td className="px-3 py-2 tabular-nums text-muted">{r.card.id}</td>
                <td className="px-3 py-2">
                  <div className="mb-1 flex flex-wrap items-center gap-1">
                    <TruthBadge isTrue={r.card.isTrue} />
                    <span className="text-xs text-muted">{genreLabel(r.card.genre)}</span>
                    {r.flag && (
                      <span className="rounded-full bg-gold/20 px-2 py-0.5 text-xs font-bold">
                        ⚠ {r.flag === "too_easy" ? "簡単すぎ？" : "難しすぎ・まぎらわしい？"}
                      </span>
                    )}
                  </div>
                  <p className={open === r.card.id ? "" : "line-clamp-1"}>{r.card.text}</p>
                  {open === r.card.id && <p className="mt-1 text-xs leading-relaxed text-muted">{r.card.explanation}</p>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{r.answers}</td>
                <td className="px-3 py-2 text-right tabular-nums font-bold">{formatRate(r.correctRate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatRate(r.guessedTrueRate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.avgBet === null ? "—" : r.avgBet.toFixed(1)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatRate(r.pickRate)}
                  {r.offered > 0 && <span className="text-xs text-muted"> {r.picked}/{r.offered}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        行を押すと、問題文の全体と解説が出ます。「選ばれやすさ」は手札に来たときに出題者が選んだ割合で、記録はこの機能を入れた後の対戦からです。
      </p>
    </div>
  );
}

function Genres({ rows }: { rows: QuestionRow[] }) {
  const genres = genreRows(rows);
  return (
    <Panel className="flex flex-col gap-3">
      <div>
        <h2 className="font-bold">ジャンルごとの正答率</h2>
        <p className="text-xs text-muted">棒は正答率。右の数字は回答数・問題数・選ばれやすさ</p>
      </div>
      <ul className="flex flex-col gap-3">
        {genres.map((g) => (
          <li key={g.genre} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 text-sm">
            <span className="font-bold">{g.label}</span>
            <span className="h-2.5 overflow-hidden rounded bg-surface-2">
              {g.correctRate !== null && <span className="block h-full rounded bg-primary" style={{ width: `${Math.max(g.correctRate * 100, 2)}%` }} />}
            </span>
            <span className="text-right tabular-nums">
              <b>{formatRate(g.correctRate)}</b>
              <span className="text-xs text-muted">
                {" "}
                回答{g.answers}・{g.questions}問・選ばれ{formatRate(g.pickRate)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Players({ players }: { players: AdminDashboard["players"] }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted">メールアドレスは一部を伏せています。並びは最後に遊んだ順です。</p>
      <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-surface-2 text-xs whitespace-nowrap text-muted">
            <tr>
              <th className="px-3 py-2 text-left">ニックネーム</th>
              <th className="px-3 py-2 text-right">対戦</th>
              <th className="px-3 py-2 text-right">勝率</th>
              <th className="px-3 py-2 text-right">正答率</th>
              <th className="px-3 py-2 text-right">だませた率</th>
              <th className="px-3 py-2 text-right">出会った問題</th>
              <th className="px-3 py-2 text-right">最後に遊んだ</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p, i) => (
              <tr key={i} className="border-t border-border">
                <td className="px-3 py-2">
                  <b>{p.nickname}</b>
                  <div className="text-xs text-muted">{p.email ?? "—"}</div>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{p.games}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatRate(p.games ? p.wins / p.games : null)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatRate(p.answers ? p.correct / p.answers : null)}
                  <span className="text-xs text-muted"> {p.correct}/{p.answers}</span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatRate(p.asked ? p.fooled / p.asked : null)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{p.seen}</td>
                <td className="px-3 py-2 text-right text-xs text-muted">{fmtDate(p.lastActiveAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Feedback({ feedback }: { feedback: AdminDashboard["feedback"] }) {
  if (feedback.length === 0) return <p className="text-sm text-muted">まだフィードバックはありません。</p>;
  return (
    <ul className="flex flex-col gap-2" data-testid="admin-feedback">
      {feedback.map((f, i) => (
        <li key={i} className="rounded-2xl border border-border bg-surface p-4">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="tabular-nums">{fmtDate(f.createdAt)}</span>
            <span className="font-bold text-text">{f.nickname ?? "ログインしていない人"}</span>
            {f.email && <span>{f.email}</span>}
            {f.page && <span className="rounded bg-surface-2 px-1.5">画面: {f.page}</span>}
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{f.message}</p>
        </li>
      ))}
    </ul>
  );
}
