// ---- config -------------------------------------------------------------
const SUPABASE_URL = "https://dzjszztjnqsaehpvvipn.supabase.co";
const SUPABASE_KEY = "sb_publishable_M9J7X3XXJcMEa-krDcZyiQ_HixyOC0M";
const APPLY_URL = SUPABASE_URL + "/functions/v1/planet-hire-apply";
// -------------------------------------------------------------------------

const $ = (s) => document.querySelector(s);
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const mobile = matchMedia("(max-width: 860px)");

// ---- loader -------------------------------------------------------------
const lines = [...document.querySelectorAll("#load .ln")];
lines.forEach((l, i) => setTimeout(() => l.classList.add("on"), 80 + i * 180));
let shown = 0, target = 0;
const pct = $("#pct"), prog = $("#prog");
function setProgress(p) { target = Math.max(target, p); }
(function tick() {
  shown += (target - shown) * 0.18;
  if (target - shown < 0.5) shown = target;
  pct.textContent = Math.round(shown);
  prog.style.transform = `scaleX(${shown / 100})`;
  if (shown < 100) requestAnimationFrame(tick);
})();
setProgress(18);

// ---- toasts (sonner-ish) ------------------------------------------------
const stack = $("#toasts");
const icons = {
  ok: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  err: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"><path d="M12 7v6M12 17h.01"/></svg>',
  info: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="5"/></svg>',
};
function layoutToasts() {
  const ts = [...stack.querySelectorAll(".toast:not(.out)")].reverse();
  let y = 0;
  ts.forEach((t, i) => {
    t.style.setProperty("--i", i);
    t.style.setProperty("--y", y);
    t.style.zIndex = 100 - i;
    t.classList.toggle("hidden", i > 2);
    y += t.offsetHeight + 10;
  });
}
function toast(kind, title, body = "", ms = 4200) {
  const t = document.createElement("div");
  t.className = `toast ${kind}`;
  t.setAttribute("role", kind === "err" ? "alert" : "status");
  t.innerHTML = `<div class="dot">${icons[kind]}</div><div><b></b>${body ? "<span></span>" : ""}</div>`;
  t.querySelector("b").textContent = title;
  if (body) t.querySelector("span").textContent = body;
  stack.appendChild(t);
  layoutToasts();
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add("in")));
  let timer, left = ms, start, done = false;
  const run = () => { if (done) return; start = Date.now(); timer = setTimeout(close, left); };
  const pause = () => { clearTimeout(timer); left -= Date.now() - start; };
  function close() {
    done = true;
    stack.removeEventListener("mouseenter", pause);
    stack.removeEventListener("mouseleave", run);
    t.classList.add("out");
    layoutToasts();
    setTimeout(() => { t.remove(); layoutToasts(); }, 260);
  }
  stack.addEventListener("mouseenter", pause);
  stack.addEventListener("mouseleave", run);
  t.addEventListener("click", close);
  run();
}

// ---- data -----------------------------------------------------------------
const configured = !SUPABASE_URL.startsWith("__");
const pins = [];
const rings = [];
let globe;

