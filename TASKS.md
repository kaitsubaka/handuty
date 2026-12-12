# TASKS — Handuty

Task history. Open work that is not a numbered task lives in `TODO.md`; implemented changes are
described in `CHANGELOG.md`.

Legend: `[ ]` pending · `[~]` in progress · `[x]` done · `[!]` blocked or with a note

## v3.0 — Amplify Gen 3 experiment (`feature/amplify-gen3`)

- [x] 1 Research Gen 3 (docs, CLI, SDK `@aws-amplifygen3/backend-client-js` 1.0.0) and map every
      v2 piece to it (SPECS D14)
- [x] 2 `amplify.jsonc` and the schema migration: 6 tables, RLS, 10 functions with R1–R8
- [x] 3 Rule, RLS and grant tests on PGlite (`tests/database.test.ts`)
- [x] 4 Front end on `lib/data.js` and `lib/auth.js`; chat polling; Login and Register without
      the Cognito-only steps
- [x] 5 Docs (SPECS, ARCHITECTURE, TODO, CHANGELOG, README, CLAUDE.md, CODESTYLE)
- [x] 6 Preview deploy (2026-12-12, us-east-1, app `handuty`): migration applied, `/health` 200,
      site 200; as a visitor the catalog is readable and profiles, private profiles and the write
      functions are refused; landing chart renders from the public read with no console errors
- [x] 7 Signed-in API check on preview with both demo accounts (18/18): profile completion,
      `PROFILE_EXISTS`, service publish and `CATEGORY_TAKEN`, search, booking price, overlap
      refused (`SLOT_TAKEN`), busy slots without names, worker sees the booking but not the
      client's private profile, chat both ways, `FORBIDDEN` cancel by the worker, cancel by the
      client; rule errors arrive as HTTP 400, code `P0001`, message `HANDUTY:<CODE>`
- [x] 8 Production deploy (2026-12-12): https://handuty.amplify.app, migration applied,
      `/health` 200; demo accounts created (`scripts/create-demo-users.sh production`) and their
      profiles completed (Worker, Customer); visitor checks and sign-in of both accounts pass
- [x] 9 Usage analytics (D15): production access log at 100%, `npm run usage` report
      (accounts, visitors per day and country, sign-ins, actions, 30 days of request metrics),
      checked against production
- [x] 11 Review of every decision (SPECS §2): D2 and D5 rewritten, D14 updated after the merge,
      D16 and D17 added
- [x] 12 Realtime chat on AppSync Events (D16, D17): stack and handlers, client with reconnect
      and polling fallback, overlap fix for late-committed messages; checked live on preview
- [x] 13 Realtime in production (2026-12-12): stack `handuty-realtime-production`, site
      redeployed; both demo accounts connect, own-inbox only, WebSocket and HTTPS signals
      delivered (0.4 s; 3.3 s for a first HTTPS publish), CSP allows the AppSync hosts
- [ ] 10 Keep Gen 3 or go back to Gen 2

## v2.0 — Amplify Gen 2 migration

### Phase 0 — Documentation

- [x] 0.1 `SPECS.md`: goal, decisions, use cases, business rules, data model, API, Free Tier guardrails
- [x] 0.2 `ARCHITECTURE.md`, `CODESTYLE.md`, `TASKS.md`, `TODO.md`, `CHANGELOG.md`, `CLAUDE.md`, `README.md`

### Phase 1 — Repository

- [x] 1.1 Branch `amplify-gen2`; Vite app at the root, `front/` flattened, `back/` (Express, Mongo, socket.io) removed
- [x] 1.2 Assets, locales and CSS renamed to English paths; v1 pages under `Old/`, service worker and CRA files removed
- [x] 1.3 `amplify.yml` for Amplify Hosting (pipeline-deploy, tests, build)

### Phase 2 — Backend

- [x] 2.1 Auth: Cognito email sign-in with verification code
- [x] 2.2 Data: `Profile`, `PrivateProfile`, `Service`, `Booking`, `Chat`, `Message`, indexes and read-only owner rules
- [x] 2.3 `api` Lambda: 9 mutations + `busySlots`, rules in `rules.ts`
- [x] 2.4 Unit tests for every rule (37)
- [x] 2.5 `tsc` clean except the `$amplify/env/api` module generated at deploy time

### Phase 3 — Front end

- [x] 3.1 Vite + React 19 + Router 7 + Bootstrap 5 + react-intl; Amplify configured from `amplify_outputs.json`
- [x] 3.2 Session context and route guards; sign-up in 3 steps with email code; complete-profile page
- [x] 3.3 Landing with the workers-per-category chart (guest access)
- [x] 3.4 Home dashboards (client and worker): next bookings carousel, last message, services
- [x] 3.5 Services, search with autocomplete, results with price filter and sorting
- [x] 3.6 Booking with busy slots disabled and live total
- [x] 3.7 Appointments: upcoming/past, cancel, rate
- [x] 3.8 Messenger with live updates
- [x] 3.9 Profile: private data, contact edit, worker services CRUD
- [x] 3.10 Translations for every new text and every backend error code (es/en)
- [x] 3.11 Component tests (Register, Book) and helper tests; 52 tests green; production build green

### Phase 4 — Cloud

- [x] 4.1 First cloud deploy through Amplify Hosting (us-east-1, now branch `develop`); the
      local sandbox is optional and still needs AWS credentials on the machine (`TODO.md`)
- [x] 4.2 End-to-end check in the browser against `develop` (2026-11-12/13), both roles:
      profile completion, publishing a service, search with autocomplete, price filter,
      booking, taken slots disabled and an overlapping booking refused by the backend,
      messages both ways, cancel, rate (average shown on the service); live delivery both ways
      (the client in the browser and the worker in a second session, each saw the other's
      message without reloading)
- [x] 4.3 Amplify Hosting app connected to the GitHub branch, SPA rewrite rule, Budgets alert
      (USD 1/month)
- [x] 4.4 Demo accounts (`scripts/create-demo-users.sh`) created in the `develop` user pool and
      their profiles completed (Worker and Customer)
- [x] 4.5 Free abuse limits, security headers and locked demo passwords, checked on `develop`:
      headers served, ChangePassword, DeleteUser and ForgotPassword refused for a demo token,
      sign-in, reads and writes still work
