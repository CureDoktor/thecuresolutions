# The Cure Solutions — portfolio

Static, animated portfolio site (no build step).

- `index.html` — home page
- `work.html` — projects
- `labs.html` — Labs index (`/labs`). Each project shows "Coming soon" until its entry in `LABS` has `live: true`; add its rewrites to `vercel.json` first. Screenshots are in `assets/labs/`.

Deploy: import this repo on Vercel with framework preset **Other**; no build command, output directory `.`.

## Partner Radar (`partner-radar/`)

A separate Next.js app, not part of the static site: it finds the accountancy practices a finance broker should talk to first, from the public Companies House register. It has its own [README](partner-radar/README.md) and deploys as its own Vercel project with Root Directory `partner-radar`. Both projects build from this repository, so the folder must not be listed in `.vercelignore` (Vercel's CLI reads that file from the repository root whatever a project's Root Directory is, so the line would hide the app from its own build too); a redirect in `vercel.json` keeps this site from serving the app's source files.

## Google Tag Manager

`assets/consent.js` shows the cookie banner on every public page and loads container `GTM-KQ86NRK9` only after the visitor accepts. Buttons with `data-cookie-settings` reopen the banner. Tags that load from or send to a host other than Google Tag Manager / Google Analytics also need that host in the page's Content-Security-Policy in `vercel.json`.

## Developer Planet (`/developer-planet`, internally "Planet Hire")

Public URLs live under `/developer-planet`; old `/planet-hire/*` and `/design-engineer-planet/*` links redirect there. Files, Supabase project and functions keep the `planet-hire` names.

`planet-hire.html`: full-screen 3D globe (globe.gl) with a CV signup form. Backend is the separate Supabase project **planet-hire** (eu-central-1):

- `planet_hire_pins`: public, coarse (~10 km) locations shown on the globe, streamed live via Realtime.
- `planet_hire_applicants`: private (no client access); name, email, CV path, consent time.
- Storage bucket `planet-hire-cvs`: private, PDF/Word up to 5 MB.
- Edge function `planet-hire-apply` (source in `supabase/functions/`): validates, rate-limits (3/hour per IP), geocodes the city (Open-Meteo) or falls back to IP, stores everything.

Read applications in the Supabase dashboard (Table editor → `planet_hire_applicants`, Storage → `planet-hire-cvs`). To honour a deletion request, delete the applicant row (its pin goes with it) and the CV file.

### Recruiters (`/developer-planet/recruiter`)

Recruiters sign in with email and password, explore the same globe, click a city to list its candidates, and preview CVs (short-lived signed links). Access is limited to emails in the `planet_hire_recruiters` table; every CV open is logged in `planet_hire_cv_views`.

To add a recruiter: Supabase dashboard → Authentication → Users → Add user (email + password, auto-confirm), then add the same email (lowercase) to `planet_hire_recruiters`. Remove the row to revoke access.

### Admin (`/developer-planet/admin`)

For recruiters with `is_admin = true`. Shows every recruiter with last sign-in and how many CVs they opened, a CV activity feed, and lets you add a recruiter (creates their account with the password you choose) or remove one (deletes their account). Uses the `planet-hire-admin` edge function.

### Privacy and retention

- Privacy notice: `/planet-hire/privacy` (`planet-hire-privacy.html`), linked from the consent checkbox.
- Retention: pg_cron job `planet-hire-retention` runs nightly at 02:30 UTC and calls the `planet-hire-retention` edge function, which deletes applicants older than 24 months together with their CV files and pins. The function takes no input and can only delete data that is already due, so it is public.

### Planet Hire security notes
- The page scripts live in `assets/planet-hire-*.js` and the libraries are self-hosted in `assets/vendor/` (globe.gl 2.46.2, supabase-js 2.120.1, bundled with esbuild). The only third-party script is Google Tag Manager on the public globe and privacy pages; the recruiter and admin pages load none.
- `vercel.json` sends a strict Content-Security-Policy (scripts only from this site, network only to Supabase and Open-Meteo; the globe and privacy pages also allow Google Tag Manager and Google Analytics), plus `X-Frame-Options: DENY`, `nosniff`, a referrer policy and a permissions policy, on every Planet Hire page. If you add a new external service, add its host to `connect-src`.
- The apply function limits submissions to 3 per hour per IP, 2 per day per email, and 1000 per hour overall.