function countUp(el, to) {
  const from = +el.textContent || 0;
  if (reduce || from === to) { el.textContent = to; return; }
  const t0 = performance.now(), d = 900;
  (function f(now) {
    const k = Math.min(1, (now - t0) / d), e = 1 - Math.pow(1 - k, 4);
    el.textContent = Math.round(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(f);
  })(t0);
}
function updateStats() {
  countUp($("#sPeople"), pins.length);
  countUp($("#sCountries"), new Set(pins.map((p) => p.country).filter(Boolean)).size);
  updateGoal();
  countUp($("#sCities"), new Set(pins.map((p) => `${p.city}|${p.country}`).filter((k) => !k.startsWith("null|"))).size);
}

// progress toward opening the planet to recruiters (same number as the people counter)
const GOAL = 2000;
function updateGoal() {
  const n = pins.length;
  $("#goalBar").style.width = `${Math.min(100, (n / GOAL) * 100)}%`;
  $("#goalBar").parentElement.setAttribute("aria-valuenow", Math.min(n, GOAL));
  $("#goalTxt").innerHTML = n >= GOAL
    ? `<span><b>${n.toLocaleString("en-US")}</b> developers</span><span>recruiters are in</span>`
    : `<span><b>${n.toLocaleString("en-US")}</b> / ${GOAL.toLocaleString("en-US")} developers</span><span>then recruiters get in</span>`;
}

// group pins on the same coarse spot so a busy city grows taller
function pointData() {
  const m = new Map();
  for (const p of pins) {
    const k = `${p.lat},${p.lng}`;
    const g = m.get(k) || { lat: +p.lat, lng: +p.lng, city: p.city, country: p.country, n: 0 };
    g.n++; m.set(k, g);
  }
  return [...m.values()];
}
function render() {
  if (!globe) return;
  globe.pointsData(pointData());
  // a soft constant pulse on every spot, plus a bright burst on new arrivals
  globe.ringsData(pointData().map((g) => ({ lat: g.lat, lng: g.lng })).concat(rings));
  updateStats();
}
function addPin(p, fly) {
  if (pins.some((x) => x.id === p.id)) return;
  pins.push(p);
  const r = { lat: +p.lat, lng: +p.lng, burst: true };
  rings.push(r);
  setTimeout(() => { rings.splice(rings.indexOf(r), 1); render(); }, 6000);
  render();
  if (fly && globe) {
    globe.controls().autoRotate = false;
    globe.pointOfView({ lat: +p.lat, lng: +p.lng, altitude: mobile.matches ? 2.4 : 1.9 }, reduce ? 0 : 1600);
    planet.follow(reduce ? 0 : 1600);
    setTimeout(() => { if (globe && !planet.hovering) globe.controls().autoRotate = !reduce; }, 6000);
  }
}

// ---- globe ------------------------------------------------------------------
// The globe is decoration: if it can't start (old GPU, WebGL off, a slow or failed
// download), the page still finishes loading and the form keeps working.
const loadCountries = () => fetch(new URL("./countries.geojson", import.meta.url)).then((r) => { if (!r.ok) throw new Error("countries"); return r.json(); });
const timeout = (ms, what) => new Promise((_, no) => setTimeout(() => no(new Error(`${what} timed out`)), ms));
let K = 1, planet = null;
const supaP = configured
  ? import(new URL("./vendor/supabase-js-2.120.1.js", import.meta.url).href).catch((e) => { console.error("supabase", e); return null; })
  : Promise.resolve(null);
async function startGlobe() {
  const [{ default: Globe }, world, { enhanceGlobe }] = await Promise.race([
    Promise.all([
      import(new URL("./vendor/globe.gl-2.46.2.js", import.meta.url).href).then((m) => (setProgress(55), m)),
      loadCountries().then((j) => (setProgress(75), j)),
      import(new URL("./planet-globe.js", import.meta.url).href),
    ]),
    timeout(25000, "globe download"),
  ]);
  setProgress(85);
  const countries = world.features.filter((f) => (f.properties.name || f.properties.ADMIN) !== "Antarctica");
  const el = $("#globe");
  const g = new Globe(el, { animateIn: false })
    .backgroundColor("rgba(0,0,0,0)")
    .showAtmosphere(true).atmosphereColor("#ff3b2e").atmosphereAltitude(0.16)
    .hexPolygonsData(countries)
    .hexPolygonResolution(3).hexPolygonMargin(0.42).hexPolygonUseDots(true)
    .hexPolygonColor(() => "rgba(241,240,238,0.55)")
    .hexPolygonLabel(() => "")
    .pointAltitude((d) => (0.02 + Math.min(d.n, 25) * 0.012) * K)
    .pointRadius((d) => (0.55 + Math.min(d.n, 10) * 0.05) * K)
    .pointColor(() => "#ff3b2e")
    .pointsTransitionDuration(reduce ? 0 : 900)
    .pointLabel((d) => {
      const city = d.city ? escapeHtml(d.city) : "Somewhere";
      const c = d.country ? `<small>${escapeHtml(d.country)}</small>` : "";
      return `<div class="glabel">${city} · ${d.n} ${d.n === 1 ? "person" : "people"}${c}</div>`;
    })
    .ringColor((d) => (t) => `rgba(255,59,46,${(d.burst ? 1 : 0.55) * (1 - t)})`)
    .ringMaxRadius((d) => (d.burst ? 6 : 2.2) * K).ringPropagationSpeed((d) => (d.burst ? 2.6 : 0.9) * K).ringRepeatPeriod((d) => (d.burst ? 700 : 2400));

  const mat = g.globeMaterial();
  mat.color.set("#141519"); mat.emissive && mat.emissive.set("#0b0c0e"); mat.shininess = 6;

  const size = () => g.width(el.clientWidth).height(el.clientHeight);
  size(); addEventListener("resize", size);

  const A0 = { alt: g.pointAltitude(), rad: g.pointRadius(), ring: g.ringMaxRadius(), speed: g.ringPropagationSpeed() };
  const pl = enhanceGlobe(g, { el, reduce, countries, homeAltitude: mobile.matches ? 2.8 : 2.15, onScale: (k) => {
    K = k;
    g.pointsTransitionDuration(0).pointAltitude((d) => A0.alt(d)).pointRadius((d) => A0.rad(d))
      .ringMaxRadius((d) => A0.ring(d)).ringPropagationSpeed((d) => A0.speed(d));
    setTimeout(() => g.pointsTransitionDuration(reduce ? 0 : 900), 0);
  } });
  // Desktop: the canvas fills the whole screen (so the globe also runs under the
  // form), and the camera view is nudged so the globe sits left of the form.
  const desk = matchMedia("(min-width: 861px)");
  const sideShift = () => (desk.matches ? innerWidth * 0.14 : 0);
  pl.shiftTo(sideShift(), 0);
  addEventListener("resize", () => pl.shiftTo(sideShift(), 0));
  const ctl = g.controls();
  ctl.autoRotate = !reduce; ctl.autoRotateSpeed = 0.45; ctl.enableDamping = true; ctl.dampingFactor = 0.08;
  ctl.minDistance = 105; ctl.maxDistance = 600;
  g.pointOfView({ lat: 30, lng: 18, altitude: mobile.matches ? 2.8 : 2.15 }, 0);
  globe = g; planet = pl;
}
let globeError = null;
try {
  await startGlobe();
} catch (e) {
  globeError = e;
  console.error("globe", e);
  document.body.classList.add("no-globe");
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

// ---- supabase: initial pins + realtime ---------------------------------------
let sb = null;
const supa = await Promise.race([supaP, new Promise((r) => setTimeout(() => r(null), 15000))]);
if (supa) {
  sb = supa.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  const { data, error } = await Promise.race([
    sb.from("planet_hire_pins").select("id,city,country,lat,lng,created_at").order("id", { ascending: true }).limit(5000),
    new Promise((r) => setTimeout(() => r({ error: new Error("pins timed out") }), 12000)),
  ]);
  if (!error && data) data.forEach((p) => pins.push(p));
  sb.channel("planet-hire-pins")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "planet_hire_pins" }, ({ new: p }) => {
      if (pins.some((x) => x.id === p.id)) return;
      addPin(p, false);
      toast("info", `New candidate in ${p.city || p.country || "the world"}`, "Someone just joined the planet.", 3500);
    })
    .subscribe();
}

