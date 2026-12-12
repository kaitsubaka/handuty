# ARCHITECTURE — Handuty

How the code is built. It reflects the implemented code; the what and why are in `SPECS.md`,
pending work in `TODO.md`, implemented changes in `CHANGELOG.md`.

## 1. Runtime

```
 Browser (React SPA, Vite build)                    AWS
 ┌─────────────────────────────────┐  /auth/*   ┌──────────────────────────────────┐
 │ lib/auth.js ────────────────────┼───────────►│ Amplify Gen 3 backend            │
 │   (session → 15 min JWT)        │            │  managed Better Auth             │
 │                                 │  /rest/*   │  PostgREST-compatible data API   │
 │ lib/data.js                     ├───────────►│   role anon | authenticated      │
 │  reads: from(table).select()    │ (JWT +     │  PostgreSQL 17                   │
 │  writes: rpc(function, args)    │ publ. key) │   tables under RLS (select only) │
 │                                 │            │   security definer functions:    │
 │                                 │            │   rules + writes, one transaction│
 │                                 │            └───────────────▲──────────────────┘
 │                                 │                            │ OIDC issuer (JWKS)
 │ lib/realtime.js                 │   wss      ┌───────────────┴──────────────────┐
 │  listen: /inbox/<my id>   ◄─────┼────────────┤ AppSync Events (stack outside    │
 │  notify: /inbox/<other id> ─────┼───────────►│  Amplify); `inbox` handlers      │
 └─────────────────────────────────┘ https, JWT └──────────────────────────────────┘
```

- **Reads** go to the data API with the user's JWT; row-level security policies decide which
  rows come back (SPECS §5). Visitors send only the publishable key (`anon`) and can read
  `services` alone.
- **Writes** are Postgres functions called with `rpc()`. Each is `security definer` with an
  empty `search_path`: it reads the caller from `auth.uid()`, checks the business rules and
  writes in one transaction. Users have no `insert`, `update` or `delete` grant on any table.
- **Concurrency** is handled by the database: an exclusion constraint (`btree_gist`) refuses
  overlapping bookings of a service, a unique constraint refuses a second service in a
  category, `book_service` locks the client's profile row so the booking quota cannot be
  passed twice at once, and ratings and chat activity are single `update` statements.
