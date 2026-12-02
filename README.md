# Brand Ledger — Shared Expenses & Partner Settlement

A full-stack web app for two business partners to track every expense of launching and running their clothing brand, see exactly what each partner has contributed against their 50% share, and settle up.

**Live site (GitHub Pages):** https://omarsamii98.github.io/brand-ledger/

## GitHub edition (free hosting, no server)

The same app also builds as a static site for **GitHub Pages**, with all data in a **private GitHub repository** (`brand-ledger-data`):

- `ledger.json` holds every expense, settlement, category and activity entry; `receipts/` holds uploaded receipts. Every save is a commit, so the data repo's history is a permanent, restorable audit trail.
- Partners sign in with **email + password**; no GitHub account is needed. Behind the scenes, one GitHub access key (limited to the data repo only) is stored in [`client/public/vault.json`](client/public/vault.json) **encrypted separately with each partner's password** (PBKDF2-SHA256 600k → AES-256-GCM), and decrypted in the browser on sign-in.
- The same ledger engine ([`shared/ledger.ts`](shared/ledger.ts)) and finance rules run in the browser. Simultaneous saves are detected by GitHub's file versioning and retried automatically. The other partner's changes appear within ~10 seconds.

**One-time setup (Partner 1, from this folder):**

```powershell
npm.cmd install
npm.cmd run github:setup
```

It opens GitHub to create the access key (choose *Only select repositories → brand-ledger-data*, *Contents: Read and write*), then asks for the brand name and both partners' names, emails and passwords, saves the data and publishes the site. Re-run it anytime to **change passwords or sign-in emails**; existing data is kept.

**Change one partner's password** (no GitHub key needed; asks for the current and new password):

```powershell
npm.cmd run change-password -- --email partner@example.com
```