setProgress(100);
render();
if (!globe) updateStats();
if (globeError) setTimeout(() => toast("info", "The 3D globe couldn't start here", `You can still join below. (${String(globeError.message || globeError).slice(0, 90)})`, 9000), 900);
setTimeout(() => document.body.classList.add("ready"), reduce ? 0 : 520);
setTimeout(() => $("#load").remove(), 2000);
if (!configured) setTimeout(() => toast("info", "Preview mode", "The form isn't connected to the backend yet."), 1400);

// ---- mobile sheet --------------------------------------------------------------
const fab = $("#fab"), card = $("#card");
function sheet(open) {
  document.body.classList.toggle("sheet", open);
  fab.setAttribute("aria-expanded", open);
  if (open) setTimeout(() => $("#first").focus({ preventScroll: true }), 350);
}
fab.addEventListener("click", () => sheet(true));
$("#scrim").addEventListener("click", () => sheet(false));
addEventListener("keydown", (e) => { if (e.key === "Escape") sheet(false); });
// drag the sheet down to close
let dragY = null;
card.querySelector(".grab").parentElement.addEventListener("touchstart", (e) => {
  if (!mobile.matches || card.scrollTop > 0) return;
  dragY = e.touches[0].clientY; card.style.transition = "none";
}, { passive: true });
card.addEventListener("touchmove", (e) => {
  if (dragY == null) return;
  const dy = Math.max(0, e.touches[0].clientY - dragY);
  card.style.transform = `translateY(${dy}px)`;
}, { passive: true });
card.addEventListener("touchend", (e) => {
  if (dragY == null) return;
  const dy = e.changedTouches[0].clientY - dragY; dragY = null;
  card.style.transition = ""; card.style.transform = "";
  if (dy > 110) sheet(false);
});

