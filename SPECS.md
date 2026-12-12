# SPECS — Handuty

Status: **v3.0 experiment: Amplify Gen 3 (Postgres) on `feature/amplify-gen3`**; v2 (Gen 2)
runs on `develop` · Last revision: 2026-12-12

What Handuty does and why. How the code is built is in `ARCHITECTURE.md`, the task history in
`TASKS.md`, pending work in `TODO.md` and implemented changes in `CHANGELOG.md`.

## 1. Goal

Handuty connects people who need a general service (carpentry, painting, cleaning…) with
workers who offer it, quickly, easily and safely. Workers publish the services they offer with
an hourly price; clients find them, book a time slot, chat with the worker and rate the
service once it is done.

v1 (2021) was a React (CRA) front end plus an Express + MongoDB + socket.io API. It no longer
runs: CRA 4 does not start on current Node, the API stored plain-text passwords, several
controllers queried by the wrong filter, half the pages were not routed and the client and
worker views called endpoints that did not exist. v2 keeps the product and its look and moves
the back end to **AWS Amplify Gen 2**, inside the AWS Free Tier. v3 is an experiment that moves
it to **AWS Amplify Gen 3** (managed PostgreSQL, PostgREST data API, Better Auth; D14). The
app is only used by test accounts, and v2 stays on `develop` to go back to.

## 2. Decisions

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Why                                                                                                                                                                                                                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Back end is Amplify Gen 3: managed PostgreSQL 17, its PostgREST-compatible data API and managed Better Auth; schema and rules are SQL migrations in `migrations/`                                                                                                                                                                                                                                                                                                                                                                             | Managed, scales to zero (the backend sleeps after 5 idle minutes), one `amplify.jsonc`, $0 Basic plan                                                                                                                                                                                                                                                                            |
| D2  | AppSync GraphQL, DynamoDB, Cognito and the `api` Lambda of v2 are removed; chat updates arrive through AppSync Events (D16)                                                                                                                                                                                                                                                                                                                                                                                                                   | Gen 3 offers none of them; the one thing it lacks that the product needs, realtime, is added beside it rather than replaced by polling                                                                                                                                                                                                                                           |
| D3  | **Users only read tables (row-level security); every write is a `security definer` Postgres function** called through `rpc()`                                                                                                                                                                                                                                                                                                                                                                                                                 | RLS alone cannot enforce the business rules; one function per operation checks them and writes in one transaction                                                                                                                                                                                                                                                                |
| D4  | Records reference users by the Better Auth user id (`auth.uid()`, text)                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | One stable id, readable by RLS policies                                                                                                                                                                                                                                                                                                                                          |
| D5  | Data is denormalised (names, category, address copied into the records that show them) and each screen reads one table, without joins                                                                                                                                                                                                                                                                                                                                                                                                         | One indexed read per screen. Copies cannot go stale: names and categories never change after creation (`edit_profile` changes only city, phone and address). Not a security measure: PostgREST embedding would apply each table's RLS too                                                                                                                                        |
| D6  | Personal data lives in `private_profiles`, readable only by its owner                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Phone, ID number, birth date and address are never readable by other users                                                                                                                                                                                                                                                                                                       |
| D7  | The booking keeps a copy of the client's address                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The worker needs it for the visit without being able to read the client's private profile                                                                                                                                                                                                                                                                                        |
| D8  | Front end moves from CRA to Vite + React 19, React Router 7, Bootstrap 5                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | CRA is unmaintained and does not run on Node 24                                                                                                                                                                                                                                                                                                                                  |
| D9  | The look (CSS, illustrations, icons) and the Spanish/English texts are kept                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | The product design was finished; only the plumbing was broken                                                                                                                                                                                                                                                                                                                    |
| D10 | Sign-up uses Better Auth email and password and signs the user in at once; the profile is created right after                                                                                                                                                                                                                                                                                                                                                                                                                                 | No email code step; a user without a profile is sent to "complete profile"                                                                                                                                                                                                                                                                                                       |
| D11 | The landing chart is public: `anon` (the publishable key alone) may read `services`                                                                                                                                                                                                                                                                                                                                                                                                                                                           | v1 showed it to anonymous visitors                                                                                                                                                                                                                                                                                                                                               |
| D12 | The deployed demo has no public sign-up (`emailAndPassword.disableSignUp`): the owner creates the test accounts with `aws amplifygen3 backend user create` and each one completes its profile on the first sign-in                                                                                                                                                                                                                                                                                                                            | Keeps strangers and spam out of a free demo; `VITE_SIGN_UP_OPEN=true` plus `disableSignUp: false` reopen the sign-up flow                                                                                                                                                                                                                                                        |
| D13 | Demo accounts cannot change their email or delete themselves (Better Auth defaults). **Gen 3 cannot turn off password change or reset**: if someone changes a demo password, the owner puts it back with `scripts/create-demo-users.sh`                                                                                                                                                                                                                                                                                                       | The demo passwords are public; v2 locked them with a Cognito trigger that Gen 3 has no equivalent for                                                                                                                                                                                                                                                                            |
| D14 | v3 runs on Amplify Gen 3 from `master` (merged 2026-12-12); v2 (Gen 2) stays on `develop`, still deployed, as the way back                                                                                                                                                                                                                                                                                                                                                                                                                    | Gen 3 is a different service with no migration path; data are test data, so nothing is migrated                                                                                                                                                                                                                                                                                  |
| D15 | Usage analytics come from the platform's own records: `npm run usage` reads the production access log (visitors by distinct IP, countries, sign-ins, actions; bots left out) and 30 days of request metrics                                                                                                                                                                                                                                                                                                                                   | No tracker in the page: no third party sees visitors, no cookie banner, no CSP change. Limits: the log is kept 7 days, in-app SPA navigation is not a page load, a visitor is an IP address                                                                                                                                                                                      |
| D16 | Realtime chat through **AppSync Events**: each user subscribes to `/inbox/<user id>`; after `send_message` succeeds the sender posts `{ chatId }` to the other participant's inbox and the receiver re-reads the messages from the database. AppSync trusts the Gen 3 backend as an OpenID Connect issuer (its JWT, no second sign-in); the namespace handler lets a user subscribe only to their own inbox and stamps `from` from the token. Polling (4 s / 15 s) is the fallback while the connection is down or realtime is not configured | Gen 3 has no realtime and the backend refuses WebSockets. A signal carries no message text, so nothing private passes through AppSync and a forged signal only causes a re-read under RLS. Publishing from the browser is safe for the same reason and needs no server code, which Gen 3 has none of for a static site. The backend is no longer woken every 4 s by an open chat |
| D17 | The realtime stack is infrastructure outside Amplify: a CloudFormation template built in code (`infra/realtime-stack.mjs`, no CDK) and deployed per environment by `scripts/deploy-realtime.mjs`, which stores the two hosts as that environment's build variables                                                                                                                                                                                                                                                                            | Two resources do not justify `aws-cdk-lib` and a CDK bootstrap (an S3 bucket and IAM roles in the account); the template is still code, reviewed and unit-tested. `aws amplifygen3 deploy` does not manage it, so the stack is deployed first and again if the backend URL changes                                                                                               |

