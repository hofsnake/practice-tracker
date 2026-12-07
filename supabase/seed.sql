-- Example data for local demos. Clearly labeled. Not course content.
-- Hosted deploys that only run migrations do not load this file.

update public.app_settings
set class_code = 'example-class',
    edit_window_minutes = 120
where id = 1;

insert into public.students (student_number)
select n::text
from generate_series(1, 12) as n;

do $$
declare
  skill_a bigint;
  skill_b bigint;
  sub_b1 bigint;
  sub_b2 bigint;
begin
  insert into public.skills (name, sort_order)
  values ('Example Skill A', 1)
  returning id into skill_a;

  insert into public.skills (name, sort_order)
  values ('Example Skill B', 2)
  returning id into skill_b;

  insert into public.skills (name, parent_id, sort_order)
  values ('Example Sub-skill B1', skill_b, 1)
  returning id into sub_b1;

  insert into public.skills (name, parent_id, sort_order)
  values ('Example Sub-skill B2', skill_b, 2)
  returning id into sub_b2;

  insert into public.checklist_items (skill_id, body, sort_order) values
    (skill_a, 'Example step A1', 1),
    (skill_a, 'Example step A2', 2),
    (skill_a, 'Example step A3', 3),
    (sub_b1, 'Example step B1a', 1),
    (sub_b1, 'Example step B1b', 2),
    (sub_b2, 'Example step B2a', 1),
    (sub_b2, 'Example step B2b', 2),
    (sub_b2, 'Example step B2c', 3);
end $$;
