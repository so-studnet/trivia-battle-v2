-- 集計（手札の記録・ビュー・管理者画面・みんなの正答率）のテスト。失敗すると例外で止まる。
\set ON_ERROR_STOP on

-- 問題データが入っている
do $$ begin
  assert (select count(*) from public.trivia_battle_questions where active) >= 700, '問題データが入っている';
  assert (select text from public.trivia_battle_questions where id = 1) like 'タコ%', '問題文が入っている';
  assert (select count(*) from public.trivia_battle_questions where difficulty is null) = 0, 'すべての問題に難しさが入っている';
end $$;

create temp table v (k text primary key, val text);
grant all on v to anon;
create function pg_temp.g(k text) returns text language sql as $$ select val from v where v.k = $1 $$;

set role anon;

-- 2人で部屋をつくって対戦する
do $$ declare j jsonb; begin
  insert into v values ('a', public.trivia_battle_register('alice@example.com', 'アリス')->>'token');
  insert into v values ('b', public.trivia_battle_register('b@example.com', 'ボブ')->>'token');
  j := public.trivia_battle_create_room(pg_temp.g('a')::uuid, 'アリス');
  insert into v values ('room', j->>'id');
  perform public.trivia_battle_join_room(j->>'code', pg_temp.g('b')::uuid, 'ボブ');
  -- 1問目: A の手札 1,2,3,4 から 3 を出題（offered あり）。B が正解
  -- 2問目: B の手札 5,6,7,8 から 5 を出題。A が不正解
  -- 3問目: 古いアプリからの記録（offered なし）
  j := public.trivia_battle_save_state(pg_temp.g('room')::uuid, pg_temp.g('a')::uuid, 2, '{
    "ready":{"A":true,"B":true},"settings":{"firstPlayer":"A","targetScore":10},
    "game":{"id":"44444444-4444-4444-8444-444444444444","phase":"result","questioner":"A",
      "hands":{"A":[1,2,4,9],"B":[6,7,8]},"scores":{"A":3,"B":2},"winner":null,
      "history":[
        {"round":1,"cardId":3,"questioner":"A","guess":true,"bet":2,"correct":true,"scorer":"B","offered":[1,2,3,4]},
        {"round":2,"cardId":5,"questioner":"B","guess":true,"bet":3,"correct":false,"scorer":"B","offered":[5,6,7,8]},
        {"round":3,"cardId":10,"questioner":"A","guess":false,"bet":1,"correct":true,"scorer":"B"}]}}');
  assert j is not null, '保存できる';
  -- 同じ内容をもう一度保存しても、記録は二重にならない
  j := public.trivia_battle_save_state(pg_temp.g('room')::uuid, pg_temp.g('a')::uuid, 3, j->'state');
  assert j is not null, 'もう一度保存できる';
end $$;

-- ビューは anon から読めない
do $$ begin
  begin
    perform count(*) from public.trivia_battle_question_stats;
    raise exception 'FAIL: anon が集計ビューを読めた';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.trivia_battle_player_stats;
    raise exception 'FAIL: anon がプレイヤーの集計を読めた';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.trivia_battle_offers;
    raise exception 'FAIL: anon が手札の記録を読めた';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.trivia_battle_mask_email('x@example.com');
    raise exception 'FAIL: 内部用の関数を呼べた';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 管理者画面: 誰でも呼べるが、メールアドレスは伏せてある
