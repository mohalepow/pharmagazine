-- ============================================================
-- PHARMagazine — إضافة جدول التغريدات ورابط التحديث التلقائي
-- الصق هذا الكود في Supabase -> SQL Editor ثم اضغط Run
-- (آمن تماماً ولا يؤثر على الإصدارات أو البيانات الحالية)
-- MADE BY @dr0ghost
-- ============================================================

-- 1. إضافة خانة رابط التحديث التلقائي (RSS.app JSON / RSS) في الإعدادات
alter table public.pharmag_settings
  add column if not exists tweets_feed_url text default '';

-- 2. إنشاء جدول تغريدات المجلة (pharmag_tweets)
create table if not exists public.pharmag_tweets (
  id uuid primary key default gen_random_uuid(),
  tweet_url text not null,
  text text not null default '',
  image_url text,
  image_path text,
  posted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 3. تفعيل RLS وحماية الكتابة للأدمن فقط
alter table public.pharmag_tweets enable row level security;

drop policy if exists "pharmag_public_read_tweets" on public.pharmag_tweets;
create policy "pharmag_public_read_tweets"
  on public.pharmag_tweets for select
  using (true);

drop policy if exists "pharmag_admin_insert_tweets" on public.pharmag_tweets;
create policy "pharmag_admin_insert_tweets"
  on public.pharmag_tweets for insert
  to authenticated
  with check (public.pharmag_is_admin());

drop policy if exists "pharmag_admin_update_tweets" on public.pharmag_tweets;
create policy "pharmag_admin_update_tweets"
  on public.pharmag_tweets for update
  to authenticated
  using (public.pharmag_is_admin())
  with check (public.pharmag_is_admin());

drop policy if exists "pharmag_admin_delete_tweets" on public.pharmag_tweets;
create policy "pharmag_admin_delete_tweets"
  on public.pharmag_tweets for delete
  to authenticated
  using (public.pharmag_is_admin());
