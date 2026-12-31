-- 雑学カードバトル v2: 自信度の点数表を変えたのに合わせて、新しい部屋の「勝利に必要な点数」の初期値を 8 点にする
-- （点数の計算はアプリのルール（src/lib/domain/game.ts の BET_TABLE）で行うので、DB の変更はこれだけ。
--  trivia_battle_answers.bet は自信度 1〜3 のまま記録する）
alter table public.trivia_battle_rooms
  alter column state set default
    '{"ready":{"A":false,"B":false},"settings":{"firstPlayer":"random","targetScore":8,"redraws":2,"openingSwaps":2},"game":null}'::jsonb;