## 3. Roles and use cases

Two roles, chosen when the profile is created and never changed: `CLIENT` and `WORKER`.

| Id   | Actor   | Use case                                                                                        |
| ---- | ------- | ----------------------------------------------------------------------------------------------- |
| UC1  | Visitor | Sees the landing page and a chart of how many workers offer each category                       |
| UC2  | Visitor | Signs up (2 steps), confirms the email code and lands on the home page                          |
| UC3  | User    | Signs in / signs out                                                                            |
| UC4  | Client  | Browses the 11 categories or searches by category or worker name (autocomplete)                 |
| UC5  | Client  | Filters results by price range and sorts by worker name or price                                |
| UC6  | Client  | Books a service: start date/time (30 min slots, taken slots are disabled) and 30/60/90/120 min  |
| UC7  | Client  | Sees upcoming and past bookings, cancels an upcoming one, rates a past one (1–5)                |
| UC8  | Worker  | Adds, edits and deletes their services (one per category)                                       |
| UC9  | Worker  | Sees upcoming and past bookings of their services                                               |
| UC10 | Client  | Starts a chat with the worker of a booking or a service (a worker answers chats clients opened) |
| UC11 | Both    | Chats in real time; the home page shows the next booking and the last message                   |
| UC12 | User    | Sees their profile (private data shown only to themselves) and edits phone, city and address    |

## 4. Business rules (enforced in the Postgres functions of `migrations/`)

- R1 Users are 18 or older (birth date checked on profile creation).
- R2 A profile is created once per user; the role cannot change afterwards.
- R3 Service: one per category per worker; price per hour from 1000 to 10,000,000 (COP); description 10–160
  characters; category from the fixed list of 11.
