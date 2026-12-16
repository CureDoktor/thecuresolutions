# The Cure Solutions — portfolio

Static, animated portfolio site (no build step).

- `index.html` — home page
- `work.html` — projects

Deploy: import this repo on Vercel with framework preset **Other**; no build command, output directory `.`.

## Planet Hire (`/planet-hire`)

`planet-hire.html`: full-screen 3D globe (globe.gl) with a CV signup form. Backend is the separate Supabase project **planet-hire** (eu-central-1):

- `planet_hire_pins`: public, coarse (~10 km) locations shown on the globe, streamed live via Realtime.
- `planet_hire_applicants`: private (no client access); name, email, CV path, consent time.
- Storage bucket `planet-hire-cvs`: private, PDF/Word up to 5 MB.
- Edge function `planet-hire-apply` (source in `supabase/functions/`): validates, rate-limits (3/hour per IP), geocodes the city (Open-Meteo) or falls back to IP, stores everything.

Read applications in the Supabase dashboard (Table editor → `planet_hire_applicants`, Storage → `planet-hire-cvs`). To honour a deletion request, delete the applicant row (its pin goes with it) and the CV file.
