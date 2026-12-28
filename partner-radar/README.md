# Partner Radar

Finds the accountancy practices in a UK city that a business-finance broker should talk
to first, and gives the partnerships team what they need to open each conversation.
Built for [Capzy](https://capzy.com/partners/apply). Liverpool is the city it was built
and checked for; fourteen more are published alongside it and can be picked in the app.
The app says, city by city, how far each list has been compared with the live register.

## The idea

An accountant's client list is private. Two things about it are not:

1. **Who verified the owner's identity.** When a company owner verifies their identity
   through a firm, Companies House publishes the firm's name and the body that supervises
   it on the owner's public record. In Liverpool that firm is an accountancy practice for
   8,483 of the 12,214 companies verified this way. This is a link the register states
   outright, and it reaches clients wherever they are registered.
2. **Whose office a company is registered at.** Hundreds of companies give their
   accountant's office as their registered address, some of them writing "c/o" and the
   practice's name.

Join those to what the register says about each company (its industry, whether it has a
charge outstanding, when it was incorporated) and the question "which accountant?" becomes
"which accountant's clients trade in the industries Capzy funds, and already borrow?"

## What the team gets

- **A choice of cities.** The front page lists every city that has been run; pick one,
  or switch from the menu in the top bar.
- **A button that runs another city.** Sixty-five are described; the ones not yet run wait with a Run button. A team
  member presses Run, the real pipeline runs on a GitHub machine for a few minutes, and
  the city appears once it has passed the audit.
- **The 20**, ranked, with a bench of 30 behind them and a marker on the close calls.
- **A dossier for each practice**: why it is on the list, who the register names as its
  owner, which product to lead with, an opening line for the phone, an email draft,
  questions to ask, and answers to the objections an accountant will raise.
- **The book**, drawn one mark per company. Every mark is a real company and opens its
  Companies House record.
- **The method**, with its limits and the audit results, on a page of its own.
- **A CSV** of the shortlist for a CRM.
- **Team tracking**: signed-in teammates record a stage for each practice, who has taken
  it, and notes after a call. Changes appear for everyone as they happen.

## The three rules

**Don't contact anyone.** The pipeline reads two bulk files that Companies House publishes
for download, and nothing else. It scrapes no websites and queries no directories. The app
has no send button: messages are drafts to copy, and team tracking only records what
people on the team did themselves.

**Make sure everything in there is true.**

- Every fact is a register row, and every practice and company links to its live record.
- What the register states (verification, "c/o") is kept apart from what is read into it
  (a shared address). Each shared address carries a confidence level and the reasons.
- Drafted messages are assembled from the facts, not generated, and say about Capzy only
  what Capzy's own partner page says ([`src/config/capzy.ts`](src/config/capzy.ts)).
- Before a run is published, an audit holds it against the raw rows: 16 checks, about
  62,000 comparisons for Liverpool. If one fails, nothing is published. It looks up every
  company, link, practice record and named owner in the rows, recounts each practice's
  figures from its listed companies, and checks that the scores add up, the ranking is in
  order and every figure in a drafted line comes from the record. It is not a second
  model. Two checks (sector, charges) only confirm that a value was carried over
  unchanged, and it reads a row with some of the model's own helpers. So it catches a
  wrong join, a stale row, a miscount or a broken assembly, not a mistake inside those
  helpers; their own tests do that.
- The first Manchester run was stopped by one check in 15,388 (a company that wrote
  "Williamson and Croft" for Williamson Croft); the audit was reading the name too
  literally, and was corrected.
- Running ten more cities found a gap the audit could not see: it checked every stated
  fact, but not the statement that a practice has no company record. Seventeen practices,
  none of them in Liverpool's 20, were described as partnerships with no record when the
  register held one (a limited liability partnership files no SIC code, so the link was
  missed). The run now keeps every limited liability partnership on the register, a
  practice is tied to the entry holding its exact registered name or the one that held
  it before a rename, the wording says only what the run saw, and a check ("No record
  overlooked") guards it.
- A shared name is not a record. A provider the register names as a registered body
  ("… Ltd", "… LLP") is tied only to the entry of exactly that name, or the one that
  used to hold it. A company matched on a name written without a legal form is shown as
  a "same name" lead, never as the practice's record, unless the provider verified that
  company's own owners. A practice whose company was renamed is shown under the name the
  PSC register lists it by, with both names in its dossier, and is set aside with the
  national firms if the new name is one of theirs. A practice's own register entries,
  and other practices', are never counted among anyone's clients.
- The 20 Liverpool practices were also compared with the live Companies House site on
  28 December 2026: every name, status, postcode and named owner matched. So were the
  20 of Leicester, Brighton and Middlesbrough, and the first five of the other eleven
  cities. That comparison cannot
  tell whose clients the companies at a shared address are, and each city's page says how
  far its list has been checked.

**Build it so we could run it for another city.** A city is a four-line file. The
districts that make it up are worked out from the register, and the scoring scale
calibrates itself to the city.

```jsonc
// cities/leeds.json
{ "slug": "leeds", "name": "Leeds", "postTown": "LEEDS", "postcodeAreas": ["LS"] }
```

```bash
npm run radar -- --city leeds
```

`cities/` holds every city the app offers: 65 of them. The ones that have been run are
published; the rest wait on the front page with a Run button. Leicester was the first
run from the button, on 28 December 2026: 4 minutes 45 seconds on the GitHub machine,
and the result was identical, place for place, to a run that had been read by hand. Each of the 65 was checked
against the register before it was added: its post town is spelt the way companies there
write it, and it resolves to at least two districts. Add a file to offer another city.
The pipeline, the app and the tests all read a city file through one schema (`parseCity`
in [`src/domain/city.ts`](src/domain/city.ts)), which refuses a key it does not know.

### Running a city from the app

The Run button starts `.github/workflows/run-city.yml` on a GitHub machine. That
workflow does what the command above does: downloads the two bulk files, ranks the city,
audits the result, and commits it only if every check passed. The site then redeploys
from the commit. A run takes about three minutes of work plus the machine's start-up and
the redeploy. The page shows the steps the machine reports and how long it has been;
nothing about the wait is staged.

- Only a signed-in team member can start a run. The server checks the person's own
  Supabase session and the team list, the same way the team panel does.
- One run at a time, because every run ends with a commit to the same files. A request
  made while one is under way is refused (409).
- A run that fails the audit publishes nothing, and the page links to its log.
- When a run cannot be started the page says why. The server answers 503 when it cannot
  reach the sign-in service or running is not set up, and 502 when GitHub is the problem.

To switch it on, the site needs a GitHub token that may start workflows:

1. On GitHub: Settings, Developer settings, Fine-grained tokens, Generate new token.
   Repository access: only this repository. Permissions: **Actions: Read and write**.
2. On Vercel, in the `partner-radar` project: Settings, Environment Variables, add
   `RADAR_GITHUB_TOKEN` with that token, then redeploy.

The repository is read from the deployment's own Git settings. Outside Vercel, set
`RADAR_GITHUB_REPOSITORY` (`owner/name`) as well. Without the token the cities are still
listed, with the command to run one by hand. `.env.example` lists every variable,
including three for tests and mirrors (`RADAR_GITHUB_REF`, `RADAR_GITHUB_API`,
`RADAR_CH_API`) that are best left unset.

### Comparing a run with the live register

A run is built from a downloaded copy of the register. With a Companies House API key,
a run that has passed the audit also asks the live register about each of its twenty: is
the company still there, under that name, active, at that postcode, and does it still
name the same owners? The answer is published with the run, so the front page shows how far a new city
has been checked without anybody doing it by hand. A difference does not stop the run;
it is shown on the city page and in the practice's dossier, because a practice can simply
have moved since the copy was taken. If the comparison cannot be finished, the run is
published without it and claims nothing.

The key is free: register at `developer.company-information.service.gov.uk`, create a
Live application and a REST key. Add it to the repository as an Actions secret named
`COMPANIES_HOUSE_API_KEY` (Settings, Secrets and variables, Actions). For a run from a
terminal, set it in the environment. It reads the register; it contacts no practice.

This does not check whose clients the companies at an address are. Nothing automatic can.

A new city starts unreviewed. When somebody has compared its list with the live register,
they record it in the city file, and the app shows it. The record names the register
snapshot it was made against, so it lapses by itself when the city is run on newer data.

```jsonc
"review": { "snapshot": "2026-12-28", "checkedOn": "2026-12-28", "places": 5 }
```

## Run it

Node 22 or later.

```bash
npm install
npm run dev
```

The app opens on the published runs in `data/published`, with no database and no keys.
Team tracking switches on when the two Supabase variables are set (below).

To rebuild the data from the register, for one city or for all of them:

```bash
npm run radar -- --city liverpool
```

```bash
npm run radar -- --all
```

The first run downloads about 3 GB into `.cache` (the company snapshot and the 33 parts
of the ownership snapshot) and takes a few minutes. The register is cut into one cached
file per postcode area, so later runs take seconds, and adding a city in an area not yet
scanned costs one more pass. One more file holds the entries kept wherever they are
registered: every entry with accountancy evidence, and every limited liability
partnership, because those file no SIC code. Each company row keeps its former names.
The cached files carry a version in their names (`ROWS_VERSION` in
[`src/pipeline/extract.ts`](src/pipeline/extract.ts)), so a change to what is kept is
never read back from an older file. Cities are ranked one at a time, so a run over a
dozen holds only one city's companies in memory.

```bash
npm test          # 237 tests
npm run typecheck
npm run lint
npm run format
```

## How it decides

The method page in the app explains this in full for the team. In short:

| Step | What happens | Where |
| --- | --- | --- |
| City | A postcode district is in the city when most companies there give the city as their post town | `src/domain/city.ts` |
| Practices | Three kinds of evidence, in order: register entries that declare accountancy, identity-verification providers that are accountancy firms, and names written after "c/o" | `src/domain/practices/discover.ts` |
| Own record | Which register entry a name means: the exact name as written, then the same name in one spelling, then a name an entry used to hold. A looser match on an accountancy company's name is only a namesake | `src/domain/practices/register.ts` |
| Book | Companies tied to a practice by verification, by "c/o", or by a shared address at a stated confidence. A register entry that is a practice is nobody's client | `src/domain/practices/claims.ts`, `src/domain/attribution.ts`, `src/domain/footprint.ts` |
| Score | Out of 100: companies in Capzy's nine industries (35), companies with a charge outstanding (30), new businesses (15), the practice's own standing (20) | `src/domain/scoring.ts` |
| Stress test | Each weight is redrawn within ±50%, 400 times; every practice shows how often it stays in the top 20 | `src/domain/scoring.ts` |
| Brief | The conversation kit, assembled from the facts | `src/domain/brief.ts` |
| Audit | Holds the published run against the raw rows, in 16 checks | `src/domain/audit.ts` |

Every number the ranking turns on (weights, thresholds, shares, points) and the list of
national firms set aside are in one file, [`src/config/model.ts`](src/config/model.ts),
written to be read and changed. The model is an input: `runRadar(input, model)` ranks
under whatever rules it is given, and its result carries them, so the layout and the
audit read the same ones.

## How it is built

```
cities/                   one small JSON file per city on offer
src/config/               the judgement calls, and what Capzy offers
src/domain/               the model: pure functions over register rows, no I/O
src/domain/practices/     who is a practice and whose companies are whose, one file per job
src/pipeline/             reads the bulk files, runs the model, audits, publishes
src/pipeline/sources/     the two bulk files and the live register API
src/server/               what the app's server reads and calls: published runs, the team list, GitHub
src/team/                 team tracking: a store written against a storage port, and its Supabase adapter
src/app/                  the Next.js app (App Router, server components) and its one API route
src/components/           interface pieces
data/published/           the published runs: a plain JSON summary per city, gzipped dossiers
supabase/migrations/      the team tables and their access rules
tests/                    237 tests in 15 files; see below
../.github/workflows/     checks on every pull request, and the workflow that runs a city
```

The domain layer knows nothing about files, networks or React, which is what makes it
testable. The audit lives there too and shares a few row-reading helpers with the model,
so it is a check on the run, not a second implementation. The pipeline and the app meet
at one contract, [`src/domain/published.ts`](src/domain/published.ts), which the
pipeline writes and the app validates on the way in.

**Finding practices.** In `src/domain/practices/`, `discover.ts` runs the three kinds of
evidence in order. `register.ts` answers one question: which register entry does this
name mean? `drafts.ts` holds the practices being assembled and owns three rules: how
they are keyed, that a register entry belongs to one practice, and that a practice's own
entries are nobody's clients. `providers.ts` ties identity-verification providers to
practices, `sites.ts` groups companies by address, and `claims.ts` decides which
practice an address belongs to.

**The pipeline.** [`src/pipeline/run-city.ts`](src/pipeline/run-city.ts) is the sequence
for one city: rank, lay out, audit, and compare with the live register only if the audit
passed. A failed audit publishes nothing. `cli.ts` reads the arguments and the files,
calls that sequence for each city and logs; `extract.ts` and `owners.ts` cut the bulk
files into the cached extracts; `files.ts` holds the file helpers they share.

**What the tests cover.** The model end to end on made-up register rows (who is found,
which register entry a name means, what is tied to whom, how an address is read, how a
practice is scored, the model as an input); the brief; the audit, check by check; the
per-city sequence; the comparison with the live register and its API client; the
server's team check and GitHub runner, with the network stood in for; the run API's
answers; the team store; and a contract test that every city file and every published
run in the repository still fits the shape the app reads. `.github/workflows/checks.yml`
runs types, lint, formatting, tests and a production build on every pull request.

**Two kinds of data, kept apart.** What the register says lives in the repository as
audited JSON: every version of the list is a commit, and the pages are prerendered from
it. What the team writes lives in Supabase, because several people write it at once. The
list never depends on the database, and the database never holds a fact about a practice.

**Stack:** Next.js 16 (cache components), React 19, TypeScript in strict mode, Supabase
(Auth, Postgres with row-level security, Realtime), Zod, Vitest. No UI framework and no
CSS framework: CSS Modules over a small set of tokens.

## Team tracking on Supabase

Supabase holds three small tables: who is on the team, where each practice has got to,
and notes. The browser talks to it with the publishable key and the signed-in person's own
session; what they may read and write is decided in the database, by the row-level
security policies in [`supabase/migrations`](supabase/migrations).

- Signing in is not enough. An account sees and writes nothing until it is added to
  `radar_members`, and nobody can add themselves.
- Members read everything, change any practice's stage and owner, and write notes under
  their own name. They can delete only their own notes.
- A change writes only the column it changes, so setting a stage does not overwrite an
  owner somebody else has just set.
- Who changed a row, and when, is stamped by the database.
- Tracking is stored against a practice's company number (its name, as a slug, when it
  has no company record), so it survives the next run of the pipeline even if the
  practice changes rank.

Set it up:

1. Create a Supabase project and apply
   `supabase/migrations/20261228000000_team_tracking.sql`.
2. Put the project's URL and publishable key in `.env.local` (see `.env.example`):
   `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Both are safe in
   the browser.
3. Add a teammate. In the Supabase dashboard: Authentication, Users, Add user (email and
   password, auto-confirm). Then, in the SQL editor:

   ```sql
   insert into public.radar_members (user_id, display_name)
   select id, 'Ana Kovač' from auth.users where email = 'ana@capzy.com';
   ```

   To remove someone, delete their row; their notes stay, shown as from a former teammate.

   People can also sign in with a username. Supabase knows accounts by email address only,
   so a username is an account whose address is `<username>@partner-radar.invalid`, a
   reserved domain that can never receive mail; the sign-in form adds the domain when
   what is typed has no "@". Such an account cannot reset its own password by email.
   Change it in the SQL editor:

   ```sql
   update auth.users
   set encrypted_password = extensions.crypt('a new password', extensions.gen_salt('bf'))
   where email = 'admin@partner-radar.invalid';
   ```

It is also worth turning off public sign-ups and turning on leaked-password protection in
the project's Auth settings. Neither is needed for the rules above to hold.

Without the two variables the app shows the list alone and has no sign-in.

## Deploying

The app is a second Vercel project on the same repository; the static site at the
repository root stays the first.

1. Get `partner-radar/` onto the branch Vercel deploys (normally `main`).
2. In Vercel: Add New, Project, import the repository again, and set **Root Directory**
   to `partner-radar`. The framework is detected as Next.js; leave the build settings
   alone.
3. Add the two `NEXT_PUBLIC_SUPABASE_*` variables if you want team tracking, then
   deploy. Without them the app deploys as the list alone.
4. Add the team as described under [Team tracking](#team-tracking-on-supabase).

There is nothing else to host. The pipeline does not run on the server: it runs on a
machine, writes `data/published`, and the commit is the release. To refresh the data, run
`npm run radar -- --all`, commit and push.

The city pages and every shortlisted practice are prerendered; a practice on the bench is
rendered the first time someone opens it, from the files in `data/published`.

Do not add `partner-radar/` to the `.vercelignore` at the repository root. Vercel's CLI
reads that file from the directory being deployed, not from a project's Root Directory
(checked in `@vercel/client` 19.1.8), so the line would remove the app from its own
build. The root `vercel.json` redirects `/partner-radar/*` instead, so the static site
does not serve these files.

## What it cannot see

Stated plainly in the app as well:

- A practice that verifies no identities and whose clients register at their own
  addresses shows a smaller book than it has. The counts are a floor.
- It cannot tell whose clients the companies at a shared address are. A small accountancy
  company registered at a larger firm's office can look like the occupier. So a busy
  address where no company states a link to the practice is counted only on evidence
  that points at that practice: it is in a suite of its own, or its neighbours' accounts
  are prepared the way its own are. Leicester's first run put a one-person bookkeeping
  company third on the strength of 525 companies at Park House, where one of them writes
  "c/o" another firm; the rule came from that. What still rests on an address alone is
  marked "Address only" in the list and carries a warning in its dossier.
- A practice is tied to its own register entry by an accountancy SIC code or by its exact
  registered name, held now or before a rename. A limited liability partnership files no
  SIC code, so one whose name does not say accountancy, that verifies no identities, and
  that nobody writes "c/o", is not found at all.
- A name written without "Ltd" or "LLP" cannot say which company is meant. When it fits
  no practice found in the city but does fit an accountancy company, usually one
  registered elsewhere, that company is offered as a "same name" lead to check and the
  practice is shown with no record of its own. They may well be one firm.
- Two companies are treated as one firm when they share a brand and the register ties
  them (same address, a shared owner, one owning the other). Sister companies with
  nothing in common on the register are listed separately.
- A verifier is usually the owner's accountant, but can be a formation agent or a
  solicitor. Only verifiers that are accountancy practices are ranked.
- The free bulk data names owners, not every director or partner.
- Whether a practice already has a finance partner is not on the register.

## Where it could go next

- The Companies House API (free, needs a key) adds directors and the lender behind each
  charge, which would sharpen "lead with" from an industry to a named product.
- Monthly runs, kept side by side, would show which practices are growing.
- Filters on the list by stage and by owner, once the team has a few weeks of tracking.
- The same link works in reverse: a client company's record shows who its accountant
  probably is, which is useful the moment a business applies for funding.
