begin;
-- Installing this migration does not reset a season.
alter table public.team_state add column if not exists reset_epoch bigint not null default 0;

-- A delegated administrator could otherwise recover the owner's password.
-- The existing emergency recovery script uses the SQL Editor and marks its code.
alter table public.club_reset_tokens add column if not exists owner_emergency boolean not null default false;
select pg_advisory_xact_lock(328794,2701);
delete from public.club_reset_tokens r using public.club_accounts a
where r.account_id=a.id and a.is_owner and not r.owner_emergency;

create or replace function public.sisal_protect_owner_recovery() returns trigger
language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.club_accounts where id=new.account_id and is_owner)
   and not new.owner_emergency then
  raise exception 'OWNER_RECOVERY';
 end if;
 return new;
end $$;
drop trigger if exists sisal_protect_owner_recovery on public.club_reset_tokens;
create trigger sisal_protect_owner_recovery before insert or update on public.club_reset_tokens
for each row execute function public.sisal_protect_owner_recovery();
revoke all on function public.sisal_protect_owner_recovery() from public,anon,authenticated;

create or replace function public.sisal_season_reset(
 p_session text, p_apply boolean default false,
 p_version integer default null, p_expected jsonb default null
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor public.club_accounts;
 snapshot jsonb;
 counts jsonb;
 next_epoch bigint;
begin
 if p_apply then
  -- Same lock as login, password changes, recovery and role changes.
  perform pg_advisory_xact_lock(328794,2701);
 end if;
 select a.* into actor from public.club_accounts a
 join public.club_sessions s on s.account_id=a.id
 where s.token_hash=p_session and s.expires_at>now() and a.status='active';
 if not found then raise exception 'UNAUTHORIZED';end if;
 if not actor.is_owner or actor.player_key<>'adrathetrue02' then raise exception 'SEASON_OWNER';end if;

 if p_apply then
  if actor.version is distinct from p_version then raise exception 'RECENT_LOGIN';end if;
  -- Same ordering as the editorial job: team -> lease -> queue.
  perform 1 from public.team_state order by role for update;
  perform 1 from public.club_editorial_lock where singleton for update;
  perform 1 from public.club_paper_queue53 where singleton for update;
 end if;

 select jsonb_object_agg(role,revision) into snapshot from public.team_state;
 if not (coalesce(snapshot,'{}') ?& array['own','opponent']) then raise exception 'SEASON_SETUP';end if;
 select jsonb_build_object(
  'ownFiles',(select count(*) from public.team_state t cross join lateral jsonb_object_keys(t.files) k where t.role='own'),
  'opponentFiles',(select count(*) from public.team_state t cross join lateral jsonb_object_keys(t.files) k where t.role='opponent'),
  'editions',(select count(*) from public.club_editions),
  'hasData',exists(select 1 from public.team_state where files<>'{}' or totals is not null or memory<>'{"schemaVersion":1,"snapshots":[]}')
   or exists(select 1 from public.club_editions)
   or exists(select 1 from public.club_paper_queue53 where fingerprint is not null)
 ) into counts;
 select max(reset_epoch) into next_epoch from public.team_state;

 if p_apply is not true then
  return counts||jsonb_build_object('expected',snapshot,'resetEpoch',next_epoch);
 end if;
 if p_expected is distinct from snapshot then raise exception 'SEASON_CHANGED';end if;
 if not (counts->>'hasData')::boolean then raise exception 'SEASON_EMPTY';end if;
 next_epoch:=next_epoch+1;
 update public.team_state set files='{}',totals=null,memory='{"schemaVersion":1,"snapshots":[]}',
  reset_epoch=next_epoch,revision=revision+1,updated_at=now();
 -- Invalidate work already claimed by Gemini and queued background jobs.
 update public.club_editorial_lock set lease=null,until_at=null,attempted_at=null where singleton;
 update public.club_paper_queue53 set fingerprint=null,generation=generation+1,actor_id=null,
  due_at=null,completed_at=null,last_error=null,attempted_at=null where singleton;
 delete from public.club_events where kind='paper'; -- matching read markers cascade
 delete from public.club_editions;
 insert into public.club_account_audit(actor,target,action) values(actor.id,actor.id,'season_reset');
 return counts||jsonb_build_object('ok',true,'resetEpoch',next_epoch);
end $$;
revoke all on function public.sisal_season_reset(text,boolean,integer,jsonb) from public,anon,authenticated;
grant execute on function public.sisal_season_reset(text,boolean,integer,jsonb) to service_role;
-- Legacy photos are stored with position-based keys. Recover only an
-- unambiguous personal photo, even when the roster files have been cleared.
create or replace function public.sisal_personal_legacy_photo(p_session text) returns jsonb
language sql security definer set search_path='' as $$
 with candidate as (
  select p.player_key,p.record,p.image_path from public.player_photos p
  join public.club_sessions s on s.token_hash=p_session and s.expires_at>now()
  join public.club_accounts a on a.id=s.account_id and a.status='active'
  where p.player_key=p.record->>'playerKey'
   and p.player_key not like '["photo-v2",%'
   and coalesce(nullif(p.record->>'clubId',''),'328794')='328794'
   and lower(btrim(regexp_replace(normalize(p.record->>'playerName',NFKC),'[[:space:]]+',' ','g')))=a.player_key
  limit 2
 )
 select case when count(*)=1 then (jsonb_agg(to_jsonb(candidate)))->0 end from candidate;
$$;
revoke all on function public.sisal_personal_legacy_photo(text) from public,anon,authenticated;
grant execute on function public.sisal_personal_legacy_photo(text) to service_role;
commit;
