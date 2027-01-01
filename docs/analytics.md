# 集計データの見方（AI・SQL 向け）

雑学カードバトルの記録と集計は、Supabase の `public.trivia_battle_*` にあります。
Claude に「正答率の高い問題を外して」などと頼むときは、このページの表と SQL を使います。
集計用のビューは anon / authenticated からは読めません（SQL Editor・Supabase コネクタから読む）。

## テーブル（記録）

| テーブル | 1行が表すもの | 主な列 |
|---|---|---|
| `trivia_battle_questions` | 問題（アプリの `src/data/trivia.json` と同じ内容） | `id`, `genre`, `is_true`, `text`, `explanation`, `active`（アプリから消した問題は false） |
| `trivia_battle_answers` | 出題された1問 | `game_id`, `round`, `card_id`, `questioner_id`, `guesser_id`, `guess`（回答者が「本当」と答えたか）, `correct`, `bet`（自信度 1 = 自信無し、2 = 自信あり、3 = 自信大あり）, `answered_at` |
| `trivia_battle_offers` | 出題者が選ぶときに手札にあった1枚と、そのターンに入れ替え・引き直しで捨てた1枚（2026-12-31 以降の対戦から） | `game_id`, `round`, `card_id`, `questioner_id`, `picked`（実際に出題されたか。捨てたカードは false） |
| `trivia_battle_games` | 終わった対戦 | `host_id`, `guest_id`, `winner_id`, `host_score`, `guest_score`, `target_score`, `finished_at` |
| `trivia_battle_players` | プレイヤー | `email`, `nickname`, `created_at`, `last_login_at` |
| `trivia_battle_seen` | プレイヤーが出会った問題 | `player_id`, `card_id`, `first_seen_at`, `last_seen_at` |
| `trivia_battle_feedback` | フィードバック | `message`, `page`, `nickname`, `email`, `created_at` |

## ビュー（集計）

| ビュー | 内容 |
|---|---|
| `trivia_battle_question_stats` | 問題ごと：`answers`（回答数）, `correct_rate`（正答率）, `fool_rate`（だませた率 = 1 − 正答率）, `guessed_true_rate`（「本当」と答えた割合）, `avg_bet`, `offered` / `picked` / `pick_rate`（選ばれやすさ）, `last_answered_at`。問題文・ジャンル・答えもいっしょに出る |
| `trivia_battle_genre_stats` | ジャンルごとの合計と正答率・選ばれやすさ |
| `trivia_battle_daily_stats` | 日ごと（日本時間）の対戦数・回答数・遊んだ人数・新しく登録した人数 |
| `trivia_battle_player_stats` | プレイヤーごとの対戦数・勝ち数・回答数・正解数・出題数・だませた数・出会った問題の数・最後に遊んだ時刻 |

## 自信度と点数

`bet` は自信度で、点数そのものではありません。入った点は次の表で決まります（アプリの `BET_TABLE`）。

| bet | 自信度 | 当たり（回答者に） | 外れ（出題者に） |
|---|---|---|---|
| 1 | 自信無し | 1 | 1 |
| 2 | 自信あり | 2 | 3 |
| 3 | 自信大あり | 3 | 7 |

2026-12-31 11:00（UTC、`BET_TABLE_SINCE`）より前の回答は「当たっても外れても `bet` 点」のルールでした。点数を集計するときは `answered_at` で使い分けます。

## 難しさの見積もりと実際

`trivia_battle_question_stats.difficulty` は問題を作ったときの見積もり（1 = かんたん, 2 = ふつう, 3 = むずかしい）です。アプリは対戦ごとに、実際の回答で補正した難しさを使います（補正のしかたは docs/requirements.md）。

管理者画面の「問題」の CSV には `difficulty_estimate`（見積もり）・`difficulty_score`（1〜100の難易度）・`difficulty_level`（難易度から決まる区分。対戦で使うもの）が入ります。問題を見直すときは、この CSV か「難しさ」タブを使うのが手早いです。

```sql
-- 見積もりと実際の正答率がずれている問題（回答10回以上）
select id, genre, difficulty, answers, correct_rate, text
from public.trivia_battle_question_stats
where answers >= 10
  and ((difficulty = 1 and correct_rate < 0.6) or (difficulty = 3 and correct_rate > 0.8))
order by answers desc;
```

見積もりを直すときは `src/data/trivia.json` の `difficulty` を変えて `npm run questions:sql` を実行します。

## 数字の読み方

- **正答率が高い**（例：90%以上）＝ 簡単すぎる。ウソの問題なら「ウソだとすぐわかる」、本当の問題なら「有名すぎる」
- **正答率が低い**（例：20%以下）＝ 難しい、または**問題文がまぎらわしい・答えが間違っている**可能性がある。解説とフィードバックを確かめる
- **選ばれやすさが高い** ＝ 出題者が「だませそう」と思って選ぶ問題。低い ＝ 避けられている（簡単すぎる・わかりにくい）
- 回答数が少ないうちは数字がぶれる。判断には**回答10回以上**を目安にする（管理者画面の「要確認」も10回以上が条件）

## よく使う SQL

```sql
-- 簡単すぎる問題（回答10回以上・正答率90%以上）
select id, genre, is_true, text, answers, correct_rate, pick_rate
from public.trivia_battle_question_stats
where active and answers >= 10 and correct_rate >= 0.9
order by correct_rate desc, answers desc;

-- 難しすぎる・まぎらわしいかもしれない問題（回答10回以上・正答率20%以下）
select id, genre, is_true, text, answers, correct_rate, guessed_true_rate
from public.trivia_battle_question_stats
where active and answers >= 10 and correct_rate <= 0.2
order by correct_rate, answers desc;

-- 出題者に避けられている問題（手札に5回以上来て、一度も選ばれていない）
select id, genre, text, offered, picked
from public.trivia_battle_question_stats
where active and offered >= 5 and picked = 0
order by offered desc;

-- ジャンルごとの正答率
select * from public.trivia_battle_genre_stats order by correct_rate desc nulls last;

-- 直近30日の利用状況
select * from public.trivia_battle_daily_stats
where day > (now() at time zone 'Asia/Tokyo')::date - 30 order by day;
```

## 問題を外す・直すとき（Claude の手順）

1. 上の SQL で対象を決める（回答数が少ない問題は外さない）
2. `src/data/trivia.json` から問題を削除する、または文と解説を直す。**ID は使い回さない**（過去の記録と混ざるため）
3. `npm run questions:sql` で `supabase/questions.sql` を作り直し、`npm run check`
4. PR → マージ。`supabase/questions.sql` を Supabase で実行する（消した問題は `active = false` になり、記録は残る）
