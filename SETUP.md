# Luma setup

Two cases: a **new install** (empty Supabase project) or **updating a deployment that is already live** on Vercel. Pick the one that fits.

You need: a Supabase project, a Vercel project connected to your GitHub repo, and Node 22 or newer if you want to run it locally.

---

## A. Updating the deployment that is already live

Order matters: **database first, then code.** If the code goes out first, the new pages show errors until the tables exist.

### 1. Find out which migrations your database already has
In Supabase, open **SQL Editor** and run:

```sql
select
  to_regclass('public.cards')           is not null as has_0013_library,
  to_regclass('public.target_results')  is not null as has_0014_study_tools,
  to_regclass('public.journal_entries') is not null as has_0015_journal,
  to_regproc('public.flash_outline')    is not null as has_0016_outline;
```

### 2. Run what is missing, in order, one file at a time
Paste each file from `supabase/migrations/` into a new query and **Run**. Skip any that show `true` above.

| File | Adds |
| --- | --- |
| `0013_library.sql` | Flashcards, notes, tests stored on the server |
| `0014_study_tools.sql` | Flashcard chapter filter, Targets (topics, results, grades) |
| `0015_journal_and_goals.sql` | Journal, practice goals (mocks, past papers, flashcard level) |
| `0016_flash_outline.sql` | Flashcards sorted chapter → topic, with counts |

Run each file once. Running one twice fails with "already exists", so skip any that the check above shows as present. If your database is older than `0013`, also run the earlier numbered files you are missing (`0012_planner.sql` and below), lowest first.

Do **not** paste `setup.sql` into a database that already has data. It is the full install for an empty project and will fail on the first table that exists.

### 3. Put the code in your repo
Unzip the new version over a clone of your repo, then check what changed before you commit:

```bash
git checkout -b luma-update
# copy the new files over the clone (keep your .git folder, and do not copy node_modules or .next)
git status
git diff --stat
git add -A && git commit -m "Targets, journal, master topics, day overrides, study mix"
git push -u origin luma-update
```

Vercel builds a **preview URL** for the branch. Open it, go through the checklist in section C, and then merge to `main` to release.

No new environment variables are needed.

---

## B. New install (empty Supabase project)

### 1. Supabase
1. Create a project at <https://supabase.com>.
2. **SQL Editor → New query**, paste the whole of `supabase/setup.sql`, **Run**. It contains every migration, `0001` to `0016`.
3. **Project Settings → API**: copy the *Project URL* and the *anon public* key.
4. Optional: **Authentication → Providers → Email → turn off "Confirm email"** for the simplest sign-up.
5. **Database → Replication**: check that `room_participants` and `group_rooms` are enabled for Realtime.

### 2. GitHub
```bash
git init && git add . && git commit -m "Luma"
git branch -M main
git remote add origin <your repo URL>
git push -u origin main
```

### 3. Vercel
1. **Add New → Project**, import the repo (Next.js is detected automatically).
2. Add the environment variables below, then **Deploy**.

| Variable | Needed | Value |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase *Project URL* |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase *anon public* key |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | optional | Same OAuth client ID as Google sign-in (one-click Meet links) |
| `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_API_TOKEN` | optional | Voice behind strict networks (server side only) |

**Never add the Supabase `service_role` key anywhere.** Luma does not use it. Everything the browser does goes through the anon key, row-level security and validated database functions.

### 4. Tell Supabase your site URL
**Authentication → URL Configuration**: set *Site URL* to your Vercel URL, and add `https://<your-domain>/**` (and `http://localhost:3000/**` for local work) to *Redirect URLs*. Login redirects fail without this.

### 5. Google sign-in (optional)
1. Google Cloud Console → **APIs & Services → OAuth consent screen** (External) → **Credentials → Create credentials → OAuth client ID → Web application**.
2. *Authorized redirect URI*: `https://<PROJECT-REF>.supabase.co/auth/v1/callback`.
3. Paste the Client ID and secret into **Supabase → Authentication → Providers → Google**, enable, save.

---

## C. Check that it works

Sign in, then go through this list. It takes about ten minutes.

1. **Exams**: create an exam with a date. Its card shows "Log test results to see your forecast".
2. **Targets**: open that exam from the card. Log a result with marks sorted by topic, set a target grade, and set practice goals. The forecast grade, "What to work on next" and "Practice progress" fill in.
3. **Planner → Setup**: add a subject with chapters and an exam date, save. Under **Today** and **Week** the schedule appears. The Week tab's **Forecast** card has both tabs.
4. **Planner → Split**: turn on a study split, pick a preset, and check the 7-day preview.
5. **Planner → Week → Adjust**: change one day's hours, then use **Back to usual**.
6. **Flashcards**: import a deck, filter by chapter, and run **Master topics**. Only new cards should appear.
7. **Journal**: add an entry with an earlier date, search for a word in it, edit it, delete it.
8. **Privacy**: sign in as a second user. They must see none of the first user's results, journal entries or exams.

If a page shows "function … does not exist" or "relation … does not exist", a migration from section A or B step 2 has not been run.

---

## D. Local development (optional)

```bash
cp .env.example .env.local     # fill in the two Supabase values
npm install
npm run dev                    # http://localhost:3000
```

Checks that need no Supabase project:

```bash
npm test                       # unit tests
npm run test:db                # same as bash supabase/tests/run.sh: runs all migrations and database tests on a throw-away local PostgreSQL
npm run typecheck              # type check
npm run lint                   # lint
npm run build                  # production build
```

`supabase/tests/run.sh` needs PostgreSQL 14 or newer installed locally. Run `npm run build` once before you merge, as the production build catches things the dev server does not.

---

## E. If something goes wrong

- **Blank page or 500 after deploying**: check the Vercel build log first, then the browser console. A missing migration is the most common cause.
- **Login loops or redirects to the wrong site**: the Supabase *Site URL* and *Redirect URLs* in step A/B are wrong.
- **Rolling back code**: Vercel → Deployments → pick the previous deployment → **Promote to Production**. The new tables are harmless to old code, so the database does not need rolling back.
- **A migration shows an error**: read the message. The usual cause is a missing earlier migration, so run that first. If a file stopped part way, re-check with the query in step A1 before running it again, because parts of it may already be in place.