- R4 Booking: only clients book; not in the past; starts on a 30-minute boundary; duration 30,
  60, 90 or 120 minutes; at most 90 days ahead; must not overlap another booking of the same
  service (an exclusion constraint, so two clients booking at once cannot both win); a client
  holds at most 10 upcoming bookings; total price = hourly price × hours.
- R5 Cancel: only the client of the booking, only before it starts.
- R6 Rate: only the client, only after the booking ended, only once, integer 1–5. The service
  keeps `ratingSum` / `ratingCount` and an average, updated in the same transaction.
- R7 Deleting a service keeps its past bookings (they carry their own copy of the data); it is
  refused while the service has upcoming bookings.
- R8 Chats are opened by the client with a worker (one chat per pair); messages are 1–1000
  characters; each participant sends at most 10 messages per chat per minute; only the two
  participants read the chat and its messages.

## 5. Data model

PostgreSQL tables in `public`, snake_case columns (the UI reads them as camelCase).

| Table              | Key                            | Who can read (RLS)        | Notes                                                                                                                                       |
| ------------------ | ------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `profiles`         | `user_id` (auth user)          | any signed-in user        | `name`, `role`, `city`                                                                                                                      |
| `private_profiles` | `user_id`                      | owner                     | `phone`, `id_number`, `birth_date`, `address`                                                                                               |
| `services`         | `id`                           | everyone, signed out too  | `worker_id`, `worker_name`, `category`, `price_per_hour`, `description`, `rating_sum`, `rating_count`, `rating`; unique per worker+category |
| `bookings`         | `id`                           | its client and its worker | `service_id`, `client_id`, `worker_id`, names, `category`, `address`, `start_at`, `end_at`, `price`, `rating`; no overlap per service       |
| `chats`            | `id` = `<clientId>_<workerId>` | its two participants      | `client_id`, `worker_id`, names, `last_message`, `last_message_at`                                                                          |
| `messages`         | `id`                           | the chat's participants   | `chat_id`, `sender_id`, `content`, `sent_at`                                                                                                |

Users have `select` only; writes are the functions of §6.

## 6. API (Postgres functions, `backend.rpc(name, args)`)

Writes: `register_profile`, `edit_profile`, `save_service` (create or edit), `remove_service`,
`book_service`, `cancel_booking`, `rate_booking`, `open_chat`, `send_message`. Each takes only
what the user decides; the caller's identity, names, prices and copies are filled in by the
function.

Read: `busy_slots(p_service_id)` returns only the start and end of the upcoming bookings of a
service, so the booking calendar can disable taken slots without letting a client read other
clients' bookings.

Every rule violation raises an error whose message is `HANDUTY:<CODE>`; the UI shows the
translation `error.<CODE>`.

## 7. Cost guardrails (Amplify Basic plan, $0)

- One app on the Basic plan: 100 backend capacity unit hours per backend and month, 1 GB of
  database, 5 vCPU hours of hosting compute. When an allowance runs out the resource pauses
  until next month instead of charging (`aws amplifygen3 backend resume` after a pause); a
  Basic backend is also paused after 7 days without traffic.
- The backend sleeps after 5 idle minutes (0 capacity units). With realtime the chat reads only
  when something changed; the fallback polling runs only while a chat is open and the tab is
  visible, so an idle tab does not keep it awake.
- AppSync Events (D16) is billed apart from the Amplify plan: $1 per million operations and
  $0.08 per million connection-minutes (us-east-1), with 250,000 updates and 600,000
  connection-minutes free per month during the account's first 12 months. A connection is open
  only while the Messages page is.
- `maxBackendCapacityUnits` stays at the Basic limit (1).
- Abuse limits: sign-up is closed (D12); Better Auth rate-limits sign-in; R4 and R8 limit
  bookings and messages per user; every text input has a maximum length.
- Usage analytics (D15) read the access log and the CloudWatch metrics Amplify already
  records; the production access log is delivered at 100% (CloudWatch Logs, kept 7 days), which
  at demo traffic stays inside the CloudWatch free tier (5 GB of ingestion a month). Nothing is
  added to the page and nothing wakes the backend.
- Lost compared with v2: custom security headers (Gen 3 cannot set them for a static site; the
  build puts the Content-Security-Policy in a meta tag, HSTS and `frame-ancestors` are gone).

## 8. Non-functional requirements

- Spanish and English UI chosen from the browser language (as in v1).
- Works on phone width (the v1 layout is desktop-first; see `TODO.md`).
- The business rules are pure functions with unit tests.
- Every error a user can cause is shown as a translated message, never a stack trace.
