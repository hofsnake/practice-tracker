-- ABSC 370 Practice Tracker
-- Students are numbers only. Do not add name, email, or student-id columns.
-- Scoring runs through class-code functions. The class code never grants instructor access.
-- A saved practice keeps the checklist wording and score from the moment it was submitted.

create schema if not exists private;

revoke all on schema private from public, anon, authenticated;
-- authenticated needs usage so row-level policies can call private.is_instructor().
-- anon does not. Other private functions stay revoked from API roles.
grant usage on schema private to authenticated;

-- pgcrypto lives in `extensions` on Supabase. digest() hashes the phone key.
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.instructors (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.instructors is
  'Accounts that may manage the class. Students do not get rows here.';

create table public.app_settings (
  id smallint primary key default 1,
  class_code text not null,
  edit_window_minutes integer not null default 120,
  updated_at timestamptz not null default now(),
  constraint app_settings_singleton check (id = 1),
  constraint app_settings_code_format check (class_code ~ '^[A-Za-z0-9-]{4,40}$'),
  constraint app_settings_window check (edit_window_minutes between 15 and 480)
);

comment on table public.app_settings is
  'One row. Class code is a shared classroom gate, not an instructor login.';

comment on column public.app_settings.edit_window_minutes is
  'How long the same phone can fix or remove a practice. Default is 2 hours.';

create table public.students (
  id bigint generated always as identity primary key,
  student_number text not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint students_number_digits check (student_number ~ '^[0-9]{1,6}$'),
  constraint students_number_unique unique (student_number)
);

comment on table public.students is
  'Instructor-assigned numbers only. Never store a name, email, or university ID.';

comment on column public.students.student_number is
  'Digits only. The instructor keeps the name list outside this app.';

create table public.skills (
  id bigint generated always as identity primary key,
  name text not null,
  parent_id bigint references public.skills (id) on delete restrict,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  constraint skills_name_length check (char_length(name) between 1 and 80)
);

comment on table public.skills is
  'A skill or one sub-skill. Sub-skills point at a top-level skill and cannot nest further.';

create table public.checklist_items (
  id bigint generated always as identity primary key,
  skill_id bigint not null references public.skills (id) on delete restrict,
  body text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint checklist_items_body_length check (char_length(body) between 1 and 400)
);

comment on column public.checklist_items.is_active is
  'Turned on for scoring. Off steps stay on the checklist but do not count.';

comment on column public.checklist_items.archived_at is
  'Removed from the live checklist. Past practices keep their own copy of the step.';

create table public.attempts (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students (id) on delete restrict,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  scorer_key_hash text not null,
  constraint attempts_scorer_hash_length check (char_length(scorer_key_hash) = 64)
);

comment on column public.attempts.scorer_key_hash is
  'SHA-256 of a random key that stays on the scoring phone. It is not a person and is not exported.';

create table public.attempt_skills (
  id bigint generated always as identity primary key,
  attempt_id bigint not null references public.attempts (id) on delete restrict,
  skill_id bigint not null references public.skills (id) on delete restrict,
  skill_name_snapshot text not null,
  parent_name_snapshot text,
  correct_count integer not null,
  total_count integer not null,
  score_percent integer generated always as (
    round((correct_count::numeric * 100) / total_count)::integer
  ) stored,
  constraint attempt_skills_counts check (
    total_count > 0
    and correct_count >= 0
    and correct_count <= total_count
  ),
  constraint attempt_skills_unique unique (attempt_id, skill_id)
);

comment on table public.attempt_skills is
  'One score per skill inside a practice. Percent matches round(correct * 100 / total): 5 of 6 is 83.';

create table public.attempt_items (
  id bigint generated always as identity primary key,
  attempt_skill_id bigint not null references public.attempt_skills (id) on delete restrict,
  checklist_item_id bigint not null references public.checklist_items (id) on delete restrict,
  body_snapshot text not null,
  sort_order integer not null,
  is_correct boolean not null,
  constraint attempt_items_unique unique (attempt_skill_id, checklist_item_id)
);

comment on column public.attempt_items.body_snapshot is
  'Wording at the time of the practice. Later edits to the live checklist do not change this.';

create index skills_parent_id_idx on public.skills (parent_id);
create index checklist_items_skill_id_idx on public.checklist_items (skill_id);
create index checklist_items_live_idx on public.checklist_items (skill_id, sort_order)
  where archived_at is null and is_active;
create index attempts_student_id_idx on public.attempts (student_id, submitted_at desc);
create index attempts_open_scorer_idx on public.attempts (scorer_key_hash, submitted_at desc)
  where deleted_at is null;
create index attempt_skills_attempt_id_idx on public.attempt_skills (attempt_id);
create index attempt_skills_skill_id_idx on public.attempt_skills (skill_id);
create index attempt_items_attempt_skill_id_idx on public.attempt_items (attempt_skill_id);
create index attempt_items_checklist_item_id_idx on public.attempt_items (checklist_item_id);

-- ---------------------------------------------------------------------------
-- Shape guards
-- ---------------------------------------------------------------------------

create or replace function private.prevent_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'This cannot be deleted. Hide it instead so past practices stay in the data.';
end;
$$;

create or replace function private.enforce_skill_shape()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_parent bigint;
begin
  new.name := btrim(new.name);
  if new.name is null or char_length(new.name) < 1 or char_length(new.name) > 80 then
    raise exception 'Give the skill a name up to 80 characters.';
  end if;

  if new.parent_id is not null then
    if new.id is not null and new.parent_id = new.id then
      raise exception 'A skill cannot be its own sub-skill.';
    end if;

    select parent_id into parent_parent
    from public.skills
    where id = new.parent_id;

    if not found then
      raise exception 'Choose a skill to put this sub-skill under.';
    end if;

    if parent_parent is not null then
      raise exception 'A sub-skill cannot contain another sub-skill.';
    end if;

    if new.id is not null and exists (
      select 1 from public.skills child where child.parent_id = new.id
    ) then
      raise exception 'Move the sub-skills out before making this a sub-skill.';
    end if;
  end if;

  return new;
end;
$$;

create or replace function private.enforce_checklist_item()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.skill_id is distinct from old.skill_id then
    raise exception 'A step cannot be moved to a different skill.';
  end if;

  new.body := btrim(new.body);
  if new.body is null or char_length(new.body) < 1 or char_length(new.body) > 400 then
    raise exception 'Write the step in 400 characters or fewer.';
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;

  return new;
end;
$$;

create or replace function private.enforce_student_number()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.student_number := btrim(new.student_number);
  if new.student_number !~ '^[0-9]{1,6}$' then
    raise exception 'Student numbers use digits only, up to 6 digits. Do not enter a name.';
  end if;
  return new;
end;
$$;

create or replace function private.enforce_settings()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.class_code := btrim(new.class_code);
  if new.class_code !~ '^[A-Za-z0-9-]{4,40}$' then
    raise exception 'Use 4 to 40 letters, numbers, or hyphens for the class code.';
  end if;
  if new.edit_window_minutes < 15 or new.edit_window_minutes > 480 then
    raise exception 'The fix window must be between 15 minutes and 8 hours.';
  end if;
  new.updated_at := now();
  new.id := 1;
  return new;
end;
$$;

create or replace function private.protect_attempt()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.submitted_at is distinct from old.submitted_at
     or new.scorer_key_hash is distinct from old.scorer_key_hash
     or new.id is distinct from old.id
  then
    raise exception 'The original time on a practice cannot be changed.';
  end if;
  return new;
end;
$$;

create or replace function private.protect_attempt_skill()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.attempt_id is distinct from old.attempt_id
     or new.skill_id is distinct from old.skill_id
     or new.skill_name_snapshot is distinct from old.skill_name_snapshot
     or new.parent_name_snapshot is distinct from old.parent_name_snapshot
     or new.total_count is distinct from old.total_count
  then
    raise exception 'Saved skill names and step counts on a practice cannot be rewritten.';
  end if;
  return new;
end;
$$;

create or replace function private.protect_attempt_item()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.body_snapshot is distinct from old.body_snapshot
     or new.sort_order is distinct from old.sort_order
     or new.checklist_item_id is distinct from old.checklist_item_id
     or new.attempt_skill_id is distinct from old.attempt_skill_id
  then
    raise exception 'Saved checklist steps cannot be rewritten.';
  end if;
  return new;
end;
$$;

create or replace function private.recompute_attempt_skill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  sid bigint := coalesce(new.attempt_skill_id, old.attempt_skill_id);
begin
  update public.attempt_skills
  set correct_count = (
    select count(*)::integer
    from public.attempt_items
    where attempt_skill_id = sid and is_correct
  )
  where id = sid;
  return null;
end;
$$;

create trigger students_no_delete
  before delete on public.students
  for each row execute function private.prevent_delete();

create trigger skills_no_delete
  before delete on public.skills
  for each row execute function private.prevent_delete();

create trigger checklist_items_no_delete
  before delete on public.checklist_items
  for each row execute function private.prevent_delete();

create trigger attempts_no_delete
  before delete on public.attempts
  for each row execute function private.prevent_delete();

create trigger attempt_skills_no_delete
  before delete on public.attempt_skills
  for each row execute function private.prevent_delete();

create trigger attempt_items_no_delete
  before delete on public.attempt_items
  for each row execute function private.prevent_delete();

create trigger students_number
  before insert or update on public.students
  for each row execute function private.enforce_student_number();

create trigger skills_shape
  before insert or update on public.skills
  for each row execute function private.enforce_skill_shape();

create trigger checklist_items_shape
  before insert or update on public.checklist_items
  for each row execute function private.enforce_checklist_item();

create trigger app_settings_shape
  before insert or update on public.app_settings
  for each row execute function private.enforce_settings();

create trigger attempts_protect
  before update on public.attempts
  for each row execute function private.protect_attempt();

create trigger attempt_skills_protect
  before update on public.attempt_skills
  for each row execute function private.protect_attempt_skill();

create trigger attempt_items_protect
  before update on public.attempt_items
  for each row execute function private.protect_attempt_item();

create trigger attempt_items_recompute
  after insert or update of is_correct on public.attempt_items
  for each row execute function private.recompute_attempt_skill();

-- Hosted projects start from a placeholder code. Local seed replaces it.
insert into public.app_settings (id, class_code, edit_window_minutes)
values (1, 'change-me-now', 120);

-- ---------------------------------------------------------------------------
-- Scoring functions
-- ---------------------------------------------------------------------------

create or replace function private.is_instructor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.instructors
    where user_id = (select auth.uid())
  );
