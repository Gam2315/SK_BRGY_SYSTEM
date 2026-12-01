create table if not exists public.borrowing_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  borrower_email text,
  item_name text not null check (char_length(btrim(item_name)) between 1 and 120),
  purpose text check (purpose is null or char_length(purpose) <= 1000),
  borrowed_on date not null,
  expected_return_on date not null check (expected_return_on >= borrowed_on),
  evidence_path text not null,
  return_evidence_path text,
  return_submitted_at timestamptz,
  return_verified_at timestamptz,
  return_verified_by uuid references auth.users (id) on delete set null,
  submitted_at timestamptz not null default now()
);

alter table public.borrowing_items
  add column if not exists borrower_email text;

alter table public.borrowing_items
  add column if not exists return_evidence_path text,
  add column if not exists return_submitted_at timestamptz,
  add column if not exists return_verified_at timestamptz,
  add column if not exists return_verified_by uuid
    references auth.users (id) on delete set null;

create or replace function public.set_borrowing_return_submitted_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.return_evidence_path is null and new.return_evidence_path is not null then
    new.return_submitted_at = now();
  end if;

  return new;
end;
$$;

drop trigger if exists set_borrowing_return_submitted_at
  on public.borrowing_items;
create trigger set_borrowing_return_submitted_at
  before update on public.borrowing_items
  for each row
  execute function public.set_borrowing_return_submitted_at();

update public.borrowing_items as items
set borrower_email = users.email
from auth.users as users
where items.user_id = users.id
  and items.borrower_email is null;

create index if not exists borrowing_items_user_submitted_at_idx
  on public.borrowing_items (user_id, submitted_at desc);

create index if not exists borrowing_items_unverified_due_date_idx
  on public.borrowing_items (user_id, expected_return_on)
  where return_verified_at is null;

create or replace function public.has_overdue_borrowing_item()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.borrowing_items
    where user_id = (select auth.uid())
      and expected_return_on < (now() at time zone 'Asia/Manila')::date
      and return_verified_at is null
  );
$$;

revoke all on function public.has_overdue_borrowing_item() from public, anon;
grant execute on function public.has_overdue_borrowing_item() to authenticated;

alter table public.borrowing_items enable row level security;
revoke all on table public.borrowing_items from public, anon, authenticated;
grant select on table public.borrowing_items to authenticated;
grant insert (
  user_id,
  borrower_email,
  item_name,
  purpose,
  borrowed_on,
  expected_return_on,
  evidence_path
)
  on table public.borrowing_items to authenticated;
grant update (return_evidence_path, return_verified_at, return_verified_by)
  on table public.borrowing_items to authenticated;

drop policy if exists "Residents can add their own borrowing records"
  on public.borrowing_items;
create policy "Residents can add their own borrowing records"
  on public.borrowing_items
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and borrower_email = (select auth.jwt() ->> 'email')
    and borrowed_on <= (now() at time zone 'Asia/Manila')::date
    and expected_return_on >= (now() at time zone 'Asia/Manila')::date
    and not (select public.has_overdue_borrowing_item())
  );

drop policy if exists "Residents and portal admins can read borrowing records"
  on public.borrowing_items;
create policy "Residents and portal admins can read borrowing records"
  on public.borrowing_items
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_portal_admin())
  );

drop policy if exists "Residents can submit return evidence"
  on public.borrowing_items;
create policy "Residents can submit return evidence"
  on public.borrowing_items
  for update
  to authenticated
  using (
    user_id = (select auth.uid())
    and return_evidence_path is null
    and return_verified_at is null
  )
  with check (
    user_id = (select auth.uid())
    and return_evidence_path is not null
    and return_submitted_at is not null
    and return_verified_at is null
    and return_verified_by is null
    and split_part(return_evidence_path, '/', 1) = (select auth.uid())::text
    and split_part(return_evidence_path, '/', 2) ~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-return\.(jpg|png|webp)$'
  );

drop policy if exists "Portal admins can verify item returns"
  on public.borrowing_items;
create policy "Portal admins can verify item returns"
  on public.borrowing_items
  for update
  to authenticated
  using (
    (select public.is_portal_admin())
    and return_evidence_path is not null
    and return_verified_at is null
  )
  with check (
    (select public.is_portal_admin())
    and return_evidence_path is not null
    and return_verified_at is not null
    and return_verified_by = (select auth.uid())
  );

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'borrowing-item-evidence',
  'borrowing-item-evidence',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Residents can upload their own borrowing evidence"
  on storage.objects;
create policy "Residents can upload their own borrowing evidence"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'borrowing-item-evidence'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Residents and portal admins can read borrowing evidence"
  on storage.objects;
create policy "Residents and portal admins can read borrowing evidence"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'borrowing-item-evidence'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_portal_admin())
    )
  );

notify pgrst, 'reload schema';
