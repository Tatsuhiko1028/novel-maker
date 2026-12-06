-- ノベルメーカー用の Supabase 設定
-- Supabase の SQL Editor にこのファイルの中身を貼りつけて「Run」してください。

-- 作品テーブル
create table if not exists public.games (
  id          text primary key,
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title       text not null default '',
  description text not null default '',
  cover       text not null default '',
  visibility  text not null default 'private' check (visibility in ('private', 'unlisted', 'public')),
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- 1作品のデータ（素材を除く）は 2MB まで
  constraint games_data_size check (pg_column_size(data) < 2 * 1024 * 1024)
);

create index if not exists games_owner_idx on public.games (owner, updated_at desc);
create index if not exists games_public_idx on public.games (visibility, updated_at desc);

alter table public.games enable row level security;

-- Data API（supabase-js）からこのテーブルを使えるようにする
-- （プロジェクト作成時に「新しいテーブルに自動で API アクセスを許可」をオフにしている場合に必要）
grant select on public.games to anon, authenticated;
grant insert, update, delete on public.games to authenticated;

-- 読む：公開・リンク限定の作品は誰でも、非公開は作った本人だけ
drop policy if exists "games read" on public.games;
create policy "games read" on public.games for select
  using (visibility in ('public', 'unlisted') or owner = auth.uid());

-- 作る・変える・消す：作った本人だけ
drop policy if exists "games insert" on public.games;
create policy "games insert" on public.games for insert to authenticated
  with check (owner = auth.uid());
drop policy if exists "games update" on public.games;
create policy "games update" on public.games for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists "games delete" on public.games;
create policy "games delete" on public.games for delete to authenticated
  using (owner = auth.uid());

-- 素材（画像・音声）を置くバケット。誰でも見られるが、アップロードは自分のフォルダにだけ
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('assets', 'assets', true, 10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif',
        'audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/webm'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "assets upload own" on storage.objects;
create policy "assets upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'assets' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "assets delete own" on storage.objects;
create policy "assets delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'assets' and (storage.foldername(name))[1] = auth.uid()::text);
-- 削除するときは、対象のファイルを読めることも必要
drop policy if exists "assets read own" on storage.objects;
create policy "assets read own" on storage.objects for select to authenticated
  using (bucket_id = 'assets' and (storage.foldername(name))[1] = auth.uid()::text);
