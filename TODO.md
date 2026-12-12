# TODO

Current limitations and work still to do. Implemented changes belong in `CHANGELOG.md`.

## Gen 3 experiment (v3)

- First deploy: update the AWS CLI (`winget upgrade Amazon.AWSCLI`) until `aws amplifygen3 help`
  works, sign in with `aws login`, run `aws amplifygen3 deploy` (preview) and then
  `--env production`, and create the demo accounts with `scripts/create-demo-users.sh`.
- End-to-end check on the deployed app, both roles: sign-in, complete profile, publish a
  service, search, book (taken slots disabled, overlap refused), cancel, rate, chat both ways
  (polling), landing chart signed out.
- Check that a `raise exception` reaches the browser as `error.message = 'HANDUTY:<CODE>'`
  (standard PostgREST behaviour; the Gen 3 docs do not describe it).
- Connect the GitHub repository to the Gen 3 app (Git source `master` for production) once the
  experiment is kept; until then deploys come from the CLI.
- Local backend: needs Docker Desktop or Finch (`aws amplifygen3 local run`).
- Decide between Gen 3 and Gen 2 (`develop`) after the check; remove the Gen 2 app and its
  Budgets alert if Gen 3 stays.

## Regressions accepted for the experiment

- Demo passwords can be changed or reset from the app: Better Auth has no switch to turn
  `changePassword` or password reset off. `scripts/create-demo-users.sh` puts them back.
- No custom response headers for a static site: HSTS and `frame-ancestors` are gone; the CSP is
  a meta tag injected by the build.
- No realtime: the chat polls (4 s for the open chat, 15 s for the list).
- The Basic plan pauses the backend after 7 days without traffic (`aws amplifygen3 backend
resume`), and a sleeping backend takes a few seconds to wake on the first request.

## Backend

- `busy_slots` returns every upcoming booking of a service; fine for a demo.
- Rate limits are per user and per chat; one account can still call read queries as fast as
  the data API allows (it throttles with `THROTTLED`).
- Account deletion and data export are not implemented.

## Front end

- The v1 layout is desktop-first (fixed 270 px sidebar, `vh`/`vw` sizes); it needs a mobile
  layout.
- CSS class names are still the v1 Spanish ones (`.citas`, `.perfil`…).
- Search loads every service to build the autocomplete; at scale it needs a search function
  (Postgres full text search is available).
- Profile photos are the same placeholder avatar for everyone.
- Check-in by QR is not implemented.
