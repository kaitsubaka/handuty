# TODO

Current limitations and work still to do. Implemented changes belong in `CHANGELOG.md`.

## Gen 3 experiment (v3)

- Sign-in from the browser UI was not clicked through (the API flows were, on preview); check the
  login page, the booking calendar and the realtime chat by hand.
- Run Amplify's security lint (`aws amplifygen3 db lint --env preview`): it needs Docker, Finch
  or a local `psql` 16+, none of which is installed; the PGlite tests cover the same RLS and
  grants.
- Connect the GitHub repository to the Gen 3 app (Git source `master` for production) once the
  experiment is kept; until then deploys come from the CLI.
- Local backend: needs Docker Desktop or Finch (`aws amplifygen3 local run`). Locally the chat
  polls: the realtime stack trusts only a deployed backend's tokens.
- Realtime covers the chat only; a new or cancelled booking could notify the other side the same
  way (`/inbox/<id>` with a booking signal) instead of showing on the next visit.
- Unread messages are not shown outside the Messages page: the inbox connection is opened only
  there.
- Decide between Gen 3 and Gen 2 (`develop`) after the check; remove the Gen 2 app and its
  Budgets alert if Gen 3 stays.

## Regressions accepted for the experiment

- Demo passwords can be changed or reset from the app: Better Auth has no switch to turn
  `changePassword` or password reset off. `scripts/create-demo-users.sh` puts them back.
- No custom response headers for a static site: HSTS and `frame-ancestors` are gone; the CSP is
  a meta tag injected by the build.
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
