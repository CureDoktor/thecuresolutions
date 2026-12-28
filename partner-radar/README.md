# Partner Radar

Finds the accountancy practices in a UK city that a business-finance broker should talk
to first, and gives the partnerships team what they need to open each conversation.
Built for [Capzy](https://capzy.com/partners/apply). Run for Liverpool; Manchester is
included to show it travels.

## The idea

An accountant's client list is private. Two things about it are not:

1. **Who verified the owner's identity.** When a company owner verifies their identity
   through a firm, Companies House publishes the firm's name and the body that supervises
   it on the owner's public record. In Liverpool that firm is an accountancy practice for
   8,567 of the 12,214 companies verified this way. This is a link the register states
   outright, and it reaches clients wherever they are registered.
2. **Whose office a company is registered at.** Hundreds of companies give their
   accountant's office as their registered address, some of them writing "c/o" and the
   practice's name.

Join those to what the register says about each company (its industry, whether it has a
charge outstanding, when it was incorporated) and the question "which accountant?" becomes
"which accountant's clients trade in the industries Capzy funds, and already borrow?"

## What the team gets

- **The 20**, ranked, with a bench of 30 behind them and a marker on the close calls.
- **A dossier for each practice**: why it is on the list, who the register names as its
  owner, which product to lead with, an opening line for the phone, an email draft,
  questions to ask, and answers to the objections an accountant will raise.
- **The book**, drawn one mark per company. Every mark is a real company and opens its
  Companies House record.
- **The method**, with its limits and the audit results, on a page of its own.
- **A CSV** of the shortlist for a CRM.

## The three rules

**Don't contact anyone.** The pipeline reads two bulk files that Companies House publishes
for download, and nothing else. It scrapes no websites and queries no directories. The app
has no send button: messages are drafts to copy.

**Make sure everything in there is true.**

- Every fact is a register row, and every practice and company links to its live record.
- What the register states (verification, "c/o") is kept apart from what is read into it
  (a shared address). Each shared address carries a confidence level and the reasons.
- Drafted messages are assembled from the facts, not generated, and say about Capzy only
  what Capzy's own partner page says ([`src/config/capzy.ts`](src/config/capzy.ts)).
- Before a run is published, an independent audit re-derives it from the raw rows: about
  80,000 checks for Liverpool. If one fails, nothing is published. The first Manchester
  run was stopped by one check in 15,388 (a company that wrote "Williamson and Croft" for
  Williamson Croft); the audit was reading the name too literally, and was corrected.
- The 20 Liverpool practices were also compared with the live Companies House site on
  28 December 2026: every name, status, postcode and named owner matched.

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

## Run it

Node 22 or later.

```bash
npm install
npm run dev
```

The app opens on the published Liverpool run in `data/published`, with no database and
no keys.

To rebuild the data from the register:

```bash
npm run radar -- --city liverpool --city manchester
```

The first run downloads about 3 GB into `.cache` (the company snapshot and the 33 parts
of the ownership snapshot) and takes a few minutes; later runs reuse it and take seconds.
One scan serves any number of cities.

```bash
npm test          # 38 tests over the model, the brief and the audit
npm run typecheck
npm run lint
```

## How it decides

The method page in the app explains this in full for the team. In short:

| Step | What happens | Where |
| --- | --- | --- |
| City | A postcode district is in the city when most companies there give the city as their post town | `src/domain/city.ts` |
| Practices | Companies with an accountancy SIC code, identity-verification providers that an accountancy body supervises, and names written after "c/o" | `src/domain/practices.ts` |
| Book | Companies tied to a practice by verification, by "c/o", or by a shared address at a stated confidence | `src/domain/attribution.ts`, `src/domain/footprint.ts` |
| Score | Out of 100: companies in Capzy's nine industries (35), companies with a charge outstanding (30), new businesses (15), the practice's own standing (20) | `src/domain/scoring.ts` |
| Stress test | Each weight is redrawn within ±50%, 400 times; every practice shows how often it stays in the top 20 | `src/domain/scoring.ts` |
| Brief | The conversation kit, assembled from the facts | `src/domain/brief.ts` |
| Audit | Re-derives the published run from raw rows | `src/domain/audit.ts` |

Every judgement call (weights, thresholds, the list of national firms set aside) is in one
file, [`src/config/model.ts`](src/config/model.ts), written to be read and changed.

## How it is built

```
cities/              one small JSON file per city
src/config/          the judgement calls, and what Capzy offers
src/domain/          the model: pure functions over register rows, no I/O
src/pipeline/        reads the bulk files, runs the model, audits, publishes
src/server/          where the app reads published runs from
src/app/             the Next.js app (App Router, server components)
src/components/      interface pieces; three small client components
data/published/      the published runs, as JSON
supabase/migrations/ the two tables, for running on Supabase
tests/               the model, the brief and the audit
```

The domain layer knows nothing about files, networks or React, which is what makes it
testable and what lets the audit re-derive a run independently. The pipeline and the app
meet at one contract, [`src/domain/published.ts`](src/domain/published.ts), which the
pipeline writes and the app validates on the way in.

**Stack:** Next.js 16 (cache components), React 19, TypeScript in strict mode, Supabase,
Zod, Vitest. No UI framework and no CSS framework: CSS Modules over a small set of tokens.

## Supabase

The app reads the JSON in `data/published` until Supabase is configured, then reads from
Supabase instead. Both go through the same repository and the same validation.

1. Apply `supabase/migrations/20261228000000_partner_radar.sql`. It creates two tables with
   row-level security on and no policies, so only the service role can read or write.
2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (see `.env.example`) for the pipeline
   and for the app's server. The key is used on the server only; nothing in the browser
   talks to the database.
3. Publish: `npm run radar -- --city liverpool --supabase`.

With Supabase in place the list updates without a deploy: run the pipeline on a schedule
and call `POST /api/revalidate?city=liverpool` to refresh the app at once.

## Deploying

On Vercel, import the repository with **Root Directory** set to `partner-radar`. The pages
are prerendered, so the app works with or without the Supabase variables.

## What it cannot see

Stated plainly in the app as well:

- A practice that verifies no identities and whose clients register at their own
  addresses shows a smaller book than it has. The counts are a floor.
- A verifier is usually the owner's accountant, but can be a formation agent or a
  solicitor. Only verifiers that are accountancy practices are ranked.
- The free bulk data names owners, not every director or partner.
- Whether a practice already has a finance partner is not on the register.

## Where it could go next

- The Companies House API (free, needs a key) adds directors and the lender behind each
  charge, which would sharpen "lead with" from an industry to a named product.
- Monthly runs, kept side by side, would show which practices are growing.
- The same link works in reverse: a client company's record shows who its accountant
  probably is, which is useful the moment a business applies for funding.