// ---- city typeahead (Open-Meteo geocoding, no key) ------------------------------
const city = $("#city"), sug = $("#sug");
let sugItems = [], sugIdx = -1, sugTimer, sugCtl;
function closeSug() { sug.classList.remove("open"); city.setAttribute("aria-expanded", "false"); sugIdx = -1; }
function pickSug(i) {
  const r = sugItems[i]; if (!r) return;
  city.value = [r.name, r.admin1 && r.admin1 !== r.name ? r.admin1 : null, r.country].filter(Boolean).join(", ");
  closeSug();
}
city.addEventListener("input", () => {
  clearTimeout(sugTimer);
  const q = city.value.trim();
  if (q.length < 2) return closeSug();
  sugTimer = setTimeout(async () => {
    sugCtl?.abort(); sugCtl = new AbortController();
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q.split(",")[0])}&count=5&format=json`, { signal: sugCtl.signal });
      const d = await r.json();
      sugItems = d.results || [];
      sug.innerHTML = "";
      sugItems.forEach((x, i) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option"); li.id = "sug" + i;
        li.innerHTML = "<span></span><small></small>";
        li.firstChild.textContent = x.name;
        li.lastChild.textContent = [x.admin1, x.country].filter(Boolean).join(", ");
        li.addEventListener("mousedown", (e) => { e.preventDefault(); pickSug(i); });
        sug.appendChild(li);
      });
      const open = sugItems.length > 0 && document.activeElement === city;
      sug.classList.toggle("open", open); city.setAttribute("aria-expanded", open);
    } catch {}
  }, 220);
});
city.addEventListener("keydown", (e) => {
  if (!sug.classList.contains("open")) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    sugIdx = (sugIdx + (e.key === "ArrowDown" ? 1 : -1) + sugItems.length) % sugItems.length;
    [...sug.children].forEach((li, i) => li.setAttribute("aria-selected", i === sugIdx));
    city.setAttribute("aria-activedescendant", "sug" + sugIdx);
  } else if (e.key === "Enter" && sugIdx >= 0) { e.preventDefault(); pickSug(sugIdx); }
  else if (e.key === "Escape") { e.stopPropagation(); closeSug(); }
});
city.addEventListener("blur", () => setTimeout(closeSug, 100));

// ---- CV dropzone -------------------------------------------------------------------
const drop = $("#drop"), cv = $("#cv");
const OK_EXT = /\.(pdf|docx?)$/i;
let file = null;
function setFile(f) {
  drop.classList.remove("bad");
  if (!f) return;
  if (!OK_EXT.test(f.name)) { flagBad(drop); return toast("err", "That file won't work", "Please upload a PDF or Word document."); }
  if (f.size > 5 * 1024 * 1024) { flagBad(drop); return toast("err", "File is too large", "Keep your CV under 5 MB."); }
  file = f;
  drop.classList.add("has");
  $("#dropT").textContent = f.name;
  $("#dropS").textContent = `${(f.size / 1024 / 1024).toFixed(f.size < 1048576 ? 2 : 1)} MB · click to replace`;
}
cv.addEventListener("change", () => setFile(cv.files[0]));
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => setFile(e.dataTransfer.files[0]));

// ---- submit ------------------------------------------------------------------------
const btn = $("#submit");
function state(s) {
  btn.dataset.state = s;
  btn.disabled = s !== "idle";
  const order = ["idle", "loading", "done"];
  btn.querySelectorAll(".st").forEach((el) => {
    el.classList.toggle("on", el.dataset.s === s);
    el.classList.toggle("up", order.indexOf(el.dataset.s) < order.indexOf(s));
  });
}
for (const ev of ["input", "change"]) card.addEventListener(ev, (e) => e.target.closest(".f, .consent")?.classList.remove("bad"));
function flagBad(el) { el.classList.remove("bad"); void el.offsetWidth; el.classList.add("bad"); }
// ---- spam guard: a small proof-of-work, solved quietly while the person types --
// The server hands out a signed puzzle; finding the answer takes the browser
// about a second, which is nothing for one person and costly for a spam run.
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
const enc = new TextEncoder();
let powJob = null;
async function solvePow() {
  const r = await fetch(APPLY_URL + "?challenge=1", { headers: { apikey: SUPABASE_KEY } });
  if (!r.ok) throw new Error("pow");
  const c = await r.json();
  for (let n = 0; n <= c.max; n++) {
    if (hex(await crypto.subtle.digest("SHA-256", enc.encode(c.salt + n))) === c.challenge) {
      return JSON.stringify({ ...c, number: n });
    }
  }
  throw new Error("pow");
}
function pow(fresh) {
  if (fresh || !powJob) powJob = solvePow().catch((e) => { powJob = null; throw e; });
  return powJob;
}
if (configured) card.addEventListener("focusin", () => { if (!powJob) pow(); }, { once: true });

const errors = {
  name_required: ["Add your name", "First and last name are required."],
  email_invalid: ["Check your email", "That address doesn't look right."],
  phone_invalid: ["Check your phone", "Add a number with country code, e.g. +381 64 123 4567."],
  city_required: ["Add your city", "We use it to put you on the map."],
  role_area_required: ["Pick your focus", "Choose the kind of development you do."],
  role_title_required: ["Add a job title", "The role you're after, e.g. Senior backend engineer."],
  portfolio_invalid: ["Check your portfolio link", "Paste a full link, e.g. https://github.com/yourname."],
  consent_required: ["One more tick", "We need your consent to store your CV."],
  cv_required: ["Attach your CV", "A PDF or Word file, up to 5 MB."],
  cv_too_large: ["File is too large", "Keep your CV under 5 MB."],
  cv_type: ["That file won't work", "Please upload a real PDF or Word document."],
  rate_limited: ["Slow down a little", "Too many applications from this network. Try again in an hour."],
  pow_invalid: ["Please try again", "Your browser check expired. Send the form once more."],
};

card.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (btn.dataset.state !== "idle") return;
  const f = new FormData(card);
  const bad = [];
  if (!f.get("first_name").trim()) bad.push($("#first").parentElement);
  if (!f.get("last_name").trim()) bad.push($("#last").parentElement);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.get("email").trim())) bad.push($("#email").parentElement);
  if (!/^\+?\d{6,15}$/.test(f.get("phone").replace(/[^\d+]/g, ""))) bad.push($("#phone").parentElement);
  if (!f.get("city").trim()) bad.push($("#cityF"));
  if (!f.get("role_area")) bad.push($("#areaF"));
  const pf = (f.get("portfolio_url") || "").trim();
  if (pf && !/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(pf)) bad.push($("#portfolio").parentElement);
  if ((f.get("role_title") || "").trim().length < 2) bad.push($("#title").parentElement);
  if (!file) bad.push(drop);
  if (!$("#consent").checked) bad.push($("#consentL"));
  if (bad.length) {
    bad.forEach(flagBad);
    const k = bad[0] === drop ? "cv_required" : bad[0].id === "consentL" ? "consent_required" : bad[0].id === "cityF" ? "city_required" : bad[0].id === "areaF" ? "role_area_required" : bad[0].querySelector("#title") ? "role_title_required" : bad[0].querySelector("#portfolio") ? "portfolio_invalid" : bad[0].querySelector("#phone") ? "phone_invalid" : bad[0].querySelector("#email") ? "email_invalid" : "name_required";
    return toast("err", ...errors[k]);
  }
  f.set("cv", file);
  if (!configured) return toast("info", "Preview mode", "The backend isn't connected yet, nothing was sent.");

  state("loading");
  try {
    const t0 = performance.now();
    f.set("pow", await pow());
    powJob = null; // each puzzle works once
    const r = await fetch(APPLY_URL, { method: "POST", body: f, headers: { apikey: SUPABASE_KEY } });
    const d = await r.json().catch(() => ({}));
    // keep the loading state on screen long enough to read
    await new Promise((res) => setTimeout(res, Math.max(0, 700 - (performance.now() - t0))));
    if (!r.ok || !d.ok) throw Object.assign(new Error(d.error || "server"), { code: d.error });
    state("done");
    toast("ok", "You're on the map", "Thanks! We'll be in touch if there's a fit.");
    if (d.pin) addPin(d.pin, true);
    setTimeout(() => {
      sheet(false);
      card.reset(); file = null; drop.classList.remove("has");
      $("#dropT").textContent = "Upload your CV"; $("#dropS").textContent = "PDF or Word, up to 5 MB · drop it here";
      state("idle");
    }, 2600);
  } catch (err) {
    state("idle");
    const m = errors[err.code] || ["Something went wrong", "Your application wasn't sent. Please try again."];
    toast("err", ...m);
  }
});
state("idle");
