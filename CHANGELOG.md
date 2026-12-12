# Changelog

Implemented changes, newest first. Pending work belongs in `TODO.md`.

## Unreleased — v3.0 experiment (Amplify Gen 3), branch `feature/amplify-gen3`

### Added

- `npm run usage`: who used the deployed app (visitors per day and country, sign-ins per
  account, bookings, messages and other actions), read from the access log and metrics Amplify
  already records; the production access log now keeps every request.

### Changed

- Back end moved from Amplify Gen 2 (Cognito, AppSync, DynamoDB, one Lambda) to Amplify Gen 3:
  managed PostgreSQL, its PostgREST-compatible data API and managed Better Auth, configured by
  `amplify.jsonc` and one SQL migration.
- Business rules moved from `rules.ts` in the Lambda to `security definer` Postgres functions
  called with `rpc()`; tables are read-only for users under row-level security.
- Pages call one data module (`src/lib/data.js`) instead of the Amplify client.
- Live chat runs on AppSync Events next to Gen 3 (Gen 3 has no realtime): the other side is
  told "chat X changed" and re-reads it under RLS; polling remains only as the fallback.
- Sign-up signs the user in at once (no email code); the first sign-in of an admin-created
  account no longer asks for a new password.
- Rule tests run the real SQL on PGlite (in-process Postgres) instead of testing TypeScript
  functions.

### Fixed

- A chat message whose transaction committed after a newer one had been read was never shown:
  every re-read now overlaps 30 s and drops duplicates.

- Two clients booking the same slot at the same instant could both succeed: an exclusion
  constraint now refuses the second one.
- Two ratings at the same instant could lose one: the service average is updated in one
  statement, in the booking's transaction.
- A failure between the two writes of the profile creation left the user unable to finish it;
  both rows are now written in one transaction.

### Removed

- `amplify/` (Gen 2 backend), `amplify.yml`, `customHttp.yml`, the pre token generation
  trigger, and the `aws-amplify` and Amplify Gen 2 CDK packages.

## Unreleased (v2)

### Added

- Free abuse limits in the `api` Lambda: a client holds at most 10 upcoming bookings, bookings
  are at most 90 days ahead, a participant sends at most 10 messages per chat per minute, and
  the hourly price is capped at 10,000,000.
- Demo accounts cannot change their password, email or delete themselves: a pre token
  generation trigger (version 2) drops the `aws.cognito.signin.user.admin` scope from access
  tokens, and account recovery ("forgot password") is admin only.
- Security headers on every hosted file (`customHttp.yml`): Content-Security-Policy, HSTS,
  `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy and Permissions-Policy.

### Fixed

- Appointments: the "upcoming" and "past" words next to the switch now change the list (only
  the switch itself did).
- English texts: "Appoinment", "resservation", "succesfully", "receave", "future forks" and
  the "$20k.000" price filter label.

## 2026-11-12 — v2.0.1

### Added

- First sign-in of an account created in Cognito: the login page asks for a new password and
  then sends the user to complete the profile.
- Two shared demo accounts (Worker and Customer) documented in `README.md`, created by
  `scripts/create-demo-users.sh`.

### Changed

- Public sign-up is closed on the deployed demo: Cognito only admits accounts created by the
  owner, `/register` redirects to the login page and the sign-up links are hidden.
- Prettier and ESLint format and lint the code; the Amplify build fails on any finding.
- Gitflow branches (`develop`, `feature/*`, `release/*`, `hotfix/*`) and Conventional Commits.
- Effects no longer reset state synchronously: modals reset on show, lists are keyed by what
  they were loaded for, and the session provider lives apart from `useSession`.

### Fixed

- Every custom operation failed on the deployed backend: the `api` Lambda read
  `event.info.fieldName` (the direct AppSync resolver shape) instead of the top-level
  `fieldName` that Amplify's function resolver sends. Unexpected errors now show the generic
  server message instead of the booking one.
- `package-lock.json` lost the packages bundled inside the Amplify constructs again when the
  lint tools were installed; it is complete again and `npm run check:lock` catches it.

## 2026-11-12 — v2.0.0

### Changed

- Back end moved from Express + MongoDB + socket.io to AWS Amplify Gen 2: Cognito (email
  sign-in with verification code), AppSync + DynamoDB, one Lambda (`api`) for every write.
- Front end moved from Create React App to Vite, React 19, React Router 7 and Bootstrap 5,
  keeping the v1 design, illustrations and Spanish/English texts.
- Repository flattened: the app is at the root, the backend in `amplify/`.
- A service's rating is now the average of its clients' ratings; v1 stored a single number.
- A booking's price is the hourly price times its duration; v1 stored the hourly price.
- Prices are shown as Colombian pesos with the locale's separators.

### Added

- Business rules enforced on the server: adults only, one service per category per worker, no
  overlapping bookings, bookings on 30-minute slots of 30–120 minutes, cancel only before the
  start, rate once after the end, chat only between its two participants.
- Personal data (phone, ID number, birth date, address) readable only by its owner.
- Email verification step in the sign-up and a "complete profile" page.
- Booking calendar that disables taken slots and shows the total.
- Appointments for workers, cancel for clients, and live chat through AppSync subscriptions.
- Profile page with contact data edit and the worker's services (add, edit, delete).
- Translated messages for every error a user can cause.
- Workers-per-category chart now draws its bars and is public through guest access.
- 52 tests (business rules, helpers, sign-up and booking flows) and `amplify.yml` for Amplify
  Hosting (Node 22, npm 11).
- Deployed on Amplify Hosting in us-east-1 with an SPA rewrite rule and a USD 1/month budget
  alert.

### Fixed

- First cloud deploy: `package-lock.json` lacked entries bundled inside the Amplify constructs
  (`npm ci` refused it), and the custom mutations `createProfile`, `updateProfile` and
  `deleteService` collided with the generated model mutations; they are now
  `registerProfile`, `editProfile` and `removeService`.
- v1 stored passwords in plain text and compared them in the API; Cognito handles them now.
- v1 controllers queried by the wrong filter (`find(id)`), returned past bookings as
  upcoming (filters without `return`) and referenced a missing `Trabajador` model.
- v1 pages called endpoints that did not exist (`/clientes`, `/trabajadores`), and the session
  context had no `loginUser`/`logout`, so sign-in and sign-out never worked.

### Removed

- The Express API, MongoDB models, socket.io server and Postman collections.
- The CRA service worker (offline mode) and web-vitals reporting.
- The decorative QR icon on appointments.
