-- Stand-in for what the Amplify Gen 3 backend provides before the app's migrations run:
-- the `extensions` and `auth` schemas, the `anon` and `authenticated` roles, the Better Auth
-- user table and `auth.uid()`. Only what the migrations use; tests set the caller with
-- `request.jwt.claim.sub`, the way PostgREST does.

create schema extensions;
create schema auth;

create role anon nologin;
create role authenticated nologin;

create table auth."user" (
  id text primary key,
  name text not null,
  email text not null unique
);

create function auth.uid() returns text
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '') $$;

grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
