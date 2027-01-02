# GrowthTracker

[![CI](https://github.com/Nadeeja99/GrowthTracker/actions/workflows/ci.yml/badge.svg)](https://github.com/Nadeeja99/GrowthTracker/actions/workflows/ci.yml)

**Plan the week, do the day, review it, and see what actually moves your goals,** with an AI coach that reads your own data.

A full-stack planner with goals, time blocks, tasks, habits, a focus timer and analytics. On top sit OpenAI-powered features: a streaming coach, weekly reviews, week planning and milestone suggestions, all validated server-side before they touch your data. Two machine-learning models, built and evaluated in Python, learn how long your tasks really take and which planned blocks you're likely to skip.

**Live demo:** [growth-tracker-azure.vercel.app](https://growth-tracker-azure.vercel.app). Press **Try the demo** for a seeded account; no sign-up needed. **[Case study](docs/CASE_STUDY.md)**

<p align="center">
  <img src="docs/screenshots/coach.gif" alt="The AI coach streaming a reply that cites the user's goal hours, then adding its suggested time block to the plan" width="360">
</p>

| Today | Plan my week (AI) | Weekly review (AI) |
|---|---|---|
| ![Today view with schedule, habits and the coach card](docs/screenshots/today.png) | ![Plan my week dialog with suggested blocks grouped by day](docs/screenshots/plan-my-week.png) | ![Weekly review with wins, slips, patterns and priorities](docs/screenshots/weekly-review.png) |

### Highlights
- **AI that's safe to let near real data:**
  - a streamed chat over Server-Sent Events, plus strict JSON-schema structured output
  - every answer re-validated with zod, and rules the model can't be trusted with enforced in code (no overlapping blocks, nothing in the past, only your own goals)
  - opt-in, per-user and global daily caps, and a usage log
  - answers from your own journal through hybrid retrieval (Postgres full-text search plus pgvector embeddings, merged by reciprocal rank fusion), where the server checks every citation against the notes the model was actually given
- **Machine learning, end to end** ([`ml/`](ml)):
  - **estimate calibration** ([model card](ml/MODEL_CARD.md)): a mixed-effects model that learns how far each person's estimates run over, with 80% ranges from conformal prediction that hold on unseen users (81% achieved)
  - **skip risk** ([model card](ml/SKIP_RISK_MODEL_CARD.md)): calibrated logistic regression over each block's details and the person's shrunken skip rates, which flags blocks likely to slip with plain reasons and makes Plan my week avoid them
  - both trained in Python on simulated users, evaluated the way the app is used (each prediction only from earlier history), and compared against baselines and gradient boosting
  - served from small JSON files inside the API, with parity tests holding the TypeScript to the Python, and a CI check that the committed models match a fresh run
  - an [evaluation set](backend/evals) for the AI features: labelled journal questions scored by recall@8 and MRR, and planning scenarios graded on goal hours and skip risk
- **Production-shaped:**
  - same-origin proxy, so the auth cookie stays first-party; httpOnly rotating refresh tokens and an in-memory access token
  - rate limiting, request IDs and structured logs
  - error reporting that never sees request bodies, and a scheduled check of the live app
  - Prisma migrations, and zod-validated configuration that refuses to boot when it's wrong
  - Row Level Security on every table
  - you own your data: password reset by email, a full JSON export, and account deletion
- **Tested end to end:**
  - 382 API integration tests against real Postgres, including the real OpenAI SDK against a local fake of its streaming protocol
  - 254 unit tests
  - 39 Python tests for the two models, including running both analysis notebooks
  - 68 Playwright journeys with axe-core accessibility checks, including the emailed password-reset link and using the app with the network cut
  - CI runs all of it on every push, and Vercel deploys only after CI passes
- **Accessible and fast:**
  - Lighthouse 100 for accessibility and best practices on every page, 92–96 for performance
  - zero axe violations in light and dark mode; keyboard-complete dialogs

### Architecture

```mermaid
flowchart LR
  B[Browser] -->|pages + /api/*| W["Next.js 16 app<br/>(Vercel)"]
  W -->|"/api/* rewrite<br/>+ x-proxy-secret"| A["Express API<br/>(Vercel function)"]
  A -->|Prisma| D[(Supabase Postgres)]
  A -->|"Responses API<br/>stream + structured output"| O[OpenAI]
  ML["Python pipeline<br/>(ml/)"] -.->|"two model.json files<br/>(committed)"| A
  GH[GitHub Actions CI] -.->|checks pass| R[Vercel deploys]
```

The browser only talks to the Next.js app, which forwards `/api/*` to the API with a shared secret. The API rejects anything that didn't come through the app. [Deployment](#deployment-vercel--supabase-free-tier) explains why: the app and the API are on different sites, so a cookie set by the API would be third-party.

---

## Features

Five areas, one loop: **plan** the week, **do** the day, **review** it, and **learn** from the data.

### Today
- Today's time blocks, daily habits and due tasks in one place, each with a one-tap **Focus** button
- Couldn't do a task? **Mark it as missed**, move it to another day or delete it, from the same list
- Daily review: performance, energy and mood (1–5) plus notes, saved to your account
- 7-day completion strip, and each goal's hours this week against its target, with its tasks and habits done

### Plan
- **Tasks** with saved subtasks, tags, priority (low / medium / high), due dates, estimates and goal links
- **Repeating tasks**: pick the weekdays and an end date, and each date becomes an ordinary task with its own due date. Change or delete **only this one, or this and all upcoming** (recurring blocks too), **change the days or end date later**, or make an existing task repeat; finished ones are never touched
- **Missed, not piling up**: a repeating task is overdue for one day (or until its next one is due), then moves behind **View missed**, where it can still be done late. One-time tasks stay overdue until you deal with them. Notifications and the AI features follow the same rule
- **A short task list**: what's due **Today**, then what's **Upcoming**. A repeating task takes one line, with its other dates a tap away
- **Likely to slip**: upcoming blocks you'd probably miss, going by your own record, say so with the reason ("You often miss evening blocks"), on Plan and Today. See [how it works](#skip-risk-how-the-model-works).
- **Estimate suggestions**: type an estimate and see how long tasks like it usually take *you*, with a range ("about 1h 25m; 8 in 10 take between 1h 10m and 1h 50m"), from your own finished, timed tasks. One tap uses it. See [how it works](#estimate-suggestions-how-the-model-works).
- **Timeline**: week calendar and hour-by-hour day view of time blocks; block statuses pending, in-progress, completed, skipped, rescheduled
- **Schedule a task** straight onto the timeline (prefilled block linked to the task)
- **Recurring time blocks**: date range + weekdays, created in a single bulk request. Like repeating tasks, their days and end date can change later, and a single block can start repeating

### Goals
- Description, target date, colour, weekly/daily hour targets and priority
- **Milestones** break a goal down and drive its progress
- **This week** shows the goal's tasks and habits done against planned ("Tasks 2 of 3 · Habits 4 of 6"), beside its hours rather than mixed into them
- **Hours this week** and streaks come from completed blocks, focus sessions and finished tasks. A task adds its estimate, unless it was timed or had a completed block; focus inside a block replaces the block's planned time. So nothing is counted twice, and the AI features use the same numbers

### Habits
- Daily habits on every day or **chosen weekdays** (Mon/Wed/Fri, Mon–Fri…), or a number of times a week or month on any days
- One-tap completion, a 30-day heatmap, and streaks that step over planned rest days; weekly and monthly habits count weeks and months that reached the target
- Optionally **linked to a goal**, whose card then shows how well each habit was kept this week

### Insights
- Server-computed summary for the selected range: focused time, task completion, habit consistency, average energy
- Charts for time allocation, trends and completion rates

### AI Coach (OpenAI)
- Chat with a coach that reads your goals, open tasks, this week's blocks, habits and recent daily reviews, and answers with specifics ("AWS is at 5.8 h of its 6 h target")
- Replies **stream** in as they're written; you can stop one mid-way
- The coach can **propose up to three actions** (a task, a time block at a free slot, or a habit), each added to your plan with one click
- Opt-in: nothing is sent to OpenAI until you turn the coach on; the data shared is listed up front, and it can be switched off or cleared in Settings
- Starter prompts on the Today page; works across tabs (a reply keeps streaming if you close the panel)

### AI growth features
- **Weekly review** (Insights): wins, what slipped, **patterns** linking your daily energy, mood and notes to what got done, and priorities for next week, each addable as a task. Generated on request and saved, so revisiting it costs nothing.
- **Plan my week** (Plan): proposes time blocks that move each goal towards its weekly target, inside the hours you choose. It knows when you usually follow through and how long your tasks really take; suggestions you'd likely miss start unticked, with the reason. You tick the ones you want and add them in one go.
- **Suggest milestones** (Goals): breaks a goal into checkpoints, dated within its deadline, skipping ones it already has.

- **Ask your journal** (Insights): search your daily review notes for free, or ask a question and get a short answer that links to the notes it came from. See [how it works](#ask-your-journal).

### Focus timer (available everywhere)
- Pomodoro timer in a slide-over panel that **keeps running while you switch tabs**; the header shows the countdown
- Start it from a task or a planned block; every interval (stopped-early ones after 1 minute) is saved and counts toward the goal's hours and the task's logged time, which is what estimate suggestions learn from
- Accurate in background tabs (wall-clock based)

### Everywhere
- **Quick Capture in plain English**: `Cmd/Ctrl+K` from any page, then type "Gym tomorrow 6pm for 45 min" or "Finish report by Friday !high #work @aws". A live preview shows what it understood, and any of it can be changed before saving
- **Calendar link**: see your time blocks and due dates in Google Calendar, Apple Calendar or Outlook through a private, read-only link
- **Forms**: first field focused, `Cmd/Ctrl+Enter` submits
- **Design**: one blue accent on warm zinc neutrals, 1px borders instead of heavy shadows, Inter typography
- **Theme**: Light / Dark / System picker in Settings (System by default), applied before first paint so there's no flash
- **Installable**: add it to your phone's home screen and it runs as an app, with app icons (including a maskable icon for Android)
- **Works offline**: the app opens without a connection and shows your last saved plan. Ticking off habits, tasks, subtasks and time blocks works anywhere and syncs when you're back.
- **Morning and evening notifications**: an optional summary of your plan and a nudge to check in, at times you choose, even when the app is closed
- **Resilient UX**: page-shaped loading skeletons, a first-run guide, toasts for any failed save (with the reason, or "you seem to be offline"), cached data kept on screen if a refresh fails, error boundaries and a 404 page
- **Accessible**: zero axe-core violations (WCAG 2.1 AA) in light and dark mode; dialogs trap and restore focus and close on Escape; confirmations replace `window.confirm`; every control is labelled; charts have text alternatives; skip link; honours "reduce motion"; pinch-zoom allowed
- **Security**: short-lived access token kept in memory only, silent refresh via an httpOnly cookie, and "sign out everywhere" in Settings
- **Your account**:
  - **Forgot password** emails a single-use link that expires in 30 minutes.
  - **Change password** in Settings signs out every other device and keeps this one signed in.
  - **Download my data** saves everything as one JSON file.
  - **Delete account** removes everything; it asks for your password and offers the download first.
- **Demo and onboarding**: **Try the demo** signs in to a seeded shared account (reset daily; account-wide actions disabled). A notice offers to switch the account's time zone when the device is elsewhere, and slow requests say they're still going.

---

## Tech Stack

### Frontend
| Technology | Purpose |
|---|---|
| [Next.js 16](https://nextjs.org/) | React framework with App Router (one route per area) |
| [React 19](https://react.dev/) | UI library |
| [TanStack Query 5](https://tanstack.com/query) | Server-state caching, mutations and optimistic updates |
| [TypeScript](https://www.typescriptlang.org/) | Type safety |
| [Tailwind CSS](https://tailwindcss.com/) | Utility-first styling |
| [Lucide React](https://lucide.dev/) | Icon library |

### Backend
| Technology | Purpose |
|---|---|
| [Express.js](https://expressjs.com/) | REST API server |
| [TypeScript](https://www.typescriptlang.org/) | Type safety |
| [Prisma](https://www.prisma.io/) | ORM and database migrations |
| [PostgreSQL](https://www.postgresql.org/) | Relational database |
| [JWT](https://jwt.io/) | Authentication tokens |
| [bcryptjs](https://github.com/dcodeIO/bcrypt.js) | Password hashing |
| [Zod](https://zod.dev/) | Request validation |
| [Winston](https://github.com/winstonjs/winston) | Logging |
| [OpenAI Node SDK](https://github.com/openai/openai-node) | AI coach (Responses API, streaming, strict function calling) |

### Machine learning
| Technology | Purpose |
|---|---|
| Python 3.13 + [uv](https://docs.astral.sh/uv/) | Locked, reproducible environment |
| [statsmodels](https://www.statsmodels.org/) | Linear mixed model, fitted by REML |
| [pandas](https://pandas.pydata.org/) / [NumPy](https://numpy.org/) | Data handling |
| [scikit-learn](https://scikit-learn.org/) | Gradient boosting, as a comparison |
| [Matplotlib](https://matplotlib.org/) + Jupyter | Analysis notebook and model card charts |
| [pytest](https://pytest.org/) + [Ruff](https://docs.astral.sh/ruff/) | Tests, lint and formatting |

---

## Project Structure

```
GrowthTracker/
├── frontend/                  # Next.js application
│   └── src/
│       ├── app/               # App Router pages
│       ├── components/        # UI components
│       │   ├── Analytics/
│       │   ├── Focus/         # Focus timer + slide-over panel
│       │   ├── Plan/          # Plan view (tasks + timeline)
│       │   ├── Goals/
│       │   ├── Habits/        # Habit tracker & heatmap
│       │   ├── Layout/        # Header, mobile nav
│       │   ├── Schedule/      # Week calendar, day view, block + recurring forms
│       │   ├── Settings/
│       │   ├── Tasks/
│       │   ├── Today/         # Today view, daily review, weekly overview
│       │   └── ui/            # Shared UI (QuickCapture, etc.)
│       ├── contexts/          # React context (Auth)
│       ├── hooks/             # Custom hooks (useTimer, useLocalStorage, …)
│       ├── lib/               # API client, mappers, utilities
│       └── types/             # TypeScript type definitions
│
├── ml/                        # Python: estimate-calibration and skip-risk models
│   ├── src/growthtracker_ml/  # Simulators, models, evaluation, export
│   ├── notebooks/             # The analysis, committed with outputs
│   ├── reports/               # metrics.json and the model card's charts
│   └── MODEL_CARD.md
│
└── backend/                   # Express API server
    ├── prisma/
    │   └── schema.prisma      # Database schema
    ├── src/
    │   ├── middleware/        # Auth, proxy gate, error handling
    │   ├── routes/            # API route handlers
    │   ├── scripts/seed.ts    # Demo account seed
    │   └── utils/             # Validation, logging, auth helpers
    ├── tests/                 # Jest + Supertest integration tests
    └── evals/                 # Evaluation set for the AI features (npm run eval)
```

`frontend/e2e/` holds the Playwright suite, `frontend/public/sw.js` the service worker, `.github/workflows/` the CI pipeline and scheduled jobs, and `backend/vercel.json` the API's Vercel settings.

---

## Getting Started

### Prerequisites

- Node.js 22+
- Optional, only to retrain the model: [uv](https://docs.astral.sh/uv/) (see [`ml/README.md`](ml/README.md))
- PostgreSQL 14+ with the [pgvector](https://github.com/pgvector/pgvector) extension available: Supabase includes it, and the Docker image `pgvector/pgvector:pg16` works locally. A plain Postgres install fails on the `journal_search` migration until pgvector is installed.

### 1. Clone the repository

```bash
git clone https://github.com/your-username/GrowthTracker.git
cd GrowthTracker
```

### 2. Backend setup

```bash
cd backend
npm install
```

Copy `backend/env.example` to `backend/.env` and fill in real values. The server validates its configuration at startup and refuses to boot if, for example, a JWT secret is missing or shorter than 32 characters.

Apply the database migrations and start the server:

```bash
npm run db:migrate:deploy
npm run db:seed      # optional: demo account demo@growthtracker.dev / demo-password-1
                     # (for a "Try the demo" button: DEMO_LOGIN_ENABLED=true here, NEXT_PUBLIC_DEMO_LOGIN=true for the app)
npm run dev
```

> **Existing database created with `prisma db push`?** Mark the baseline as already applied once, then deploy the rest: `npm run db:migrate:baseline && npm run db:migrate:deploy`.

The API will be available at `http://localhost:5000`.

### 3. Frontend setup

```bash
cd frontend
npm install
```

No configuration is needed: the app calls `/api/*` on its own origin and Next.js forwards it to the API at `API_ORIGIN` (default `http://localhost:5000`). Start the development server:

```bash
npm run dev
```

The app will be available at `http://localhost:3000`.

---

## AI Coach: how it works

```
browser ──POST /api/coach/messages──► API ──Responses API (stream)──► OpenAI
        ◄── Server-Sent Events ──────     ◄── text deltas + suggest_actions call
```

- **Server-side only.** The OpenAI key lives in the API's environment and never reaches the browser. Without a key, the coach reports that it isn't configured and the rest of the app works as normal.
- **Grounded context.** Each request builds a compact JSON snapshot of the user's data (`backend/src/services/coach/context.ts`). It contains no email, password or account fields, and free text is clipped. The prompt marks the snapshot as data, not instructions, so text in a task title or review note can't change the coach's rules.
- **Structured output, never trusted blindly.** Suggestions come from a strict function tool (`suggest_actions`) with an explicit JSON Schema. The API re-validates every call with zod and drops anything malformed, in the past or more than 14 days ahead. It unlinks goal ids the user doesn't own, converts local times to instants in the user's time zone (DST-safe) and caps the list at three. Applying a suggestion locks the row, so a double click can't add it twice.
- **Streaming.** The API streams Server-Sent Events (`delta`, `done`, `error`) through the Next.js proxy (`Cache-Control: no-transform` keeps compression from buffering them). If the browser disconnects, the request to OpenAI is aborted.
- **One pipeline for every AI feature** (`backend/src/services/ai/`). Each request passes the same checks (provider configured, user opted in, one request at a time, daily quota) and is logged in `ai_usage` with its feature and token counts. The one-shot features use **strict JSON-schema structured output** and are validated again with zod. The server then enforces rules a model can't be trusted with:
  - plan blocks must fall inside the chosen hours, start in the future, and not overlap existing blocks or each other (at most 4 a day)
  - milestone dates must fall between today and the goal's deadline, with duplicates dropped
  - review lists are capped, and goal links are limited to the user's own goals

  Local times are converted with the offset in force at that moment, so plans are right on the days clocks change.
- **Cost controls.**
  - Users opt in.
  - One reply at a time per user.
  - 20 AI requests per user per day, shared by all AI features (30 for the shared demo account), and 500 per UTC day across all users.
  - Output is capped at 1,500 tokens per reply.
  - Every call is recorded in `ai_usage` with its token counts, and failed calls don't count against the user.
  - Requests use `store: false`, so OpenAI doesn't keep them.
  - The default model is `gpt-6-luna` ($0.10 / $0.50 per 1M input/output tokens), roughly $0.0002 per message. Change it with `OPENAI_MODEL`.
- **Tested without a key.** Backend tests use a fake model for route logic, plus a local server that speaks the Responses streaming protocol, which exercises the real SDK. The E2E suite runs the whole flow against that fake server: stream, stop, add a suggestion, opt out.

**Setting up your key:** in the OpenAI dashboard, create a project, create a key restricted to the model endpoints, and set a monthly budget. A restricted key also needs the **Embeddings** endpoint, and if the project limits its models, `text-embedding-3-small`. Without them Ask your journal still works, but on exact words only. Put the key in `backend/.env` as `OPENAI_API_KEY` locally, and in the API project's environment variables on Vercel (then redeploy it).

**Without a key:** start the fake server (`cd backend && npx ts-node --transpile-only tests/fake-openai-server.ts`), then run the API with `OPENAI_API_KEY=sk-fake-local-key OPENAI_BASE_URL=http://127.0.0.1:5100/v1`.

---

### Ask your journal

Searching is free and works without AI. Asking uses the same opt-in and daily budget as the coach: one question is one request.

1. **Index on first use.** New and edited notes are embedded when you ask a question, never when you save a review, so nothing leaves the app until you use the feature and no background job is needed. A SHA-256 hash of each note means unchanged notes aren't sent again. A note is at most 5,000 characters, so each one is embedded whole.
2. **Find.** Three ranked lists are merged by reciprocal rank fusion, because their scores aren't comparable: Postgres full-text search for exact words such as names, pgvector cosine distance for meaning ("exhausted" for a question about being tired), and, when the question names a period ("last week", "in March"), that period's latest notes. A question about a period only ever sees that period.
3. **Answer.** The model gets the question and the eight best notes, not the whole journal, inside the data block that marks them as information rather than instructions. It's told to answer only from them, cite each claim by date, and never state totals, because it can't see every note.
4. **Check.** The server removes any citation that isn't one of the notes it sent, so a made-up date can't appear as a source. If a period has no notes, the app says so without calling the model.

- **Private by design:** questions and answers aren't saved or logged, and the words are sent by POST so they stay out of URLs. Turning the coach off deletes the index.
- **Degrades instead of failing:** if embeddings are unavailable, the answer uses exact words alone and says so.
- **No vector index, on purpose:** each search covers one person's notes, found through an existing index. With three years of daily notes across 50 users, either search took about 20 ms, and scanning exactly is more accurate than an approximate index.
- **Cost:** `text-embedding-3-small` runs at about 62,500 pages per dollar, so indexing a year of notes costs a fraction of a cent. Vectors are stored at 512 dimensions rather than 1,536 to keep them small. Embedding tokens are recorded in the usage log but don't spend daily requests.
- **Measured, not assumed:** the [evaluation set](backend/evals) scores retrieval on 20 labelled questions. Keywords alone find every note for questions that share words or name a period, but only about 1 in 5 for questions worded differently from the notes. Run it with your key to see how much of that gap the embeddings close.

---

## Estimate suggestions: how the model works

```
ml/ (Python, offline)                                  backend/ (API, per request)
simulated users ─► mixed model (REML) ─► model.json ─► your 50 latest timed tasks ─► "about 1h 25m (1h 10m–1h 50m)"
                   tuned + tested by user               + closed-form personal offsets
```

- **The model** predicts log(actual ÷ estimate) from task size, priority, subtasks and due date, plus a personal adjustment and one per goal. Those adjustments are shrunk towards zero when there's little history, so three timed tasks nudge the answer and fifty mostly decide it. Details, numbers and limitations are in the **[model card](ml/MODEL_CARD.md)**.
- **Evaluated as it's used.** Each held-out user's tasks are replayed in order, and every prediction uses only earlier tasks. On 80 test users it cut the average miss from 36.8 to 26.2 minutes, against a noise floor of 24.7. It also beat each person's own median overrun (28.6) and did as well as gradient boosting.
- **Honest about its data.** It's trained on simulated users, because no real dataset exists. Suggestions appear only after 3 of your own timed tasks, the point where your record outweighs the population average.
- **Cheap and private.** No AI provider is involved: the API loads a 1 KB JSON file at startup, and each suggestion is one small query for your recent tasks plus a few lines of arithmetic. Nothing leaves the server, and it isn't tied to the coach's opt-in.
- **Kept in sync.** The Python pipeline writes the model and 29 test cases; a backend test holds the TypeScript implementation to them to 9 decimal places, and CI fails if the committed model doesn't match a fresh, deterministic training run. The API refuses to start with a model file that doesn't match its code.
- **Try it on your data:** download your data in Settings, then `cd ml && uv run growthtracker-ml evaluate-export growthtracker-export.json` scores the model on your own tasks, locally.

---

## Skip risk: how the model works

- **What it sees.** A block's time of day, weekday, length, how far ahead it was planned, how crowded that day is and whether it's linked to a goal. It also sees your own record as skip rates (overall, at that time of day, for that goal), each pulled towards a broader average until you have enough blocks for it to stand on its own.
- **Which blocks count.** Kept means ticked off or worked on with the focus timer; missed means marked skipped. Blocks never ticked either way are left out, because counting them as missed would flag everything for people who don't tick. A result counts once the block ended a day ago.
- **When it speaks.** After 6 blocks with a known result, and only at 50% risk or more. That's the lowest bar at which 2 in 3 flagged blocks were really missed in testing. Each label gives up to two plain reasons, taken from the parts of the score that push it up most.
- **Results.** On 80 unseen simulated people, ranking risky blocks above safe ones scored 0.72 AUC (0.78 is the best possible here), against 0.70 for each person's own skip rate and 0.57 for block details alone. Stated risks matched observed rates to within about 2 points on average.
- **In Plan my week.** The AI gets your keep rate by time of day and your realistic task durations. Each suggestion comes back with its risk, and likely misses start unticked. The [evaluation set](backend/evals) compares a plan's average risk with random placement.
- **Same safeguards as estimate suggestions:** simulated training data said plainly in the [model card](ml/SKIP_RISK_MODEL_CARD.md), parity tests against the Python, a CI check that the committed model matches a fresh run, and nothing leaving the server.

## Testing

| Suite | Command | What it covers |
|---|---|---|
| Backend integration (Jest + Supertest) | `cd backend && TEST_DATABASE_URL=postgresql://…/growthtracker_test npm test` | Auth and token rotation, access control between users (IDOR), validation, goals/tasks/tracking endpoints, rate limiting, proxy gate, time-zone maths, demo seed, password change/reset (hashed single-use links, rate limits), data export and account deletion, Row Level Security on every table, estimate suggestions (only your own finished, timed tasks; parity with the Python model), AI coach and features (opt-in, shared quotas, streaming, structured output validation, plan overlap and window rules, DST-safe times, schema/validator sync, the real OpenAI SDK against a fake server) |
| Frontend unit (Vitest + Testing Library) | `cd frontend && npm test` | API client session refresh, coach SSE parsing, data mappers, toast store, focus timer, dialog focus trap (incl. React StrictMode), password rules, safe rendering of coach text, estimate suggestions (waiting for typing to pause, staying hidden on errors) and the estimate field |
| ML (pytest + Ruff) | `cd ml && uv run pytest` | Feature and target limits, the closed-form offsets against statsmodels' own estimates, no use of later history when evaluating, conformal coverage, shrunken skip rates, batch features equal to the serving function, data export parsing, both notebooks running top to bottom; `uv run growthtracker-ml check` confirms the committed models match a fresh training run |
| AI evaluation set | `cd backend && npm run eval` | Journal retrieval (recall@8, MRR) and answers, and Plan my week scenarios; the fake provider checks the harness, `--provider openai` with your key measures quality ([details](backend/evals)) |
| End-to-end (Playwright + axe-core) | `cd frontend && npm run test:e2e` | Zero WCAG 2.1 AA violations on every page in light and dark mode, dialog keyboard behaviour, error toasts, skeletons, 404, delete confirmation, no React console warnings, coach chat (stream, stop, add a suggestion, opt out), weekly review, plan my week, milestone suggestions, estimate suggestions, change password, the emailed reset link end to end, data download, account deletion |

The backend tests run against a real Postgres database with pgvector available, whose name must end in `_test`; every table is truncated between suites. The suite sets that database's time zone to UTC+14, so SQL that only works in UTC fails in tests rather than in production. The E2E suite needs the API running with the demo seed (and, for the coach tests, `OPENAI_BASE_URL` pointing at the fake OpenAI server; for the reset-link test, `MAIL_PROVIDER=outbox` with `MAIL_OUTBOX_DIR` and the same folder in `E2E_MAIL_OUTBOX`) and starts the frontend itself (`API_ORIGIN` points it at the API; `E2E_CHANNEL=chrome` uses your installed Chrome instead of downloading Chromium). It changes the demo data, so re-run `npm run db:seed` before running it again.

`npm run test:e2e:pwa` runs `frontend/e2e/pwa/` against a production build, because the service worker doesn't run in development. It needs the API to have `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (any generated pair).

GitHub Actions runs all four suites, plus lint, type checks and production builds, on every push and pull request. The E2E job runs the API in production mode behind the Next.js proxy, the same setup as the live app.

---

## Deployment (Vercel + Supabase, free tier)

```
browser ──► growth-tracker-azure.vercel.app (Next.js) ──/api/*──► API on Vercel (Express) ──► Supabase Postgres
              adds x-proxy-secret and x-client-ip                  rejects requests without the secret
```

The app and the API are two Vercel projects from this repository: `frontend/` (Next.js) and `backend/` (Express, which Vercel runs as a single function from the default export of `src/app.ts`). Neither sleeps: a function that's been idle resumes in about a second.

The browser only ever talks to the Next.js app. `/api/*` is rewritten to the API, so the refresh cookie is first-party (`SameSite=Strict`). That matters because `vercel.app` is on the Public Suffix List: the app and the API are different sites, and a cookie set by the API would be cross-site for the app. The API refuses any request that doesn't carry the shared `API_PROXY_SECRET`, so it can't be called directly. Vercel replaces `X-Forwarded-For` on every hop, so the app also passes the visitor's IP in `X-Client-IP`, and the API trusts that header only on requests carrying the secret. Per-IP rate limits depend on it.

### 1. Database (Supabase)
1. Create a project in the **same region as the API** (`backend/vercel.json` uses Singapore, `sin1`, so pick Southeast Asia (Singapore), `ap-southeast-1`). Every request makes several API ↔ database round trips, so distance between them matters more than distance to you.
2. **Connect → ORMs → Prisma** gives two strings: the transaction pooler (port 6543) is `DATABASE_URL`, with `?pgbouncer=true` added; the session pooler (port 5432) is `DIRECT_URL`. Use the pooler hosts: Supabase's direct host is IPv6-only.
3. **If the database was created earlier with `prisma db push`**, mark the baseline as applied once from your machine: `DATABASE_URL=… DIRECT_URL=… npm run db:migrate:baseline`. Production deploys of the API apply every later migration during the build.

### 2. API (Vercel)
1. In Vercel choose **Add New → Project**, import the repository and set **Root Directory** to `backend`. Express is detected. `backend/vercel.json` sets the build command and the region.
2. Add these variables for **Production** only, so preview deployments can't reach the live database:
   - `DATABASE_URL` and `DIRECT_URL`: from step 1.
   - `NODE_ENV`: `production`.
   - `JWT_SECRET`, `JWT_REFRESH_SECRET` and `API_PROXY_SECRET`: three different values from `openssl rand -hex 32`. Keep `API_PROXY_SECRET` for step 3.
   - `DIGEST_CRON_SECRET`: one more `openssl rand -hex 32`, for the scheduled jobs (step 4).
   - `TRUST_PROXY`: `1`.
   - `CORS_ORIGIN`: the app's URL, e.g. `https://growth-tracker-azure.vercel.app`.
   - `DEMO_LOGIN_ENABLED`: `true`, and `SEED_TIMEZONE`: `Europe/Dublin`, for **Try the demo**.
   - Optional: `OPENAI_API_KEY` for the coach ([AI](#ai-coach-how-it-works)), mail ([Email](#email-password-reset)), `SENTRY_DSN` ([Monitoring](#monitoring)) and push keys ([Phone app](#phone-app)).
3. Deploy. The build runs `prisma generate`, and on production deploys also `prisma migrate deploy`. Open `<API URL>/health`: it should answer `{"status":"OK","database":"up",…}`.
4. Under **Settings → Deployment Checks**, require the `Backend` CI job, so a deploy goes live only after CI passes.

Vercel reads environment variables when a deployment starts, so **redeploy after changing any of them**.

### 3. App (Vercel)
1. In Vercel choose **Add New → Project**, import the repository and set **Root Directory** to `frontend`. Next.js is detected.
2. Add these variables for **Production** only, so preview builds can't reach the live API:
   - `API_ORIGIN`: the API's URL from step 2, with no trailing slash.
   - `API_PROXY_SECRET`: the same value as on the API.
   - `NEXT_PUBLIC_DEMO_LOGIN`: `true`, to show **Try the demo**.
   - `NEXT_TELEMETRY_DISABLED`: `1`.
   - Optional: `NEXT_PUBLIC_SENTRY_DSN` ([Monitoring](#monitoring)) and `NEXT_PUBLIC_SITE_URL` (a custom domain; the project's production URL is used otherwise).
3. Deploy. Then, under **Settings**, set the function region to Singapore (`sin1`), next to the API, and Node.js to 22. `API_ORIGIN` and the `NEXT_PUBLIC_*` values are read at build time, so redeploy after changing any of them.
4. Under **Settings → Deployment Checks**, require the `Frontend` and `End-to-end` CI jobs.
5. Set `CORS_ORIGIN` on the API to the app's URL (step 2), and redeploy the API.

To check client IPs, call `/api/health` on the app a few times and watch the `RateLimit-Remaining` header: it should go down by one each time, also when the request carries a made-up `X-Forwarded-For` or `X-Client-IP` header.

### 4. Scheduled jobs (GitHub Actions)
The API only runs while it's handling a request, so GitHub Actions calls it on a schedule. Under **Settings → Secrets and variables → Actions** on GitHub:
- Variables: `API_URL` (the API's URL) and `APP_URL` (the app's URL), both with no trailing slash.
- Secret: `DIGEST_CRON_SECRET`, the same value as on the API.

Then run **Actions → Demo reset → Run workflow** once, which creates the demo account. After that:
- `demo-reset.yml` rebuilds the demo account (`demo@growthtracker.dev` / `demo-password-1`) every day, so its data stays dated around "today" and visitors' changes are undone. Only the demo user is touched.
- `uptime.yml` checks the API and the app every six hours ([Monitoring](#monitoring)).
- `digests.yml` sends notifications once you turn them on ([Phone app](#phone-app)).

### Free-tier notes
- Vercel's Hobby plan includes 4 hours of active CPU, 360 GB-hours of function memory and 1 million function invocations a month, shared by both projects. Time spent waiting on the database or OpenAI doesn't count as CPU. Going over pauses the account until you act, so check **Usage** now and then.
- Hobby is for personal, non-commercial projects.
- Rate-limit counters live in each function instance's memory. At this app's traffic that's one instance; under a burst spread over several, each starts its own count.
- Supabase pauses a free project after a week without activity. The uptime checks query the database, which helps.

### Email (password reset)
Without email, everything works except **Forgot password**, which then says reset by email isn't set up. To turn it on, pick a provider and set three variables on the **growthtracker-api** service:

| | Brevo (recommended to start) | Resend |
|---|---|---|
| Domain needed? | No: verify one sender address (your Gmail works) | Yes, to email anyone but yourself |
| Free tier | 300 emails/day | 3,000/month |
| `MAIL_PROVIDER` | `brevo` | `resend` |
| `MAIL_API_KEY` | Brevo → **SMTP & API → API keys** | Resend → **API Keys** |
| `MAIL_FROM` | The verified sender address | An address on your verified domain |

Links in emails use `APP_URL`, which defaults to the first `CORS_ORIGIN` (the app's URL), so there is nothing else to set. Locally with `MAIL_PROVIDER=none`, the API prints the reset link in its log instead of sending it.

### Monitoring
**Is it up?** `.github/workflows/uptime.yml` checks the live app every six hours, and GitHub emails you if a check fails. It needs the repository variables `API_URL` and `APP_URL` ([Deployment, step 4](#4-scheduled-jobs-github-actions)), and also runs by hand from **Actions → Uptime → Run workflow**.

- It calls `/health` on the API, then `/api/health` on the app. The second goes through the proxy, so it proves the app, the shared secret, the API and the database all work together.
- Each check runs a database query, which helps keep Supabase from pausing a quiet free project. Supabase doesn't guarantee a set amount of activity is enough, so opening the app now and then helps too.
- GitHub turns off scheduled workflows after 60 days without repository activity, and emails you first.

**What broke?** Unexpected errors go to [Sentry](https://sentry.io) when a DSN is set; otherwise they stay in the logs. To turn it on:

1. Create a free Sentry account. Choose the EU region if you'd like the data in Europe.
2. Create two projects: **Express** for the API and **Browser JavaScript** for the app.
3. Add each project's DSN on Vercel: `SENTRY_DSN` on the API project, `NEXT_PUBLIC_SENTRY_DSN` on the app project. Redeploy both afterwards.

What's sent is deliberately small: a stack trace, the page or API path, and the request ID that links to the logs. Request bodies, headers, cookies, query strings, IP addresses and breadcrumbs are never sent, because they can hold passwords, reset links and journal entries. Expected errors, such as failed validation or a dropped connection, aren't reported. Browser error tracking adds 30 KB, loaded separately after the page, and nothing at all without a DSN.

### Quick Capture
It's a set of rules in `frontend/src/lib/captureParser.ts`, not AI, so it's instant, free, works offline, and your text stays on your device.

| Type | Examples |
|---|---|
| Day | `today`, `tonight`, `tomorrow`, `friday`, `next friday`, `in 3 days`, `next week`, `12 nov`, `Nov 12th`, `2026-12-01` |
| Time | `6pm`, `6:30pm`, `18:00`, `at 7`, `noon`, `9-11am`, `from 9 to 11`, `tomorrow morning` |
| Length | `for 45 min`, `for 2h`, `1h30`, `for half an hour` |
| Deadline | `by friday`, `due 3 dec` |
| Details | `!high`, `low priority`, `#tag`, `@goal` |

- A time makes it a time block, and anything else is a task. Start with `task:` or `block:` to choose.
- `by` and `due` always make a task with a deadline, even with a time.
- A length with no time becomes the task's estimate.
- `at 7` on its own means the next sensible 7: 1 to 6 are afternoon, and 7 to 12 are morning unless that's already gone today.
- Short day names like `sun` and `sat` only count after a word like `on` or `next`, or before a time, so "sit in the sun" stays a title. Whole day names always count, so wrap words in quotes to keep them: `watch "Friday Night Lights"`.
- Number-only dates like `12/11` are ignored, because they mean different days in different countries.

### Calendar link
**Settings → Calendar** gives you a private link to a read-only iCalendar feed: time blocks from 30 days ago to 180 days ahead, plus open tasks with due dates as all-day events. Skipped and rescheduled blocks are left out.

- The link goes straight to the API, because calendar apps can't send the app proxy's secret.
- Calendar apps refresh on their own timing, from about an hour to a day, so changes aren't instant.
- Calendar apps can't sign in, so **the link itself is the password**. It's kept out of the logs and error reports. **Replace link** makes the old one stop working, and so does **Sign out everywhere**, changing your password, or deleting your account. After those, turn it on again and re-add it to your calendars.

### Phone app
**Offline** needs no setup. A service worker (`frontend/public/sw.js`) keeps the app's pages and files on the device, and the plan is saved in the browser's own storage.

- **What's saved:** your goals, tasks, time blocks and habits for 14 days. Reviews and coach conversations stay on the server, and the shared demo account isn't saved at all.
- **What works offline:** viewing your plan, and ticking off habits, tasks, subtasks and time blocks. Anything else, such as creating a task, says it needs a connection.
- **Check-ins can't get lost.** Each is written to the device before anything is sent. It goes when the app is open and online, because iPhones don't let web apps sync in the background. If you change something twice, the newest choice wins; if the item was deleted elsewhere, the app says so.
- **Signing out** removes everything saved on the device, and asks first if any check-ins haven't synced. It needs a connection, because only the server can end the session.

**Notifications** are off until you set them up:

1. On your computer, run `npx web-push generate-vapid-keys`, and `openssl rand -hex 32` for a shared secret.
2. On Vercel, add to the API project: `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, then redeploy it. `DIGEST_CRON_SECRET` is already set ([Deployment, step 2](#2-api-vercel)).
3. On GitHub, under **Settings → Secrets and variables → Actions**, add the variable `DIGESTS_ENABLED` set to `true` (`API_URL` and the `DIGEST_CRON_SECRET` secret are already there from [Deployment, step 4](#4-scheduled-jobs-github-actions)).
4. On your phone, open **Settings → Notifications → Turn on notifications**, then **Send a test**. On iPhone and iPad, GrowthTracker must be on your Home Screen first (Safari → Share → Add to Home Screen).

How it works and what to expect:

- The API only runs while it's handling a request, so it can't keep its own timer. `.github/workflows/digests.yml` calls it every half hour and it sends whatever's due.
- GitHub can run scheduled jobs late, so digests can be a few minutes late or more at busy times. A digest still goes out up to two hours after its time, then it's skipped. Each one is sent at most once a day, and days with nothing to report stay quiet.
- Messages are encrypted for the device, so the push services can't read them. They can show task and habit names on your lock screen.
- Signing out stops notifications on that device. **Sign out everywhere**, changing your password and deleting your account stop them on all devices.

---

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Register a new user |
| POST | `/api/auth/login` | Log in and receive tokens |
| POST | `/api/auth/logout` | Log out |
| POST | `/api/auth/refresh` | Exchange the refresh cookie for a new access token (rotates the cookie) |
| POST | `/api/auth/logout-all` | Revoke every session of the current user (not on the shared demo) |
| PUT | `/api/auth/password` | Change password (current password required); signs out other devices |
| POST | `/api/auth/password/forgot` | Email a reset link (same answer whether or not the account exists) |
| POST | `/api/auth/password/reset` | Set a new password from a reset link, and sign in |
| DELETE | `/api/auth/account` | Delete the account and all its data (password required) |
| GET | `/api/users/me/export` | Download everything stored about the user (JSON) |
| GET/PUT | `/api/push/settings` | Whether push is available, and the digest times |
| POST/DELETE | `/api/push/subscriptions` | Register / remove this device for notifications |
| POST | `/api/push/test` | Send a test notification to your devices |
| GET/POST/DELETE | `/api/calendar` | Read, create or replace, and turn off the private calendar link |
| GET | `/calendar/:token.ics` | The calendar feed (the token is the credential) |
| POST | `/internal/digests/run` | Send the digests that are due (scheduled job, needs `DIGEST_CRON_SECRET`) |
| POST | `/api/auth/demo` | Sign in to the seeded demo account (when `DEMO_LOGIN_ENABLED=true`) |
| GET | `/api/auth/me` | Get current user |
| GET/POST | `/api/goals` | List / create goals |
| GET/PUT/DELETE | `/api/goals/:id` | Get / update / delete a goal |
| POST | `/api/goals/:id/milestones` | Add a milestone (returns the goal with recalculated progress) |
| PUT/DELETE | `/api/milestones/:id` | Update / delete a milestone |
| GET/POST | `/api/tasks` | List / create tasks |
| POST | `/api/tasks/repeating` | Create one task per due date, up to 100, as a series |
| GET/PUT/DELETE | `/api/tasks/:id` | Get / update / delete a task (incl. full subtask list and tags). `?scope=upcoming` also changes the unfinished ones after it in its series. On PUT, `repeatDates` sets when this task and the ones after it are due |
| PATCH | `/api/tasks/:id/subtasks/:subtaskId` | Toggle or rename one subtask |
| GET/POST | `/api/schedules` | List / create schedule activities |
| POST | `/api/schedules/bulk` | Create up to 200 blocks at once (recurring schedules) |
| GET/PUT/DELETE | `/api/schedules/:id` | Get / update / delete an activity (`?scope=upcoming` and `repeatDates`, as for tasks) |
| GET/POST | `/api/habits` | List habits (with the last year of completions) / create |
| GET/PUT/DELETE | `/api/habits/:id` | Get / update / delete a habit |
| POST | `/api/habits/:id/complete` | Log a habit completion for today |
| GET | `/api/reflections` | List daily reviews (default: last year) |
| PUT | `/api/reflections/:date` | Save the review for a day (YYYY-MM-DD) |
| POST | `/api/reflections/import` | One-time import of reviews stored by older app versions |
| GET/POST | `/api/focus-sessions` | List / record focus sessions |
| PUT | `/api/users/profile` | Update user profile |
| GET | `/api/coach` | Coach status, opt-in, today's usage and recent conversation |
| PUT | `/api/coach/settings` | Turn the coach on or off |
| POST | `/api/coach/messages` | Send a message; the reply streams as Server-Sent Events |
| DELETE | `/api/coach/messages` | Clear the conversation |
| POST | `/api/coach/messages/:id/suggestions/:suggestionId/apply` | Add a suggested task, block or habit |
| GET/POST | `/api/ai/weekly-review` | Saved review for a week (`?weekStart=`) / write or rewrite it |
| POST | `/api/ai/week-plan` | Propose time blocks for this or next week within a daily window |
| POST | `/api/ai/goals/:id/milestones` | Suggest milestones for a goal |
| POST | `/api/journal/search` | Find daily review notes by keyword (free, no AI) |
| POST | `/api/journal/ask` | Answer a question from the journal, streamed as Server-Sent Events |
| GET | `/api/skip-risk` | Skip risk for upcoming blocks (`?startDate=&endDate=`, default the next 14 days, at most 31), from your own record |
| GET | `/api/estimates` | How long a task like this usually takes you (`?minutes=&priority=&subtasks=&hasDueDate=&goalId=`), from your own timed tasks |
| GET | `/api/analytics/overview` | Analytics summary |
| GET | `/api/analytics/goal-progress` | Per-goal progress analytics |
| GET | `/api/analytics/weekly-trends` | Weekly task and habit trends |
| GET | `/api/analytics/time-allocation` | Time spent per goal |

---

## Environment Variables

### Backend

| Variable | Description | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | — |
| `DIRECT_URL` | Direct (non-pooled) connection used by migrations | — |
| `JWT_SECRET` | Secret for access tokens (min. 32 chars) | — |
| `JWT_REFRESH_SECRET` | Secret for refresh tokens (min. 32 chars, must differ) | — |
| `TRUST_PROXY` | Reverse-proxy hops in front of the API (`1` on Vercel) | `0` |
| `API_PROXY_SECRET` | Shared with the frontend; when set, only proxied requests are served. Required in production | — |
| `RATE_LIMIT_MAX_REQUESTS` | API requests per IP per window (15 min) | `600` |
| `AUTH_RATE_LIMIT_MAX` | Failed login/register attempts per IP per window | `10` |
| `PORT` | Server port | `5000` |
| `NODE_ENV` | Environment (`development` / `production`) | `development` |
| `CORS_ORIGIN` | Allowed frontend origins (comma-separated) | `http://localhost:3000` |
| `BCRYPT_ROUNDS` | bcrypt hashing rounds | `12` |
| `DEMO_LOGIN_ENABLED` | Allow **Try the demo** (signs in to the seeded demo account) | `false` |
| `MAIL_PROVIDER` | `none`, `brevo` or `resend` (`outbox` writes emails to files, for tests) | `none` |
| `MAIL_API_KEY` / `MAIL_FROM` | Provider API key and verified sender address | — |
| `MAIL_FROM_NAME` | Sender name in emails | `GrowthTracker` |
| `SENTRY_DSN` | Reports unexpected errors to Sentry | — |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Keys for push notifications (`npx web-push generate-vapid-keys`) | — |
| `VAPID_SUBJECT` | Contact for push services (`mailto:` or `https://`) | the app's URL |
| `DIGEST_CRON_SECRET` | Lets the scheduled job trigger digests | — |
| `APP_URL` | App URL used in email links | first `CORS_ORIGIN` |
| `PASSWORD_RESET_RATE_LIMIT_MAX` | "Forgot password" requests per IP per window | `5` |
| `OPENAI_API_KEY` | Enables the AI coach (server-side only) | — |
| `OPENAI_MODEL` | Model for the coach | `gpt-6-luna` |
| `OPENAI_EMBEDDING_MODEL` | Model for finding journal notes by meaning (changing it re-indexes notes as they're next used) | `text-embedding-3-small` |
| `OPENAI_REASONING_EFFORT` | `none` / `low` / `medium` / `high` | `low` |
| `AI_MAX_OUTPUT_TOKENS` | Token ceiling per reply | `1500` |
| `AI_DAILY_LIMIT` / `AI_DEMO_DAILY_LIMIT` / `AI_GLOBAL_DAILY_LIMIT` | AI requests per user per day / for the demo account / across all users per UTC day | `20` / `30` / `500` |

### Frontend

| Variable | Description | Default |
|---|---|---|
| `API_ORIGIN` | Where `/api/*` is forwarded (read at build time) | `http://localhost:5000` |
| `API_PROXY_SECRET` | Sent to the API as `x-proxy-secret` on every proxied request | — |
| `NEXT_PUBLIC_API_URL` | Optional: call an API directly instead of through the proxy | `/api` |
| `NEXT_PUBLIC_DEMO_LOGIN` | Show **Try the demo** on the sign-in page (build time) | — |
| `NEXT_PUBLIC_SITE_URL` | Public URL for link previews and the sitemap (Vercel's production URL is used if unset) | — |
| `NEXT_PUBLIC_SENTRY_DSN` | Reports browser errors to Sentry (build time) | — |

---

## License

MIT
