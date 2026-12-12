# Handuty

Handuty connects people who need a general service (carpentry, plumbing, painting, cleaning,
pet care…) with trained workers, quickly, easily and safely. Workers publish what they offer
with an hourly price; clients find them, book a time slot, chat with them and rate the job.

- Problem: finding a reliable person for a general service is hard and unsafe.
- Solution: a web platform that connects clients with workers by rating, hourly price and
  description of their work.

v1 was built in 2021 as a university project (React + Express + MongoDB). v2 rebuilds the
platform on a serverless AWS stack inside the Free Tier, keeping the original product design.
It was engineered with AI pair programming (Claude) using spec-driven development: every change
starts in `SPECS.md` and ends in tests and `CHANGELOG.md`.

## Stack

This branch (`feature/amplify-gen3`) is an experiment on **AWS Amplify Gen 3**; the Gen 2
version runs from `develop`.

| Layer          | Technology                                                                  |
| -------------- | --------------------------------------------------------------------------- |
| Front end      | React 19, Vite, React Router 7, Bootstrap 5, react-intl (es/en), d3         |
| Auth           | Managed Better Auth (email and password), public read for the landing chart |
| API            | PostgREST-compatible data API (`@aws-amplifygen3/backend-client-js`)        |
| Data           | PostgreSQL 17 with row-level security                                       |
| Business logic | `security definer` Postgres functions, one transaction per operation        |
| Realtime       | AppSync Events (chat notifications), trusting the Gen 3 sign-in             |
| Infrastructure | AWS Amplify Gen 3 (`amplify.jsonc`, SQL migrations), Basic plan ($0)        |
| Tests          | Vitest + Testing Library; the SQL rules run on PGlite (no AWS, no Docker)   |

```
Browser ── reads ──► data API ──► Postgres tables      (RLS decides what each user sees)
        ── writes ─► data API ──► rpc: Postgres function ──► rules + writes, one transaction
        ── chat ───► AppSync Events: "chat X changed" ──► the other side re-reads it
```

Details: [SPECS.md](SPECS.md) (decisions, business rules, data model),
[ARCHITECTURE.md](ARCHITECTURE.md) (how it is built).

## Features

- Sign-up in two steps (account, personal data), adults only (closed on the demo).
- Clients: browse 11 categories, search with autocomplete, filter by price, sort by name,
  price or rating, book a slot (taken slots are disabled), cancel, rate, chat with workers.
- Workers: publish one service per category, edit or delete it, see their bookings, chat.
- Personal data (phone, ID number, birth date, address) is readable only by its owner.
- Public landing page with a chart of workers per category.

## Live demo

- Gen 3 experiment: https://handuty.amplify.app (preview environment:
  https://preview-d5py--handuty.amplify.app)
- Gen 2 (branch `develop`): https://develop.d1l89y1rcg3qnl.amplifyapp.com

Public sign-up is closed; sign in with one of the demo accounts:

| Role     | Email                 | Password               |
| -------- | --------------------- | ---------------------- |
| Worker   | `worker@handuty.test` | `Handuty-Worker-2026!` |
| Customer | `client@handuty.test` | `Handuty-Client-2026!` |

They are shared demo accounts: anyone can read and change their data, so never put real
personal data in them. On Gen 3 their passwords can be changed from the app; the owner puts
them back with `scripts/create-demo-users.sh` (which also creates them in a new environment).

## Run it

Requirements: Node 22.12+ (24 for the Amplify CLI), the latest AWS CLI v2 (`aws amplifygen3`)
and, for a local backend, Docker or Finch.

```sh
npm install
npm test                         # UI tests and the SQL rules on PGlite
aws amplifygen3 local run        # local Postgres, auth and data API (Docker or Finch)
npm run dev                      # http://localhost:3000
```

Deploy: `aws login`; the first time for an environment, `node scripts/deploy-realtime.mjs
preview` (or `production`); then `aws amplifygen3 deploy` (preview) or
`aws amplifygen3 deploy --env production`. Each deploy applies the pending migrations, runs
`npm run ci` and publishes `dist`.

## Credits

Illustrations from unDraw and Stories by Freepik; icons from FlatIcon (free to use).
v1 project presentation: https://youtu.be/iXBas3co0v8 · v1 demo: https://youtu.be/v_ypzvT571c
