-- ChalkBored PUBLIC: the whole database (Requests poll, people online, and
-- Class chat at the bottom).
-- Supabase project "ChalkBored Public" (thrwgeuljtqjfcohzfdt), not the private
-- Chalk Chat one. Requests and the online count need no account: each browser
-- makes a random id (localStorage "chalk-device") and sends it with each call.
-- Only Class chat has accounts.
--
-- Paste into SQL Editor and run. Safe to run again.
--
-- Poll options are added here by hand (there are no moderators to sign in):
--   insert into requests (title, reason, kind) values ('Name', 'One line', 'game');
--   update requests set status = 'added' where id = 3;   -- open | planned | added | declined
--   update requests set hidden = true where id = 3;

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.requests (
  id         bigserial primary key,
  title      text not null check (char_length(title) between 3 and 60),
  reason     text check (reason is null or char_length(reason) <= 140),
  kind       text not null default 'game' check (kind in ('game', 'feature', 'other')),
  status     text not null default 'open' check (status in ('open', 'planned', 'added', 'declined')),
  hidden     boolean not null default false,
  votes      int not null default 0,
  created_at timestamptz not null default now()
);

-- one vote per device; net is a hash of the network address, never the address itself
create table if not exists public.request_votes (
  device     uuid primary key,
  request_id bigint not null references public.requests on delete cascade,
  net        text,
  created_at timestamptz not null default now()
);
create index if not exists request_votes_net_idx on public.request_votes (net, created_at);

create table if not exists public.online_now (
  device  uuid primary key,
  seen_at timestamptz not null default now()
);

alter table public.requests      enable row level security;
alter table public.request_votes enable row level security;   -- no policies: functions only
alter table public.online_now    enable row level security;   -- no policies: functions only

drop policy if exists requests_read on public.requests;
create policy requests_read on public.requests for select to anon, authenticated using (not hidden);

-- the caller's network, hashed (Supabase passes the address in x-forwarded-for)
create or replace function public.caller_net()
returns text language sql stable set search_path = public, extensions as $$
  select encode(digest(coalesce(split_part(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ',', 1), ''), 'sha256'), 'hex');
$$;

-- The option this device voted for (a table, so the page reads it like the private one).
create or replace function public.my_votes(p_device uuid)
returns table (request_id bigint) language sql stable security definer set search_path = public, extensions as $$
  select request_id from request_votes where device = p_device;
$$;

-- One vote per device: picking an option moves the vote there, and picking the
-- same one again takes it back. Returns null when it worked, or a short reason.
-- shortcut: a new device id is just a cleared browser, so one network may add at
-- most 300 new voting devices a day (a whole school shares one address); add
-- Turnstile if the poll gets stuffed.
create or replace function public.vote_for(p_request bigint, p_device uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare had bigint; v_net text := caller_net();
begin
  if p_device is null then return 'Something went wrong. Reload and try again.'; end if;
  if not exists (select 1 from requests where id = p_request and not hidden and status in ('open', 'planned')) then
    return 'That option isn''t open for votes.';
  end if;
  select request_id into had from request_votes where device = p_device;
  if had is null and (select count(*) from request_votes where net = v_net and created_at > now() - interval '1 day') >= 300 then
    return 'Too many new votes from this network today. Try again tomorrow.';
  end if;

  delete from request_votes where device = p_device;
  if had is distinct from p_request then
    insert into request_votes (device, request_id, net) values (p_device, p_request, v_net);
  end if;
  update requests r set votes = (select count(*) from request_votes v where v.request_id = r.id)
   where r.id in (p_request, had);
  return null;
end; $$;

-- People online: each open Notebook checks in every 30 seconds.
create or replace function public.i_am_here(p_device uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_device is null then return; end if;
  insert into online_now (device, seen_at) values (p_device, now())
  on conflict (device) do update set seen_at = now();
  delete from online_now where seen_at < now() - interval '1 hour';
end; $$;

create or replace function public.online_count()
returns int language sql stable security definer set search_path = public, extensions as $$
  select count(distinct coalesce(user_id::text, device::text))::int from online_now where seen_at > now() - interval '90 seconds';
$$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.my_votes(uuid), public.vote_for(bigint, uuid),
  public.i_am_here(uuid), public.online_count() to anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
revoke all on public.request_votes, public.online_now from anon, authenticated;
grant select on public.requests to anon, authenticated;

-- new options and vote counts show up live on the page
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'requests') then
    alter publication supabase_realtime add table public.requests;
  end if;
end $$;

-- the first options, copied from the private poll (round 4); only when the table is empty
insert into public.requests (title, reason, kind, status)
select * from (values
  ('Two-player games', 'Games you and a friend can play side by side on one keyboard.', 'game', 'open'),
  ('Game of the week', 'One game gets the spotlight on Home every week.', 'feature', 'open'),
  ('Achievements', 'Earn badges for playing games.', 'feature', 'open'),
  ('More wallpapers', 'A bigger set of wallpapers to pick from in the OS look.', 'feature', 'open'),
  ('Lesson folders', 'Make your own folders of games to keep favorites organized.', 'feature', 'open'),
  ('Cookie Clicker', 'Click the cookie, buy grandmas, never stop.', 'game', 'added'),
  ('Favorite games', 'Star the games you play most so they stay at the top.', 'feature', 'added'),
  ('New looks', 'Basic (Night or Mono) and Space themes.', 'feature', 'added'),
  ('Chalk Music', 'Your songs and playlists in their own tab.', 'feature', 'added'),
  ('OS look', 'A sidebar desktop over a wallpaper you pick.', 'feature', 'added')
) as v(title, reason, kind, status)
where not exists (select 1 from public.requests);


-- ================================================================ Class chat
-- The public chat (class-chat.html). Stricter than the private one:
--   Global   everyone is in it, only site mods post (announcements).
--   friends  a direct message needs an accepted friend request.
--   classes  no class list and no join codes: the people who run a class
--            invite their friends, and only invited people get in.
--   auto mod a bigger blocked-words list that sees through l33t, repeated and
--            spaced-out letters; messages it catches are never posted, and
--            their text only shows to a mod who opens the report. Links only
--            in channels that allow them. Slower sending, a daily cap on
--            friend requests, and timeouts that get longer each time.
--
-- Site mods: there is no mod password. Only the owner makes someone a mod,
-- by their username, here in the SQL editor:
--   update public.profiles set is_mod = true  where username = 'their_name';
--   update public.profiles set is_mod = false where username = 'their_name';   -- undo
-- Dashboard: Authentication > Sign In / Providers > Email: turn OFF "Confirm
-- email" (accounts use made-up addresses).
-- Every rule lives in the database, so editing the page gets nobody anywhere.

create extension if not exists citext with schema extensions;
create extension if not exists unaccent with schema extensions;

create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  username    extensions.citext unique not null,
  is_mod      boolean not null default false,
  banned      boolean not null default false,
  created_at  timestamptz not null default now(),
  muted_until timestamptz,
  timeouts    int not null default 0,          -- auto timeouts so far (each one is longer)
  avatar      text check (avatar is null or avatar ~ '^([0-9]|1[0-9])\.[0-9]$'),
  bio         text check (bio is null or char_length(bio) <= 140),
  banner      text check (banner is null or banner ~ '^[0-7]$')
);

