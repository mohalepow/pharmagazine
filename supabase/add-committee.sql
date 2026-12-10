-- ============================================================
-- PHARMagazine — تفعيل إدارة «قائمة اللجنة» من داخل لوحة التحكم
-- الصق هذا الكود في Supabase -> SQL Editor ثم اضغط Run
-- MADE BY @dr0ghost
-- ============================================================

-- 1. إضافة الاسم والمسمى الوظيفي لجدول المشرفين (pharmag_admins)
alter table public.pharmag_admins
  add column if not exists full_name text default '',
  add column if not exists role text default 'عضو لجنة التحرير';

-- 2. سياسات RLS للسماح لأعضاء الإدارة فقط بعرض وإضافة وحذف أعضاء اللجنة من الموقع
alter table public.pharmag_admins enable row level security;

drop policy if exists "pharmag_admins_select" on public.pharmag_admins;
create policy "pharmag_admins_select"
  on public.pharmag_admins for select
  to authenticated
  using (public.pharmag_is_admin());

drop policy if exists "pharmag_admins_insert" on public.pharmag_admins;
create policy "pharmag_admins_insert"
  on public.pharmag_admins for insert
  to authenticated
  with check (public.pharmag_is_admin());

drop policy if exists "pharmag_admins_update" on public.pharmag_admins;
create policy "pharmag_admins_update"
  on public.pharmag_admins for update
  to authenticated
  using (public.pharmag_is_admin())
  with check (public.pharmag_is_admin());

drop policy if exists "pharmag_admins_delete" on public.pharmag_admins;
create policy "pharmag_admins_delete"
  on public.pharmag_admins for delete
  to authenticated
  using (
    public.pharmag_is_admin()
    and lower(email) <> lower(coalesce(auth.jwt() ->> 'email', ''))
  );