do $$ declare d jsonb; q jsonb; begin
  d := public.trivia_battle_admin_dashboard();
  assert (d->'overview'->>'players')::int = 2, 'プレイヤー数';
  assert (d->'overview'->>'answers')::int = 3, '回答数（二重にならない）';
  assert (d->'overview'->>'offers')::int = 8, '手札の記録は 4枚×2問（offered のない3問目は記録しない）';
  assert d::text not like '%alice@example.com%', 'メールアドレスがそのまま出ていない';
  assert d->'players' @> '[{"email":"al***@example.com","nickname":"アリス"}]', 'メールアドレスは伏せて出す';
  assert d->'players' @> '[{"email":"b***@example.com"}]', '1文字のアドレスも伏せる';
  select x into q from jsonb_array_elements(d->'questions') x where (x->>'cardId')::int = 3;
  assert q @> '{"answers":1,"correct":1,"offered":1,"picked":1,"guessedTrue":1,"betSum":2}', format('問題3の集計 %s', q);
  select x into q from jsonb_array_elements(d->'questions') x where (x->>'cardId')::int = 1;
  assert q @> '{"answers":0,"offered":1,"picked":0}', format('配られたが選ばれなかった問題 %s', q);
  assert jsonb_array_length(d->'daily') = 1 and (d->'daily'->0->>'answers')::int = 3, '日ごとの集計';
end $$;

-- みんなの正答率: 回答5回未満なら null、5回以上なら返す
do $$ declare j jsonb; begin
  assert public.trivia_battle_card_stats(3) is null, '回答1回では出さない';
end $$;
reset role;
insert into public.trivia_battle_answers (game_id, round, card_id, guess, correct, bet)
  select gen_random_uuid(), 1, 3, true, i % 2 = 0, 1 from generate_series(1, 4) i;
set role anon;
do $$ declare j jsonb; begin
  j := public.trivia_battle_card_stats(3);
  assert j = '{"answers":5,"correct":3}', format('回答5回で出す %s', j);
end $$;
reset role;

-- 対戦開始時の情報に、問題ごとの実際の回答数と正解数が入る（難しさの補正に使う）
set role anon;
do $$ declare j jsonb; begin
  j := public.trivia_battle_deal_info(pg_temp.g('room')::uuid, pg_temp.g('a')::uuid);
  assert j->'cardStats'->'3' = '[5, 3]', format('問題3: 回答5・正解3 %s', j->'cardStats');
  assert j->'cardStats'->'5' = '[1, 0]', '問題5: 回答1・正解0';
  assert j->'cardStats'->'2' is null, '回答のない問題は入らない';
end $$;
reset role;

-- 集計ビュー（SQL Editor や AI から読む）
do $$ declare r record; begin
  select * into r from public.trivia_battle_question_stats where id = 3;
  assert r.answers = 5 and r.correct = 3 and r.correct_rate = 0.6 and r.fool_rate = 0.4, '問題ごとの正答率';
  assert r.offered = 1 and r.picked = 1 and r.pick_rate = 1, '選ばれやすさ';
  assert r.text is not null and r.genre is not null, '問題文とジャンルもいっしょに見られる';
  assert r.difficulty between 1 and 3, '問題に付けた難しさも見られる';
  select * into r from public.trivia_battle_question_stats where id = 2;
  assert r.offered = 1 and r.picked = 0 and r.pick_rate = 0 and r.answers = 0 and r.correct_rate is null, '選ばれなかった問題';
  assert (select sum(answers) from public.trivia_battle_genre_stats) = 7, 'ジャンルごとの合計';
  select * into r from public.trivia_battle_player_stats where nickname = 'アリス';
  assert r.answers = 1 and r.correct = 0 and r.asked = 2 and r.fooled = 0, 'プレイヤーごとの集計';
end $$;

-- 問題データは何度入れ直してもよく、消した問題は active = false になる
update public.trivia_battle_questions set text = '古い文' where id = 1;
insert into public.trivia_battle_questions (id, genre, is_true, text, explanation) values (99999, 'food', true, '消した問題', 'x');
\ir ../questions.sql
do $$ begin
  assert (select text from public.trivia_battle_questions where id = 1) like 'タコ%', '入れ直すと問題文が直る';
  assert not (select active from public.trivia_battle_questions where id = 99999), 'アプリにない問題は active = false';
end $$;

select 'trivia_battle analytics tests passed' as result;