$$;

create or replace function private.assert_instructor()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_instructor()) then
    raise exception 'Sign in as the instructor to do that.' using errcode = '42501';
  end if;
end;
$$;

create or replace function private.assert_class_code(p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_code is null or not exists (
    select 1 from public.app_settings where id = 1 and class_code = p_code
  ) then
    raise exception 'That class code is not right.' using errcode = '28000';
  end if;
end;
$$;

create or replace function private.scorer_hash(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(p_key, 'utf8'), 'sha256'), 'hex');
$$;

create or replace function private.checked_map(p_items jsonb)
returns table (item_id bigint, is_correct boolean)
language plpgsql
immutable
set search_path = ''
as $$
declare
  elem jsonb;
  raw_id text;
  raw_correct text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'The checklist could not be read. Open it again.';
  end if;

  for elem in select value from jsonb_array_elements(p_items)
  loop
    raw_id := elem ->> 'id';
    raw_correct := elem ->> 'correct';
    if raw_id is null or raw_id !~ '^[0-9]+$' then
      raise exception 'The checklist could not be read. Open it again.';
    end if;
    if raw_correct is not null and raw_correct not in ('true', 'false') then
      raise exception 'The checklist could not be read. Open it again.';
    end if;
    item_id := raw_id::bigint;
    is_correct := coalesce(raw_correct::boolean, false);
    return next;
  end loop;