Publish code changes with `npm.cmd run deploy:pages`. (`npm.cmd` avoids PowerShell's script-execution policy; `npm` works in other shells.)

**Security notes:** use strong passwords (at least 10 characters, enforced). The encrypted vault is public, so a weak password could be guessed offline, and that would expose only the data repo. If you ever suspect that, revoke the key in GitHub → Settings → Developer settings → Fine-grained tokens and re-run setup.

## Node server edition — quick start

Requires **Node.js 22.13+** (uses Node's built-in SQLite — no database server to install).

```powershell
npm install
npm run build
npm start
```

Open http://localhost:4000. On first launch you'll see **Set up your brand workspace**: enter the brand name and both partners' name, email and password. Setup can only happen once; after that the app only offers sign-in.

For development with hot reload (API on :4000, UI on :5173):

```powershell
npm run dev
```

## Features

| Area | What it does |
|---|---|
| **Dashboard** | Total brand expenses, each partner's contribution, fair share (total ÷ 2), the spec's balance table (paid / fair share / difference), a "who owes whom" banner, monthly trend, top categories, manufacturing vs. marketing |
| **Expenses** | Add / edit / view / delete; title, description, amount (EGP), payment date, category, paid by, notes, receipt attachments (PDF/images, 10 MB). Deletes are soft and can be restored |
| **Expense history** | Filter by partner, category, date range; search title/description/notes; sort by date, amount or recently added; CSV export of the filtered view |
| **Partner Settlement** | Who paid more / less, the exact amount to balance, record reimbursements (pre-filled with the outstanding amount), reimbursement history. Reimbursements **never** count as brand expenses |
| **Reports** | Date-range presets; by category, monthly trend by partner, partner comparison vs fair share, % paid by each partner, manufacturing vs marketing vs operations, complete chronological ledger; Excel (6 sheets) and CSV export |
| **Categories** | The 13 predefined clothing-brand categories plus custom ones; each has a cost group used in reports; archive instead of delete when in use |
| **Activity log** | Immutable audit trail of every change by either partner, with one-click restore for deleted expenses |
| **Real-time** | Both partners see changes instantly (Server-Sent Events), with a toast saying what the other partner changed, plus online/offline presence |
| **Settings** | Profile (name, email, phone, title, colour), password change, sign out other devices, brand name, backup download |

Responsive for desktop, tablet and mobile; follows the OS light/dark setting.

## Financial logic

All amounts are stored as integer piasters (1 EGP = 100) so totals never drift. The engine is one pure function, [`shared/finance.ts`](shared/finance.ts), recomputed from the database on every request, so balances are always correct after any add, edit or delete.

For each partner:

```
paid        = sum of brand expenses this partner paid
fairShare   = totalBrandExpenses / 2
difference  = paid − fairShare            (+ paid more, − paid less)
net         = difference + reimbursementsSent − reimbursementsReceived
```

- `net > 0`: the partner is owed money. `net < 0`: the partner owes money. The two nets always add up to zero.
- The suggested settlement is "the partner with negative net pays the other |net|".
- Reimbursements only change `net`. Total brand expenses, `paid` and `fairShare` are unaffected.
- An odd total leaves a half-piaster share. It's kept exact internally and treated as balanced, because half a piaster can't be paid.

**Spec example:** 70,000 / 30,000 → difference +20,000 / −20,000 → *Partner 2 owes Partner 1 20,000 EGP*. **Spec scenario (section 11):** five expenses totalling 50,000, 25,000 each → *Balanced*. Both are automated tests.

## Architecture

```
client/         React 19 + Vite + Tailwind v4 + TanStack Query + Recharts
  src/pages/    Dashboard, Expenses, Settlement, Reports, Categories, Activity, Settings, Login, Setup
server/         Express 5 API (TypeScript, run with tsx)
  routes/       auth, expenses (+attachments), settlements, categories, insights (summary/reports/activity/backups), exports
  db.ts         SQLite (node:sqlite, WAL mode) + versioned migrations
  realtime.ts   SSE hub for live sync and presence
shared/         finance engine + constants shared by server and client
tests/          finance unit tests + end-to-end API tests
data/           created at runtime: brand-ledger.db, uploads/, backups/  (git-ignored)
```

In production, a single Node process serves both the API (`/api/*`) and the built React app.

### Database schema

| Table | Purpose |
|---|---|
| `users` | The two partners (slot 1/2), scrypt password hash, profile, colour |
| `sessions` | Server-side sessions; only a SHA-256 of the cookie token is stored |
| `categories` | Predefined + custom; `cost_group` ∈ production / marketing / operations / other; `archived` |
| `expenses` | Brand expenses: `amount_cents > 0`, `paid_by`, `payment_date`, `version` (optimistic locking), soft delete |
| `attachments` | Receipt metadata; files are stored under `data/uploads` with random names |
| `settlements` | Partner→partner reimbursements (`from ≠ to`), soft delete. Kept separate from expenses |
| `activity_log` | Append-only audit trail with before/after JSON |
| `meta` | Brand name, etc. |

## Security

- scrypt password hashing; constant-time comparison; dummy hash on unknown emails (no user enumeration)
- HttpOnly, `SameSite=Strict` session cookie (set `COOKIE_SECURE=true` on HTTPS); 30-day sessions; password change signs out other devices
- Login rate limiting (10 attempts / 15 min per IP + email)
- Same-origin check on all state-changing requests; Helmet security headers and CSP
- Zod validation on every input; amounts parsed exactly (max 2 decimals, > 0); dates validated as real calendar dates
- Uploads restricted by type and size, stored under random names, served only to signed-in partners with a sandboxing CSP
- CSV/Excel exports neutralise spreadsheet-formula injection
- **Concurrent edits:** if both partners edit the same expense, the second save gets a clear "changed by your partner" conflict instead of silently overwriting

Optional `SETUP_TOKEN`: if you deploy to the internet before running setup, set this so nobody else can claim the workspace.

## Backups

- An automatic consistent snapshot (`VACUUM INTO`) is taken shortly after start and then every 24 h; the newest 14 are kept in `data/backups/`
- **Settings → Download backup now** gives either partner a fresh copy
- `npm run backup` writes a snapshot from the command line
- Receipt files live in `data/uploads/`. Back up the whole `data/` folder off-site, for example with a nightly sync to cloud storage

To restore, stop the app, replace `data/brand-ledger.db` with a backup file (and delete any `-wal`/`-shm` files next to it), then start the app again.

## Deployment

### Railway (ready to deploy)

The repo is ready for Railway: [`Dockerfile`](Dockerfile) builds the app and [`railway.json`](railway.json) sets the health check (`/api/health`), restart policy and app sleeping (which keeps usage inside the free plan's monthly credit). On Railway the app automatically:

- stores everything (database, receipts, backups) on the attached **volume** (`RAILWAY_VOLUME_MOUNT_PATH`)
- turns on Secure cookies and trusts Railway's HTTPS proxy
- logs a loud warning if no volume is attached, because data would then be lost on redeploy

Redeploy after code changes (from this folder; `npx.cmd` avoids PowerShell's script policy):

```powershell
npx.cmd -y @railway/cli@latest up --detach
```

`SETUP_TOKEN` is set as a Railway variable so only you can complete the one-time setup screen. Free plan: 0.5 GB volume and $1/month of credit; the app sleeps when nobody has it open and wakes on the next visit (first load takes a few seconds).

### Other hosts

The app needs a **persistent disk** (SQLite file plus receipts), so deploy it as a long-running Node service, not as serverless functions. Good options:

- A small VPS (Hetzner, DigitalOcean, Lightsail) behind Caddy or nginx with HTTPS
- Railway, Render or Fly.io with a mounted volume pointed at by `DATA_DIR`

Use these settings:

```
npm ci && npm run build      # build
npm start                    # run
COOKIE_SECURE=true TRUST_PROXY=true DATA_DIR=/var/data SETUP_TOKEN=<random>
```

See [.env.example](.env.example) for all options.

## Scripts

| Command | |
|---|---|
| `npm run dev` | API + UI with hot reload |
| `npm run build` | Build the UI into `client/dist` |
| `npm start` | Production server (API + UI) on `PORT` (default 4000) |
| `npm test` | Finance unit tests + end-to-end API tests |
| `npm run typecheck` | TypeScript check of server, client and tests |
| `npm run backup` | Write a database snapshot |
| `npm run reset-password -- <email> <new-password>` | Reset a partner's password from the server |
