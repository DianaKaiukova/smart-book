# SmartBook

Campus room booking for the AAU Klagenfurt Nordtrakt (building N), with **live
occupancy** so booked-but-empty rooms get freed up, a **teacher/student timetable**
(recurring classes + enrolment), an **AI study planner**, and an **AI booking
assistant**.

**🔗 Live demo:** https://smart-book-bxu8.vercel.app
Demo logins are in [Demo accounts](#demo-accounts).

## Stack

Next.js 16 (App Router, Cache Components) · TypeScript · Tailwind v4 · Prisma 7 +
**PostgreSQL** (Neon) · Auth.js v5 (credentials) · Zod 4 · OpenAI SDK · Vitest

## Getting started

Uses Postgres everywhere (local and prod). A free [Neon](https://neon.tech)
project is the easiest local database — put its connection string in `DATABASE_URL`.

```bash
npm install                 # also runs `prisma generate`
cp .env.example .env        # then fill in DATABASE_URL + AUTH_SECRET (see below)
npx prisma db push          # create the schema in your database
npm run db:seed             # rooms, demo users (incl. a teacher), demo bookings
npm run dev                 # http://localhost:3000
```

### Environment

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (Neon **pooled** URL for serverless) |
| `AUTH_SECRET` | Auth.js secret (`npx auth secret`) |
| `OPENAI_API_KEY` | Enables SmartBookBot (optional) |
| `OPENAI_MODEL` | Default `gpt-5-mini` |
| `OCCUPANCY_SOURCE` | `sim` (default) or `board` |
| `OCCUPANCY_INGEST_KEY` | Shared key for `POST /api/occupancy` |
| `GHOST_AFTER_MINUTES` | Minutes a booked room may sit empty before it's flagged (default 2) |
| `CAMPUS_TZ` | Timezone for recurring class schedules (default `Europe/Vienna`) |
| `SEED_*_PASSWORD` | Passwords for the seeded accounts (see `.env.example`) |

## Roles & features

- **Students** book rooms (now or a future slot), run recurring study meetings, and
  get an **AI study planner** that fills the gaps around their classes.
- **Teachers** create courses, schedule a weekly class for the whole semester
  (rooms auto-booked), and manage the enrolment roster by email.
- **Admins** (facilities) get a dashboard to reclaim ghost bookings and manage rooms.
- **Live occupancy** (simulator or a real board) drives **ghost-booking detection**,
  **auto check-in**, and **squatter** flags.

## Demo accounts

Create your own account from the sign-up page (choose **student** or **teacher**)
— or, to jump straight in, use one of the seeded demo logins:

| Role | Email | Password |
| --- | --- | --- |
| Teacher | `teacher@smartbook.dev` | `teacher1234!` |
| Student | `student@smartbook.dev` | `student1234!` |

`npm run db:seed` creates these two accounts; their passwords live in
[`prisma/seed.ts`](prisma/seed.ts) and can be overridden with the matching
`SEED_*_PASSWORD` before a private deploy.

## Pages

- `/` floor view · `/rooms/[id]` room detail + booking · `/bookings` my bookings
- `/calendar` your classes, meetings and bookings · `/planner` AI study planner (students)
- `/teach`, `/teach/[courseId]` courses, scheduling and rosters (teachers)
- `/admin`, `/admin/rooms` admin dashboard and room editor
- `/door/[id]` public door kiosk display
- **SmartBookBot** is docked on every page (write actions require confirmation)

## Live occupancy board integration

Set `OCCUPANCY_SOURCE=board` and have a board POST events (single object or array)
to `/api/occupancy` with header `x-occupancy-key: <OCCUPANCY_INGEST_KEY>`:

```json
{ "roomId": "N.0.15", "source": "board", "ts": "2026-01-01T10:00:00Z",
  "occupied": true, "peopleCount": 2, "noiseDb": 55 }
```

Returns `202 { "accepted": n, "unknownRooms": [] }`. Rooms with no signal for 60 s
are treated as offline and never flagged as ghosts.

Two board integrations live under [`boards/`](boards/):
- [`boards/infineon/`](boards/infineon/README.md) — **PSOC Edge E84** (Infineon) relay/bridge + camera-observation integration.
- [`boards/velxio/`](boards/velxio/README.md) — **Velxio XIAO ESP32-S3** camera + mic integration.

### Velxio camera setup

The **XIAO ESP32S3 Sense** runs a FOMO person detector and writes
`SMARTBOOK_VELXIO` observations to Serial Monitor. This firmware reports
detected people only.

You can download the Edge Impulse FOMO model from this link:
<https://studio.edgeimpulse.com/public/121370/latest>.

Go to **Clone this project**. Then go to **Deployment** and set **Arduino library**
as the **Deployment target** and **TensorFlow Lite** as the **inference engine**,
also choose **Quantized(int8)** for **Model Optimizations and performance**, then
download the **.zip** file.

1. Install Arduino CLI and have the Edge Impulse Arduino library ZIP ready.
   The build expects the library to contain `Person_detection_FOMO_inferencing.h`.
   From the SmartBook repo root, run:

   ```bash
   bash boards/velxio/fomo/build.sh "/path/to/model-library.zip" reference
   ```

   The script installs the ESP32 Arduino core if needed and builds the
   plain-C inference variant. Keep the model ZIP, extracted library, and
   generated firmware out of Git.

2. Select **XIAO ESP32S3 Sense** in Velxio. Use **File → Upload firmware** to
   load `SmartBookFOMO.ino.merged.bin` from `boards/velxio/fomo/build/reference/`.
   Turn on **Camera**, click **Run**, and keep **Serial Monitor** visible at
   **115200 baud**.

3. To send readings to SmartBook, use a server running with
   `OCCUPANCY_SOURCE=board`. Install Playwright for Python, set
   `OCCUPANCY_INGEST_KEY` in your terminal to the server's configured value,
   and run the relay from the repo root:

   ```bash
   export SMARTBOOK_URL="https://smart-book-bxu8.vercel.app"
   python3 boards/velxio/velxio_live.py --room N.0.56
   ```

   Run Velxio in the Chrome window opened by the relay. **HTTP 202** in the
   terminal confirms SmartBook accepted a reading. Step into and out of view
   and check the room status.

## Scripts

`npm run dev` · `build` · `lint` · `typecheck` · `test` · `db:push` · `db:seed` · `db:reset` *(reset = push + seed)*
