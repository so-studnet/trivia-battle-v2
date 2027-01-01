-- 雑学カードバトル v2: 問題の難しさ
-- 1. 問題データに難しさ（1 = かんたん, 2 = ふつう, 3 = むずかしい）の列を足す（値は supabase/questions.sql で入れる）
-- 2. 問題ごとの集計ビューに難しさを足す（見積もりと実際の正答率を比べられる）
-- 3. 対戦開始時に受け取る情報に、問題ごとの実際の回答数・正解数を足す（アプリが難しさを補正する）

alter table public.trivia_battle_questions
  add column difficulty smallint check (difficulty between 1 and 3);

create or replace view public.trivia_battle_question_stats with (security_invoker = true) as
with a as (
  select card_id,
         count(*) as answers,
         count(*) filter (where correct) as correct,
         count(*) filter (where guess) as guessed_true,
         round(avg(bet), 2) as avg_bet,
         max(answered_at) as last_answered_at
  from public.trivia_battle_answers
  group by card_id
), o as (
  select card_id, count(*) as offered, count(*) filter (where picked) as picked
  from public.trivia_battle_offers
  group by card_id
)
select q.id,
       q.genre,
       q.is_true,
       q.text,
       q.active,
       coalesce(a.answers, 0) as answers,
       coalesce(a.correct, 0) as correct,
       round(a.correct::numeric / nullif(a.answers, 0), 3) as correct_rate,
       round(1 - a.correct::numeric / nullif(a.answers, 0), 3) as fool_rate,
       round(a.guessed_true::numeric / nullif(a.answers, 0), 3) as guessed_true_rate,
       a.avg_bet,
       coalesce(o.offered, 0) as offered,
       coalesce(o.picked, 0) as picked,
       round(o.picked::numeric / nullif(o.offered, 0), 3) as pick_rate,
       a.last_answered_at,
       -- 問題に付けた難しさ（1 = かんたん, 2 = ふつう, 3 = むずかしい）
       q.difficulty
from public.trivia_battle_questions q
left join a on a.card_id = q.id
left join o on o.card_id = q.id;

create or replace function public.trivia_battle_deal_info(p_room_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pid uuid := public.trivia_battle_require_player(p_token);
  r public.trivia_battle_rooms;
  seen jsonb;
  hand_a jsonb;
  hand_b jsonb;
  stats jsonb;
begin
  select * into r from public.trivia_battle_rooms
    where id = p_room_id and pid in (host_player_id, guest_player_id);
  if not found then
    raise exception 'not_member' using errcode = '42501';
  end if;
  select coalesce(jsonb_object_agg(card_id::text, ms), '{}'::jsonb) into seen from (
    select card_id, (extract(epoch from max(last_seen_at)) * 1000)::bigint as ms
    from public.trivia_battle_seen
    where player_id in (r.host_player_id, r.guest_player_id)
    group by card_id
  ) s;
  -- 持ち越しの手札は、相手がまだ出会っていないものだけ
  select coalesce(jsonb_agg(c order by i), '[]'::jsonb) into hand_a
    from public.trivia_battle_players p, unnest(p.saved_hand) with ordinality as u(c, i)
    where p.id = r.host_player_id
      and not exists (select 1 from public.trivia_battle_seen s where s.player_id = r.guest_player_id and s.card_id = c);
  select coalesce(jsonb_agg(c order by i), '[]'::jsonb) into hand_b
    from public.trivia_battle_players p, unnest(p.saved_hand) with ordinality as u(c, i)
    where p.id = r.guest_player_id
      and not exists (select 1 from public.trivia_battle_seen s where s.player_id = r.host_player_id and s.card_id = c);
  -- 問題ごとの実際の回答数と正解数（全員の合計。難しさの補正に使う。個人の情報は含まない）
  select coalesce(jsonb_object_agg(card_id::text, jsonb_build_array(n, ok)), '{}'::jsonb) into stats from (
    select card_id, count(*) as n, count(*) filter (where correct) as ok
    from public.trivia_battle_answers
    group by card_id
  ) t;
  return jsonb_build_object('seenAt', seen, 'hands', jsonb_build_object('A', hand_a, 'B', hand_b), 'cardStats', stats);
end;
$$;

-- 新しい部屋の設定に「配る問題の難しさの下限」（初期値: ふつう以上）を足す
alter table public.trivia_battle_rooms
  alter column state set default
    '{"ready":{"A":false,"B":false},"settings":{"firstPlayer":"random","targetScore":8,"redraws":2,"openingSwaps":2,"minDifficulty":2},"game":null}'::jsonb;
