create table public.jft_exams (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,49}$'),
  title text not null check (char_length(title) between 1 and 160),
  description text not null check (char_length(description) <= 500),
  minutes integer not null check (minutes between 1 and 180),
  revision integer not null default 0 check (revision >= 0),
  metadata_revision integer not null default 0,
  controlled boolean not null default false,
  is_open boolean not null default true
);

create table public.jft_exam_versions (
  exam_id text not null references public.jft_exams(id),
  revision integer not null check (revision >= 0),
  questions jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) = 50),
  primary key (exam_id, revision)
);

create table public.jft_attempts (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  attempt_id uuid not null,
  exam_id text not null,
  revision integer not null,
  answers jsonb not null,
  correct_count integer not null,
  score integer not null,
  submitted_at timestamptz not null default now(),
  primary key (user_id, attempt_id),
  foreign key (exam_id, revision) references public.jft_exam_versions(exam_id, revision)
);

alter table public.jft_exams enable row level security;
alter table public.jft_exam_versions enable row level security;
alter table public.jft_attempts enable row level security;

revoke all on public.jft_exams, public.jft_exam_versions, public.jft_attempts from public, anon, authenticated;
grant select on public.jft_exams, public.jft_exam_versions, public.jft_attempts to authenticated;
grant insert, update on public.jft_exams to authenticated;
grant insert on public.jft_exam_versions to authenticated;
grant insert (attempt_id, exam_id, revision, answers) on public.jft_attempts to authenticated;

create policy jft_catalog_read on public.jft_exams for select to authenticated
using ((select auth.jwt())->'app_metadata'->>'jft_role' in ('student', 'teacher'));
create policy jft_catalog_insert on public.jft_exams for insert to authenticated
with check ((select auth.jwt())->'app_metadata'->>'jft_role' = 'teacher');
create policy jft_catalog_update on public.jft_exams for update to authenticated
using ((select auth.jwt())->'app_metadata'->>'jft_role' = 'teacher')
with check ((select auth.jwt())->'app_metadata'->>'jft_role' = 'teacher');

create policy jft_version_read on public.jft_exam_versions for select to authenticated
using (
  (select auth.jwt())->'app_metadata'->>'jft_role' = 'teacher'
  or exists (
    select 1 from public.jft_exams e
    where e.id = exam_id and (not e.controlled or e.is_open)
  )
);
create policy jft_version_insert on public.jft_exam_versions for insert to authenticated
with check ((select auth.jwt())->'app_metadata'->>'jft_role' = 'teacher');

create policy jft_attempt_read on public.jft_attempts for select to authenticated
using (user_id = (select auth.uid()));
create policy jft_attempt_insert on public.jft_attempts for insert to authenticated
with check (
  user_id = (select auth.uid())
  and (select auth.jwt())->'app_metadata'->>'jft_role' in ('student', 'teacher')
);

create schema if not exists jft_private;
revoke all on schema jft_private from public, anon, authenticated;
create function jft_private.grade_attempt() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  exam_questions jsonb;
  answer jsonb;
  item jsonb;
  position integer;
begin
  if new.user_id is distinct from auth.uid()
    or coalesce(auth.jwt()->'app_metadata'->>'jft_role', '') not in ('student', 'teacher') then
    raise exception 'Tài khoản chưa được cấp quyền JFT.' using errcode = '42501';
  end if;

  select questions into strict exam_questions
  from public.jft_exam_versions
  where exam_id = new.exam_id and revision = new.revision;

  if jsonb_typeof(new.answers) is distinct from 'array' or jsonb_array_length(new.answers) <> 50 then
    raise exception 'Cần nộp đủ 50 lựa chọn hoặc ô trống.';
  end if;

  new.correct_count := 0;
  for position in 0..49 loop
    answer := new.answers->position;
    item := exam_questions->position;
    if answer <> 'null'::jsonb then
      if answer::text !~ '^[0-3]$' or (answer::text)::integer >= jsonb_array_length(item->'options') then
        raise exception 'Phương án trả lời không hợp lệ.';
      end if;
      if answer = item->'correct' then
        new.correct_count := new.correct_count + 1;
      end if;
    end if;
  end loop;
  new.score := round(10 + 240.0 * new.correct_count / 50);
  return new;
end;
$$;
revoke all on function jft_private.grade_attempt() from public, anon, authenticated;

create trigger jft_grade_attempt before insert on public.jft_attempts
for each row execute function jft_private.grade_attempt();

create function public.jft_publish_exam(p_id text, p_title text, p_description text, p_minutes integer,
  p_controlled boolean, p_questions jsonb, p_expected integer)
returns public.jft_exams
language plpgsql security invoker set search_path = ''
as $$
declare
  exam public.jft_exams;
begin
  if coalesce(auth.jwt()->'app_metadata'->>'jft_role', '') <> 'teacher' then
    raise exception 'Cần tài khoản giáo viên JFT.' using errcode = '42501';
  end if;
  if p_expected is null then
    insert into public.jft_exams (id, title, description, minutes, controlled, is_open)
    values (p_id, p_title, p_description, p_minutes, p_controlled, not p_controlled)
    on conflict (id) do nothing returning * into exam;
    if not found then
      select * into strict exam from public.jft_exams where id = p_id;
      if exam.revision = 0 and exists (
        select 1 from public.jft_exam_versions where exam_id = p_id and revision = 0 and questions = p_questions
      ) then
        return exam;
      end if;
      raise exception 'Mã đề đã tồn tại. Hãy dùng chức năng cập nhật đề.';
    end if;
  else
    update public.jft_exams set revision = revision + 1 where id = p_id and revision = p_expected
    returning * into exam;
    if not found then
      raise exception 'Đề đã được cập nhật. Hãy tải lại và thử lại.';
    end if;
  end if;

  insert into public.jft_exam_versions (exam_id, revision, questions)
  values (p_id, exam.revision, p_questions);
  return exam;
end;
$$;
revoke all on function public.jft_publish_exam(text,text,text,integer,boolean,jsonb,integer) from public, anon;
grant execute on function public.jft_publish_exam(text,text,text,integer,boolean,jsonb,integer) to authenticated;