create table if not exists public.rooms (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 40),
  is_private boolean not null default true,    -- the page reads it; only Global is not private
  is_global  boolean not null default false,
  owner_id   uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.room_members (
  room_id   uuid references public.rooms on delete cascade,
  user_id   uuid references public.profiles on delete cascade,
  role      text not null default 'member' check (role in ('owner', 'mod', 'member')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.room_invites (
  room_id    uuid not null references public.rooms on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade,
  invited_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.channels (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.rooms on delete cascade,
  name        text not null check (char_length(name) between 1 and 30),
  category    text not null default 'General' check (char_length(category) between 1 and 24),
  allow_links boolean not null default false,
  created_by  uuid references public.profiles on delete set null,
  created_at  timestamptz not null default now(),
  unique (room_id, name)
);

create table if not exists public.messages (
  id         bigserial primary key,
  channel_id uuid not null references public.channels on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade,
  body       text not null check (char_length(body) between 1 and 500),
  reply_to   bigint,
  created_at timestamptz not null default now()
);
-- named like the private one, so the page's reply lookup works unchanged
alter table public.messages drop constraint if exists messages_reply_to_fkey;
alter table public.messages add constraint messages_reply_to_fkey
  foreign key (reply_to) references public.messages (id) on delete set null;

-- friend requests sent (kind 'friend'), for the daily cap
create table if not exists public.secret_attempts (
  id         bigserial primary key,
  user_id    uuid not null references public.profiles on delete cascade,
  kind       text not null,
  created_at timestamptz not null default now()
);

-- mode: w = the whole word, s = the start of a word ("shoot" catches "shooting"),
-- a = anywhere once spaces and dots are taken out ("f.u.c.k", "f u c k")
create table if not exists public.blocked_words (
  word text primary key check (char_length(word) between 2 and 40),
  mode text not null default 'w' check (mode in ('w', 's', 'a'))
);

create table if not exists public.automod_strikes (
  id         bigserial primary key,
  user_id    uuid not null references public.profiles on delete cascade,
  reason     text not null,
  created_at timestamptz not null default now()
);

-- Reports carry no message text: that sits in report_bodies, which nobody can
-- read except through report_body(), so a mod's screen never loads it until
-- they click "Show message".
create table if not exists public.reports (
  id            bigserial primary key,
  kind          text not null default 'user' check (kind in ('user', 'automod', 'dm')),
  message_id    bigint references public.messages on delete set null,
  msg_ref       bigint,
  room_id       uuid references public.rooms on delete cascade,
  channel_id    uuid references public.channels on delete set null,
  reported_user uuid references public.profiles on delete cascade,
  reporter_id   uuid references public.profiles on delete set null,
  reason        text,
  status        text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  auto_removed  boolean not null default false,
  resolved_by   uuid references public.profiles on delete set null,
  resolved_at   timestamptz,
  created_at    timestamptz not null default now(),
  unique (msg_ref, reporter_id)
);
create table if not exists public.report_bodies (
  report_id bigint primary key references public.reports on delete cascade,
  body      text not null
);

create table if not exists public.mentions (
  id         bigserial primary key,
  message_id bigint not null references public.messages on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade,
  by_user    uuid references public.profiles on delete set null,
  room_id    uuid references public.rooms on delete cascade,
  channel_id uuid references public.channels on delete cascade,
  seen       boolean not null default false,
  created_at timestamptz not null default now(),
  unique (message_id, user_id)
);

create table if not exists public.room_bans (
  room_id    uuid not null references public.rooms on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade,
  banned_by  uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.dm_messages (
  id           bigserial primary key,
  sender_id    uuid not null references public.profiles on delete cascade,
  recipient_id uuid not null references public.profiles on delete cascade,
  body         text not null check (char_length(body) between 1 and 500),
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  check (sender_id <> recipient_id)
);

create table if not exists public.dm_blocks (
  blocker_id uuid not null references public.profiles on delete cascade,
  blocked_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.friendships (
  requester  uuid not null references public.profiles on delete cascade,
  addressee  uuid not null references public.profiles on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

-- who has the chat open (online_now above counts Notebook devices instead)
create table if not exists public.chat_online (
  user_id uuid primary key references public.profiles on delete cascade,
  seen_at timestamptz not null default now()
);

create index if not exists messages_channel_idx on public.messages (channel_id, id);
create index if not exists messages_user_idx on public.messages (user_id, created_at);
create index if not exists messages_reply_idx on public.messages (reply_to);
create index if not exists channels_room_idx on public.channels (room_id);
create index if not exists secret_attempts_idx on public.secret_attempts (user_id, kind, created_at);
create index if not exists strikes_user_idx on public.automod_strikes (user_id, created_at);
create index if not exists reports_open_idx on public.reports (status, created_at);
create index if not exists reports_reporter_idx on public.reports (reporter_id, created_at);
create index if not exists mentions_user_idx on public.mentions (user_id, seen, created_at desc);
create index if not exists invites_user_idx on public.room_invites (user_id);
create index if not exists friendships_addressee_idx on public.friendships (addressee, status);
create index if not exists dm_pair_idx on public.dm_messages (sender_id, recipient_id, created_at);
create index if not exists dm_pair_rev_idx on public.dm_messages (recipient_id, sender_id, created_at);

-- ---------------------------------------------------------------- the word list
-- Kept encoded here so this file (and the site) never spells the words out.
-- Add more in Table Editor > blocked_words; rerunning keeps yours.
insert into public.blocked_words (word, mode)
select split_part(x, ':', 1), split_part(x, ':', 2)
  from unnest(string_to_array(convert_from(decode('YXNzOncsYXNzaG9sZTp3LGFzc2hvbGVzOncsYmFzdGFyZDp3LGJhc3RhcmRzOncsYmVhbmVyOncsYmVhbmVyczp3LGJpdGNoOnMsYmxvd2pvYjp3LGJvb2I6cyxidWxsc2hpdDp3LGJ5cGFzczphLGNoaW5rOncsY2hpbmtzOncsY29jazp3LGNvY2tzOncsY29vbjp3LGNvb25zOncsY3VtOncsY3VudDpzLGRpY2s6dyxkaWNraGVhZDp3LGRpY2tzOncsZGlsZG86cyxkeWtlOncsZHlrZXM6dyxmYWc6dyxmYWdnb3Q6YSxmYWdzOncsZmNrOncsZnVjOncsZnVjazphLGZ1azp3LGdvIGRpZTp3LGdvb2s6dyxnb29rczp3LGd0Zm86dyxoYW5kam9iOncsaGFuZyB5b3Vyc2VsZjp3LGhlaWwgaGl0bGVyOncsaGVudGFpOmEsaG9lOncsaG9lczp3LGhvcm55OnMsaml6ejpzLGtpa2U6dyxraWtlczp3LGtpbGwgdXIgc2VsZjp3LGtpbGwgdXJzZWxmOncsa2lsbCB5b3Vyc2VsZjp3LGttczp3LGt5czp3LG1pbGY6dyxtb2xlc3Q6cyxuZWNrIHlvdXJzZWxmOncsbmlnZ2E6YSxuaWdnZXI6YSxuc2Z3OncsbnVkZTpzLG9ubHlmYW5zOmEscGVkbzp3LHBlZG9waGlsZTphLHBlbmlzOncscGlzczp3LHBpc3NlZDp3LHBvcm46cyxwcmljazp3LHB1c3NpZXM6cyxwdXNzeTpzLHJhZ2hlYWQ6dyxyYXBlOncscmFwZWQ6dyxyYXBpc3Q6cyxyZXRhcmQ6cyxzZXg6cyxzaGl0OnMsc2hvb3Q6cyxzaWVnIGhlaWw6dyxzbGl0IHlvdXIgd3Jpc3RzOncsc2x1dDpzLHNwaWM6dyxzcGljczp3LHN0ZnU6dyx0aG90OncsdGlrdG9rOmEsdGl0czp3LHRpdHRpZXM6dyx0aXR0eTp3LHRvd2VsaGVhZDp3LHRyYW5uaWVzOncsdHJhbm55OncsdHdhdDpzLHVuYmxvY2s6cyx2YWdpbmE6dyx3YW5rOnMsd2V0YmFjazp3LHdldGJhY2tzOncsd2hvcmU6cyx3dGY6dw==', 'base64'), 'UTF8'), ',')) as x
on conflict (word) do update set mode = excluded.mode;

-- ---------------------------------------------------------------- helpers

create or replace function public.is_site_mod(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select coalesce((select is_mod from profiles where id = uid), false);
$$;

create or replace function public.is_banned(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select coalesce((select banned from profiles where id = uid), false);
$$;

create or replace function public.room_role(p_room uuid, uid uuid default auth.uid())
returns text language sql stable security definer set search_path = public, extensions as $$
  select role from room_members where room_id = p_room and user_id = uid;
$$;

-- members only (everyone is a member of Global), plus site mods
create or replace function public.can_read_room(p_room uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select is_site_mod() or exists (select 1 from room_members where room_id = p_room and user_id = auth.uid());
$$;

create or replace function public.can_manage_room(p_room uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select is_site_mod() or coalesce(room_role(p_room) in ('owner', 'mod'), false);
$$;

create or replace function public.channel_room(p_channel uuid)
returns uuid language sql stable security definer set search_path = public, extensions as $$
  select room_id from channels where id = p_channel;
$$;

create or replace function public.are_friends(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from friendships where status = 'accepted'
                  and ((requester = a and addressee = b) or (requester = b and addressee = a)));
$$;

-- True if the text has a blocked word. It undoes fancy and wide letters, accents,
-- hidden characters and
-- swaps like 3 for e, and each letter may repeat ("shiiit"). Single letters
-- with gaps between them ("s e x", "s.e.x") are joined first, and 'a' words
-- are also looked for with every non-letter taken out.
create or replace function public.has_blocked_word(p_text text)
returns boolean language plpgsql stable security definer set search_path = public, extensions as $$
declare t text; j text; sq text;
begin
  t := translate(lower(extensions.unaccent(normalize(coalesce(p_text, ''), NFKC))), '0134578@$!|+', 'oieastbasilt');
  t := regexp_replace(t, '[​-‏⁠﻿­]', '', 'g');
  j := regexp_replace(t, '(?<=\m[a-z])[^a-z0-9]+(?=[a-z]\M)', '', 'g');
  sq := regexp_replace(t, '[^a-z]', '', 'g');
  return exists (
    select 1 from (select mode, regexp_replace(word, '([a-z])', '\1+', 'g') as p from blocked_words) w
     where case w.mode
             when 'a' then sq ~ w.p or t ~ ('\m' || w.p) or j ~ ('\m' || w.p)
             when 's' then t ~ ('\m' || w.p) or j ~ ('\m' || w.p)
             else t ~ ('\m' || w.p || '\M') or j ~ ('\m' || w.p || '\M')
           end);
end; $$;

-- a link or a bare site name ("example.com", "example dot com")
create or replace function public.has_link(p_text text)
returns boolean language sql immutable set search_path = public, extensions as $$
  select lower(coalesce(p_text, '')) ~ '(https?:|www\.|[a-z0-9-]+ ?(\.|\(dot\)|\[dot\]| dot ) ?(com|net|org|io|gg|xyz|me|co|ly|app|dev|tv|us|uk|ru|cc|info|link|site|win|online|to|be|lol|fun|club|top)\M)';
$$;

create or replace function public.record_wrong_guess(p_kind text)
returns void language sql security definer set search_path = public, extensions as $$
  insert into secret_attempts (user_id, kind) values (auth.uid(), p_kind);
  delete from secret_attempts where created_at < now() - interval '1 day';
$$;

create or replace function public.is_new_account(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select coalesce((select created_at > now() - interval '24 hours' from profiles where id = uid), false);
$$;

-- Times someone out, longer each time: 10 minutes, 1 hour, 1 day, then a week
-- (new accounts start at 1 hour), and files an auto mod report. Returns how
-- long, in words. Not callable from the site.
-- Gentler since 2026-12-02: all caps only past 120 letters, a repeated message is stopped without a strike,
-- 4 strikes in 15 minutes, and each full week since the last timeout ended takes one step off the next.
create or replace function public.auto_timeout(uid uuid, why text, p_room uuid default null, p_body text default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare n int; rid bigint;
        steps interval[] := array[interval '10 minutes', interval '1 hour', interval '1 day', interval '7 days'];
        names text[] := array['10 minutes', '1 hour', '1 day', '1 week'];
begin
  -- one step off for each full week since the last timeout ended, then this one counts
  update profiles set timeouts = greatest(0, timeouts - case when muted_until is not null and muted_until < now()
           then floor(extract(epoch from now() - muted_until) / 604800)::int else 0 end) + 1
   where id = uid returning timeouts into n;
  if n is null then return null; end if;
  n := least(4, n + case when is_new_account(uid) then 1 else 0 end);
  update profiles set muted_until = now() + steps[n] where id = uid;
  insert into reports (kind, room_id, reported_user, reason)
  values ('automod', p_room, uid, 'Timed out ' || names[n] || '. ' || why)
  returning id into rid;
  if p_body is not null then insert into report_bodies values (rid, p_body); end if;
  return names[n];
end; $$;

-- ---------------------------------------------------------------- new accounts

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare g uuid; v_name text := btrim(coalesce(new.raw_user_meta_data ->> 'username', ''));
begin
  if v_name !~ '^[A-Za-z0-9_.-]{2,20}$' then
    raise exception 'Usernames are 2-20 letters, numbers, _ . or -';
  end if;
  if has_blocked_word(v_name) or has_blocked_word(regexp_replace(v_name, '[_.-]', ' ', 'g'))
     or translate(lower(v_name), '01345', 'oieas') ~ '(admin|moderator|chalk.?bored|staff|official|support)' then
    raise exception 'That username isn''t allowed.';
  end if;
  insert into public.profiles (id, username) values (new.id, v_name);
  select id into g from public.rooms where is_global limit 1;
  if g is not null then
    insert into public.room_members (room_id, user_id, role) values (g, new.id, 'member') on conflict do nothing;
  end if;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- site mods

-- No mod password: mods are set by username in the SQL editor (see the top of
-- this section). These are gone on purpose.
drop function if exists public.claim_mod(text);
drop function if exists public.set_mod_password(text);
drop function if exists public.check_guess_limit(text);
drop table if exists public.app_config;

create or replace function public.set_banned(p_username text, p_banned boolean)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare target uuid;
begin
  if not is_site_mod() then raise exception 'Moderators only.'; end if;
  select id into target from profiles where username = p_username and not is_mod;
  if target is null then raise exception 'No user by that name.'; end if;
  update profiles set banned = p_banned where id = target;
  return true;
end; $$;

create or replace function public.delete_account(p_user uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_site_mod() then return 'Only site mods can do that.'; end if;
  if p_user is null or p_user = auth.uid() then return 'Pick someone else.'; end if;
  if is_site_mod(p_user) then return 'You can''t delete a site mod.'; end if;
  delete from auth.users where id = p_user;
  return null;
end; $$;

-- ---------------------------------------------------------------- classes

-- A class of your own (up to 3, not on your first day). Nobody can find or
-- join it: its owner and class mods invite their friends.
create or replace function public.create_room(p_name text, p_private boolean default true, p_password text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if is_banned() then raise exception 'You are banned.'; end if;
  if not is_site_mod() then
    if is_new_account() then raise exception 'New accounts can make a class after their first day.'; end if;
    if (select count(*) from rooms where owner_id = auth.uid()) >= 3 then
      raise exception 'You already run 3 classes.';
    end if;
  end if;
  insert into rooms (name, is_private, owner_id) values (btrim(p_name), true, auth.uid()) returning id into new_id;
  insert into room_members (room_id, user_id, role) values (new_id, auth.uid(), 'owner');
  insert into channels (room_id, name, created_by) values (new_id, 'general', auth.uid());
  insert into channels (room_id, name, kind, created_by) values (new_id, 'voice', 'voice', auth.uid());
  return new_id;
end; $$;

-- Invite a friend (owner, class mods, site mods). Returns null or a reason.
create or replace function public.invite_to_room(p_room uuid, p_user uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if is_banned() then return 'Your account is banned.'; end if;
  if (select is_global from rooms where id = p_room) is not false then return 'You can''t invite people there.'; end if;
  if not can_manage_room(p_room) then return 'Only the people who run this class can invite.'; end if;
  if not is_site_mod() and not are_friends(auth.uid(), p_user) then return 'You can only invite your friends.'; end if;
  if is_banned(p_user) then return 'That account is banned.'; end if;
  if exists (select 1 from room_bans where room_id = p_room and user_id = p_user) then return 'They are banned from this class.'; end if;
  if exists (select 1 from room_members where room_id = p_room and user_id = p_user) then return 'They are already in this class.'; end if;
  if (select count(*) from room_invites where room_id = p_room) >= 50 then return 'This class has 50 invites waiting.'; end if;
  insert into room_invites (room_id, user_id, invited_by) values (p_room, p_user, auth.uid()) on conflict do nothing;
  return null;
end; $$;

-- Your invites, with the class and who asked.
create or replace function public.my_invites()
returns table (room_id uuid, room_name text, invited_by text, created_at timestamptz)
language sql stable security definer set search_path = public, extensions as $$
  select i.room_id, r.name, p.username::text, i.created_at
    from room_invites i join rooms r on r.id = i.room_id left join profiles p on p.id = i.invited_by
   where i.user_id = auth.uid() order by i.created_at desc;
$$;

create or replace function public.answer_invite(p_room uuid, p_accept boolean)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  delete from room_invites where room_id = p_room and user_id = auth.uid();
  if not found then return 'That invite is gone.'; end if;
  if p_accept then
    if is_banned() then return 'Your account is banned.'; end if;
    if exists (select 1 from room_bans where room_id = p_room and user_id = auth.uid()) then return 'You are banned from that class.'; end if;
    insert into room_members (room_id, user_id, role) values (p_room, auth.uid(), 'member') on conflict do nothing;
  end if;
  return null;
end; $$;

create or replace function public.set_room_role(p_room uuid, p_username text, p_role text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare target uuid;
begin
  if not (is_site_mod() or room_role(p_room) = 'owner') then raise exception 'Only the class owner can do that.'; end if;
  if p_role not in ('mod', 'member') then raise exception 'Unknown role.'; end if;
  select id into target from profiles where username = p_username;
  if target is null or room_role(p_room, target) is null then raise exception 'They aren''t in this class.'; end if;
  if room_role(p_room, target) = 'owner' then raise exception 'That''s the owner.'; end if;
  update room_members set role = p_role where room_id = p_room and user_id = target;
  return true;
end; $$;

-- Banning someone from a class also takes them out of it.
create or replace function public.set_room_banned(p_room uuid, p_user uuid, p_banned boolean)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare target text := room_role(p_room, p_user);
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if p_room is null or p_user is null then return 'Pick a person first.'; end if;
  if not can_manage_room(p_room) then return 'Only the people who run this class can do that.'; end if;
  if is_site_mod(p_user) then return 'You can''t ban a site mod.'; end if;
  if target = 'owner' then return 'The owner can''t be banned.'; end if;
  if target = 'mod' and not (is_site_mod() or room_role(p_room) = 'owner') then return 'Only the owner can ban a class mod.'; end if;
  if p_banned then
    insert into room_bans (room_id, user_id, banned_by) values (p_room, p_user, auth.uid()) on conflict do nothing;
    delete from room_members where room_id = p_room and user_id = p_user;
    delete from room_invites where room_id = p_room and user_id = p_user;
    perform drop_from_class_voice(p_room, p_user);
  else
    delete from room_bans where room_id = p_room and user_id = p_user;
  end if;
  return null;
end; $$;


create or replace function public.check_name()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_site_mod() and (has_blocked_word(new.name) or has_blocked_word(regexp_replace(new.name, '[_.-]', ' ', 'g'))
                            or has_blocked_word(to_jsonb(new) ->> 'category') or has_link(new.name)) then
    raise exception 'That name isn''t allowed.';
  end if;
  return new;
end; $$;

drop trigger if exists rooms_check_name on public.rooms;
create trigger rooms_check_name before insert or update of name on public.rooms
  for each row execute function public.check_name();
drop trigger if exists channels_check_name on public.channels;
create trigger channels_check_name before insert or update of name, category on public.channels
  for each row execute function public.check_name();

-- ---------------------------------------------------------------- sending

-- What auto mod says about a message, or null if it can go out. Strikes and
-- timeouts happen here too. Site mods skip it (except the timeout itself).
create or replace function public.check_post(me profiles, v_body text, p_room uuid, p_links boolean, p_kind text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare why text; long text; strikes int; last_body text;
        gap interval := case when is_new_account(me.id) then interval '5 seconds' else interval '2 seconds' end;
begin
  if me.muted_until is not null and me.muted_until > now() then
    return 'You''re timed out for ' || case when me.muted_until - now() > interval '2 hours'
      then ceil(extract(epoch from me.muted_until - now()) / 3600)::int || ' more hours.'
      else greatest(1, ceil(extract(epoch from me.muted_until - now()) / 60))::int || ' more min.' end;
  end if;
  if me.is_mod then return null; end if;

  if p_kind <> 'edit' and (exists (select 1 from messages where user_id = me.id and created_at > now() - gap)
     or exists (select 1 from dm_messages where sender_id = me.id and created_at > now() - gap)) then
    return 'Slow down a little.';
  end if;
  if not p_links and has_link(v_body) then
    return case when p_kind = 'dm' then 'Links can''t be sent in direct messages.' else 'Links aren''t allowed in this channel.' end;
  end if;

  if p_kind <> 'edit' and (select count(*) from messages where user_id = me.id and created_at > now() - interval '15 seconds')
   + (select count(*) from dm_messages where sender_id = me.id and created_at > now() - interval '15 seconds') >= 5 then
    why := 'Too many messages at once.';
  elsif v_body ~ '(.)\1{9,}' or (char_length(regexp_replace(v_body, '[^A-Za-z]', '', 'g')) > 120
        and v_body !~ '[a-z]' and v_body ~ '[A-Z]') then
    why := 'That looks like spam.';
  elsif has_blocked_word(v_body) then
    why := 'That message has a word that isn''t allowed.';
  end if;
  -- the same message again within a minute is stopped, but isn't a strike
  if why is null and p_kind = 'room' then
    select body into last_body from messages where user_id = me.id and created_at > now() - interval '60 seconds' order by id desc limit 1;
    if lower(last_body) = lower(v_body) then return 'You just sent that.'; end if;
  end if;
  if why is null then return null; end if;

  insert into automod_strikes (user_id, reason) values (me.id, why);
  select count(*) into strikes from automod_strikes where user_id = me.id and created_at > now() - interval '15 minutes';
  if strikes >= 4 then
    delete from automod_strikes where user_id = me.id;
    long := auto_timeout(me.id, '4 auto mod blocks. Last: ' || why, p_room, v_body);
    return why || ' That''s 4, so you''re timed out for ' || long || '.';
  end if;
  return why;
end; $$;

drop function if exists public.send_message(uuid, text);
create or replace function public.send_message(p_channel uuid, p_body text, p_reply_to bigint default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; ch channels; v_body text := btrim(coalesce(p_body, '')); why text; glob boolean; runs boolean;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  select * into me from profiles where id = auth.uid();
  if me.id is null or me.banned then return 'Your account is banned.'; end if;
  select * into ch from channels where id = p_channel;
  if ch.id is null then return 'That channel is gone.'; end if;
  if ch.kind <> 'text' then return 'That''s a voice channel.'; end if;
  if not me.is_mod and not exists (select 1 from room_members where room_id = ch.room_id and user_id = me.id) then
    return 'You aren''t in this class.';
  end if;
  if char_length(v_body) = 0 then return null; end if;
  if char_length(v_body) > 500 then return 'Messages max out at 500 characters.'; end if;

  runs := can_manage_room(ch.room_id);
  if ch.post_role = 'mods' and not runs then return 'Only the people who run this class can post here.'; end if;
  if ch.slow_seconds > 0 and not runs and exists (
    select 1 from messages where channel_id = p_channel and user_id = me.id
      and created_at > now() - make_interval(secs => ch.slow_seconds)
  ) then
    return 'Slow mode: one message every ' || ch.slow_seconds || ' seconds here.';
  end if;

  why := check_post(me, v_body, ch.room_id, ch.allow_links or runs, 'room');
  if why is not null then return why; end if;

  if p_reply_to is not null and not exists (select 1 from messages where id = p_reply_to and channel_id = p_channel) then
    p_reply_to := null;
  end if;
  insert into messages (channel_id, user_id, body, reply_to) values (p_channel, me.id, v_body, p_reply_to);
  return null;
end; $$;

-- Direct messages: friends only, never links, and the same auto mod.
create or replace function public.send_dm(p_to uuid, p_body text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; v_body text := btrim(coalesce(p_body, '')); why text;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  select * into me from profiles where id = auth.uid();
  if me.id is null or me.banned then return 'Your account is banned.'; end if;
  if p_to is null or p_to = me.id then return 'Pick someone else.'; end if;
  if is_banned(p_to) then return 'That account is banned.'; end if;
  if exists (select 1 from dm_blocks where (blocker_id = me.id and blocked_id = p_to) or (blocker_id = p_to and blocked_id = me.id)) then
    return 'You can''t message this person.';
  end if;
  if not me.is_mod and not are_friends(me.id, p_to) then
    return 'You can only message friends. Send them a friend request first.';
  end if;
  if char_length(v_body) = 0 then return 'Write something first.'; end if;
  if char_length(v_body) > 500 then return 'Messages max out at 500 characters.'; end if;
  why := check_post(me, v_body, null, me.is_mod, 'dm');
  if why is not null then return why; end if;
  insert into dm_messages (sender_id, recipient_id, body) values (me.id, p_to, v_body);
  return null;
end; $$;

create or replace function public.mark_dms_read(p_from uuid default null)
returns void language sql security definer set search_path = public, extensions as $$
  update dm_messages set read_at = now()
   where recipient_id = auth.uid() and read_at is null and (p_from is null or sender_id = p_from);
$$;

create or replace function public.set_dm_blocked(p_user uuid, p_blocked boolean)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if p_user is null or p_user = auth.uid() then return 'Pick someone else.'; end if;
  if p_blocked then
    insert into dm_blocks (blocker_id, blocked_id) values (auth.uid(), p_user) on conflict do nothing;
    delete from friendships where (requester = auth.uid() and addressee = p_user) or (requester = p_user and addressee = auth.uid());
  else
    delete from dm_blocks where blocker_id = auth.uid() and blocked_id = p_user;
  end if;
  return null;
end; $$;

create or replace function public.save_profile(p_avatar text, p_bio text, p_banner text default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_avatar text := nullif(btrim(coalesce(p_avatar, '')), ''); v_bio text := nullif(btrim(coalesce(p_bio, '')), '');
        v_banner text := nullif(btrim(coalesce(p_banner, '')), '');
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if is_banned() then return 'Your account is banned.'; end if;
  if v_avatar is not null and v_avatar !~ '^([0-9]|1[0-9])\.([0-9]|[0-9a-f]{6})$' then return 'Pick one of the pictures.'; end if;
  if v_banner is not null and v_banner !~ '^([0-7]|[0-9a-f]{6}|a[1-4])$' then return 'Pick one of the banners.'; end if;
  if v_bio is not null and char_length(v_bio) > 140 then return 'Keep your about line under 140 characters.'; end if;
  if v_bio is not null and (has_blocked_word(v_bio) or has_link(v_bio)) then return 'That about line isn''t allowed.'; end if;
  update profiles set avatar = v_avatar, bio = v_bio, banner = coalesce(v_banner, banner) where id = auth.uid();
  return null;
end; $$;

-- ---------------------------------------------------------------- reports

-- Anyone can report a message once (10 an hour). Three people reporting one
-- message removes it and times its sender out.
create or replace function public.report_message(p_message bigint, p_reason text default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare m messages; room uuid; n int; rid bigint;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if is_banned() then return 'Your account is banned.'; end if;
  select * into m from messages where id = p_message;
  if m.id is null then return 'That message is already gone.'; end if;
  room := channel_room(m.channel_id);
  if not can_read_room(room) then return 'You can''t see that message.'; end if;
  if m.user_id = auth.uid() then return 'You can''t report yourself.'; end if;
  if (select count(*) from reports where reporter_id = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    return 'You''ve sent a lot of reports. Try again later.';
  end if;

  insert into reports (message_id, msg_ref, room_id, channel_id, reported_user, reporter_id, reason)
  values (m.id, m.id, room, m.channel_id, m.user_id, auth.uid(), left(nullif(btrim(coalesce(p_reason, '')), ''), 200))
  on conflict (msg_ref, reporter_id) do nothing returning id into rid;
  if rid is null then return 'You already reported that.'; end if;
  insert into report_bodies values (rid, m.body);

  select count(distinct reporter_id) into n from reports where msg_ref = m.id and status = 'open';
  if n >= 3 and not is_site_mod(m.user_id) then
    update reports set auto_removed = true where msg_ref = m.id;
    delete from messages where id = m.id;
    perform auto_timeout(m.user_id, 'A message got 3 reports.', room);
    return 'Reported. That was the third report, so it''s been removed.';
  end if;
  return 'Reported. A moderator will take a look.';
end; $$;

create or replace function public.report_dm(p_dm bigint, p_reason text default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare d dm_messages; rid bigint;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  select * into d from dm_messages where id = p_dm;
  if d.id is null or d.recipient_id <> auth.uid() then return 'You can only report messages sent to you.'; end if;
  insert into reports (kind, msg_ref, reported_user, reporter_id, reason)
  values ('dm', -d.id, d.sender_id, auth.uid(), left(nullif(btrim(coalesce(p_reason, '')), ''), 200))
  on conflict (msg_ref, reporter_id) do nothing returning id into rid;
  if rid is null then return 'You already reported that.'; end if;
  insert into report_bodies values (rid, d.body);
  return 'Reported. A site moderator will take a look.';
end; $$;

-- The reported text, only when a mod clicks to see it.
create or replace function public.report_body(p_report bigint)
returns text language sql stable security definer set search_path = public, extensions as $$
  select b.body from reports r join report_bodies b on b.report_id = r.id
   where r.id = p_report and (is_site_mod() or (r.room_id is not null and can_manage_room(r.room_id)));
$$;

-- p_action: 'dismiss' | 'remove' | 'timeout' (the next, longer step; site mods) | 'ban' (site mods)
create or replace function public.resolve_report(p_report bigint, p_action text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare r reports;
begin
  select * into r from reports where id = p_report;
  if r.id is null then return 'No such report.'; end if;
  if not (is_site_mod() or (r.room_id is not null and can_manage_room(r.room_id))) then return 'You can''t act on this report.'; end if;
  if p_action in ('timeout', 'ban') and not is_site_mod() then return 'Only site mods can time out or ban.'; end if;
  if p_action not in ('dismiss', 'remove', 'timeout', 'ban') then return 'Unknown action.'; end if;
  -- close first, so the report a timeout files stays open
  update reports set status = case when p_action = 'dismiss' then 'dismissed' else 'actioned' end,
                     resolved_by = auth.uid(), resolved_at = now()
   where status = 'open' and (id = r.id or (r.msg_ref is not null and msg_ref = r.msg_ref));
  if p_action <> 'dismiss' and r.message_id is not null then delete from messages where id = r.message_id; end if;
  if p_action = 'timeout' then perform auto_timeout(r.reported_user, 'By a mod, from a report.', r.room_id); end if;
  if p_action = 'ban' then update profiles set banned = true where id = r.reported_user and not is_mod; end if;
  return null;
end; $$;

-- ---------------------------------------------------------------- @mentions

create or replace function public.make_mentions()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare v_room uuid := channel_room(new.channel_id); v_handle text; v_target uuid; v_count int := 0;
begin
  -- a reply pings whoever wrote the message it answers (not yourself, and only if they're still in the class)
  if new.reply_to is not null then
    select user_id into v_target from messages where id = new.reply_to;
    if v_target is not null and v_target <> new.user_id
       and exists (select 1 from room_members where room_id = v_room and user_id = v_target) then
      insert into mentions (message_id, user_id, by_user, room_id, channel_id)
      values (new.id, v_target, new.user_id, v_room, new.channel_id) on conflict do nothing;
    end if;
  end if;
  for v_handle in
    select distinct lower(rtrim(m[1], '.-')) from regexp_matches(new.body, '(?:^|[^A-Za-z0-9_@])@([A-Za-z0-9_.-]{2,20})', 'g') as m
  loop
    exit when v_count >= 5;
    select id into v_target from profiles where lower(username::text) = v_handle;
    continue when v_target is null or v_target = new.user_id;
    continue when not exists (select 1 from room_members where room_id = v_room and user_id = v_target);
    insert into mentions (message_id, user_id, by_user, room_id, channel_id)
    values (new.id, v_target, new.user_id, v_room, new.channel_id) on conflict do nothing;
    v_count := v_count + 1;
  end loop;
  return new;
end; $$;

drop trigger if exists messages_mentions on public.messages;
create trigger messages_mentions after insert on public.messages
  for each row execute function public.make_mentions();

create or replace function public.mark_mentions_seen(p_ids bigint[] default null)
returns void language sql security definer set search_path = public, extensions as $$
  update mentions set seen = true where user_id = auth.uid() and not seen and (p_ids is null or id = any(p_ids));
$$;

-- ---------------------------------------------------------------- friends

create or replace function public.friend_map()
returns table(user_id uuid, state text) language sql stable security definer set search_path = public, extensions as $$
  select case when requester = auth.uid() then addressee else requester end,
         case when status = 'accepted' then 'friend' when requester = auth.uid() then 'out' else 'in' end
    from friendships
   where (requester = auth.uid() and not is_banned(addressee)) or (addressee = auth.uid() and not is_banned(requester));
$$;

-- At most 10 friend requests a day and 20 waiting at once.
create or replace function public.ask_friend(p_user uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if p_user is null or p_user = auth.uid() then return 'Pick someone else.'; end if;
  if is_banned() then return 'Your account is banned.'; end if;
  if not exists (select 1 from profiles where id = p_user and not banned) then return 'No such person.'; end if;
  if exists (select 1 from dm_blocks where (blocker_id = auth.uid() and blocked_id = p_user) or (blocker_id = p_user and blocked_id = auth.uid())) then
    return 'You can''t add this person.';
  end if;
  if are_friends(auth.uid(), p_user) then return 'You are already friends.'; end if;
  if exists (select 1 from friendships where requester = p_user and addressee = auth.uid()) then
    update friendships set status = 'accepted' where requester = p_user and addressee = auth.uid();
    return null;
  end if;
  if exists (select 1 from friendships where requester = auth.uid() and addressee = p_user) then return null; end if;
  if not is_site_mod() then
    if (select count(*) from secret_attempts where user_id = auth.uid() and kind = 'friend' and created_at > now() - interval '1 day') >= 10 then
      return 'That''s 10 friend requests today. Try again tomorrow.';
    end if;
    if (select count(*) from friendships where requester = auth.uid() and status = 'pending') >= 20 then
      return 'You have 20 requests waiting. Wait for some answers first.';
    end if;
  end if;
  insert into friendships (requester, addressee) values (auth.uid(), p_user);
  perform record_wrong_guess('friend');   -- counts requests for the daily cap
  return null;
end; $$;

create or replace function public.answer_friend(p_user uuid, p_accept boolean)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if not exists (select 1 from friendships where requester = p_user and addressee = auth.uid() and status = 'pending') then
    return 'That request is gone.';
  end if;
  if p_accept then update friendships set status = 'accepted' where requester = p_user and addressee = auth.uid();
  else delete from friendships where requester = p_user and addressee = auth.uid(); end if;
  return null;
end; $$;

create or replace function public.drop_friend(p_user uuid)
returns text language sql security definer set search_path = public, extensions as $$
  delete from friendships where (requester = auth.uid() and addressee = p_user) or (requester = p_user and addressee = auth.uid());
  select null::text;
$$;

create or replace function public.mutual_friends(p_user uuid)
returns table(user_id uuid, username text, avatar text) language sql stable security definer set search_path = public, extensions as $$
  select p.id, p.username::text, p.avatar from profiles p
   where are_friends(p.id, auth.uid()) and are_friends(p.id, p_user) and p.id <> auth.uid() and not p.banned
   order by p.username limit 50;
$$;

create or replace function public.shared_rooms(p_user uuid)
returns table(id uuid, name text) language sql stable security definer set search_path = public, extensions as $$
  select r.id, r.name from rooms r
   where exists (select 1 from room_members a where a.room_id = r.id and a.user_id = auth.uid())
     and exists (select 1 from room_members b where b.room_id = r.id and b.user_id = p_user)
   order by r.is_global desc, r.name limit 50;
$$;

-- ---------------------------------------------------------------- who's online in the chat

create or replace function public.chat_here()
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null or is_banned() then return; end if;
  insert into chat_online (user_id, seen_at) values (auth.uid(), now()) on conflict (user_id) do update set seen_at = now();
  delete from chat_online where seen_at < now() - interval '1 day';
  update profiles set last_active = now() where id = auth.uid() and (last_active is null or last_active < now() - interval '5 minutes');
end; $$;

create or replace function public.online_ids()
returns uuid[] language sql stable security definer set search_path = public, extensions as $$
  select coalesce(array_agg(o.user_id), '{}') from chat_online o join profiles p on p.id = o.user_id
   where o.seen_at > now() - interval '90 seconds' and not p.banned and (p.share_online or p.id = auth.uid());
$$;

create or replace function public.online_in_room(p_room uuid)
returns int language sql stable security definer set search_path = public, extensions as $$
  select case when can_read_room(p_room) then
    (select count(*)::int from chat_online o join room_members m on m.user_id = o.user_id join profiles p on p.id = o.user_id
      where m.room_id = p_room and o.seen_at > now() - interval '90 seconds' and not p.banned and (p.share_online or p.id = auth.uid())) else 0 end;
$$;

-- ---------------------------------------------------------------- row rules

do $$
declare t text;
begin
  foreach t in array array['profiles', 'rooms', 'room_members', 'room_invites', 'channels', 'messages',
    'secret_attempts', 'blocked_words', 'automod_strikes', 'reports', 'report_bodies', 'mentions', 'room_bans',
    'dm_messages', 'dm_blocks', 'friendships', 'chat_online'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
-- No policies (functions only): secret_attempts, blocked_words,
-- automod_strikes, report_bodies, chat_online.

drop policy if exists profiles_read on public.profiles;
-- banned accounts vanish for everyone but themselves and site mods (who need
-- them to unban); deleted accounts are gone with their profile
create policy profiles_read on public.profiles for select to authenticated
  using (not banned or id = auth.uid() or is_site_mod());

-- you see the classes you're in or invited to; site mods see all
drop policy if exists rooms_read on public.rooms;
create policy rooms_read on public.rooms for select to authenticated
  using (can_read_room(id) or exists (select 1 from room_invites i where i.room_id = id and i.user_id = auth.uid()));
drop policy if exists rooms_delete on public.rooms;
create policy rooms_delete on public.rooms for delete to authenticated
  using ((is_site_mod() or owner_id = auth.uid()) and not is_global);

drop policy if exists members_read on public.room_members;
create policy members_read on public.room_members for select to authenticated
  using (can_read_room(room_id) and (not is_banned(user_id) or user_id = auth.uid() or is_site_mod()));
-- leave a class (not Global), or take someone out of one you run
drop policy if exists members_leave on public.room_members;
create policy members_leave on public.room_members for delete to authenticated
  using (not coalesce((select is_global from rooms r where r.id = room_id), false)
         and (user_id = auth.uid() or can_manage_room(room_id)));

drop policy if exists invites_read on public.room_invites;
create policy invites_read on public.room_invites for select to authenticated
  using (user_id = auth.uid() or can_manage_room(room_id));
drop policy if exists invites_cancel on public.room_invites;
create policy invites_cancel on public.room_invites for delete to authenticated
  using (user_id = auth.uid() or can_manage_room(room_id));

drop policy if exists channels_read on public.channels;
create policy channels_read on public.channels for select to authenticated using (can_read_room(room_id));
drop policy if exists channels_delete on public.channels;
create policy channels_delete on public.channels for delete to authenticated using (can_manage_room(room_id));

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select to authenticated using (can_read_room(channel_room(channel_id)));
drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages for delete to authenticated
  using (user_id = auth.uid() or can_manage_room(channel_room(channel_id)));

drop policy if exists reports_read on public.reports;
create policy reports_read on public.reports for select to authenticated
  using (is_site_mod() or (room_id is not null and can_manage_room(room_id)));

drop policy if exists mentions_mine on public.mentions;
create policy mentions_mine on public.mentions for select to authenticated using (user_id = auth.uid());

drop policy if exists friendships_read on public.friendships;
create policy friendships_read on public.friendships for select to authenticated
  using ((requester = auth.uid() and not is_banned(addressee)) or (addressee = auth.uid() and not is_banned(requester)));

drop policy if exists room_bans_read on public.room_bans;
create policy room_bans_read on public.room_bans for select to authenticated using (can_manage_room(room_id));

drop policy if exists dm_read on public.dm_messages;
create policy dm_read on public.dm_messages for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

drop policy if exists dm_blocks_mine on public.dm_blocks;
create policy dm_blocks_mine on public.dm_blocks for select to authenticated using (blocker_id = auth.uid());

-- ---------------------------------------------------------------- who can run what
-- Functions made since the Requests part's revoke start out callable, so lock
-- every one again and hand back exactly what the pages use.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.my_votes(uuid), public.vote_for(bigint, uuid),
  public.i_am_here(uuid), public.online_count() to anon, authenticated;

revoke all on public.secret_attempts, public.blocked_words, public.automod_strikes,
  public.report_bodies, public.chat_online from anon, authenticated;
revoke all on public.profiles, public.rooms, public.room_members, public.room_invites, public.channels,
  public.messages, public.reports, public.mentions, public.room_bans, public.dm_messages, public.dm_blocks,
  public.friendships from anon;
-- signed in: read through the row rules above, and only these direct writes
revoke insert, update, delete, truncate on public.profiles, public.rooms, public.room_members, public.room_invites,
  public.channels, public.messages, public.reports, public.mentions, public.room_bans, public.dm_messages,
  public.dm_blocks, public.friendships from authenticated;
grant select on public.profiles, public.rooms, public.room_members, public.room_invites, public.channels,
  public.messages, public.reports, public.mentions, public.room_bans, public.dm_messages, public.dm_blocks,
  public.friendships to authenticated;
grant delete on public.rooms, public.room_members, public.room_invites, public.channels, public.messages to authenticated;

grant execute on function
  public.can_manage_room(uuid), public.can_read_room(uuid), public.channel_room(uuid),
  public.is_banned(uuid), public.is_site_mod(uuid),
  public.create_room(text, boolean, text), public.invite_to_room(uuid, uuid), public.my_invites(),
  public.answer_invite(uuid, boolean), public.set_room_role(uuid, text, text), public.set_room_banned(uuid, uuid, boolean),
  public.send_message(uuid, text, bigint), public.send_dm(uuid, text),
  public.mark_dms_read(uuid), public.set_dm_blocked(uuid, boolean), public.save_profile(text, text, text),
  public.report_message(bigint, text), public.report_dm(bigint, text), public.report_body(bigint),
  public.resolve_report(bigint, text), public.mark_mentions_seen(bigint[]), public.set_banned(text, boolean),
  public.delete_account(uuid), public.friend_map(), public.ask_friend(uuid), public.answer_friend(uuid, boolean),
  public.drop_friend(uuid), public.mutual_friends(uuid), public.shared_rooms(uuid),
  public.chat_here(), public.online_ids(), public.online_in_room(uuid)
to authenticated;

do $$
declare t text;
begin
  foreach t in array array['messages', 'channels', 'rooms', 'reports', 'mentions', 'dm_messages', 'room_invites'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------- the Global room

insert into public.rooms (name, is_private, is_global)
select 'Global', false, true where not exists (select 1 from public.rooms where is_global);
insert into public.channels (room_id, name)
select r.id, 'announcements' from public.rooms r
 where r.is_global and not exists (select 1 from public.channels c where c.room_id = r.id);
insert into public.room_members (room_id, user_id, role)
select r.id, p.id, 'member' from public.rooms r, public.profiles p where r.is_global on conflict do nothing;

-- ---------------------------------------------------------------- self-check
-- Stops the run (nothing is saved) if auto mod misses a trick or flags normal words.
do $$
begin
  assert has_blocked_word('sh00ting stars'), 'leet + start of a word';
  assert has_blocked_word('s e x'), 'spaced letters';
  assert has_blocked_word('f.u.c.k this'), 'dotted letters';
  assert has_blocked_word('fuuuuck'), 'repeated letters';
  assert has_blocked_word('ⓢⓗⓘⓣ'), 'fancy letters';
  assert has_blocked_word('unbl0cked games'), 'unblock';
  assert not has_blocked_word('I passed my class assignment, it was a classic'), 'normal words 1';
  assert not has_blocked_word('Sunblock, a photo shot, Scunthorpe and Essex'), 'normal words 2';
  assert has_link('go to example.com now') and has_link('https://x.y') and has_link('example dot com'), 'links';
  assert not has_link('see you at 3.30, ok?'), 'not a link';
end $$;

-- ================================================================ Voice
-- Calls between two friends (room_key 'd:<id>:<id>', the two ids in order) and
-- one voice room in each class ('c:<class id>', never Global), up to 6 people.
-- The database decides who may be in a call and carries the short messages
-- that link the browsers (voice_signals). The sound goes browser to browser,
-- or through the Cloudflare relay (edge function voice-ice, SCRIPTS/voice-ice.ts).
-- Site mods can end any call; class owners and class mods their class's room.
-- Timed-out and banned accounts can't join.

create table if not exists public.voice_members (
  room_key text not null check (room_key ~ '^(v:[0-9a-f-]{36}|d:[0-9a-f-]{36}:[0-9a-f-]{36})$'),
  user_id  uuid not null references public.profiles on delete cascade,
  seen_at  timestamptz not null default now(),
  primary key (room_key, user_id)
);
create table if not exists public.voice_signals (
  id         bigserial primary key,
  room_key   text not null,
  from_id    uuid not null references public.profiles on delete cascade,
  to_id      uuid not null references public.profiles on delete cascade,
  kind       text not null check (kind in ('ring', 'offer', 'answer', 'ice', 'bye', 'end', 'sync')),
  body       jsonb check (body is null or octet_length(body::text) <= 8000),
  created_at timestamptz not null default now()
);
alter table public.voice_signals drop constraint if exists voice_signals_kind_check;
alter table public.voice_signals add constraint voice_signals_kind_check
  check (kind in ('ring', 'decline', 'offer', 'answer', 'ice', 'bye', 'end', 'sync'));
-- What a mod did to someone in one call. It outlives their place in the call,
-- so leaving and coming back doesn't undo it.
create table if not exists public.voice_holds (
  room_key      text not null,
  user_id       uuid not null references public.profiles on delete cascade,
  muted_until   timestamptz,
  blocked_until timestamptz,
  primary key (room_key, user_id)
);
alter table public.voice_holds enable row level security;   -- no policies: functions only
revoke all on public.voice_holds from anon, authenticated;
create index if not exists voice_signals_to_idx on public.voice_signals (to_id, created_at);
create index if not exists voice_signals_from_idx on public.voice_signals (from_id, created_at);
create index if not exists voice_signals_age_idx on public.voice_signals (created_at);
alter table public.voice_members enable row level security;   -- no policies: functions only
alter table public.voice_signals enable row level security;
drop policy if exists voice_signals_mine on public.voice_signals;
create policy voice_signals_mine on public.voice_signals for select to authenticated using (to_id = auth.uid());

-- May this person be in this call?
create or replace function public.voice_allowed(p_key text, uid uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path = public, extensions as $$
declare a uuid; b uuid; r uuid;
begin
  if uid is null or is_banned(uid) then return false; end if;
  if p_key ~ '^v:[0-9a-f-]{36}$' then
    select c.room_id into r from channels c where c.id = substr(p_key, 3)::uuid and c.kind = 'voice';
    return r is not null
       and exists (select 1 from room_members where room_id = r and user_id = uid)
       and not exists (select 1 from room_bans where room_id = r and user_id = uid);
  elsif p_key ~ '^d:[0-9a-f-]{36}:[0-9a-f-]{36}$' then
    a := split_part(p_key, ':', 2)::uuid;
    b := split_part(p_key, ':', 3)::uuid;
    return a < b and uid in (a, b) and are_friends(a, b)
       and not exists (select 1 from dm_blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
  end if;
  return false;
end; $$;

-- Join a call, or stay in it (the page calls this every 20 seconds; anyone
-- silent for a minute drops out). One call at a time. Returns null or a reason.
create or replace function public.voice_join(p_key text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; cap int := 2;
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null or me.banned then return 'Your account is banned.'; end if;
  if me.muted_until > now() then return 'You''re timed out, so you can''t join voice for now.'; end if;
  if exists (select 1 from voice_holds where room_key = p_key and user_id = me.id and blocked_until > now()) then
    return 'A mod removed you from this call. Try again in a few minutes.';
  end if;
  if not voice_allowed(p_key) then return 'You can''t join this call.'; end if;
  if p_key like 'v:%' then select user_limit into cap from channels where id = substr(p_key, 3)::uuid; end if;
  perform pg_advisory_xact_lock(hashtext(p_key));   -- two people taking the last place at once
  delete from voice_members where seen_at < now() - interval '60 seconds';
  update voice_members set seen_at = now() where room_key = p_key and user_id = me.id;
  if found then return null; end if;
  delete from voice_members where user_id = me.id;
  if (select count(*) from voice_members where room_key = p_key) >= cap then
    return 'This channel is full (' || cap || ' people).';
  end if;
  insert into voice_members (room_key, user_id) values (p_key, me.id);
  return null;
end; $$;

-- Who's in a call you may join.
create or replace function public.voice_who(p_key text)
returns uuid[] language sql stable security definer set search_path = public, extensions as $$
  select coalesce(array_agg(user_id), '{}') from voice_members
   where room_key = p_key and seen_at > now() - interval '60 seconds' and voice_allowed(p_key);
$$;

-- Who's in a call, for the squares on screen. Everyone's page stops playing
-- anyone a mod has muted, so a muted person can't get around it.
create or replace function public.voice_people(p_key text)
returns table (user_id uuid, username text, avatar text, muted boolean)
language sql stable security definer set search_path = public, extensions as $$
  select v.user_id, p.username::text, p.avatar,
         exists (select 1 from voice_holds h where h.room_key = v.room_key and h.user_id = v.user_id and h.muted_until > now())
    from voice_members v join profiles p on p.id = v.user_id
   where v.room_key = p_key and v.seen_at > now() - interval '60 seconds' and not p.banned and voice_allowed(p_key)
   order by p.username;
$$;

-- Mute someone for everyone (for an hour, or until a mod unmutes them), or
-- remove them and keep them out of this call for 15 minutes. Site mods can do
-- this in any call, class owners and class mods in their class's channels.
create or replace function public.voice_moderate(p_key text, p_user uuid, p_action text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare r uuid;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if p_key ~ '^v:[0-9a-f-]{36}$' then r := channel_room(substr(p_key, 3)::uuid); end if;
  if not (is_site_mod() or (r is not null and can_manage_room(r))) then return 'Only mods can do that.'; end if;
  if p_action not in ('mute', 'unmute', 'remove') then return 'Unknown action.'; end if;
  if p_user = auth.uid() then return 'You can''t do that to yourself.'; end if;
  if is_site_mod(p_user) then return 'You can''t do that to a site mod.'; end if;
  if r is not null and not is_site_mod() and room_role(r, p_user) in ('owner', 'mod') then
    return 'You can''t do that to someone who runs this class.';
  end if;
  if not exists (select 1 from voice_members where room_key = p_key and user_id = p_user) then
    return 'They already left the call.';
  end if;
  delete from voice_holds where coalesce(greatest(muted_until, blocked_until), '-infinity') < now();

  if p_action = 'remove' then
    insert into voice_holds (room_key, user_id, blocked_until) values (p_key, p_user, now() + interval '15 minutes')
    on conflict (room_key, user_id) do update set blocked_until = excluded.blocked_until;
    delete from voice_members where room_key = p_key and user_id = p_user;
    insert into voice_signals (room_key, from_id, to_id, kind, body)
    values (p_key, auth.uid(), p_user, 'end', '{"removed": true}');
    insert into voice_signals (room_key, from_id, to_id, kind)
    select p_key, p_user, user_id, 'bye' from voice_members where room_key = p_key;
    return null;
  end if;

  insert into voice_holds (room_key, user_id, muted_until)
  values (p_key, p_user, case when p_action = 'mute' then now() + interval '1 hour' end)
  on conflict (room_key, user_id) do update set muted_until = excluded.muted_until;
  insert into voice_signals (room_key, from_id, to_id, kind)
  select p_key, auth.uid(), user_id, 'sync' from voice_members where room_key = p_key;
  return null;
end; $$;

-- Leave: everyone still there is told.
create or replace function public.voice_leave(p_key text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from voice_members where room_key = p_key and user_id = auth.uid();
  if found then
    insert into voice_signals (room_key, from_id, to_id, kind)
    select p_key, auth.uid(), user_id, 'bye' from voice_members where room_key = p_key;
  end if;
end; $$;

-- Pass one link-up message to someone in the same call. 'ring' asks a friend
-- to join a call with you. Returns null or a reason.
create or replace function public.voice_signal(p_key text, p_to uuid, p_kind text, p_body jsonb default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if p_kind not in ('ring', 'decline', 'offer', 'answer', 'ice', 'bye') then return 'Unknown message.'; end if;
  -- 'decline' comes from the person who was rung (not in the call yet), back to whoever rang them
  if p_kind = 'decline' then
    if p_key not like 'd:%' or not exists (select 1 from voice_signals where room_key = p_key and from_id = p_to and to_id = auth.uid()
                and kind = 'ring' and created_at > now() - interval '60 seconds') then return 'Nothing to decline.'; end if;
  elsif not exists (select 1 from voice_members where room_key = p_key and user_id = auth.uid()) then return 'You aren''t in this call.';
  elsif p_kind = 'ring' then
    if p_key not like 'd:%' or p_to = auth.uid() or not voice_allowed(p_key, p_to) then return 'You can''t call them.'; end if;
    if exists (select 1 from voice_signals where from_id = auth.uid() and to_id = p_to and kind = 'ring'
                and created_at > now() - interval '20 seconds') then return 'Already ringing.'; end if;
  elsif not exists (select 1 from voice_members where room_key = p_key and user_id = p_to) then
    return 'They left the call.';
  end if;
  if (select count(*) from voice_signals where from_id = auth.uid() and created_at > now() - interval '10 seconds') >= 150 then
    return 'Too many voice messages at once.';
  end if;
  delete from voice_signals where created_at < now() - interval '2 minutes';
  insert into voice_signals (room_key, from_id, to_id, kind, body) values (p_key, auth.uid(), p_to, p_kind, p_body);
  return null;
end; $$;

-- End a call for everyone in it: site mods any call, class owners and class
-- mods their class's room. Returns null or a reason.
create or replace function public.voice_end(p_key text)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if not (is_site_mod() or (p_key ~ '^v:[0-9a-f-]{36}$' and can_manage_room(channel_room(substr(p_key, 3)::uuid)))) then
    return 'Only mods can end this call.';
  end if;
  insert into voice_signals (room_key, from_id, to_id, kind)
  select p_key, auth.uid(), user_id, 'end' from voice_members where room_key = p_key;
  delete from voice_members where room_key = p_key;
  return null;
end; $$;

-- Every call going on right now, for site mods.
create or replace function public.voice_calls()
returns table (room_key text, label text, people int)
language sql stable security definer set search_path = public, extensions as $$
  select v.room_key,
         coalesce((select r.name || ' / ' || c.name from channels c join rooms r on r.id = c.room_id where v.room_key = 'v:' || c.id), 'Call')
           || ' (' || string_agg(p.username::text, ', ' order by p.username) || ')',
         count(*)::int
    from voice_members v join profiles p on p.id = v.user_id
   where is_site_mod() and v.seen_at > now() - interval '60 seconds'
   group by v.room_key;
$$;

revoke all on public.voice_members, public.voice_signals from anon, authenticated;
grant select on public.voice_signals to authenticated;
revoke execute on function public.voice_allowed(text, uuid) from public, anon, authenticated;
grant execute on function public.voice_join(text), public.voice_who(text), public.voice_leave(text),
  public.voice_signal(text, uuid, text, jsonb), public.voice_end(text), public.voice_calls(),
  public.voice_people(text), public.voice_moderate(text, uuid, text) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.voice_signals;
exception when duplicate_object then null;
end $$;

-- ================================================================ Channels
-- Text and voice channels. Text channels have a topic, who can post, slow mode
-- and links; voice channels have a user limit (6 at most, because every person
-- links directly to every other). Only the people who run a class change them,
-- through save_channel().

alter table public.channels add column if not exists kind text not null default 'text';
alter table public.channels add column if not exists topic text;
alter table public.channels add column if not exists post_role text not null default 'everyone';
alter table public.channels add column if not exists slow_seconds int not null default 0;
alter table public.channels add column if not exists user_limit int not null default 6;
alter table public.channels drop constraint if exists channels_kind_check;
alter table public.channels add constraint channels_kind_check check (kind in ('text', 'voice'));
alter table public.channels drop constraint if exists channels_topic_check;
alter table public.channels add constraint channels_topic_check check (topic is null or char_length(topic) <= 160);
alter table public.channels drop constraint if exists channels_post_role_check;
alter table public.channels add constraint channels_post_role_check check (post_role in ('everyone', 'mods'));
alter table public.channels drop constraint if exists channels_slow_check;
alter table public.channels add constraint channels_slow_check check (slow_seconds in (0, 5, 10, 30, 60, 300));
alter table public.channels drop constraint if exists channels_limit_check;
alter table public.channels add constraint channels_limit_check check (user_limit between 2 and 10);

-- voice now lives in voice channels ('v:<channel id>') instead of one room per class
delete from public.voice_members where room_key like 'c:%';
alter table public.voice_members drop constraint if exists voice_members_room_key_check;
alter table public.voice_members add constraint voice_members_room_key_check
  check (room_key ~ '^(v:[0-9a-f-]{36}|d:[0-9a-f-]{36}:[0-9a-f-]{36})$');

-- Global starts with a voice channel everyone can join; site mods can add more (or remake it if it was deleted)
insert into public.channels (room_id, name, kind, user_limit)
select r.id, 'voice', 'voice', 10 from public.rooms r
 where r.is_global and not exists (select 1 from public.channels c where c.room_id = r.id and c.kind = 'voice')
on conflict do nothing;

-- channels are only made through save_channel
drop policy if exists channels_create on public.channels;
revoke insert on public.channels from authenticated;
drop function if exists public.set_channel_links(uuid, boolean);

-- every class has a voice channel to start with
insert into public.channels (room_id, name, kind)
select r.id, 'voice', 'voice' from public.rooms r
 where not r.is_global and not exists (select 1 from public.channels c where c.room_id = r.id and c.kind = 'voice')
on conflict do nothing;

-- Make a channel (p_channel null) or change one. Returns null or a reason.
create or replace function public.save_channel(p_room uuid, p_channel uuid, p_name text, p_kind text, p_category text,
  p_topic text, p_post_role text, p_slow int, p_links boolean, p_limit int)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare
  v_name  text := lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', '-', 'g'));
  v_cat   text := coalesce(nullif(btrim(coalesce(p_category, '')), ''), 'General');
  v_topic text := nullif(btrim(coalesce(p_topic, '')), '');
  v_role  text := coalesce(p_post_role, 'everyone');
  v_slow  int  := coalesce(p_slow, 0);
  v_limit int  := coalesce(p_limit, 6);
  ch channels; glob boolean;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if is_banned() then return 'Your account is banned.'; end if;
  if p_channel is not null then
    select * into ch from channels where id = p_channel;
    if ch.id is null then return 'That channel is gone.'; end if;
    p_room := ch.room_id;
    p_kind := ch.kind;
  end if;
  select is_global into glob from rooms where id = p_room;
  if glob is null then return 'That class is gone.'; end if;
  if not can_manage_room(p_room) then return 'Only the people who run this class can do that.'; end if;
  if coalesce(p_kind, '') not in ('text', 'voice') then return 'Pick text or voice.'; end if;
  if char_length(v_name) not between 1 and 30 then return 'Channel names are 1-30 characters.'; end if;
  if char_length(v_cat) > 24 then return 'Categories max out at 24 characters.'; end if;
  if char_length(v_topic) > 160 then return 'Topics max out at 160 characters.'; end if;
  if v_role not in ('everyone', 'mods') then return 'Pick who can post.'; end if;
  if v_slow not in (0, 5, 10, 30, 60, 300) then return 'Pick a slow mode from the list.'; end if;
  if v_limit not between 2 and (case when glob then 10 else 6 end) then
    return 'Voice channels hold 2 to ' || (case when glob then 10 else 6 end) || ' people.';
  end if;
  if not is_site_mod() and v_topic is not null and (has_blocked_word(v_topic) or has_link(v_topic)) then
    return 'That topic isn''t allowed.';
  end if;
  if exists (select 1 from channels where room_id = p_room and name = v_name and id is distinct from p_channel) then
    return 'There''s already a channel with that name.';
  end if;
  if p_channel is null then
    if (select count(*) from channels where room_id = p_room) >= 30 then return 'A class can have 30 channels.'; end if;
    insert into channels (room_id, name, kind, category, topic, post_role, slow_seconds, allow_links, user_limit, created_by)
    values (p_room, v_name, p_kind, v_cat, v_topic, v_role, v_slow, coalesce(p_links, false), v_limit, auth.uid());
  else
    update channels set name = v_name, category = v_cat, topic = v_topic, post_role = v_role, slow_seconds = v_slow,
                        allow_links = coalesce(p_links, false), user_limit = v_limit
     where id = p_channel;
  end if;
  return null;
exception when raise_exception then
  return sqlerrm;   -- the blocked-words check on names
end; $$;

-- Deleting a voice channel hangs up everyone in it.
create or replace function public.end_channel_voice()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into voice_signals (room_key, from_id, to_id, kind)
  select 'v:' || old.id, user_id, user_id, 'end' from voice_members where room_key = 'v:' || old.id;
  delete from voice_members where room_key = 'v:' || old.id;
  return old;
end; $$;
drop trigger if exists channels_end_voice on public.channels;
create trigger channels_end_voice before delete on public.channels
  for each row execute function public.end_channel_voice();

-- Who's in each voice channel of a class you're in.
create or replace function public.voice_room_people(p_room uuid)
returns table (channel_id uuid, user_id uuid, username text, avatar text)
language sql stable security definer set search_path = public, extensions as $$
  select c.id, v.user_id, p.username::text, p.avatar
    from channels c join voice_members v on v.room_key = 'v:' || c.id join profiles p on p.id = v.user_id
   where c.room_id = p_room and c.kind = 'voice' and can_read_room(p_room)
     and v.seen_at > now() - interval '60 seconds' and not p.banned
   order by p.username;
$$;

revoke execute on function public.end_channel_voice() from public, anon, authenticated;
revoke execute on function public.voice_allowed(text, uuid) from public, anon, authenticated;
grant execute on function public.save_channel(uuid, uuid, text, text, text, text, text, int, boolean, int),
  public.voice_room_people(uuid) to authenticated;

-- ================================================================ Class settings
-- A class's name, picture and description, and taking people out of it.

alter table public.rooms add column if not exists icon text;
alter table public.rooms add column if not exists about text;
alter table public.rooms drop constraint if exists rooms_icon_check;
alter table public.rooms add constraint rooms_icon_check check (icon is null or icon ~ '^([0-9]|1[0-3])\.[0-9]$');
alter table public.rooms drop constraint if exists rooms_about_check;
alter table public.rooms add constraint rooms_about_check check (about is null or char_length(about) <= 160);

-- you can leave a class yourself; taking someone else out goes through kick_member
drop policy if exists members_leave on public.room_members;
create policy members_leave on public.room_members for delete to authenticated
  using (user_id = auth.uid() and role <> 'owner'
         and not coalesce((select is_global from rooms r where r.id = room_id), false));

-- Change a class's name, picture and description. Returns null or a reason.
create or replace function public.save_room(p_room uuid, p_name text, p_icon text, p_about text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_name text := btrim(coalesce(p_name, '')); v_about text := nullif(btrim(coalesce(p_about, '')), '');
        v_icon text := nullif(btrim(coalesce(p_icon, '')), '');
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if is_banned() then return 'Your account is banned.'; end if;
  if not exists (select 1 from rooms where id = p_room) then return 'That class is gone.'; end if;
  if not can_manage_room(p_room) then return 'Only the people who run this class can do that.'; end if;
  if char_length(v_name) not between 1 and 40 then return 'Class names are 1-40 characters.'; end if;
  if char_length(v_about) > 160 then return 'Descriptions max out at 160 characters.'; end if;
  if v_icon is not null and v_icon !~ '^([0-9]|1[0-3])\.[0-9]$' then return 'Pick one of the pictures.'; end if;
  if not is_site_mod() and v_about is not null and (has_blocked_word(v_about) or has_link(v_about)) then
    return 'That description isn''t allowed.';
  end if;
  update rooms set name = v_name, icon = v_icon, about = v_about where id = p_room;
  return null;
exception when raise_exception then
  return sqlerrm;   -- the blocked-words check on names
end; $$;

-- Someone taken out of a class also drops out of its voice channels.
create or replace function public.drop_from_class_voice(p_room uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare k text;
begin
  for k in delete from voice_members v using channels c
            where c.room_id = p_room and v.room_key = 'v:' || c.id and v.user_id = p_user returning v.room_key
  loop
    insert into voice_signals (room_key, from_id, to_id, kind) values (k, p_user, p_user, 'end');
    insert into voice_signals (room_key, from_id, to_id, kind)
    select k, p_user, user_id, 'bye' from voice_members where room_key = k;
  end loop;
end; $$;

-- Take someone out of a class. They can come back if they're invited again.
-- The owner can't be removed; class mods can only remove plain members.
create or replace function public.kick_member(p_room uuid, p_user uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare target text := room_role(p_room, p_user);
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if (select is_global from rooms where id = p_room) is not false then return 'Nobody can be removed from there.'; end if;
  if not can_manage_room(p_room) then return 'Only the people who run this class can do that.'; end if;
  if target is null then return 'They aren''t in this class.'; end if;
  if p_user = auth.uid() then return 'Use Leave class instead.'; end if;
  if target = 'owner' then return 'The owner can''t be removed.'; end if;
  if target = 'mod' and not (is_site_mod() or room_role(p_room) = 'owner') then return 'Only the owner can remove a class mod.'; end if;
  delete from room_members where room_id = p_room and user_id = p_user;
  perform drop_from_class_voice(p_room, p_user);
  return null;
end; $$;

revoke execute on function public.drop_from_class_voice(uuid, uuid) from public, anon, authenticated;
grant execute on function public.save_room(uuid, text, text, text), public.kick_member(uuid, uuid) to authenticated;

-- ================================================================ Message extras
-- Editing your own messages (auto mod reads the new text too), a short fixed
-- set of reactions, pins, and remembering what you've read in each channel.

alter table public.messages add column if not exists edited_at timestamptz;
alter table public.messages add column if not exists pinned_at timestamptz;
alter table public.messages add column if not exists pinned_by uuid references public.profiles on delete set null;
alter table public.messages add column if not exists reacted_at timestamptz;   -- tells open pages to reload the reactions
create index if not exists messages_pins_idx on public.messages (channel_id, pinned_at) where pinned_at is not null;

create table if not exists public.message_reactions (
  message_id bigint not null references public.messages on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade,
  emoji      text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🎉')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create table if not exists public.channel_reads (
  user_id    uuid not null references public.profiles on delete cascade,
  channel_id uuid not null references public.channels on delete cascade,
  last_id    bigint not null default 0,
  primary key (user_id, channel_id)
);
alter table public.message_reactions enable row level security;
alter table public.channel_reads enable row level security;   -- no policies: functions only
drop policy if exists reactions_read on public.message_reactions;
create policy reactions_read on public.message_reactions for select to authenticated
  using (exists (select 1 from messages m where m.id = message_id and can_read_room(channel_room(m.channel_id))));
revoke all on public.message_reactions, public.channel_reads from anon, authenticated;
grant select on public.message_reactions to authenticated;

-- What auto mod says about a message, or null if it can go out. Strikes and
-- timeouts happen here too. Site mods skip it (except the timeout itself).
-- p_kind 'edit' is an edit: no waiting between edits, but the same word and link rules.

-- Change your own message. Returns null or a reason.
create or replace function public.edit_message(p_message bigint, p_body text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; m messages; ch channels; v_body text := btrim(coalesce(p_body, '')); why text;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  select * into me from profiles where id = auth.uid();
  if me.id is null or me.banned then return 'Your account is banned.'; end if;
  select * into m from messages where id = p_message;
  if m.id is null then return 'That message is gone.'; end if;
  if m.user_id <> me.id then return 'You can only edit your own messages.'; end if;
  select * into ch from channels where id = m.channel_id;
  if not can_read_room(ch.room_id) then return 'You aren''t in this class.'; end if;
  if char_length(v_body) = 0 then return 'Write something first.'; end if;
  if char_length(v_body) > 500 then return 'Messages max out at 500 characters.'; end if;
  if v_body = m.body then return null; end if;
  why := check_post(me, v_body, ch.room_id, ch.allow_links or can_manage_room(ch.room_id), 'edit');
  if why is not null then return why; end if;
  update messages set body = v_body, edited_at = now() where id = m.id;
  return null;
end; $$;

-- Add or take back a reaction. Returns null or a reason.
create or replace function public.toggle_reaction(p_message bigint, p_emoji text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; m messages; v_room uuid;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  select * into me from profiles where id = auth.uid();
  if me.id is null or me.banned then return 'Your account is banned.'; end if;
  if me.muted_until > now() then return 'You''re timed out for now.'; end if;
  if p_emoji is null or p_emoji not in ('👍', '❤️', '😂', '😮', '😢', '🎉') then return 'Pick one of the reactions.'; end if;
  select * into m from messages where id = p_message;
  if m.id is null then return 'That message is gone.'; end if;
  v_room := channel_room(m.channel_id);
  if not can_read_room(v_room) then return 'You aren''t in this class.'; end if;
  if (select count(*) from secret_attempts where user_id = me.id and kind = 'react' and created_at > now() - interval '1 minute') >= 30 then
    return 'Slow down a little.';
  end if;
  perform record_wrong_guess('react');   -- counts reactions for the limit
  delete from message_reactions where message_id = m.id and user_id = me.id and emoji = p_emoji;
  if not found then insert into message_reactions (message_id, user_id, emoji) values (m.id, me.id, p_emoji); end if;
  update messages set reacted_at = now() where id = m.id;
  return null;
end; $$;

-- Pin or unpin a message (the people who run the class, 25 pins a channel).
create or replace function public.set_pin(p_message bigint, p_pinned boolean)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare m messages;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if is_banned() then return 'Your account is banned.'; end if;
  select * into m from messages where id = p_message;
  if m.id is null then return 'That message is gone.'; end if;
  if not can_manage_room(channel_room(m.channel_id)) then return 'Only the people who run this class can pin messages.'; end if;
  if p_pinned and m.pinned_at is null and (select count(*) from messages where channel_id = m.channel_id and pinned_at is not null) >= 25 then
    return 'A channel can have 25 pins.';
  end if;
  update messages set pinned_at = case when p_pinned then now() end, pinned_by = case when p_pinned then auth.uid() end where id = m.id;
  return null;
end; $$;

-- Remember how far you've read in a channel.
create or replace function public.mark_read(p_channel uuid, p_last bigint)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null or not can_read_room(channel_room(p_channel)) then return; end if;
  insert into channel_reads (user_id, channel_id, last_id) values (auth.uid(), p_channel, coalesce(p_last, 0))
  on conflict (user_id, channel_id) do update set last_id = greatest(channel_reads.last_id, excluded.last_id);
end; $$;

-- Channels with messages from other people that you haven't read.
create or replace function public.unread_channels()
returns table (channel_id uuid, room_id uuid)
language sql stable security definer set search_path = public, extensions as $$
  select c.id, c.room_id
    from channels c
    join room_members rm on rm.room_id = c.room_id and rm.user_id = auth.uid()
    left join channel_reads r on r.channel_id = c.id and r.user_id = auth.uid()
   where c.kind = 'text'
     and exists (select 1 from messages m where m.channel_id = c.id and m.id > coalesce(r.last_id, 0) and m.user_id <> auth.uid());
$$;

grant execute on function public.edit_message(bigint, text), public.toggle_reaction(bigint, text),
  public.set_pin(bigint, boolean), public.mark_read(uuid, bigint), public.unread_channels() to authenticated;


-- ================================================================ Polls
-- Polls are messages with choices. Only the people who run a class (site mods
-- in Global) make them; members vote, one choice each, and can take it back.
-- The newest poll in Global's "polls" channel is the site's vote (it replaces
-- the old Requests page; that page's tables above are kept but unused).

alter table public.channels add column if not exists purpose text;
alter table public.channels drop constraint if exists channels_purpose_check;
alter table public.channels add constraint channels_purpose_check check (purpose is null or purpose in ('polls', 'announce'));

create table if not exists public.polls (
  message_id bigint primary key references public.messages on delete cascade,
  options    text[] not null check (array_length(options, 1) between 2 and 10),
  created_at timestamptz not null default now()
);
create table if not exists public.poll_votes (
  message_id bigint not null references public.polls on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade,
  choice     int not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;   -- no policies: counts come from poll_results
drop policy if exists polls_read on public.polls;
create policy polls_read on public.polls for select to authenticated
  using (exists (select 1 from messages m where m.id = message_id and can_read_room(channel_room(m.channel_id))));
revoke all on public.polls, public.poll_votes from anon, authenticated;
grant select on public.polls to authenticated;

-- Global's polls channel
insert into public.channels (room_id, name, post_role, purpose)
select r.id, 'polls', 'mods', 'polls' from public.rooms r
 where r.is_global and not exists (select 1 from public.channels c where c.room_id = r.id and c.purpose = 'polls')
on conflict (room_id, name) do update set purpose = 'polls', post_role = 'mods';

-- Post a poll. Returns null or a reason.
create or replace function public.create_poll(p_channel uuid, p_question text, p_options text[])
returns text language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; ch channels; v_q text := btrim(coalesce(p_question, '')); v_opts text[]; new_id bigint;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  select * into me from profiles where id = auth.uid();
  if me.id is null or me.banned then return 'Your account is banned.'; end if;
  if me.muted_until > now() then return 'You''re timed out for now.'; end if;
  select * into ch from channels where id = p_channel;
  if ch.id is null or ch.kind <> 'text' then return 'Pick a text channel.'; end if;
  if not can_manage_room(ch.room_id) then return 'Only the people who run this class can make polls.'; end if;
  select array_agg(o order by first) into v_opts from (
    select btrim(o) o, min(n) first from unnest(coalesce(p_options, '{}')) with ordinality as t(o, n)
     where btrim(o) <> '' group by btrim(o)) x;
  if char_length(v_q) not between 1 and 300 then return 'Write a question (up to 300 characters).'; end if;
  if coalesce(array_length(v_opts, 1), 0) not between 2 and 10 then return 'Give 2 to 10 different choices.'; end if;
  if exists (select 1 from unnest(v_opts) o where char_length(o) > 60) then return 'Choices max out at 60 characters.'; end if;
  if not me.is_mod and (has_blocked_word(v_q || ' ' || array_to_string(v_opts, ' '))
                        or has_link(v_q || ' ' || array_to_string(v_opts, ' '))) then
    return 'That poll has a blocked word or a link.';
  end if;
  insert into messages (channel_id, user_id, body) values (p_channel, me.id, v_q) returning id into new_id;
  insert into polls (message_id, options) values (new_id, v_opts);
  return null;
end; $$;

-- Vote, change your vote, or pick the same choice again to take it back.
create or replace function public.vote_poll(p_message bigint, p_choice int)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; pl polls; v_room uuid; had int;
begin
  if auth.uid() is null then return 'Sign in to Chalk Chat to vote.'; end if;
  select * into me from profiles where id = auth.uid();
  if me.id is null or me.banned then return 'Your account is banned.'; end if;
  select * into pl from polls where message_id = p_message;
  if pl.message_id is null then return 'That poll is gone.'; end if;
  v_room := channel_room((select channel_id from messages where id = p_message));
  if not can_read_room(v_room) then return 'You aren''t in this class.'; end if;
  if p_choice is null or p_choice < 0 or p_choice >= array_length(pl.options, 1) then return 'Pick one of the choices.'; end if;
  if (select count(*) from secret_attempts where user_id = me.id and kind = 'vote' and created_at > now() - interval '1 minute') >= 30 then
    return 'Slow down a little.';
  end if;
  perform record_wrong_guess('vote');   -- counts votes for the limit
  select choice into had from poll_votes where message_id = p_message and user_id = me.id;
  if had = p_choice then
    delete from poll_votes where message_id = p_message and user_id = me.id;
  else
    insert into poll_votes (message_id, user_id, choice) values (p_message, me.id, p_choice)
    on conflict (message_id, user_id) do update set choice = excluded.choice, created_at = now();
  end if;
  update messages set reacted_at = now() where id = p_message;   -- open pages reload the counts
  return null;
end; $$;

-- Counts for polls you can see, and which choice is yours.
create or replace function public.poll_results(p_ids bigint[])
returns table (message_id bigint, choice int, votes int, mine boolean)
language sql stable security definer set search_path = public, extensions as $$
  select v.message_id, v.choice, count(*)::int, bool_or(v.user_id = auth.uid())
    from poll_votes v join messages m on m.id = v.message_id
   where v.message_id = any(p_ids) and can_read_room(channel_room(m.channel_id))
   group by v.message_id, v.choice;
$$;

-- The site's vote: the newest poll in Global's polls channel, with counts.
-- Anyone may read it, as they could the old Requests list.
create or replace function public.latest_poll()
returns table (message_id bigint, question text, options text[], counts int[], mine int)
language sql stable security definer set search_path = public, extensions as $$
  select m.id, m.body, p.options,
         array(select count(v.user_id)::int from generate_subscripts(p.options, 1) as i(n)
                left join poll_votes v on v.message_id = m.id and v.choice = i.n - 1 group by i.n order by i.n),
         (select choice from poll_votes where message_id = m.id and user_id = auth.uid())
    from messages m join polls p on p.message_id = m.id join channels c on c.id = m.channel_id join rooms r on r.id = c.room_id
   where r.is_global and c.purpose = 'polls'
   order by m.id desc limit 1;
$$;

revoke execute on function public.create_poll(uuid, text, text[]), public.vote_poll(bigint, int),
  public.poll_results(bigint[]), public.latest_poll() from public, anon;
grant execute on function public.create_poll(uuid, text, text[]), public.vote_poll(bigint, int),
  public.poll_results(bigint[]), public.latest_poll() to authenticated;
grant execute on function public.latest_poll() to anon;

-- ================================================================ Announcements
-- A post in Global's announcements channel pops up on every open ChalkBored
-- page, for visitors without an account too, so it is copied to a table
-- anyone may read. Deleting the message takes the announcement away.

update public.channels c set purpose = 'announce', post_role = 'mods'
  from public.rooms r where r.id = c.room_id and r.is_global and c.name = 'announcements' and c.purpose is null;

create table if not exists public.announcements (
  id         bigserial primary key,
  message_id bigint unique references public.messages on delete cascade,
  body       text not null,
  author     text,
  created_at timestamptz not null default now()
);
alter table public.announcements add column if not exists important boolean not null default false;   -- center of the screen in Study Hall
alter table public.announcements add column if not exists home boolean not null default false;   -- from /important: shown on Home only
alter table public.announcements enable row level security;
drop policy if exists announcements_read on public.announcements;
create policy announcements_read on public.announcements for select to anon, authenticated using (true);
revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to anon, authenticated;

create or replace function public.copy_announcement()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if exists (select 1 from channels where id = new.channel_id and purpose = 'announce') then
    insert into announcements (message_id, body, author, important)
    values (new.id, new.body, (select username::text from profiles where id = new.user_id),
            coalesce(current_setting('chalk.important', true), '') = '1');   -- set by run_command, just for its own post
  end if;
  return new;
end; $$;
drop trigger if exists messages_announce on public.messages;
create trigger messages_announce after insert on public.messages
  for each row execute function public.copy_announcement();
revoke execute on function public.copy_announcement() from public, anon, authenticated;

do $$
begin
  alter publication supabase_realtime add table public.announcements;
exception when duplicate_object then null;
end $$;

-- ================================================================ Notifications
-- One list per account for the bell on every Study Hall page: @mentions, friend
-- requests, new polls and announcements. The database writes them (triggers),
-- so nobody can send fake ones; you only read and clear your own.

create table if not exists public.notifications (
  id         bigserial primary key,
  user_id    uuid not null references public.profiles on delete cascade,
  kind       text not null check (kind in ('mention', 'friend', 'poll', 'announce')),
  title      text not null,
  room_id    uuid references public.rooms on delete cascade,
  channel_id uuid references public.channels on delete cascade,
  message_id bigint references public.messages on delete cascade,
  seen       boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, seen, id desc);
alter table public.notifications enable row level security;
drop policy if exists notifications_mine on public.notifications;
create policy notifications_mine on public.notifications for select to authenticated using (user_id = auth.uid());
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

create or replace function public.notify_mention()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into notifications (user_id, kind, title, room_id, channel_id, message_id)
  select new.user_id, 'mention',
         coalesce((select username::text from profiles where id = new.by_user), 'Someone') ||
         case when exists (select 1 from messages m join messages o on o.id = m.reply_to
                            where m.id = new.message_id and o.user_id = new.user_id)
              then ' replied to you in #' else ' mentioned you in #' end ||
         coalesce((select name from channels where id = new.channel_id), 'a channel'),
         new.room_id, new.channel_id, new.message_id;
  return new;
end; $$;
drop trigger if exists mentions_notify on public.mentions;
create trigger mentions_notify after insert on public.mentions for each row execute function public.notify_mention();

create or replace function public.notify_friend()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.status = 'pending' then
    insert into notifications (user_id, kind, title)
    values (new.addressee, 'friend', coalesce((select username::text from profiles where id = new.requester), 'Someone') || ' sent you a friend request');
  end if;
  return new;
end; $$;
drop trigger if exists friendships_notify on public.friendships;
create trigger friendships_notify after insert on public.friendships for each row execute function public.notify_friend();

-- shortcut: one row per member for every poll and announcement; fine at this size, move to a shared feed if it grows to thousands
create or replace function public.notify_poll()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare m messages; v_room uuid;
begin
  select * into m from messages where id = new.message_id;
  v_room := channel_room(m.channel_id);
  insert into notifications (user_id, kind, title, room_id, channel_id, message_id)
  select rm.user_id, 'poll', 'New poll: ' || left(m.body, 120), v_room, m.channel_id, m.id
    from room_members rm join profiles p on p.id = rm.user_id
   where rm.room_id = v_room and rm.user_id <> m.user_id and not p.banned;
  return new;
end; $$;
drop trigger if exists polls_notify on public.polls;
create trigger polls_notify after insert on public.polls for each row execute function public.notify_poll();

create or replace function public.notify_announcement()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare m messages;
begin
  if new.home then return new; end if;   -- /important: Home only, no pop-up and no bell
  select * into m from messages where id = new.message_id;
  insert into notifications (user_id, kind, title, room_id, channel_id, message_id)
  select p.id, 'announce', 'Announcement: ' || left(new.body, 120), channel_room(m.channel_id), m.channel_id, m.id
    from profiles p where p.id <> m.user_id and not p.banned;
  return new;
end; $$;
drop trigger if exists announcements_notify on public.announcements;
create trigger announcements_notify after insert on public.announcements for each row execute function public.notify_announcement();

-- Clear some (by id) or all of yours, and drop ones you cleared over a month ago.
create or replace function public.clear_notifications(p_ids bigint[] default null)
returns void language sql security definer set search_path = public, extensions as $$
  update notifications set seen = true where user_id = auth.uid() and not seen and (p_ids is null or id = any(p_ids));
  delete from notifications where user_id = auth.uid() and seen and created_at < now() - interval '30 days';
$$;

revoke execute on function public.notify_mention(), public.notify_friend(), public.notify_poll(), public.notify_announcement(),
  public.clear_notifications(bigint[]) from public, anon, authenticated;
grant execute on function public.clear_notifications(bigint[]) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null;
end $$;

-- ================================================================ More blocked words, and old names
-- Three more words with their usual spellings (encoded, like the list above).
insert into public.blocked_words (word, mode)
select split_part(x, ':', 1), split_part(x, ':', 2)
  from unnest(string_to_array(convert_from(decode('ZGlkZHk6cyxlcHN0ZWluOmEsZXBzdGllbjphLGVwc3RlZW46YSx0cm9vbjpz', 'base64'), 'UTF8'), ',')) as x
on conflict (word) do update set mode = excluded.mode;

-- Names, about lines, descriptions, topics and poll choices made before a word
-- was blocked: each one is flagged for site mods (never renamed). The text is
-- kept out of sight until a mod presses Show message. Safe to run again: an
-- open flag for the same thing isn't repeated.
do $$
declare f record; rid bigint;
begin
  for f in
    select id as who, null::uuid as room, 'Username' as what, username::text as txt from profiles
     where not banned and (has_blocked_word(username::text) or has_blocked_word(regexp_replace(username::text, '[_.-]', ' ', 'g')))
    union all select id, null, 'About line', bio from profiles where not banned and bio is not null and has_blocked_word(bio)
    union all select owner_id, id, 'Class name or description', name || ' / ' || coalesce(about, '') from rooms where has_blocked_word(name) or has_blocked_word(coalesce(about, ''))
    union all select c.created_by, c.room_id, 'Channel name, category or topic', c.name || ' / ' || c.category || ' / ' || coalesce(c.topic, '') from channels c
     where has_blocked_word(c.name) or has_blocked_word(c.category) or has_blocked_word(coalesce(c.topic, ''))
    union all select m.user_id, channel_room(m.channel_id), 'Poll choices', array_to_string(p.options, ' / ') from polls p join messages m on m.id = p.message_id
     where has_blocked_word(array_to_string(p.options, ' '))
  loop
    continue when exists (select 1 from reports r join report_bodies b on b.report_id = r.id
                           where r.kind = 'automod' and r.status = 'open' and r.reason = f.what || ' has a blocked word.' and b.body = f.txt);
    insert into reports (kind, reported_user, reason) values ('automod', f.who, f.what || ' has a blocked word.') returning id into rid;
    insert into report_bodies values (rid, f.txt);
  end loop;
end $$;

-- ================================================================ Channel order
-- The people who run a class drag channels into order (and between
-- categories); everyone in the class sees the same order.

alter table public.channels add column if not exists position int not null default 0;
-- the first time: keep today's order (oldest first)
update public.channels c set position = s.n
  from (select id, row_number() over (partition by room_id order by created_at) as n from public.channels) s
 where s.id = c.id and c.position = 0
   and not exists (select 1 from public.channels x where x.room_id = c.room_id and x.position <> 0);

-- new channels go to the end
create or replace function public.channel_position()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.position = 0 then
    new.position := coalesce((select max(position) from channels where room_id = new.room_id), 0) + 1;
  end if;
  return new;
end; $$;
drop trigger if exists channels_position on public.channels;
create trigger channels_position before insert on public.channels
  for each row execute function public.channel_position();
revoke execute on function public.channel_position() from public, anon, authenticated;

-- Save a class's whole channel order. p_ids lists every channel once, and
-- p_categories says which category each one is under. Returns null or a reason.
create or replace function public.reorder_channels(p_room uuid, p_ids uuid[], p_categories text[])
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if is_banned() then return 'Your account is banned.'; end if;
  if not can_manage_room(p_room) then return 'Only the people who run this class can move channels.'; end if;
  if coalesce(array_length(p_ids, 1), 0) <> coalesce(array_length(p_categories, 1), 0) then return 'Something went wrong. Reload and try again.'; end if;
  if (select count(distinct x) from unnest(p_ids) x) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from channels where room_id = p_room and not (id = any(p_ids)))
     or exists (select 1 from unnest(p_ids) x where not exists (select 1 from channels where id = x and room_id = p_room)) then
    return 'The channel list changed. Reload and try again.';
  end if;
  if exists (select 1 from unnest(p_categories) c where char_length(btrim(coalesce(c, ''))) not between 1 and 24) then
    return 'Categories are 1-24 characters.';
  end if;
  update channels c set position = o.n, category = btrim(o.cat)
    from unnest(p_ids, p_categories) with ordinality as o(id, cat, n)
   where c.id = o.id and (c.position is distinct from o.n or c.category is distinct from btrim(o.cat));
  return null;
exception when raise_exception then
  return sqlerrm;   -- the blocked-words check on category names
end; $$;

revoke execute on function public.reorder_channels(uuid, uuid[], text[]) from public, anon;
grant execute on function public.reorder_channels(uuid, uuid[], text[]) to authenticated;

-- ================================================================ Online stats
-- Each open Study Hall page checks in every 30 seconds with what it's doing,
-- but only if that person said yes to sharing ("Sure" on Home); otherwise it
-- only counts as online. No names: a random id per browser, and an activity's
-- path. Home shows online / playing / listening counts and the most played.

alter table public.online_now add column if not exists doing text;
alter table public.online_now add column if not exists item text;
alter table public.online_now drop constraint if exists online_now_doing_check;
alter table public.online_now add constraint online_now_doing_check check (doing is null or doing in ('play', 'listen'));
alter table public.online_now drop constraint if exists online_now_item_check;
alter table public.online_now add constraint online_now_item_check check (item is null or item ~ '^LESSONS/[A-Za-z0-9._-]+/[A-Za-z0-9._/-]{1,100}$');

-- shortcut: browser ids aren't checked, so a script could pad the counts; add a per-network cap if that happens

-- ================================================================ Global is a normal class (2026-11-20)
-- Everyone posts and reacts in Global's open channels; #announcements and #polls stay mods-only.
update public.channels c set post_role = 'mods'
  from public.rooms r where r.id = c.room_id and r.is_global and c.purpose in ('announce', 'polls');

-- ================================================================ Friends on Home
-- When you're signed in to Chalk Chat, Home's check-in also notes your account,
-- so your friends see you online. What you play or listen to is only there if
-- you pressed Sure (here_now stores nothing else). Only friends see it.

alter table public.online_now add column if not exists user_id uuid references public.profiles on delete cascade;
create index if not exists online_now_user_idx on public.online_now (user_id, seen_at desc);

-- shortcut: browser ids aren't checked, so a script could pad the counts; add a per-network cap if that happens

-- Your friends: online or not, and what they share.
create or replace function public.friends_now()
returns table (user_id uuid, username text, avatar text, online boolean, doing text, item text, status text, accent text)
language sql stable security definer set search_path = public, extensions as $$
  with mine as (
    select case when requester = auth.uid() then addressee else requester end as uid
      from friendships where status = 'accepted' and (requester = auth.uid() or addressee = auth.uid())
  ), seen as (
    select distinct on (o.user_id) o.user_id, o.doing, o.item
      from online_now o where o.user_id in (select uid from mine) and o.seen_at > now() - interval '90 seconds'
     order by o.user_id, o.seen_at desc
  )
  select p.id, p.username::text, p.avatar,
         p.share_online and (s.user_id is not null or exists (select 1 from chat_online c where c.user_id = p.id and c.seen_at > now() - interval '90 seconds')),
         case when p.share_online then s.doing end, case when p.share_online then s.item end,
         p.status, p.accent
    from profiles p join mine m on m.uid = p.id left join seen s on s.user_id = p.id
   where not p.banned
   order by 4 desc, p.username;
$$;

revoke execute on function public.friends_now() from public, anon;
grant execute on function public.friends_now() to authenticated;

-- ================================================================ More profile, and what you share
-- A favorite game (one of the site's activities), a short status line and an
-- accent colour. Three sharing switches: online status (on unless turned off),
-- what you play and what you listen to (null = not asked yet, so Home asks).

alter table public.profiles add column if not exists status text check (status is null or char_length(status) <= 60);
alter table public.profiles add column if not exists fav_game text check (fav_game is null or fav_game ~ '^LESSONS/[A-Za-z0-9._-]+/[A-Za-z0-9._/-]{1,100}$');
alter table public.profiles add column if not exists accent text check (accent is null or accent ~ '^[0-9]$');
alter table public.profiles add column if not exists share_online boolean not null default true;
alter table public.profiles add column if not exists share_play boolean;
alter table public.profiles add column if not exists share_listen boolean;

create or replace function public.save_profile_more(p_status text, p_fav_game text, p_accent text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_status text := nullif(btrim(coalesce(p_status, '')), ''); v_game text := nullif(btrim(coalesce(p_fav_game, '')), '');
        v_accent text := nullif(btrim(coalesce(p_accent, '')), '');
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if is_banned() then return 'Your account is banned.'; end if;
  if v_status is not null and char_length(v_status) > 60 then return 'Keep your status under 60 characters.'; end if;
  if v_status is not null and (has_blocked_word(v_status) or has_link(v_status)) then return 'That status isn''t allowed.'; end if;
  if v_game is not null and not is_activity_path(v_game) then return 'Pick a game from the list.'; end if;
  if v_accent is not null and v_accent !~ '^([0-9]|[1-4]\.([0-9]|[0-9a-f]{6}))$' then return 'Pick one of the rings.'; end if;
  update profiles set status = v_status, fav_game = v_game, accent = v_accent where id = auth.uid();
  return null;
end; $$;

-- null leaves a switch as it is
create or replace function public.save_sharing(p_online boolean default null, p_play boolean default null, p_listen boolean default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return; end if;
  update profiles set share_online = coalesce(p_online, share_online), share_play = coalesce(p_play, share_play),
         share_listen = coalesce(p_listen, share_listen) where id = auth.uid();
end; $$;

-- Home's check-in: signed in, your switches decide what is kept, whatever the page sent

-- Your friends: online or not, and what they share. Hidden online status shows as offline.
drop function if exists public.friends_now();

-- the chat's online lists leave out people who hide it (you always see yourself)

revoke execute on function public.save_profile_more(text, text, text) from public, anon;
grant execute on function public.save_profile_more(text, text, text) to authenticated;
revoke execute on function public.save_sharing(boolean, boolean, boolean) from public, anon;
grant execute on function public.save_sharing(boolean, boolean, boolean) to authenticated;
revoke execute on function public.friends_now() from public, anon;
grant execute on function public.friends_now() to authenticated;

-- ================================================================ Sharing is public and on by default (2026-11-22)
-- What you play and listen to shows on your profile for everyone signed in.
-- share_play / share_listen: null means never chose, which counts as on.
-- Anyone who said no (false) stays off.

-- Anyone's profile line: online or not, and what they play or listen to (if they share it)

-- ================================================================ Online counts per person, and every game path (2026-11-22)
-- Counts: a signed-in person counts once however many devices they use; signed out,
-- one per browser. A person's activity is their newest row that is doing something.
-- Closing the page calls leave_now, so you stop counting right away instead of after 90 seconds.
-- Game paths: some games sit straight in LESSONS/ or have spaces in their file names.

create or replace function public.is_activity_path(p text)
returns boolean language sql immutable set search_path = public, extensions as $$
  select p ~ '^LESSONS/[A-Za-z0-9._ /-]{1,150}$' and p !~ '\.\.';
$$;

alter table public.online_now drop constraint if exists online_now_item_check;
alter table public.online_now add constraint online_now_item_check check (item is null or public.is_activity_path(item));
alter table public.profiles drop constraint if exists profiles_fav_game_check;
alter table public.profiles add constraint profiles_fav_game_check check (fav_game is null or public.is_activity_path(fav_game));

-- the page is closing: stop counting this browser now
create or replace function public.leave_now(p_device uuid)
returns void language sql security definer set search_path = public, extensions as $$
  delete from online_now where device = p_device;
$$;

revoke execute on function public.is_activity_path(text) from public, anon;
grant execute on function public.is_activity_path(text) to authenticated;
revoke execute on function public.leave_now(uuid) from public;
grant execute on function public.leave_now(uuid) to anon, authenticated;

-- ================================================================ Voice relay logins, with a hard monthly limit (2026-11-24)
-- The chalkbored worker hands out 2-hour logins for the Cloudflare voice relay (TURN).
-- Before each one it asks here. At most 2,000 a month (worst case about 600 GB,
-- under the free 1,000 GB) and 10 per person a day; past that, calls connect
-- directly only, so the relay can never cost money.

create table if not exists public.relay_logins (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists relay_logins_at_idx on public.relay_logins (created_at);
alter table public.relay_logins enable row level security;   -- no policies: only the function below touches it

create or replace function public.take_relay_login()
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null or is_banned() then return false; end if;
  perform pg_advisory_xact_lock(hashtext('relay_logins'));   -- two at once can't both take the last one
  if (select count(*) from relay_logins where created_at >= date_trunc('month', now())) >= 2000 then return false; end if;
  if (select count(*) from relay_logins where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then return false; end if;
  delete from relay_logins where created_at < now() - interval '40 days';
  insert into relay_logins (user_id) values (auth.uid());
  return true;
end; $$;

revoke all on public.relay_logins from anon, authenticated;
revoke execute on function public.take_relay_login() from public, anon;
grant execute on function public.take_relay_login() to authenticated;

-- ================================================================ Last active, and watching and listening on Home (2026-12-01)
-- Profiles keep when their owner was last around (updated at most every 5 minutes
-- by the check-ins), shown as "Last active 3 days ago" unless they hide when they're online.
-- Home's check-in can also say what's on in Chalk TV (watch, 'tv:'/'movie:' keys) or
-- Chalk Music (listen, 'song:' keys) with its title, for "Most watched" and "Most listened to".
-- Watching follows the "What I'm playing" switch; songs follow "What I'm listening to".

alter table public.profiles add column if not exists last_active timestamptz;
alter table public.online_now add column if not exists title text check (title is null or char_length(title) <= 80);
alter table public.online_now drop constraint if exists online_now_item_check;
alter table public.online_now add constraint online_now_item_check
  check (item is null or public.is_activity_path(item) or item ~ '^(tv|movie|song):[A-Za-z0-9._:-]{1,80}$');
alter table public.online_now drop constraint if exists online_now_doing_check;
alter table public.online_now add constraint online_now_doing_check check (doing is null or doing in ('play', 'listen', 'watch'));


drop function if exists public.here_now(uuid, text, text);
create or replace function public.here_now(p_device uuid, p_doing text default null, p_item text default null, p_title text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_doing text := case when p_doing in ('play', 'listen', 'watch') then p_doing end;
        v_item text;
        v_title text := nullif(left(btrim(coalesce(p_title, '')), 80), '');
        me profiles;
begin
  if p_device is null then return; end if;
  if auth.uid() is not null then
    select * into me from profiles where id = auth.uid();
    if (v_doing in ('play', 'watch') and me.share_play is false) or (v_doing = 'listen' and me.share_listen is false) then v_doing := null; end if;   -- never chose (null) counts as on
    if me.id is not null and (me.last_active is null or me.last_active < now() - interval '5 minutes') then
      update profiles set last_active = now() where id = me.id;
    end if;
  end if;
  v_item := case
    when v_doing = 'play' and is_activity_path(p_item) then p_item
    when v_doing = 'watch' and p_item ~ '^(tv|movie):[A-Za-z0-9._:-]{1,80}$' then p_item
    when v_doing = 'listen' and p_item ~ '^song:[A-Za-z0-9._:-]{1,80}$' then p_item end;
  -- titles show to everyone on Home: only with a matching item, and never with a blocked word or link
  if v_item is null or v_doing = 'play' or v_title is null or has_blocked_word(v_title) or has_link(v_title) then v_title := null; end if;
  insert into online_now (device, seen_at, doing, item, user_id, title) values (p_device, now(), v_doing, v_item, auth.uid(), v_title)
  on conflict (device) do update set seen_at = now(), doing = excluded.doing, item = excluded.item, user_id = excluded.user_id, title = excluded.title;
  delete from online_now where seen_at < now() - interval '1 hour';
end; $$;

drop function if exists public.online_stats();
create or replace function public.online_stats()
returns table (online int, playing int, listening int, top jsonb, watching int, top_watch jsonb, top_listen jsonb)
language sql stable security definer set search_path = public, extensions as $$
  with people as (
    select distinct on (coalesce(user_id::text, device::text)) doing, item, title
      from online_now where seen_at > now() - interval '90 seconds'
     order by coalesce(user_id::text, device::text), (doing is not null) desc, seen_at desc
  ), tops as (
    select doing, item, max(title) as title, count(*)::int as n
      from people where doing is not null and item is not null and (doing = 'play' or title is not null)
     group by doing, item
  )
  select (select count(*)::int from people),
         (select count(*)::int from people where doing = 'play'),
         (select count(*)::int from people where doing = 'listen'),
         coalesce((select jsonb_agg(jsonb_build_object('item', item, 'n', n) order by n desc, item)
                     from (select * from tops where doing = 'play' order by n desc, item limit 5) t), '[]'::jsonb),
         (select count(*)::int from people where doing = 'watch'),
         coalesce((select jsonb_agg(jsonb_build_object('item', item, 'title', title, 'n', n) order by n desc, item)
                     from (select * from tops where doing = 'watch' order by n desc, item limit 5) t), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('item', item, 'title', title, 'n', n) order by n desc, item)
                     from (select * from tops where doing = 'listen' order by n desc, item limit 5) t), '[]'::jsonb);
$$;

-- anyone's profile line, now with when they were last around (hidden with their online status)
drop function if exists public.person_now(uuid);
create or replace function public.person_now(p_user uuid)
returns table (online boolean, doing text, item text, last_active timestamptz)
language sql stable security definer set search_path = public, extensions as $$
  select p.share_online and (coalesce(s.seen, false) or exists (select 1 from chat_online c where c.user_id = p.id and c.seen_at > now() - interval '90 seconds')),
         case when p.share_online then s.doing end, case when p.share_online then s.item end,
         case when p.share_online then p.last_active end
    from profiles p
    left join lateral (select o.doing, o.item, true as seen from online_now o
                        where o.user_id = p.id and o.seen_at > now() - interval '90 seconds'
                        order by o.seen_at desc limit 1) s on true
   where auth.uid() is not null and p.id = p_user and (not p.banned or is_site_mod());
$$;

revoke execute on function public.person_now(uuid) from public, anon;
grant execute on function public.person_now(uuid) to authenticated;
revoke execute on function public.here_now(uuid, text, text, text), public.online_stats() from public;
grant execute on function public.here_now(uuid, text, text, text), public.online_stats() to anon, authenticated;

-- ================================================================ Commands, and messages deleted for yourself (2026-12-11)
-- Typing / in Chalk Chat runs a command, for site mods only. The role is checked
-- here, so editing the page gets nobody anywhere. To add one: a branch in
-- run_command, and a line in COMMANDS in class-chat.html.
-- An important announcement shows in the center of Study Hall (important.js);
-- a normal one pops up at the top (notify.js).

-- Returns null when it worked, or a short reason. p_reply_to is the message the mod was replying to.
drop function if exists public.run_command(text);
-- /announcement: a pop-up for everyone. /important: the one announcement everyone sees (centre of the screen,
-- and on Home). Only one /important is live at a time: posting a new one removes the old one from `announcements`
-- (the old message stays in the channel). Returns null when it worked, or a short reason.
create or replace function public.run_command(p_text text, p_reply_to bigint default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; parts text[]; v_name text; v_rest text; v_channel uuid; why text; v_id bigint;
begin
  select * into me from profiles where id = auth.uid();
  if me.id is null or me.banned or not me.is_mod then return 'Only site mods can use commands.'; end if;
  parts := regexp_match(btrim(coalesce(p_text, '')), '^/([A-Za-z-]+)(?:\s+(.*))?$');
  v_name := lower(parts[1]);
  v_rest := btrim(coalesce(parts[2], ''));

  if v_name = 'important-announcement' then return 'That command is now just /important.'; end if;

  if v_name in ('announcement', 'important') then
    if v_rest = '' then return 'Write the announcement after /' || v_name || '.'; end if;
    if char_length(v_rest) > 500 then return 'Messages max out at 500 characters.'; end if;
    select c.id into v_channel from channels c join rooms r on r.id = c.room_id
     where r.is_global and c.purpose = 'announce' order by c.created_at limit 1;
    if v_channel is null then return 'Global has no announcements channel.'; end if;
    why := check_post(me, v_rest, channel_room(v_channel), true, 'room');
    if why is not null then return why; end if;
    perform set_config('chalk.important', case when v_name = 'important' then '1' else '' end, true);
    insert into messages (channel_id, user_id, body) values (v_channel, me.id, v_rest) returning id into v_id;
    perform set_config('chalk.important', '', true);
    if v_name = 'important' then
      -- one at a time: the earlier one (and its bell entries) goes
      delete from notifications where kind = 'announce'
        and message_id in (select message_id from announcements where (important or home) and message_id <> v_id);
      delete from announcements where (important or home) and message_id <> v_id;
    end if;
    return null;
  end if;

  return 'There is no command called that. Type / to see them.';
end; $$;

-- Other people's messages (in a class or a direct message) that you deleted for yourself.
create table if not exists public.hidden_messages (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles on delete cascade,
  message_id bigint references public.messages on delete cascade,
  dm_id      bigint references public.dm_messages on delete cascade,
  check (num_nonnulls(message_id, dm_id) = 1),
  unique (user_id, message_id),
  unique (user_id, dm_id)
);
create index if not exists hidden_messages_message_idx on public.hidden_messages (message_id);
create index if not exists hidden_messages_dm_idx on public.hidden_messages (dm_id);
alter table public.hidden_messages enable row level security;
drop policy if exists hidden_messages_mine on public.hidden_messages;
create policy hidden_messages_mine on public.hidden_messages for select to authenticated using (user_id = auth.uid());
revoke all on public.hidden_messages from anon, authenticated;
grant select on public.hidden_messages to authenticated;

-- Hide one for yourself, or bring it back (p_hide false). Returns null or a reason.
create or replace function public.hide_message(p_message bigint default null, p_dm bigint default null, p_hide boolean default true)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if num_nonnulls(p_message, p_dm) <> 1 then return 'Pick a message.'; end if;
  if not p_hide then
    delete from hidden_messages where user_id = auth.uid() and (message_id = p_message or dm_id = p_dm);
    return null;
  end if;
  if not exists (select 1 from messages where id = p_message and user_id <> auth.uid() and can_read_room(channel_room(channel_id)))
     and not exists (select 1 from dm_messages where id = p_dm and recipient_id = auth.uid()) then
    return 'That message is gone.';
  end if;
  insert into hidden_messages (user_id, message_id, dm_id) values (auth.uid(), p_message, p_dm) on conflict do nothing;
  return null;
end; $$;

revoke execute on function public.run_command(text, bigint), public.hide_message(bigint, bigint, boolean) from public, anon;
grant execute on function public.run_command(text, bigint), public.hide_message(bigint, bigint, boolean) to authenticated;

-- ================================================================ Roles, setup, name and account (2026-12-18)

-- ---- Setup for new people: a picture (save_profile), then which school filter app they have,
-- then whether to suggest something or report something. Seen once: a row here means "done".
-- Only the person and site mods can read it (the filter app is not shown to other students).
do $$
begin
  if to_regclass('public.chat_setup') is null then
    create table public.chat_setup (
      user_id    uuid primary key references public.profiles on delete cascade,
      filter_app text check (filter_app is null or filter_app in ('lightspeed', 'linewize', 'goguardian', 'securly', 'other')),
      done_at    timestamptz not null default now()
    );
    insert into public.chat_setup (user_id) select id from public.profiles;   -- everyone already here skips the setup
  end if;
end $$;
alter table public.chat_setup enable row level security;
drop policy if exists chat_setup_read on public.chat_setup;
create policy chat_setup_read on public.chat_setup for select to authenticated using (user_id = auth.uid() or is_site_mod());
revoke all on public.chat_setup from anon, authenticated;
grant select on public.chat_setup to authenticated;

-- `round` is which run of the setup they have finished: the page shows it again to anyone below its own
-- number (class-chat.html SETUP_ROUND), so asking everyone once more is a page change, not a database one.
alter table public.chat_setup add column if not exists round int not null default 1;

drop function if exists public.save_setup(text);
create or replace function public.save_setup(p_filter text default null, p_round int default 1)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if p_filter is not null and p_filter not in ('lightspeed', 'linewize', 'goguardian', 'securly', 'other') then return 'Pick one from the list.'; end if;
  if p_round is null or p_round not between 1 and 100 then return 'Not a setup round.'; end if;
  insert into chat_setup (user_id, filter_app, round) values (auth.uid(), p_filter, p_round)
  on conflict (user_id) do update set filter_app = coalesce(excluded.filter_app, chat_setup.filter_app),
                                      round = greatest(chat_setup.round, excluded.round), done_at = now();
  return null;
end; $$;

-- Global's suggestions and reports channels are marked, so the setup can link to them
alter table public.channels drop constraint if exists channels_purpose_check;
alter table public.channels add constraint channels_purpose_check check (purpose is null or purpose in ('polls', 'announce', 'suggest', 'reports'));
update public.channels c set purpose = case when c.name = 'suggestions' then 'suggest' else 'reports' end
  from public.rooms r where r.id = c.room_id and r.is_global and c.purpose is null and (c.name = 'suggestions' or c.name like 'bl%-reports');

-- ---- Roles: every class has its own named, coloured roles. A class's owner and mods (and site mods) make
-- them and give them to that class's members; people in the class see them. Global's roles belong to Global.
create table if not exists public.chat_roles (
  id         uuid primary key default gen_random_uuid(),
  name       extensions.citext not null check (char_length(name) between 1 and 20),
  color      smallint not null default 0 check (color between 0 and 9),
  position   int not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.user_chat_roles (
  user_id uuid not null references public.profiles on delete cascade,
  role_id uuid not null references public.chat_roles on delete cascade,
  primary key (user_id, role_id)
);
create index if not exists user_chat_roles_role_idx on public.user_chat_roles (role_id);

-- upgrade from the one-list version: the roles that exist now become Global's
alter table public.chat_roles add column if not exists room_id uuid references public.rooms on delete cascade;
update public.chat_roles set room_id = (select id from public.rooms where is_global limit 1) where room_id is null;
alter table public.chat_roles alter column room_id set not null;
alter table public.chat_roles drop constraint if exists chat_roles_name_key;
create unique index if not exists chat_roles_room_name on public.chat_roles (room_id, name);

alter table public.chat_roles enable row level security;
alter table public.user_chat_roles enable row level security;
drop policy if exists chat_roles_read on public.chat_roles;
create policy chat_roles_read on public.chat_roles for select to authenticated using (public.can_read_room(room_id));
drop policy if exists user_chat_roles_read on public.user_chat_roles;
create policy user_chat_roles_read on public.user_chat_roles for select to authenticated
  using (exists (select 1 from public.chat_roles r where r.id = role_id and public.can_read_room(r.room_id)));
revoke all on public.chat_roles, public.user_chat_roles from anon, authenticated;
grant select on public.chat_roles, public.user_chat_roles to authenticated;

-- Make a role in a class (p_role null) or change one. 20 roles per class at most. Returns null or a reason.
drop function if exists public.save_chat_role(uuid, text, int);
create or replace function public.save_chat_role(p_room uuid, p_role uuid, p_name text, p_color int)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_name text := btrim(coalesce(p_name, '')); v_room uuid := p_room;
begin
  if p_role is not null then
    select room_id into v_room from chat_roles where id = p_role;
    if v_room is null then return 'That role is gone.'; end if;
  end if;
  if v_room is null or not can_manage_room(v_room) then return 'Only this class''s mods can do that.'; end if;
  if v_name !~ '^[A-Za-z0-9 _.-]{1,20}$' then return 'Role names: 1–20 characters, letters, numbers, spaces, _ . - only.'; end if;
  if has_blocked_word(v_name) or has_blocked_word(regexp_replace(v_name, '[_.-]', ' ', 'g')) or has_link(v_name) then return 'That name isn''t allowed.'; end if;
  if p_color is null or p_color not between 0 and 9 then return 'Pick one of the colours.'; end if;
  if exists (select 1 from chat_roles where room_id = v_room and name = v_name::extensions.citext and id is distinct from p_role) then return 'There is already a role with that name here.'; end if;
  if p_role is null then
    if (select count(*) from chat_roles where room_id = v_room) >= 20 then return 'That''s the most roles a class can have (20).'; end if;
    insert into chat_roles (room_id, name, color, position) values (v_room, v_name, p_color, coalesce((select max(position) + 1 from chat_roles where room_id = v_room), 0));
  else
    update chat_roles set name = v_name, color = p_color where id = p_role;
  end if;
  return null;
end; $$;

create or replace function public.delete_chat_role(p_role uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_room uuid;
begin
  select room_id into v_room from chat_roles where id = p_role;
  if v_room is null then return null; end if;
  if not can_manage_room(v_room) then return 'Only this class''s mods can do that.'; end if;
  delete from chat_roles where id = p_role;
  return null;
end; $$;

-- Give someone in the class a role, or take it back (p_give false). Five roles each per class at most.
drop function if exists public.give_chat_role(uuid, uuid, boolean);
create or replace function public.give_chat_role(p_user uuid, p_role uuid, p_give boolean default true)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_room uuid;
begin
  select room_id into v_room from chat_roles where id = p_role;
  if v_room is null then return 'That role is gone.'; end if;
  if not can_manage_room(v_room) then return 'Only this class''s mods can do that.'; end if;
  if not p_give then
    delete from user_chat_roles where user_id = p_user and role_id = p_role;
    return null;
  end if;
  if not exists (select 1 from room_members m join profiles p on p.id = m.user_id where m.room_id = v_room and m.user_id = p_user and not p.banned) then
    return 'That person isn''t in this class.';
  end if;
  if (select count(*) from user_chat_roles u join chat_roles r on r.id = u.role_id where u.user_id = p_user and r.room_id = v_room) >= 5
     and not exists (select 1 from user_chat_roles where user_id = p_user and role_id = p_role) then
    return 'Five roles at most for one person in a class.';
  end if;
  insert into user_chat_roles (user_id, role_id) values (p_user, p_role) on conflict do nothing;
  return null;
end; $$;

-- ---- Change your name (once a week) and delete your own account.
-- Chat sign-in is the name plus @users.chalkbored.win, so the sign-in address changes with it.
alter table public.profiles add column if not exists renamed_at timestamptz;

create or replace function public.rename_me(p_name text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; v_name text := btrim(coalesce(p_name, '')); v_email text;
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  select * into me from profiles where id = auth.uid();
  if me.id is null or me.banned then return 'Your account is banned.'; end if;
  if me.muted_until is not null and me.muted_until > now() then return 'You can''t change your name while you''re timed out.'; end if;
  if v_name !~ '^[A-Za-z0-9_.-]{2,20}$' then return 'Usernames: 2–20 characters, letters, numbers, _ . - only.'; end if;
  if v_name = me.username::text then return 'That is already your name.'; end if;
  if me.renamed_at is not null and me.renamed_at > now() - interval '7 days' then return 'You can change your name once a week.'; end if;
  if has_blocked_word(v_name) or has_blocked_word(regexp_replace(v_name, '[_.-]', ' ', 'g'))
     or translate(lower(v_name), '01345', 'oieas') ~ '(admin|moderator|chalk.?bored|staff|official|support)' then
    return 'That username isn''t allowed.';
  end if;
  v_email := lower(v_name) || '@users.chalkbored.win';
  if exists (select 1 from profiles where username = v_name and id <> me.id)
     or exists (select 1 from auth.users where lower(email) = v_email and id <> me.id) then
    return 'That name is taken.';
  end if;
  update profiles set username = v_name, renamed_at = now() where id = me.id;
  update auth.users set email = v_email, updated_at = now(),
         raw_user_meta_data = jsonb_set(coalesce(raw_user_meta_data, '{}'::jsonb), '{username}', to_jsonb(v_name))
   where id = me.id;
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', v_email), updated_at = now()
   where user_id = me.id and provider = 'email';
  return null;
end; $$;

-- The page asks for the password first. Their messages go with the account. Classes they own
-- have to be deleted first, and site mod accounts are the owner's to remove.
create or replace function public.delete_me()
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then return 'Sign in first.'; end if;
  if is_site_mod() then return 'A site mod account can''t be deleted here.'; end if;
  if exists (select 1 from rooms where owner_id = auth.uid() and not is_global) then
    return 'You own a class. Delete it in its settings first, then delete your account.';
  end if;
  delete from auth.users where id = auth.uid();
  return null;
end; $$;

revoke execute on function public.save_setup(text, int), public.save_chat_role(uuid, uuid, text, int), public.delete_chat_role(uuid),
  public.give_chat_role(uuid, uuid, boolean), public.rename_me(text), public.delete_me() from public, anon;
grant execute on function public.save_setup(text, int), public.save_chat_role(uuid, uuid, text, int), public.delete_chat_role(uuid),
  public.give_chat_role(uuid, uuid, boolean), public.rename_me(text), public.delete_me() to authenticated;

-- ---- Profile colours: a picture colour, a banner and a ring (kept in `accent`) may be a plain 6-digit hex
-- colour (lower case, no #) as well as the old numbers. Banners may also be a1-a4 (animated). Rings are
-- style 1-4 plus a colour ("2.ff8800"); a bare digit is the old accent, drawn as a style-1 ring.
alter table public.profiles drop constraint if exists profiles_avatar_check;
alter table public.profiles add constraint profiles_avatar_check check (avatar is null or avatar ~ '^([0-9]|1[0-9])\.([0-9]|[0-9a-f]{6})$');
alter table public.profiles drop constraint if exists profiles_banner_check;
alter table public.profiles add constraint profiles_banner_check check (banner is null or banner ~ '^([0-7]|[0-9a-f]{6}|a[1-4])$');
alter table public.profiles drop constraint if exists profiles_accent_check;
alter table public.profiles add constraint profiles_accent_check check (accent is null or accent ~ '^([0-9]|[1-4]\.([0-9]|[0-9a-f]{6}))$');

-- ================================================================ Last step
-- Keep this at the very end. Signed-out visitors can only reach the vote on
-- Home (latest_poll), the old Requests poll, the online count and Home's
-- check-in and online numbers (here_now, online_stats).
revoke execute on all functions in schema public from public, anon;
grant execute on function public.my_votes(uuid), public.vote_for(bigint, uuid),
  public.i_am_here(uuid), public.online_count(), public.latest_poll(),
  public.here_now(uuid, text, text, text), public.online_stats(), public.leave_now(uuid) to anon, authenticated;
