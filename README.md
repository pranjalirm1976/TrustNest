# TrustNest

**A PG (paying guest) discovery and management platform that helps students judge a PG before they move in.**

[Live site](https://trust-nest-one.vercel.app) · Built by [Pranjali More](https://github.com/pranjalirm1976)

Finding a PG usually means trusting photos and a phone call. TrustNest gives each property a TrustScore built from verified resident reviews, daily food ratings and how fast complaints are resolved, and gives owners one place to run rooms, beds, rent and complaints.

## Features

**For people looking for a PG**
- Search PGs by location and see each property's TrustScore, rooms, beds and amenities
- See the last 7 days of meals a PG actually served, with resident ratings
- Sign in with email and password or Google, and book a bed

**For residents**
- Raise a complaint that gets a 24-hour deadline, shown as Safe, Due soon, Overdue or Resolved, and chat with the owner on it
- Rate daily meals, pay rent and see payment history
- Notifications for payments, complaint replies and announcements

**For owners**
- Manage floors, rooms and beds, each bed Available, Occupied or Under maintenance
- Publish daily menus with photos
- Track expected against collected rent, record cash or bank payments, export payment history as CSV
- Analytics: revenue and collection trends, occupancy and complaint resolution times

**For the platform**
- Super Admin and inspector roles, property flags, and an audit log of every TrustScore recalculation

## How the TrustScore works

The score runs from 0 to 5 and is calculated in ([`src/lib/trust-score.ts`](src/lib/trust-score.ts)):

| Input | Effect |
|---|---|
| Average verified resident review | 60% weight |
| Average daily food rating | 20% weight |
| Each complaint not resolved within 24 hours | −0.15 |
| Each active safety or audit flag | −0.25 |

Every recalculation is stored in `TrustScoreLog` with the inputs that produced it.

## Tech stack

| Area | Tools |
|---|---|
| App | Next.js 16 (App Router, Server Actions), React, TypeScript |
| Styling and charts | Tailwind CSS, Recharts, Lucide icons |
| Data | PostgreSQL with Prisma ORM (hosted on Supabase) |
| Auth | NextAuth with credentials and Google sign-in, bcrypt password hashing, role checks in middleware and in every server action |
| Deployment | Vercel; Dockerfile and docker-compose for running elsewhere |
| Tests | Security and logic tests in [`tests/`](tests/) (login, permissions, data exposure, booking, OTP, inventory allocation), run with `npx tsx` |

## Project structure

```text
prisma/            Database schema and seed scripts
src/actions/       Server actions: bookings, complaints, payments, food, rooms, reviews, notifications
src/app/           Pages: public search and PG pages, /tenant, /admin, /owner, /super-admin
src/components/    UI for each portal
src/lib/           Auth, permissions, TrustScore, 24-hour complaint deadlines, uploads
tests/             Security and logic tests
```

## Run it locally

### 1. Prerequisites
- **Node.js** 20 or newer
- A PostgreSQL database (local, Docker or Supabase)
- **npm** or **yarn** / **pnpm**

### 2. Installation & Setup

1. **Clone the repository**:
   ```bash
   git clone https://github.com/pranjalirm1976/TrustNest.git
   cd TrustNest
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure Environment Variables**:
   Copy the `.env.example` file to `.env`:
   ```bash
   cp .env.example .env
   ```
   *Minimum `.env` for local development. The app has no built-in fallback for these values:*
   ```env
   DATABASE_URL="<your development Postgres URL>"
   DIRECT_URL="<direct URL of the same database>"
   NEXTAUTH_SECRET="<output of: openssl rand -base64 32>"
   NEXTAUTH_URL="http://localhost:3000"
   NODE_ENV="development"
   ```

4. **Initialize Database & Seed Sample Data** (the seed deletes all existing data, so only run it on a development database):
   ```bash
   npx prisma db push
   npm run db:seed
   ```

5. **Start the Development Server**:
   ```bash
   npm run dev
   ```

6. Open your browser and navigate to `http://localhost:3000`.

---

## Demo login

Two demo accounts can be opened with the one-click buttons on the login pages. No password is needed:

| Role | Account | Where |
| :--- | :--- | :--- |
| **Resident** | `priya.sharma@gmail.com` | `/tenant/login` |
| **Property Owner** | `rajesh@emeraldelite.com` | `/admin/login` |

There is no demo login for Super Admin or Inspector. Passwords that were ever published in this repository are refused at login. To set a new one for an existing account, check which database `DATABASE_URL` points to, then run:

```bash
npx tsx scripts/reset-password.ts list
npx tsx scripts/reset-password.ts reset someone@example.com
```

Login security tests (these never connect to a database):

```bash
npx tsx tests/login-security.test.ts
```

---

## Build and type-check

```bash
npx tsc --noEmit
npm run build
```

## Security

- Middleware redirects anyone not signed in away from the resident, owner and admin portals.
- Every server action checks the session again and checks that the user owns the record before changing it.
- Server actions return only the fields a page needs; a test fails if a query loads a full user record.
- Passwords are hashed with bcrypt.
