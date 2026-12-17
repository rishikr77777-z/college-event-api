# College Event & Registration Management System (REST API)

Node.js + Express + Sequelize. SQLite for local dev (zero setup), PostgreSQL in production.
Auth: JWT, bcrypt-hashed passwords (`bcryptjs`, the pure-JS bcrypt implementation, so no native build issues).

## 1. Run locally 
Requirements: Node.js 18+ (20 recommended).

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
npm run dev                 # or: npm start
```
API runs at http://localhost:3000. Health check: `/health`.
The admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env` is created on first start.
Run tests: `npm test`.

## 2. Roles
| Role | Can do |
|---|---|
| student | Sign up publicly, browse events, register/cancel, view **own** registrations |
| organizer | Create events; update/cancel/view attendees of **own** events only; dashboard |
| admin | Everything an organizer can do on **any** event + promote users (`PATCH /api/users/:id/role`) |

Public sign-up always creates a `student`. Log in as admin and promote someone to `organizer`.

## 3. API reference
Send `Authorization: Bearer <token>` on protected routes.

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | /api/auth/register | public | Student sign-up `{name,email,password}` |
| POST | /api/auth/login | public | Login → `{user, token}` |
| GET | /api/auth/me | any user | Current user |
| GET | /api/users | admin | List users |
| PATCH | /api/users/:id/role | admin | `{role: student\|organizer\|admin}` |
| POST | /api/events | organizer, admin | Create event |
| GET | /api/events | public | List/search (see filters) |
| GET | /api/events/:id | public | Event details + seats + registration status |
| PUT | /api/events/:id | owner organizer, admin | Update event |
| PATCH | /api/events/:id/cancel | owner organizer, admin | Cancel event |
| POST | /api/events/:id/register | student | Register |
| GET | /api/events/:id/registrations | owner organizer, admin | Attendees, totals, seats (`?search=name/email&status=registered\|cancelled\|all`) |
| GET | /api/organizer/dashboard | organizer, admin | Own events with registration totals |
| GET | /api/registrations/my | student | Own registrations (`?status=`) |
| DELETE | /api/registrations/:id | student (owner) | Cancel registration (until event starts) |

**Event body:** `{ title, description, venue, category?, date, registrationDeadline, capacity }` (dates in ISO 8601).
**List filters:** `q` (title), `category`, `date=YYYY-MM-DD` (UTC day), `when=upcoming|past`, `status=active|cancelled|all`, `page`, `limit`.
`registrationStatus` in responses is one of `open | full | closed | ended | cancelled`.

**Business rules enforced:** no duplicate registration (409), deadline passed (400), event full (409, checked inside a DB transaction with row lock on Postgres), event cancelled/ended, deadline ≤ event date, capacity ≥ 1 and never below current registrations, invalid UUIDs (400), unknown IDs (404), ownership checks (403).

### Quick demo
```bash
curl -X POST localhost:3000/api/auth/register -H 'Content-Type: application/json' \
  -d '{"name":"Asha","email":"asha@college.edu","password":"Passw0rd123"}'
curl -X POST localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@college.edu","password":"ChangeMe123"}'
curl 'localhost:3000/api/events?when=upcoming&q=workshop'
```

## 4. Environment variables
| Variable | Notes |
|---|---|
| `DATABASE_URL` | Postgres URL. Empty = local SQLite file |
| `DB_SSL` | `true` for hosts requiring SSL (Neon, Supabase, Heroku) |
| `JWT_SECRET` | **Required in production** (app refuses to start otherwise) |
| `JWT_EXPIRES_IN` | default `1d` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Seeds first admin |
| `CORS_ORIGIN` | Comma-separated frontend origins, or `*` |
| `PORT` | default 3000 (hosts set this automatically) |

Generate a secret: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

## 5. Deploy

### Option A: Docker Compose (any VPS / your own server)
```bash
cp .env.example .env
# edit .env: set JWT_SECRET, ADMIN_PASSWORD (and DB_PASSWORD optionally)
docker compose up -d --build
curl localhost:3000/health
```
Put Nginx/Caddy in front for HTTPS (e.g. Caddy: `yourdomain.com { reverse_proxy localhost:3000 }`).

### Option B: Render (free, easiest)
1. Push this folder to a GitHub repo.
2. Render dashboard → **New → Blueprint** → pick the repo (it reads `render.yaml`, creates Postgres + web service).
3. When prompted, enter `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
4. After deploy, your URL is `https://college-event-api.onrender.com` → test `/health`.
(Free-tier limits such as sleeping and database expiry change over time; check Render's current plans.)

### Option C: Railway / Fly.io / any Docker host
Create a PostgreSQL database, deploy this repo (the `Dockerfile` is detected), and set `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`. For external managed Postgres that needs SSL, add `DB_SSL=true`.

### Option D: Plain Node server (no Docker)
```bash
npm ci --omit=dev
NODE_ENV=production JWT_SECRET=... DATABASE_URL=... node src/server.js   # use pm2 to keep it running
```

## 6. Production notes
- Tables are created automatically on start (`sequelize.sync()`). For later schema changes, adopt Sequelize migrations.
- Auth routes are rate-limited (50 req / 15 min / IP); Helmet and CORS are enabled.
- Don't use SQLite on hosts with ephemeral disks, use Postgres.

## 7. Project structure
```
src/app.js          Express app, middleware, error handling
src/server.js       DB connect, table sync, admin seed, listen
src/models.js       User, Event, Registration (+ DB selection)
src/routes/         auth, users, events (+dashboard), registrations
src/middleware/     JWT auth + role authorization
test/api.test.js    End-to-end tests of all business rules
```