- **Chat** is realtime through AppSync Events (SPECS D16, D17). `Messenger` opens one WebSocket
  (`listenToInbox`) on `/inbox/<user id>`, authorised with the Gen 3 session JWT; on every
  (re)subscription it re-reads the chat list, and on each signal it re-reads the chat list and,
  if that chat is open, its new messages. After `send_message` it posts `{ chatId }` to the
  other participant's inbox over HTTPS (`notifyInbox`, best effort). The `inbox` handlers
  (`infra/inbox-handlers.js`, APPSYNC_JS) allow a subscription only to the caller's own inbox
  and forward only the chat id, with `from` taken from the token. Messages are always read from
  the database, from 30 s before the newest one held (a message's `sent_at` is its
  transaction's start, so it can commit after a newer one was read) and deduplicated by id.
  While the socket is down, or without realtime hosts (local backend, tests), the open chat
  polls every 4 s and the list every 15 s, only while the tab is visible.

## 2. Repository layout

```
amplify.jsonc               Gen 3 app: build command, SPA fallback, sign-in settings per environment
infra/realtime-stack.mjs    CloudFormation template of the realtime stack (AppSync Events API + `inbox`)
infra/inbox-handlers.js     `inbox` namespace handlers (APPSYNC_JS): own-inbox subscribe, chat-id-only publish
migrations/                 SQL migrations, applied in name order by every deploy (no down migrations)
  20261212000000_handuty_schema.sql   enums, 6 tables, RLS, private helpers, 10 functions, grants
scripts/create-demo-users.sh          demo accounts (create, or put the published password back)
scripts/usage.mjs                     usage report from the access log and metrics (npm run usage)
scripts/deploy-realtime.mjs           deploys the realtime stack of an environment, sets its build variables
src/                        React app (JSX)
  main.jsx                  IntlProvider, Router, SessionProvider
  App.jsx                   routes, lazy pages, RequireSession guards
  context/                  session state (auth user + profile)
  lib/backend.js            the Gen 3 client, created on first use
  lib/auth.js               sign-in, sign-up, sign-out, current user id
  lib/data.js               every read and write the pages use; returns camelCase objects
  lib/realtime.js           AppSync Events client: inbox WebSocket with reconnect, HTTPS notify
  lib/api.js                `{ data, error }` → value or `ApiError`; error → message id
  lib/                      dates, validation, locale, pending sign-up profile
  components/ pages/ constants/ locales/ assets/   UI as in v2
tests/                      vitest
  db/platform.sql           stand-in for the Gen 3 platform (auth schema, roles, auth.uid())
  db/database.ts            PGlite database with every migration, helpers to call as a user
  stubs/appsync-utils.js    stand-in for the APPSYNC_JS `util`, so the handlers run under vitest
vite.config.js              inlines the backend URL and key and the realtime hosts, CSP meta tag, :3000
```

## 3. Database (`migrations/`)

| Table              | Primary key | Other keys and indexes                                                      | RLS read policy                    |
| ------------------ | ----------- | --------------------------------------------------------------------------- | ---------------------------------- |
| `profiles`         | `user_id`   | FK to `auth."user"`                                                         | signed in                          |
| `private_profiles` | `user_id`   | FK to `profiles`                                                            | `auth.uid() = user_id`             |
| `services`         | `id`        | unique (`worker_id`, `category`); index on `category`                       | everyone (`anon`, `authenticated`) |
| `bookings`         | `id`        | exclusion (`service_id`, time range); (`client_id`/`worker_id`, `start_at`) | `auth.uid()` is client or worker   |
| `chats`            | `id`        | unique (`client_id`, `worker_id`); by participant + activity                | `auth.uid()` is client or worker   |
| `messages`         | `id`        | (`chat_id`, `sent_at`)                                                      | the caller can read the chat       |

- Functions in `private` (`fail`, `caller`, `caller_profile`, `assert_contact`) are not served
  by the data API.
- `HANDUTY:<CODE>` is raised by `private.fail`; the data API answers HTTP 400 with code `P0001`
  and the text as `message` (checked on the deployed preview).
- Postgres grants `execute` on new functions to `PUBLIC`; the migration revokes it and grants
  the 10 API functions to `authenticated` only.

## 4. Front end

- **Session** (`context/SessionProvider.jsx`): `loading → signedOut | needsProfile | ready |
error`. It reads the user from `auth.getSession()` and reloads after sign-in, sign-out and
  profile changes (`refresh`).
- **Guards** (`RequireSession`): signed-out users go to `/login`, users without a profile to
  `/complete-profile`, a page for the other role redirects to `/home`.
- **Closed sign-up** (`lib/config.js`, D12): unless the build sets `VITE_SIGN_UP_OPEN=true`,
  `/register` redirects to `/login`; the backend refuses sign-ups too (`disableSignUp`).
- **Data access**: pages call `lib/data.js` only. Lists page through `range()` (1000 rows per
  read, the data API maximum). `errorMessageId` maps rule codes and Better Auth error codes to
  message ids.
- **Config**: a Gen 3 build has `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` in
  its environment; `vite.config.js` inlines them (or the local endpoint from
  `amplify.local.json` and the key `hpk_v1.local`). The publishable key is public by design.
- **i18n**, booking calendar, lazy pages: as in v2.

## 5. Tests

| File                          | Env   | Covers                                                                                              |
| ----------------------------- | ----- | --------------------------------------------------------------------------------------------------- |
| `tests/database.test.ts`      | node  | every rule, RLS and grant, on the real migrations in PGlite (no Docker)                             |
| `tests/api.test.js`           | node  | error mapping, `unwrap`, `camelize`, locale parity, every SQL code translated                       |
| `tests/register.test.jsx`     | jsdom | step validation, underage refusal, sign-up → profile, auth error                                    |
| `tests/login.test.jsx`        | jsdom | sign-in and its errors                                                                              |
| `tests/book.test.jsx`         | jsdom | total price, booking call, busy slot refused locally, rule message                                  |
| `tests/appointments.test.jsx` | jsdom | the upcoming / past words switch the list                                                           |
| `tests/realtime.test.js`      | jsdom | inbox handlers, the stack's OIDC trust, the WebSocket client (subscribe, events, reconnect), notify |

UI tests mock `lib/data` and `lib/auth` at the module boundary; no test needs AWS.

## 6. Deploy

- Realtime, once per environment and again if its backend URL changes:
  `node scripts/deploy-realtime.mjs <preview|production>` deploys the stack
  `handuty-realtime-<env>` and sets `HANDUTY_REALTIME_HTTP_HOST` / `HANDUTY_REALTIME_HOST` with
  `aws amplifygen3 var set`; the next Amplify deploy inlines them and adds them to the CSP.
- `aws amplifygen3 deploy` (preview) or `--env production`: applies pending migrations, then
  runs `npm run ci` (lint, format check, tests, build) and publishes `dist`.
- Local: `aws amplifygen3 local run` needs Docker or Finch; `npm run dev` then talks to it.
- Usage: `npm run usage [-- <env> <days>]` (production, 7 days by default) runs four CloudWatch
  Logs Insights queries on `/aws/amplifygen3/handuty/<env>/access-logs` and reads the daily
  `WebRequests` and `BackendRequests` metrics, through the AWS CLI with the caller's
  credentials. The production access log is set to 100% (`aws amplifygen3 logs-config edit
--access-log-cwl-sampling-rate 100 -e production`) so the counts are exact.

## 7. Code standards

`CODESTYLE.md`. Logs use a `[tag]` prefix (`[session]`, `[messages]`…), `error` for what
failed and must be looked at, `warn` for what the app works around, `info` for events.
