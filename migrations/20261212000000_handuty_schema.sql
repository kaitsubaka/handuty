-- Handuty schema for Amplify Gen 3 (PostgreSQL 17, PostgREST data API, managed Better Auth).
--
-- Users only read tables, under row-level security. Every write is a `security definer`
-- function in `public`, called with `backend.rpc(...)`: it checks the business rules of
-- SPECS.md §4 and writes in one transaction. A broken rule raises `HANDUTY:<CODE>`, which the
-- UI translates as `error.<CODE>`.

create extension if not exists btree_gist with schema extensions;

create type public.role as enum ('CLIENT', 'WORKER');

create type public.category as enum (
  'CARPENTRY',
  'LOCKSMITH',
  'ELECTRICIAN',
  'FUMIGATION',
  'GARDENING',
  'CLEANING',
  'PETS',
  'MAINTENANCE',
  'PAINTING',
  'PLUMBING',
  'SECURITY'
);

-- Tables ---------------------------------------------------------------------------------------

create table public.profiles (
  user_id text primary key references auth."user" (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  role public.role not null,
  city text not null check (char_length(city) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.private_profiles (
  user_id text primary key references public.profiles (user_id) on delete cascade,
  phone text not null,
  id_number text not null,
  birth_date date not null,
  address text not null check (char_length(address) between 1 and 160)
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  worker_id text not null references public.profiles (user_id) on delete cascade,
  worker_name text not null,
  category public.category not null,
  price_per_hour integer not null check (price_per_hour between 1000 and 10000000),
  description text not null check (char_length(description) between 10 and 160),
  rating_sum integer not null default 0,
  rating_count integer not null default 0,
  rating numeric(2, 1),
  -- R3: one service per category per worker.
  constraint services_one_per_category unique (worker_id, category)
);

create index services_category on public.services (category);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  -- R7: a deleted service keeps its past bookings, which carry their own copy of its data.
  service_id uuid references public.services (id) on delete set null,
  client_id text not null references public.profiles (user_id) on delete cascade,
  worker_id text not null references public.profiles (user_id) on delete cascade,
  client_name text not null,
  worker_name text not null,
  category public.category not null,
  address text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  price integer not null,
  rating smallint check (rating between 1 and 5),
  check (end_at > start_at),
  -- R4: no two bookings of one service overlap, even when two clients book at the same time.
  constraint bookings_no_overlap exclude using gist (
    service_id with =,
    tstzrange(start_at, end_at) with &&
  )
);

create index bookings_by_client on public.bookings (client_id, start_at);
create index bookings_by_worker on public.bookings (worker_id, start_at);

create table public.chats (
  -- `<clientId>_<workerId>`: one chat per pair, and the UI can link to it without a lookup.
  id text primary key,
  client_id text not null references public.profiles (user_id) on delete cascade,
  worker_id text not null references public.profiles (user_id) on delete cascade,
  client_name text not null,
  worker_name text not null,
  last_message text,
  last_message_at timestamptz not null default now(),
  unique (client_id, worker_id)
);

create index chats_by_client on public.chats (client_id, last_message_at desc);
create index chats_by_worker on public.chats (worker_id, last_message_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id text not null references public.chats (id) on delete cascade,
  sender_id text not null references public.profiles (user_id) on delete cascade,
  content text not null check (char_length(content) between 1 and 1000),
  sent_at timestamptz not null default now()
);

create index messages_by_chat on public.messages (chat_id, sent_at);

-- Read access ----------------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.private_profiles enable row level security;
alter table public.services enable row level security;
alter table public.bookings enable row level security;
alter table public.chats enable row level security;
alter table public.messages enable row level security;

-- Name, role and city are shown to every signed-in user (SPECS §5).
create policy profiles_read on public.profiles for select to authenticated
  using ((select auth.uid()) is not null);

-- D6: phone, ID number, birth date and address only to their owner.
create policy private_profiles_read_own on public.private_profiles for select to authenticated
  using ((select auth.uid()) = user_id);

-- The service catalog is public: the landing chart reads it signed out (D11).
create policy services_read on public.services for select to anon, authenticated
  using (true);

create policy bookings_read_own on public.bookings for select to authenticated
  using ((select auth.uid()) in (client_id, worker_id));

create policy chats_read_own on public.chats for select to authenticated
  using ((select auth.uid()) in (client_id, worker_id));

create policy messages_read_own on public.messages for select to authenticated
  using (
    exists (
      select 1 from public.chats c
      where c.id = chat_id and (select auth.uid()) in (c.client_id, c.worker_id)
    )
  );

grant select on public.profiles, public.private_profiles, public.bookings, public.chats,
  public.messages to authenticated;
grant select on public.services to anon, authenticated;

-- Helpers --------------------------------------------------------------------------------------

create schema if not exists private;

create function private.fail(code text) returns void
language plpgsql
as $$
begin
  raise exception 'HANDUTY:%', code;
end;
$$;

/** The caller's user id; fails when the request carries no signed-in user. */
create function private.caller() returns text
language plpgsql stable
set search_path = ''
as $$
declare
  uid text := auth.uid();
begin
  if uid is null then
    perform private.fail('UNAUTHENTICATED');
  end if;
  return uid;
end;
$$;

/** The caller's profile, which must have `expected_role` when one is given. */
create function private.caller_profile(expected_role public.role default null)
returns public.profiles
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  profile_row public.profiles;
begin
  select * into profile_row from public.profiles where user_id = private.caller();
  if profile_row is null then
    perform private.fail('PROFILE_REQUIRED');
  end if;
  if expected_role is not null and profile_row.role <> expected_role then
    perform private.fail('FORBIDDEN');
  end if;
  return profile_row;
end;
$$;

create function private.assert_contact(p_city text, p_phone text, p_address text) returns void
language plpgsql immutable
set search_path = ''
as $$
begin
  if char_length(btrim(coalesce(p_city, ''))) not between 1 and 80 then
    perform private.fail('INVALID_CITY');
  end if;
  if btrim(coalesce(p_phone, '')) !~ '^\+?[0-9]{7,15}$' then
    perform private.fail('INVALID_PHONE');
  end if;
  if char_length(btrim(coalesce(p_address, ''))) not between 1 and 160 then
    perform private.fail('INVALID_ADDRESS');
  end if;
end;
$$;

-- Operations (SPECS §6) ------------------------------------------------------------------------

/** R1, R2: creates the caller's profile and private profile together, once. */
create function public.register_profile(
  p_name text,
  p_role public.role,
  p_city text,
  p_phone text,
  p_id_number text,
  p_birth_date date,
  p_address text
) returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid text := private.caller();
  created public.profiles;
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then
    perform private.fail('INVALID_NAME');
  end if;
  if p_role is null then
    perform private.fail('INVALID_ROLE');
  end if;
  if btrim(coalesce(p_id_number, '')) !~ '^[0-9]{7,15}$' then
    perform private.fail('INVALID_ID_NUMBER');
  end if;
  if p_birth_date is null then
    perform private.fail('INVALID_BIRTH_DATE');
  end if;
  if p_birth_date > ((now() at time zone 'utc')::date - interval '18 years') then
    perform private.fail('UNDERAGE');
  end if;
  perform private.assert_contact(p_city, p_phone, p_address);

  insert into public.profiles (user_id, name, role, city)
  values (uid, btrim(p_name), p_role, btrim(p_city))
  on conflict (user_id) do nothing
  returning * into created;
  if created is null then
    perform private.fail('PROFILE_EXISTS');
  end if;
  insert into public.private_profiles (user_id, phone, id_number, birth_date, address)
  values (uid, btrim(p_phone), btrim(p_id_number), p_birth_date, btrim(p_address));
  return created;
end;
$$;

/** UC12: city, phone and address are the only editable fields. */
create function public.edit_profile(p_city text, p_phone text, p_address text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := private.caller_profile();
  updated public.profiles;
begin
  perform private.assert_contact(p_city, p_phone, p_address);
  update public.private_profiles
    set phone = btrim(p_phone), address = btrim(p_address)
    where user_id = me.user_id;
  update public.profiles set city = btrim(p_city) where user_id = me.user_id
    returning * into updated;
  return updated;
end;
$$;

/** R3: creates a service (`p_id` null) or edits one of the caller's. */
create function public.save_service(
  p_id uuid,
  p_category public.category,
  p_price_per_hour integer,
  p_description text
) returns public.services
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := private.caller_profile('WORKER');
  saved public.services;
begin
  if p_category is null then
    perform private.fail('INVALID_CATEGORY');
  end if;
  if p_price_per_hour is null or p_price_per_hour not between 1000 and 10000000 then
    perform private.fail('INVALID_PRICE');
  end if;
  if char_length(btrim(coalesce(p_description, ''))) not between 10 and 160 then
    perform private.fail('INVALID_DESCRIPTION');
  end if;
  begin
    if p_id is null then
      insert into public.services (worker_id, worker_name, category, price_per_hour, description)
      values (me.user_id, me.name, p_category, p_price_per_hour, btrim(p_description))
      returning * into saved;
    else
      update public.services
        set category = p_category, price_per_hour = p_price_per_hour,
            description = btrim(p_description)
        where id = p_id and worker_id = me.user_id
        returning * into saved;
      if saved is null then
        perform private.fail('SERVICE_NOT_FOUND');
      end if;
    end if;
  exception when unique_violation then
    perform private.fail('CATEGORY_TAKEN');
  end;
  return saved;
end;
$$;

/** R7: refused while the service has upcoming bookings. */
create function public.remove_service(p_id uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid text := private.caller();
  service public.services;
begin
  select * into service from public.services where id = p_id for update;
  if service is null then
    perform private.fail('SERVICE_NOT_FOUND');
  end if;
  if service.worker_id <> uid then
    perform private.fail('FORBIDDEN');
  end if;
  if exists (select 1 from public.bookings where service_id = p_id and start_at > now()) then
    perform private.fail('SERVICE_HAS_BOOKINGS');
  end if;
  delete from public.services where id = p_id;
  return p_id;
end;
$$;

/** R4: books a slot of a service for the calling client. */
create function public.book_service(
  p_service_id uuid,
  p_start_at timestamptz,
  p_duration_minutes integer
) returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles;
  service public.services;
  utc_start timestamp := p_start_at at time zone 'utc';
  created public.bookings;
begin
  -- Locks the client's profile row: two bookings of one client run one after the other, so
  -- the quota below cannot be passed twice at once.
  me := private.caller_profile('CLIENT');
  perform 1 from public.profiles where user_id = me.user_id for update;

  if p_start_at is null or extract(second from utc_start) <> 0
     or extract(minute from utc_start)::int % 30 <> 0 then
    perform private.fail('INVALID_START');
  end if;
  if p_start_at <= now() then
    perform private.fail('START_IN_PAST');
  end if;
  if p_start_at > now() + interval '90 days' then
    perform private.fail('START_TOO_FAR');
  end if;
  if p_duration_minutes is null or p_duration_minutes not in (30, 60, 90, 120) then
    perform private.fail('INVALID_DURATION');
  end if;
  if (select count(*) from public.bookings where client_id = me.user_id and start_at > now())
     >= 10 then
    perform private.fail('TOO_MANY_BOOKINGS');
  end if;

  select * into service from public.services where id = p_service_id;
  if service is null then
    perform private.fail('SERVICE_NOT_FOUND');
  end if;

  begin
    insert into public.bookings (
      service_id, client_id, worker_id, client_name, worker_name, category, address,
      start_at, end_at, price
    )
    select service.id, me.user_id, service.worker_id, me.name, service.worker_name,
      service.category, p.address, p_start_at,
      p_start_at + make_interval(mins => p_duration_minutes),
      round(service.price_per_hour * p_duration_minutes / 60.0)
    from public.private_profiles p
    where p.user_id = me.user_id
    returning * into created;
  exception when exclusion_violation then
    perform private.fail('SLOT_TAKEN');
  end;
  if created is null then
    perform private.fail('PROFILE_REQUIRED');
  end if;
  return created;
end;
$$;

/** Start and end of the upcoming bookings of a service, without who booked them. */
create function public.busy_slots(p_service_id uuid)
returns table (start_at timestamptz, end_at timestamptz)
language sql stable
security definer
set search_path = ''
as $$
  select b.start_at, b.end_at
  from public.bookings b
  where b.service_id = p_service_id and b.end_at > now() and auth.uid() is not null
  order by b.start_at;
$$;

/** R5: only the client, only before the booking starts. */
create function public.cancel_booking(p_id uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid text := private.caller();
  booking public.bookings;
begin
  select * into booking from public.bookings where id = p_id for update;
  if booking is null then
    perform private.fail('BOOKING_NOT_FOUND');
  end if;
  if booking.client_id <> uid then
    perform private.fail('FORBIDDEN');
  end if;
  if booking.start_at <= now() then
    perform private.fail('BOOKING_STARTED');
  end if;
  delete from public.bookings where id = p_id;
  return p_id;
end;
$$;

/** R6: only the client, after the booking ended, once; the service average moves atomically. */
create function public.rate_booking(p_id uuid, p_rating integer) returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid text := private.caller();
  booking public.bookings;
begin
  select * into booking from public.bookings where id = p_id for update;
  if booking is null then
    perform private.fail('BOOKING_NOT_FOUND');
  end if;
  if booking.client_id <> uid then
    perform private.fail('FORBIDDEN');
  end if;
  if booking.end_at > now() then
    perform private.fail('BOOKING_NOT_FINISHED');
  end if;
  if booking.rating is not null then
    perform private.fail('ALREADY_RATED');
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    perform private.fail('INVALID_RATING');
  end if;
  update public.bookings set rating = p_rating where id = p_id returning * into booking;
  update public.services
    set rating_sum = rating_sum + p_rating,
        rating_count = rating_count + 1,
        rating = round((rating_sum + p_rating)::numeric / (rating_count + 1), 1)
    where id = booking.service_id;
  return booking;
end;
$$;

/** R8: the calling client opens (or reopens) the one chat with a worker. */
create function public.open_chat(p_worker_id text) returns public.chats
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := private.caller_profile('CLIENT');
  worker public.profiles;
  chat public.chats;
begin
  select * into worker from public.profiles where user_id = p_worker_id;
  if worker is null or worker.role <> 'WORKER' then
    perform private.fail('WORKER_NOT_FOUND');
  end if;
  insert into public.chats (id, client_id, worker_id, client_name, worker_name)
  values (me.user_id || '_' || worker.user_id, me.user_id, worker.user_id, me.name, worker.name)
  on conflict (id) do nothing;
  select * into chat from public.chats where id = me.user_id || '_' || worker.user_id;
  return chat;
end;
$$;

/** R8: 1–1000 characters, at most 10 messages per participant per chat per minute. */
create function public.send_message(p_chat_id text, p_content text) returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid text := private.caller();
  text_ text := btrim(coalesce(p_content, ''));
  chat public.chats;
  sent public.messages;
begin
  if char_length(text_) not between 1 and 1000 then
    perform private.fail('INVALID_MESSAGE');
  end if;
  select * into chat from public.chats where id = p_chat_id for update;
  if chat is null then
    perform private.fail('CHAT_NOT_FOUND');
  end if;
  if uid not in (chat.client_id, chat.worker_id) then
    perform private.fail('FORBIDDEN');
  end if;
  if (select count(*) from public.messages
      where chat_id = p_chat_id and sender_id = uid and sent_at > now() - interval '1 minute')
     >= 10 then
    perform private.fail('TOO_MANY_MESSAGES');
  end if;
  insert into public.messages (chat_id, sender_id, content)
  values (p_chat_id, uid, text_)
  returning * into sent;
  update public.chats set last_message = text_, last_message_at = sent.sent_at
    where id = p_chat_id;
  return sent;
end;
$$;

-- Function grants: Postgres lets PUBLIC execute every new function, so take that back first.

revoke execute on all functions in schema private from public;
revoke execute on all functions in schema public from public;

grant usage on schema private to authenticated;
grant execute on all functions in schema private to authenticated;
grant execute on function
  public.register_profile(text, public.role, text, text, text, date, text),
  public.edit_profile(text, text, text),
  public.save_service(uuid, public.category, integer, text),
  public.remove_service(uuid),
  public.book_service(uuid, timestamptz, integer),
  public.busy_slots(uuid),
  public.cancel_booking(uuid),
  public.rate_booking(uuid, integer),
  public.open_chat(text),
  public.send_message(text, text)
to authenticated;
