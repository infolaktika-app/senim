-- =====================================================================
--  Senim — Supabase базасын баптау
--  Supabase → SQL Editor → New query → осы файлды толық қойып → RUN
--  ⚠️ Ең төмендегі әкімші құпия сөзін ӨЗГЕРТІҢІЗ!
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Кестелер ----------
create table if not exists public.senim_users (
  id uuid primary key default gen_random_uuid(),
  login text unique not null,
  pass_hash text not null,
  role text not null default 'student' check (role in ('student', 'admin')),
  alias text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.senim_sessions (
  token text primary key,
  user_id uuid not null references public.senim_users on delete cascade,
  expires_at timestamptz not null
);

create table if not exists public.senim_failed (
  id bigserial primary key,
  key text not null,
  at timestamptz not null default now()
);

create sequence if not exists public.senim_report_seq start 1001;

create table if not exists public.senim_reports (
  id uuid primary key default gen_random_uuid(),
  code text not null default ('S-' || nextval('public.senim_report_seq')),
  user_id uuid not null references public.senim_users on delete cascade,
  school text not null,
  grade text not null,
  category text not null,
  description text not null,
  urgent boolean not null default false,
  status text not null default 'new' check (status in ('new', 'review', 'resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  student_seen_at timestamptz not null default now(),
  admin_seen_at timestamptz not null default 'epoch'
);

create table if not exists public.senim_messages (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.senim_reports on delete cascade,
  sender text not null check (sender in ('student', 'admin', 'system')),
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists senim_reports_user_idx on public.senim_reports (user_id);
create index if not exists senim_messages_report_idx on public.senim_messages (report_id, created_at);
create index if not exists senim_failed_key_idx on public.senim_failed (key, at);

-- Кестелерге сырттан тікелей кіруге тыйым: барлығы тек төмендегі функциялар арқылы
alter table public.senim_users enable row level security;
alter table public.senim_sessions enable row level security;
alter table public.senim_failed enable row level security;
alter table public.senim_reports enable row level security;
alter table public.senim_messages enable row level security;
revoke all on public.senim_users, public.senim_sessions, public.senim_failed,
              public.senim_reports, public.senim_messages from anon, authenticated;
revoke all on sequence public.senim_report_seq from anon, authenticated;

-- ---------- Ішкі көмекші функциялар ----------
create or replace function public.senim_ms(t timestamptz) returns bigint
language sql immutable as $$ select (extract(epoch from t) * 1000)::bigint $$;

create or replace function public.senim_user(p_token text) returns public.senim_users
language plpgsql security definer set search_path = public as $$
declare u public.senim_users;
begin
  select usr.* into u from senim_sessions s join senim_users usr on usr.id = s.user_id
   where s.token = p_token and s.expires_at > now();
  if not found then raise exception 'unauthorized'; end if;
  return u;
end $$;

create or replace function public.senim_new_session(u public.senim_users) returns json
language plpgsql security definer set search_path = public as $$
declare t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from senim_sessions where expires_at < now();
  insert into senim_sessions (token, user_id, expires_at) values (t, u.id, now() + interval '14 days');
  return json_build_object('token', t, 'user', json_build_object('login', u.login, 'alias', u.alias, 'role', u.role));
end $$;

create or replace function public.senim_report_json(r public.senim_reports, p_admin boolean) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', r.id, 'code', r.code, 'school', r.school, 'grade', r.grade, 'category', r.category,
    'description', r.description, 'urgent', r.urgent, 'status', r.status,
    'createdAt', senim_ms(r.created_at), 'updatedAt', senim_ms(r.updated_at),
    'alias', (select alias from senim_users where id = r.user_id),
    'messageCount', (select count(*) from senim_messages m where m.report_id = r.id),
    'unread', (select count(*) from senim_messages m where m.report_id = r.id
                 and m.created_at > (case when p_admin then r.admin_seen_at else r.student_seen_at end)
                 and m.sender <> (case when p_admin then 'admin' else 'student' end)))
$$;

create or replace function public.senim_access(p_token text, p_report uuid) returns public.senim_reports
language plpgsql security definer set search_path = public as $$
declare u senim_users := senim_user(p_token); r senim_reports;
begin
  select * into r from senim_reports where id = p_report;
  if not found or (u.role <> 'admin' and r.user_id <> u.id) then raise exception 'Өтініш табылмады'; end if;
  return r;
end $$;

-- ---------- Тіркелу / кіру ----------
create or replace function public.senim_register(p_login text, p_password text) returns json
language plpgsql security definer set search_path = public as $$
declare l text := lower(trim(coalesce(p_login, ''))); u senim_users;
begin
  if l !~ '^[a-z0-9_.-]{3,32}$' then raise exception 'Логин 3–32 таңбадан тұруы керек: латын әріптері, сандар, _ . -'; end if;
  if length(coalesce(p_password, '')) < 6 or length(p_password) > 100 then raise exception 'Құпия сөз кемінде 6 таңба болуы керек'; end if;
  if exists (select 1 from senim_users where login = l) then raise exception 'Бұл логин бос емес, басқасын ойлап табыңыз'; end if;
  if (select count(*) from senim_users where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Тым көп тіркелу. Бір минуттан кейін көріңіз';
  end if;
  insert into senim_users (login, pass_hash, alias)
  values (l, extensions.crypt(p_password, extensions.gen_salt('bf', 8)),
          'О-' || upper(encode(extensions.gen_random_bytes(3), 'hex')))
  returning * into u;
  return senim_new_session(u);
end $$;

create or replace function public.senim_login(p_login text, p_password text, p_role text default null) returns json
language plpgsql security definer set search_path = public as $$
declare l text := lower(trim(coalesce(p_login, ''))); u senim_users;
begin
  if (select count(*) from senim_failed where key = l and at > now() - interval '15 minutes') >= 10 then
    return json_build_object('error', 'Тым көп сәтсіз әрекет. 15 минуттан кейін көріңіз');
  end if;
  select * into u from senim_users where login = l;
  if not found or u.pass_hash <> extensions.crypt(coalesce(p_password, ''), u.pass_hash) then
    insert into senim_failed (key) values (l);
    return json_build_object('error', 'Логин немесе құпия сөз қате');
  end if;
  if p_role is not null and p_role <> u.role then
    insert into senim_failed (key) values (l);
    return json_build_object('error', 'Бұл кабинетке кіру рұқсаты жоқ');
  end if;
  delete from senim_failed where at < now() - interval '1 day';
  return senim_new_session(u);
end $$;

create or replace function public.senim_me(p_token text) returns json
language plpgsql security definer set search_path = public as $$
declare u senim_users := senim_user(p_token);
begin
  return json_build_object('user', json_build_object('login', u.login, 'alias', u.alias, 'role', u.role));
end $$;

create or replace function public.senim_logout(p_token text) returns json
language sql security definer set search_path = public as $$
  delete from senim_sessions where token = p_token;
  select json_build_object('ok', true);
$$;

create or replace function public.senim_change_password(p_token text, p_old text, p_new text) returns json
language plpgsql security definer set search_path = public as $$
declare u senim_users := senim_user(p_token);
begin
  if u.pass_hash <> extensions.crypt(coalesce(p_old, ''), u.pass_hash) then raise exception 'Ескі құпия сөз қате'; end if;
  if length(coalesce(p_new, '')) < 6 or length(p_new) > 100 then raise exception 'Жаңа құпия сөз кемінде 6 таңба'; end if;
  update senim_users set pass_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 8)) where id = u.id;
  return json_build_object('ok', true);
end $$;

-- ---------- Өтініштер ----------
create or replace function public.senim_create_report(p_token text, p_school text, p_grade text, p_category text, p_description text, p_urgent boolean)
returns json language plpgsql security definer set search_path = public as $$
declare
  u senim_users := senim_user(p_token); r senim_reports;
  s text := left(trim(coalesce(p_school, '')), 120);
  g text := left(trim(coalesce(p_grade, '')), 20);
  d text := left(trim(coalesce(p_description, '')), 5000);
  c text := case when p_category in ('bullying','cyber','violence','theft','extortion','other') then p_category else 'other' end;
begin
  if u.role <> 'student' then raise exception 'Тек оқушылар өтініш жібере алады'; end if;
  if s = '' or g = '' or length(d) < 10 then raise exception 'Мектепті, сыныпты толтырып, жағдайды кемінде 10 таңбамен сипаттаңыз'; end if;
  if (select count(*) from senim_reports where user_id = u.id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Бір сағатта тым көп өтініш. Кейінірек жіберіңіз';
  end if;
  insert into senim_reports (user_id, school, grade, category, description, urgent)
  values (u.id, s, g, c, d, coalesce(p_urgent, false)) returning * into r;
  return json_build_object('ok', true, 'report', senim_report_json(r, false));
end $$;

create or replace function public.senim_list_reports(p_token text) returns json
language plpgsql security definer set search_path = public as $$
declare u senim_users := senim_user(p_token); adm boolean := u.role = 'admin';
begin
  return json_build_object('reports', coalesce((
    select json_agg(senim_report_json(r, adm) order by r.updated_at desc)
      from senim_reports r where adm or r.user_id = u.id), '[]'::json));
end $$;

create or replace function public.senim_get_messages(p_token text, p_report uuid) returns json
language plpgsql security definer set search_path = public as $$
declare u senim_users := senim_user(p_token); r senim_reports := senim_access(p_token, p_report);
begin
  if u.role = 'admin' then update senim_reports set admin_seen_at = now() where id = r.id returning * into r;
  else update senim_reports set student_seen_at = now() where id = r.id returning * into r; end if;
  return json_build_object(
    'report', senim_report_json(r, u.role = 'admin'),
    'messages', coalesce((select json_agg(json_build_object('id', m.id, 'from', m.sender, 'text', m.body, 'createdAt', senim_ms(m.created_at)) order by m.created_at)
                            from senim_messages m where m.report_id = r.id), '[]'::json));
end $$;

create or replace function public.senim_send_message(p_token text, p_report uuid, p_text text) returns json
language plpgsql security definer set search_path = public as $$
declare u senim_users := senim_user(p_token); r senim_reports := senim_access(p_token, p_report);
  t text := left(trim(coalesce(p_text, '')), 3000);
  who text := case when u.role = 'admin' then 'admin' else 'student' end;
begin
  if t = '' then raise exception 'Хабарлама бос'; end if;
  if who = 'student' and (select count(*) from senim_messages where report_id = r.id and sender = 'student' and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Тым жиі жазып жатырсыз. Біраз күтіңіз';
  end if;
  insert into senim_messages (report_id, sender, body) values (r.id, who, t);
  update senim_reports set updated_at = now(),
    admin_seen_at = case when who = 'admin' then now() else admin_seen_at end,
    student_seen_at = case when who = 'student' then now() else student_seen_at end,
    status = case when who = 'student' and status = 'resolved' then 'review' else status end
  where id = r.id;
  return json_build_object('ok', true);
end $$;

create or replace function public.senim_set_status(p_token text, p_report uuid, p_status text) returns json
language plpgsql security definer set search_path = public as $$
declare u senim_users := senim_user(p_token); r senim_reports := senim_access(p_token, p_report);
begin
  if u.role <> 'admin' then raise exception 'Рұқсат жоқ'; end if;
  if p_status not in ('new', 'review', 'resolved') then raise exception 'Қате мәртебе'; end if;
  update senim_reports set status = p_status, updated_at = now() where id = r.id returning * into r;
  insert into senim_messages (report_id, sender, body) values (r.id, 'system', 'Өтініш мәртебесі өзгерді: ' ||
    case p_status when 'new' then 'Жаңа' when 'review' then 'Қаралуда' else 'Қарастырылды — шара қолданылды' end);
  return json_build_object('ok', true, 'report', senim_report_json(r, true));
end $$;

create or replace function public.senim_stats(p_token text) returns json
language plpgsql security definer set search_path = public as $$
declare u senim_users := senim_user(p_token);
begin
  if u.role <> 'admin' then raise exception 'Рұқсат жоқ'; end if;
  return json_build_object(
    'total', (select count(*) from senim_reports),
    'new', (select count(*) from senim_reports where status = 'new'),
    'review', (select count(*) from senim_reports where status = 'review'),
    'resolved', (select count(*) from senim_reports where status = 'resolved'),
    'urgent', (select count(*) from senim_reports where urgent and status <> 'resolved'),
    'students', (select count(*) from senim_users where role = 'student'));
end $$;

-- ---------- Рұқсаттар ----------
revoke execute on function public.senim_ms(timestamptz), public.senim_user(text),
  public.senim_new_session(public.senim_users), public.senim_report_json(public.senim_reports, boolean),
  public.senim_access(text, uuid) from public, anon, authenticated;

revoke execute on function public.senim_register(text, text), public.senim_login(text, text, text),
  public.senim_me(text), public.senim_logout(text), public.senim_change_password(text, text, text),
  public.senim_create_report(text, text, text, text, text, boolean), public.senim_list_reports(text),
  public.senim_get_messages(text, uuid), public.senim_send_message(text, uuid, text),
  public.senim_set_status(text, uuid, text), public.senim_stats(text) from public;

grant execute on function public.senim_register(text, text), public.senim_login(text, text, text),
  public.senim_me(text), public.senim_logout(text), public.senim_change_password(text, text, text),
  public.senim_create_report(text, text, text, text, text, boolean), public.senim_list_reports(text),
  public.senim_get_messages(text, uuid), public.senim_send_message(text, uuid, text),
  public.senim_set_status(text, uuid, text), public.senim_stats(text) to anon, authenticated;

-- =====================================================================
--  ӘКІМШІ АККАУНТЫ
--  ⚠️ 'admin' — логин, 'SENIM-ozgertiniz-2026' — құпия сөз. Құпия сөзді өзіңізше ӨЗГЕРТІҢІЗ!
-- =====================================================================
insert into public.senim_users (login, pass_hash, role, alias)
values ('sagiqx', extensions.crypt('SENIM-"12344321"-2026', extensions.gen_salt('bf', 8)), 'admin', 'Әкімші')
on conflict (login) do nothing;
