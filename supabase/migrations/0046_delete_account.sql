-- In-app account deletion.
begin;

-- Deleting a user cascades into attempts and mistakes, whose delete triggers log a sync change
-- for the user being removed and break the foreign key. This covers dashboard deletions too.
create function public.quiet_sync_on_user_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform set_config('focal.sync_projection', 'on', true);
  return old;
end $$;
create trigger quiet_sync_on_user_delete before delete on auth.users
for each row execute function public.quiet_sync_on_user_delete();

-- Files must be removed through the Storage API, or their bytes are orphaned. While any remain this
-- returns their paths and deletes nothing; an empty array means the account is gone.
create function public.delete_account(p_expected_user_id uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_paths text[];
  v_room uuid;
begin
  if v_uid is null or v_uid is distinct from p_expected_user_id then
    raise exception 'Account changed. Sign in again.' using errcode = '28000';
  end if;
  -- An unlocked device or a leaked session is not enough to delete an account.
  if not exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
    where a ->> 'method' = 'password' and to_timestamp((a ->> 'timestamp')::bigint) > now() - interval '10 minutes'
  ) then
    raise exception 'Enter your password again to delete your account.' using errcode = '28000';
  end if;

  select array_agg(f.name) into v_paths from (
    select o.name from storage.objects o
    where o.bucket_id = 'mistake-attachments' and o.name like v_uid::text || '/%' limit 1000
  ) f;
  if v_paths is not null then return v_paths; end if;

  -- Cancel the plans that hosted sessions put in friends' calendars.
  for v_room in select id from public.friend_study_sessions where owner_id = v_uid and ended_at is null order by id loop
    perform public.friend_study_end(v_room);
  end loop;
  delete from auth.users where id = v_uid;
  return '{}';
end $$;

revoke all on function public.quiet_sync_on_user_delete(), public.delete_account(uuid) from public, anon, authenticated;
grant execute on function public.delete_account(uuid) to authenticated;

commit;