end;
$$;

create or replace function private.attempt_result(p_attempt_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  select jsonb_build_object(
    'attempt_id', a.id,
    'submitted_at', a.submitted_at,
    'student_id', a.student_id,
    'student_number', st.student_number,
    'skills', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'skill_id', s.skill_id,
          'name', s.skill_name_snapshot,
          'parent_name', s.parent_name_snapshot,
          'correct', s.correct_count,
          'total', s.total_count,
          'percent', s.score_percent,
          'items', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', i.checklist_item_id,
                'body', i.body_snapshot,
                'sort_order', i.sort_order,
                'correct', i.is_correct
              )
              order by i.sort_order, i.id
            )
            from public.attempt_items i
            where i.attempt_skill_id = s.id
          ), '[]'::jsonb)
        )
        order by s.id
      )
      from public.attempt_skills s
      where s.attempt_id = a.id
    ), '[]'::jsonb)
  )
  into result
  from public.attempts a
  join public.students st on st.id = a.student_id
  where a.id = p_attempt_id;

  return result;
end;
$$;

create or replace function private.create_attempt(
  p_student_id bigint,
  p_scorer_hash text,
  p_skills jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt_id bigint;
  v_skill jsonb;
  v_skill_id bigint;
  v_seen_skills bigint[] := '{}';
  v_active_ids bigint[];
  v_given_ids bigint[];
  v_given_count integer;
  v_item record;
  v_marked boolean;
  v_attempt_skill_id bigint;
  v_skill_name text;
  v_parent_name text;
  v_archived timestamptz;
  v_parent_archived timestamptz;
begin
  if p_scorer_hash is null or char_length(p_scorer_hash) <> 64 then
    raise exception 'This phone could not be recognized. Reload the page.';
  end if;

  if p_skills is null or jsonb_typeof(p_skills) <> 'array'
     or jsonb_array_length(p_skills) < 1
     or jsonb_array_length(p_skills) > 8 then
    raise exception 'Pick at least one skill.';
  end if;

  if not exists (
    select 1 from public.students
    where id = p_student_id and archived_at is null
  ) then
    raise exception 'That student number is not on the list.';
  end if;

  insert into public.attempts (student_id, scorer_key_hash)
  values (p_student_id, p_scorer_hash)
  returning id into v_attempt_id;

  for v_skill in select value from jsonb_array_elements(p_skills)
  loop
    if jsonb_typeof(v_skill) <> 'object'
       or coalesce(v_skill ->> 'skill_id', '') !~ '^[0-9]+$' then
      raise exception 'Pick the skills again.';
    end if;

    v_skill_id := (v_skill ->> 'skill_id')::bigint;
    if v_skill_id = any (v_seen_skills) then
      raise exception 'Each skill can only be scored once in a practice.';
    end if;
    v_seen_skills := v_seen_skills || v_skill_id;

    select s.name, s.archived_at, p.name, p.archived_at
      into v_skill_name, v_archived, v_parent_name, v_parent_archived
    from public.skills s
    left join public.skills p on p.id = s.parent_id
    where s.id = v_skill_id;

    if not found or v_archived is not null or v_parent_archived is not null then
      raise exception 'One of those skills is not available.';
    end if;

    select coalesce(array_agg(locked.id order by locked.id), '{}'::bigint[])
      into v_active_ids
    from (
      select id
      from public.checklist_items
      where skill_id = v_skill_id
        and archived_at is null
        and is_active
      for update
    ) locked;

    if cardinality(v_active_ids) = 0 then
      raise exception 'One of those skills has no steps turned on.';
    end if;

    select coalesce(array_agg(item_id order by item_id), '{}'::bigint[]), count(*)::integer
      into v_given_ids, v_given_count
    from private.checked_map(v_skill -> 'items');

    if v_given_count <> cardinality(v_active_ids)
       or v_given_ids is distinct from v_active_ids then
      raise exception 'The checklist changed. Go back and open it again.';
    end if;

    insert into public.attempt_skills (
      attempt_id,
      skill_id,
      skill_name_snapshot,
      parent_name_snapshot,
      correct_count,
      total_count
    ) values (
      v_attempt_id,
      v_skill_id,
      v_skill_name,
      v_parent_name,
      0,
      cardinality(v_active_ids)
    )
    returning id into v_attempt_skill_id;

    for v_item in
      select id, body, sort_order
      from public.checklist_items
      where skill_id = v_skill_id
        and archived_at is null
        and is_active
      order by sort_order, id
    loop
      select cm.is_correct into v_marked
      from private.checked_map(v_skill -> 'items') cm
      where cm.item_id = v_item.id;

      insert into public.attempt_items (
        attempt_skill_id,
        checklist_item_id,
        body_snapshot,
        sort_order,
        is_correct
      ) values (
        v_attempt_skill_id,
        v_item.id,
        v_item.body,
        v_item.sort_order,
        coalesce(v_marked, false)
      );
    end loop;
  end loop;

  return private.attempt_result(v_attempt_id);
end;
$$;

create or replace function private.update_attempt_checks(
  p_attempt_id bigint,
  p_student_id bigint,
  p_skills jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.attempts%rowtype;
  v_skill jsonb;
  v_skill_id bigint;
  v_seen_skills bigint[] := '{}';
  v_existing_skills bigint[];
  v_snapshot_ids bigint[];
  v_given_ids bigint[];
  v_given_count integer;
  v_attempt_skill_id bigint;
  v_item_id bigint;
  v_marked boolean;
begin
  select * into v_attempt
  from public.attempts
  where id = p_attempt_id
  for update;

  if not found or v_attempt.deleted_at is not null then
    raise exception 'That practice was already removed.';
  end if;

  if p_skills is null or jsonb_typeof(p_skills) <> 'array' then
    raise exception 'The checklist could not be read. Open it again.';
  end if;

  if not exists (
    select 1 from public.students
    where id = p_student_id and archived_at is null
  ) then
    raise exception 'That student number is not on the list.';
  end if;

  select coalesce(array_agg(skill_id order by skill_id), '{}'::bigint[])
    into v_existing_skills
  from public.attempt_skills
  where attempt_id = p_attempt_id;

  for v_skill in select value from jsonb_array_elements(p_skills)
  loop
    if jsonb_typeof(v_skill) <> 'object'
       or coalesce(v_skill ->> 'skill_id', '') !~ '^[0-9]+$' then
      raise exception 'The checklist could not be read. Open it again.';
    end if;
    v_skill_id := (v_skill ->> 'skill_id')::bigint;
    if v_skill_id = any (v_seen_skills) then
      raise exception 'Each skill can only be scored once in a practice.';
    end if;
    v_seen_skills := v_seen_skills || v_skill_id;
  end loop;

  if (select coalesce(array_agg(x order by x), '{}'::bigint[]) from unnest(v_seen_skills) as x)
     is distinct from v_existing_skills then
    raise exception 'The skills on a saved practice cannot be changed. Remove it and score again.';
  end if;

  for v_skill in select value from jsonb_array_elements(p_skills)
  loop
    v_skill_id := (v_skill ->> 'skill_id')::bigint;

    select id into v_attempt_skill_id
    from public.attempt_skills
    where attempt_id = p_attempt_id and skill_id = v_skill_id;

    select coalesce(array_agg(checklist_item_id order by checklist_item_id), '{}'::bigint[])
      into v_snapshot_ids
    from public.attempt_items
    where attempt_skill_id = v_attempt_skill_id;

    select coalesce(array_agg(item_id order by item_id), '{}'::bigint[]), count(*)::integer
      into v_given_ids, v_given_count
    from private.checked_map(v_skill -> 'items');

    if v_given_count <> cardinality(v_snapshot_ids)
       or v_given_ids is distinct from v_snapshot_ids then
      raise exception 'The checklist could not be read. Open it again.';
    end if;

    for v_item_id, v_marked in
      select item_id, is_correct from private.checked_map(v_skill -> 'items')
    loop
      update public.attempt_items
      set is_correct = v_marked
      where attempt_skill_id = v_attempt_skill_id
        and checklist_item_id = v_item_id;
    end loop;
  end loop;

  update public.attempts
  set student_id = p_student_id,
      updated_at = now()
  where id = p_attempt_id;

  return private.attempt_result(p_attempt_id);
end;
$$;

create or replace function private.edit_window_open(p_submitted_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_submitted_at + make_interval(mins => (
    select edit_window_minutes from public.app_settings where id = 1
  )) >= now();
$$;

create or replace function public.scorer_bootstrap(p_class_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_class_code(p_class_code);

  return jsonb_build_object(
    'students', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', id,
          'student_number', student_number
        )
        order by student_number::bigint, id
      )
      from public.students
      where archived_at is null
    ), '[]'::jsonb),
    'skills', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'name', s.name,
          'parent_id', s.parent_id,
          'sort_order', s.sort_order
        )
        order by coalesce(p.sort_order, s.sort_order), s.parent_id nulls first, s.sort_order, s.id
      )
      from public.skills s
      left join public.skills p on p.id = s.parent_id
      where s.archived_at is null
        and (s.parent_id is null or p.archived_at is null)
        and (
          exists (
            select 1 from public.checklist_items i
            where i.skill_id = s.id and i.archived_at is null and i.is_active
          )
          or exists (
            select 1
            from public.skills c
            join public.checklist_items i on i.skill_id = c.id
            where c.parent_id = s.id
              and c.archived_at is null
              and i.archived_at is null
              and i.is_active
          )
        )
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', i.id,
          'skill_id', i.skill_id,
          'body', i.body,
          'sort_order', i.sort_order
        )
        order by i.skill_id, i.sort_order, i.id
      )
      from public.checklist_items i
      join public.skills s on s.id = i.skill_id
      left join public.skills p on p.id = s.parent_id
      where i.archived_at is null
        and i.is_active
        and s.archived_at is null
        and (s.parent_id is null or p.archived_at is null)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.scorer_submit_attempt(
  p_class_code text,
  p_scorer_key text,
  p_student_id bigint,
  p_skills jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_class_code(p_class_code);
  if p_scorer_key is null or char_length(p_scorer_key) < 20 or char_length(p_scorer_key) > 200 then
    raise exception 'This phone could not be recognized. Reload the page.';
  end if;
  return private.create_attempt(p_student_id, private.scorer_hash(p_scorer_key), p_skills);
end;
$$;

create or replace function public.scorer_recent_attempts(
  p_class_code text,
  p_scorer_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
begin
  perform private.assert_class_code(p_class_code);
  if p_scorer_key is null or char_length(p_scorer_key) < 20 or char_length(p_scorer_key) > 200 then
    raise exception 'This phone could not be recognized. Reload the page.';
  end if;
  v_hash := private.scorer_hash(p_scorer_key);

  return coalesce((
    select jsonb_agg(private.attempt_result(recent.id) order by recent.submitted_at desc)
    from (
      select id, submitted_at
      from public.attempts
      where scorer_key_hash = v_hash
        and deleted_at is null
        and private.edit_window_open(submitted_at)
      order by submitted_at desc
      limit 20
    ) recent
  ), '[]'::jsonb);
end;
$$;

create or replace function public.scorer_update_attempt(
  p_class_code text,
  p_scorer_key text,
  p_attempt_id bigint,
  p_student_id bigint,
  p_skills jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_row public.attempts%rowtype;
begin
  perform private.assert_class_code(p_class_code);
  if p_scorer_key is null or char_length(p_scorer_key) < 20 or char_length(p_scorer_key) > 200 then
    raise exception 'This phone could not be recognized. Reload the page.';
  end if;
  v_hash := private.scorer_hash(p_scorer_key);

  select * into v_row from public.attempts where id = p_attempt_id;
  if not found or v_row.scorer_key_hash is distinct from v_hash then
    raise exception 'This phone cannot change that practice.';
  end if;
  if v_row.deleted_at is not null then
    raise exception 'That practice was already removed.';
  end if;
  if not private.edit_window_open(v_row.submitted_at) then
    raise exception 'The time to change this practice has passed. Ask the instructor to fix it.';
  end if;

  return private.update_attempt_checks(p_attempt_id, p_student_id, p_skills);
end;
$$;

create or replace function public.scorer_delete_attempt(
  p_class_code text,
  p_scorer_key text,
  p_attempt_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_row public.attempts%rowtype;
begin
  perform private.assert_class_code(p_class_code);
  if p_scorer_key is null or char_length(p_scorer_key) < 20 or char_length(p_scorer_key) > 200 then
    raise exception 'This phone could not be recognized. Reload the page.';
  end if;
  v_hash := private.scorer_hash(p_scorer_key);

  select * into v_row from public.attempts where id = p_attempt_id for update;
  if not found or v_row.scorer_key_hash is distinct from v_hash then
    raise exception 'This phone cannot change that practice.';
  end if;
  if v_row.deleted_at is not null then
    raise exception 'That practice was already removed.';
  end if;
  if not private.edit_window_open(v_row.submitted_at) then
    raise exception 'The time to change this practice has passed. Ask the instructor to fix it.';
  end if;

  update public.attempts
  set deleted_at = now(),
      updated_at = now()
  where id = p_attempt_id;

  return jsonb_build_object('attempt_id', p_attempt_id, 'removed', true);
end;
$$;

create or replace function public.instructor_update_attempt(
  p_attempt_id bigint,
  p_student_id bigint,
  p_skills jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_instructor();
  return private.update_attempt_checks(p_attempt_id, p_student_id, p_skills);
end;
$$;

create or replace function public.instructor_delete_attempt(p_attempt_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_instructor();

  if not exists (select 1 from public.attempts where id = p_attempt_id and deleted_at is null) then
    raise exception 'That practice was already removed.';
  end if;

  update public.attempts
  set deleted_at = now(),
      updated_at = now()
  where id = p_attempt_id;

  return jsonb_build_object('attempt_id', p_attempt_id, 'removed', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges. Anon can call scoring functions only. It cannot read tables.
-- ---------------------------------------------------------------------------

revoke all on function private.is_instructor() from public, anon, authenticated, service_role;
revoke all on function private.assert_instructor() from public, anon, authenticated, service_role;
revoke all on function private.assert_class_code(text) from public, anon, authenticated, service_role;
revoke all on function private.scorer_hash(text) from public, anon, authenticated, service_role;
revoke all on function private.checked_map(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.attempt_result(bigint) from public, anon, authenticated, service_role;
revoke all on function private.create_attempt(bigint, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function private.update_attempt_checks(bigint, bigint, jsonb) from public, anon, authenticated, service_role;
revoke all on function private.edit_window_open(timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.prevent_delete() from public, anon, authenticated, service_role;
revoke all on function private.enforce_skill_shape() from public, anon, authenticated, service_role;
revoke all on function private.enforce_checklist_item() from public, anon, authenticated, service_role;
revoke all on function private.enforce_student_number() from public, anon, authenticated, service_role;
revoke all on function private.enforce_settings() from public, anon, authenticated, service_role;
revoke all on function private.protect_attempt() from public, anon, authenticated, service_role;
revoke all on function private.protect_attempt_skill() from public, anon, authenticated, service_role;
revoke all on function private.protect_attempt_item() from public, anon, authenticated, service_role;
revoke all on function private.recompute_attempt_skill() from public, anon, authenticated, service_role;

grant execute on function private.is_instructor() to authenticated;

-- Instructor writes fire these as triggers. They cannot be called as normal queries.
grant execute on function private.prevent_delete() to authenticated;
grant execute on function private.enforce_skill_shape() to authenticated;
grant execute on function private.enforce_checklist_item() to authenticated;
grant execute on function private.enforce_student_number() to authenticated;
grant execute on function private.enforce_settings() to authenticated;
grant execute on function private.protect_attempt() to authenticated;
grant execute on function private.protect_attempt_skill() to authenticated;
grant execute on function private.protect_attempt_item() to authenticated;
grant execute on function private.recompute_attempt_skill() to authenticated;

revoke all on function public.scorer_bootstrap(text) from public, anon, authenticated, service_role;
revoke all on function public.scorer_submit_attempt(text, text, bigint, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.scorer_recent_attempts(text, text) from public, anon, authenticated, service_role;
revoke all on function public.scorer_update_attempt(text, text, bigint, bigint, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.scorer_delete_attempt(text, text, bigint) from public, anon, authenticated, service_role;
revoke all on function public.instructor_update_attempt(bigint, bigint, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.instructor_delete_attempt(bigint) from public, anon, authenticated, service_role;

grant execute on function public.scorer_bootstrap(text) to anon, authenticated, service_role;
grant execute on function public.scorer_submit_attempt(text, text, bigint, jsonb) to anon, authenticated, service_role;
grant execute on function public.scorer_recent_attempts(text, text) to anon, authenticated, service_role;
grant execute on function public.scorer_update_attempt(text, text, bigint, bigint, jsonb) to anon, authenticated, service_role;
grant execute on function public.scorer_delete_attempt(text, text, bigint) to anon, authenticated, service_role;
grant execute on function public.instructor_update_attempt(bigint, bigint, jsonb) to authenticated;
grant execute on function public.instructor_delete_attempt(bigint) to authenticated;

revoke all on table public.instructors from anon, authenticated, service_role;
revoke all on table public.app_settings from anon, authenticated, service_role;
revoke all on table public.students from anon, authenticated, service_role;
revoke all on table public.skills from anon, authenticated, service_role;
revoke all on table public.checklist_items from anon, authenticated, service_role;
revoke all on table public.attempts from anon, authenticated, service_role;
revoke all on table public.attempt_skills from anon, authenticated, service_role;
revoke all on table public.attempt_items from anon, authenticated, service_role;

grant select on public.instructors to authenticated;
grant select, insert, update, delete on public.instructors to service_role;

grant select, update on public.app_settings to authenticated, service_role;
grant select, insert, update on public.students to authenticated, service_role;
grant select, insert, update on public.skills to authenticated, service_role;
grant select, insert, update on public.checklist_items to authenticated, service_role;

grant select (id, student_id, submitted_at, updated_at, deleted_at)
  on public.attempts to authenticated, service_role;
grant select on public.attempt_skills to authenticated, service_role;
grant select on public.attempt_items to authenticated, service_role;

revoke all on all sequences in schema public from anon, authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Row level security. No policy for anon: the Data API returns nothing.
-- ---------------------------------------------------------------------------

alter table public.instructors enable row level security;
alter table public.app_settings enable row level security;
alter table public.students enable row level security;
alter table public.skills enable row level security;
alter table public.checklist_items enable row level security;
alter table public.attempts enable row level security;
alter table public.attempt_skills enable row level security;
alter table public.attempt_items enable row level security;

create policy instructors_select_self on public.instructors
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy app_settings_instructor on public.app_settings
  for select to authenticated
  using ((select private.is_instructor()));

create policy app_settings_instructor_update on public.app_settings
  for update to authenticated
  using ((select private.is_instructor()))
  with check ((select private.is_instructor()));

create policy students_instructor on public.students
  for all to authenticated
  using ((select private.is_instructor()))
  with check ((select private.is_instructor()));

create policy skills_instructor on public.skills
  for all to authenticated
  using ((select private.is_instructor()))
  with check ((select private.is_instructor()));

create policy checklist_items_instructor on public.checklist_items
  for all to authenticated
  using ((select private.is_instructor()))
  with check ((select private.is_instructor()));

create policy attempts_instructor_select on public.attempts
  for select to authenticated
  using ((select private.is_instructor()));

create policy attempt_skills_instructor_select on public.attempt_skills
  for select to authenticated
  using ((select private.is_instructor()));

create policy attempt_items_instructor_select on public.attempt_items
  for select to authenticated
  using ((select private.is_instructor()));
