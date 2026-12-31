-- 雑学カードバトル v2: 集計（問題ごとの正答率・選ばれやすさ）と管理者画面
--
--   - trivia_battle_questions: 問題文・ジャンル・答え（supabase/questions.sql で入れる）。
--     集計と合わせて見られるように、アプリの問題データ（src/data/trivia.json）と同じものを入れておく
--   - trivia_battle_offers: 出題者が1問を選んだときに手札にあったカードと、選ばれたかどうか
--   - 集計用のビュー trivia_battle_*_stats（AI や SQL Editor から読む。anon からは読めない）
--   - trivia_battle_admin_dashboard(): 管理者画面用（誰でも呼べる。メールアドレスは伏せて返す）
--   - trivia_battle_card_stats(): 結果画面の「みんなの正答率」用（回答5回以上のときだけ返す）
-- 名前はすべて trivia_battle_ で始め、ほかのアプリには触らない。

-- ---------------------------------------------------------------------------
-- テーブル
-- ---------------------------------------------------------------------------

create table public.trivia_battle_questions (
  id integer primary key check (id between 1 and 100000),
  genre text not null,
  is_true boolean not null,
  text text not null,
  explanation text not null,
  -- アプリから消した問題は false（記録は残す）
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.trivia_battle_offers (
  game_id uuid not null,
  round integer not null check (round between 1 and 1000),
  card_id integer not null check (card_id between 1 and 100000),
  questioner_id uuid references public.trivia_battle_players (id) on delete set null,
  picked boolean not null,
  offered_at timestamptz not null default now(),
  primary key (game_id, round, card_id)
);
create index trivia_battle_offers_card_idx on public.trivia_battle_offers (card_id);
create index trivia_battle_answers_card_idx on public.trivia_battle_answers (card_id);

alter table public.trivia_battle_questions enable row level security;
alter table public.trivia_battle_offers enable row level security;
revoke all on public.trivia_battle_questions, public.trivia_battle_offers from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 手札の記録: 部屋の state が保存されるたびに、history[].offered から書き込む
-- （何度呼ばれても同じ結果。失敗しても対戦は止めない）
-- ---------------------------------------------------------------------------

create function public.trivia_battle_record_offers() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  g jsonb := new.state -> 'game';
  t jsonb;
  questioner uuid;
begin
  if g is null or jsonb_typeof(g) <> 'object'
     or coalesce(g ->> 'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or jsonb_typeof(g -> 'history') <> 'array' then
    return new;
  end if;
  for t in select * from jsonb_array_elements(g -> 'history') loop
    continue when jsonb_typeof(t -> 'offered') <> 'array'
      or coalesce(t ->> 'cardId', '') !~ '^[0-9]{1,5}$'
      or coalesce(t ->> 'round', '') !~ '^[0-9]{1,4}$'
      or t ->> 'questioner' not in ('A', 'B');
    questioner := case when t ->> 'questioner' = 'A' then new.host_player_id else new.guest_player_id end;
    insert into public.trivia_battle_offers (game_id, round, card_id, questioner_id, picked)
      select (g ->> 'id')::uuid, (t ->> 'round')::int, x::int, questioner, x::int = (t ->> 'cardId')::int
      from (select distinct x from jsonb_array_elements_text(t -> 'offered') x where x ~ '^[0-9]{1,5}$' limit 10) s
      on conflict (game_id, round, card_id) do nothing;
  end loop;
  return new;
exception when others then
  raise warning 'trivia_battle_record_offers failed: %', sqlerrm;
  return new;
end;
$$;

create trigger trivia_battle_rooms_record_offers
  after update of state on public.trivia_battle_rooms
  for each row execute function public.trivia_battle_record_offers();

revoke all on function public.trivia_battle_record_offers() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 集計用のビュー（anon / authenticated からは読めない。SQL Editor や AI から読む）
-- ---------------------------------------------------------------------------

-- 問題ごと
create view public.trivia_battle_question_stats with (security_invoker = true) as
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
       a.last_answered_at
from public.trivia_battle_questions q
left join a on a.card_id = q.id
left join o on o.card_id = q.id;

-- ジャンルごと
create view public.trivia_battle_genre_stats with (security_invoker = true) as
select genre,
       count(*) filter (where active) as questions,
       sum(answers) as answers,
       sum(correct) as correct,
       round(sum(correct)::numeric / nullif(sum(answers), 0), 3) as correct_rate,
       sum(offered) as offered,
       sum(picked) as picked,
       round(sum(picked)::numeric / nullif(sum(offered), 0), 3) as pick_rate
from public.trivia_battle_question_stats
group by genre;

-- 日ごと（日本時間）
create view public.trivia_battle_daily_stats with (security_invoker = true) as
with ans as (
  select (answered_at at time zone 'Asia/Tokyo')::date as day, questioner_id, guesser_id
  from public.trivia_battle_answers
), pl as (
  select day, questioner_id as player_id from ans
  union
  select day, guesser_id from ans
), g as (
  select (finished_at at time zone 'Asia/Tokyo')::date as day, count(*) as games
  from public.trivia_battle_games group by 1
), n as (
  select (created_at at time zone 'Asia/Tokyo')::date as day, count(*) as new_players
  from public.trivia_battle_players group by 1
), a2 as (
  select day, count(*) as answers from ans group by 1
), p2 as (
  select day, count(distinct player_id) as players from pl where player_id is not null group by 1
), days as (
  select day from a2 union select day from g union select day from n
)
select days.day,
       coalesce(g.games, 0) as games,
       coalesce(a2.answers, 0) as answers,
       coalesce(p2.players, 0) as players,
       coalesce(n.new_players, 0) as new_players
from days
left join g on g.day = days.day
left join a2 on a2.day = days.day
left join p2 on p2.day = days.day
left join n on n.day = days.day;

-- プレイヤーごと（メールアドレスはそのまま。管理者画面には伏せて出す）
create view public.trivia_battle_player_stats with (security_invoker = true) as
select p.id,
       p.email,
       p.nickname,
       p.created_at,
       (select count(*) from public.trivia_battle_games g where p.id in (g.host_id, g.guest_id)) as games,
       (select count(*) from public.trivia_battle_games g where g.winner_id = p.id) as wins,
       (select count(*) from public.trivia_battle_answers a where a.guesser_id = p.id) as answers,
       (select count(*) from public.trivia_battle_answers a where a.guesser_id = p.id and a.correct) as correct,
       (select count(*) from public.trivia_battle_answers a where a.questioner_id = p.id) as asked,
       (select count(*) from public.trivia_battle_answers a where a.questioner_id = p.id and not a.correct) as fooled,
       (select count(*) from public.trivia_battle_seen s where s.player_id = p.id) as seen,
       greatest(p.last_login_at,
                (select max(a.answered_at) from public.trivia_battle_answers a
                 where p.id in (a.questioner_id, a.guesser_id))) as last_active_at
from public.trivia_battle_players p;

revoke all on public.trivia_battle_question_stats, public.trivia_battle_genre_stats,
  public.trivia_battle_daily_stats, public.trivia_battle_player_stats from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 管理者画面・結果画面用の関数
-- ---------------------------------------------------------------------------

-- メールアドレスを伏せる（例: sou@example.com → so***@example.com）
create function public.trivia_battle_mask_email(p_email text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_email is null or position('@' in p_email) = 0 then null
    else left(split_part(p_email, '@', 1), greatest(least(2, char_length(split_part(p_email, '@', 1)) - 1), 1))
         || '***@' || split_part(p_email, '@', 2)
  end
$$;

-- 管理者画面のデータを1回で返す。誰でも呼べるので、メールアドレスは必ず伏せる
create function public.trivia_battle_admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object(
    'generatedAt', now(),
    'overview', jsonb_build_object(
      'players', (select count(*) from public.trivia_battle_players),
      'activePlayers7', (select count(*) from public.trivia_battle_player_stats
                         where last_active_at > now() - interval '7 days'),
      'activePlayers30', (select count(*) from public.trivia_battle_player_stats
                          where last_active_at > now() - interval '30 days'),
      'games', (select count(*) from public.trivia_battle_games),
      'answers', (select count(*) from public.trivia_battle_answers),
      'offers', (select count(*) from public.trivia_battle_offers),
      'feedback', (select count(*) from public.trivia_battle_feedback),
      'openRooms', (select count(*) from public.trivia_battle_rooms where not closed and updated_at > now() - interval '12 hours')
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', day, 'games', games, 'answers', answers, 'players', players, 'newPlayers', new_players
      ) order by day), '[]'::jsonb)
      from public.trivia_battle_daily_stats
      where day > (now() at time zone 'Asia/Tokyo')::date - 60
    ),
    -- 問題文はアプリが持っているので、ID と数字だけ返す
    'questions', (
      with a as (
        select card_id, count(*) as answers, count(*) filter (where correct) as correct,
               count(*) filter (where guess) as guessed_true, sum(bet) as bet_sum, max(answered_at) as last_at
        from public.trivia_battle_answers group by card_id
      ), o as (
        select card_id, count(*) as offered, count(*) filter (where picked) as picked
        from public.trivia_battle_offers group by card_id
      )
      select coalesce(jsonb_agg(jsonb_build_object(
        'cardId', coalesce(a.card_id, o.card_id),
        'answers', coalesce(a.answers, 0), 'correct', coalesce(a.correct, 0),
        'guessedTrue', coalesce(a.guessed_true, 0), 'betSum', coalesce(a.bet_sum, 0),
        'offered', coalesce(o.offered, 0), 'picked', coalesce(o.picked, 0),
        'lastAnsweredAt', a.last_at
      )), '[]'::jsonb)
      from a full join o on o.card_id = a.card_id
    ),
    'players', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'nickname', nickname, 'email', public.trivia_battle_mask_email(email),
        'games', games, 'wins', wins, 'answers', answers, 'correct', correct,
        'asked', asked, 'fooled', fooled, 'seen', seen,
        'createdAt', created_at, 'lastActiveAt', last_active_at
      ) order by last_active_at desc nulls last), '[]'::jsonb)
      from public.trivia_battle_player_stats
    ),
    'feedback', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'createdAt', created_at, 'nickname', nickname, 'email', public.trivia_battle_mask_email(email),
        'message', message, 'page', page
      ) order by created_at desc), '[]'::jsonb)
      from (select * from public.trivia_battle_feedback order by created_at desc limit 200) f
    )
  );
end;
$$;

-- 結果画面の「みんなの正答率」。回答が5回未満なら null
create function public.trivia_battle_card_stats(p_card_id integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when count(*) >= 5
    then jsonb_build_object('answers', count(*), 'correct', count(*) filter (where correct))
  end
  from public.trivia_battle_answers
  where card_id = p_card_id
$$;

revoke all on function public.trivia_battle_mask_email(text) from public, anon, authenticated;
revoke all on function public.trivia_battle_admin_dashboard() from public;
revoke all on function public.trivia_battle_card_stats(integer) from public;
grant execute on function public.trivia_battle_admin_dashboard() to anon, authenticated;
grant execute on function public.trivia_battle_card_stats(integer) to anon, authenticated;
