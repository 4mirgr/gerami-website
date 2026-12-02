-- Educational product grants in the existing shared Auth project.
-- This is independent of website/Clinic roles and IntMed's native subscriptions.
begin;

create table public.gerami_education_entitlements (
 user_id uuid not null references auth.users(id) on delete cascade,
 product_id text not null check (product_id='ventilator'),
 scope text not null check (scope='full'),
 active boolean not null default true,
 expires_at timestamptz,
 source text not null check (source in ('owner','purchase','institutional','manual')),
 created_at timestamptz not null default now(),
 primary key (user_id,product_id)
);
alter table public.gerami_education_entitlements enable row level security;
revoke all on public.gerami_education_entitlements from public,anon,authenticated;
grant select (user_id,product_id,scope,active,expires_at) on public.gerami_education_entitlements to authenticated;
create policy gerami_education_self_read on public.gerami_education_entitlements
 for select to authenticated using ((select auth.uid())=user_id);

-- Resolve the one existing verified owner once and persist its Auth UUID as the
-- grant key. Later admin assignments or email changes do not grant access.
do $$
declare owner_id uuid;
begin
 select u.id into owner_id from auth.users u
 join public.gerami_accounts a on a.user_id=u.id
 where u.email_confirmed_at is not null and u.deleted_at is null
   and a.role='admin' and a.enabled;
 if owner_id is null then
  raise exception 'Confirmed owner account is unavailable; refusing grant';
 end if;
 insert into public.gerami_education_entitlements(user_id,product_id,scope,source)
 values (owner_id,'ventilator','full','owner');
end;
$$;

commit;
