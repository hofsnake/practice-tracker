-- Allow the instructor to delete a skill or sub-skill that has never been scored.
-- Skills that have any saved practice, including a removed practice, stay protected.
-- Checklist steps on a deleted unused skill are removed with it.
-- Direct table deletes stay blocked. Only instructor_delete_unused_skill can remove a skill.

create or replace function private.skill_family_ids(p_skill_id bigint)
returns bigint[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(id order by id), '{}'::bigint[])
  from public.skills
  where id = p_skill_id
     or parent_id = p_skill_id;
$$;

create or replace function private.skill_family_has_attempts(p_skill_id bigint)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.attempt_skills
    where skill_id = any (private.skill_family_ids(p_skill_id))
  );
$$;

create or replace function private.guard_unused_skill_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('absc.allow_unused_skill_delete', true) is distinct from 'on' then
    raise exception 'This cannot be deleted. Hide it instead so past practices stay in the data.';
  end if;
  if exists (
    select 1 from public.attempt_skills where skill_id = old.id
  ) then
    raise exception 'This skill has been scored. Hide it instead so past practices stay in the data.';
  end if;
  if exists (
    select 1 from public.skills where parent_id = old.id
  ) then
    raise exception 'Delete the unused sub-skills first.';
  end if;
  return old;
end;
$$;

create or replace function private.guard_unused_item_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('absc.allow_unused_skill_delete', true) is distinct from 'on' then
    raise exception 'This cannot be deleted. Hide it instead so past practices stay in the data.';
  end if;
  if exists (
    select 1
    from public.attempt_items
    where checklist_item_id = old.id
  ) then
    raise exception 'This step has been scored. Hide the skill instead so past practices stay in the data.';
  end if;
  return old;
end;
$$;

drop trigger if exists skills_no_delete on public.skills;
create trigger skills_no_delete
  before delete on public.skills
  for each row execute function private.guard_unused_skill_delete();

drop trigger if exists checklist_items_no_delete on public.checklist_items;
create trigger checklist_items_no_delete
  before delete on public.checklist_items
  for each row execute function private.guard_unused_item_delete();

create or replace function public.instructor_delete_unused_skill(p_skill_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_skill public.skills%rowtype;
  v_ids bigint[];
  v_id bigint;
begin
  perform private.assert_instructor();

  select * into v_skill
  from public.skills
  where id = p_skill_id
  for update;

  if not found then
    raise exception 'That skill is not on the list.';
  end if;

  -- Lock children too so a score cannot land while this unused skill is being removed.
  perform 1
  from public.skills
  where parent_id = p_skill_id
  for update;

  v_ids := private.skill_family_ids(p_skill_id);

  if private.skill_family_has_attempts(p_skill_id) then
    raise exception 'This skill has been scored. Hide it instead so past practices stay in the data.';
  end if;

  perform set_config('absc.allow_unused_skill_delete', 'on', true);

  delete from public.checklist_items
  where skill_id = any (v_ids);

  -- Children first, then the skill itself. A sub-skill delete only removes that sub-skill.
  foreach v_id in array v_ids
  loop
    if v_id is distinct from p_skill_id then
      delete from public.skills where id = v_id;
    end if;
  end loop;

  delete from public.skills where id = p_skill_id;

  return jsonb_build_object('skill_id', p_skill_id, 'deleted', true);
end;
$$;

revoke all on function private.skill_family_ids(bigint) from public, anon, authenticated, service_role;
revoke all on function private.skill_family_has_attempts(bigint) from public, anon, authenticated, service_role;
revoke all on function private.guard_unused_skill_delete() from public, anon, authenticated, service_role;
revoke all on function private.guard_unused_item_delete() from public, anon, authenticated, service_role;
revoke all on function public.instructor_delete_unused_skill(bigint) from public, anon, authenticated, service_role;

grant execute on function private.guard_unused_skill_delete() to authenticated;
grant execute on function private.guard_unused_item_delete() to authenticated;
grant execute on function public.instructor_delete_unused_skill(bigint) to authenticated;
