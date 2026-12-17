const SUPABASE_URL = "https://dzjszztjnqsaehpvvipn.supabase.co";
const SUPABASE_KEY = "sb_publishable_M9J7X3XXJcMEa-krDcZyiQ_HixyOC0M";

const $ = (s) => document.querySelector(s);
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const mobile = matchMedia("(max-width: 860px)");
const body = document.body;
document.querySelectorAll(".spin").forEach((s) => s.innerHTML = Array.from({ length: 8 }, (_, i) => `<i style="transform:rotate(${i * 45}deg);animation-delay:${-800 + i * 100}ms"></i>`).join(""));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Only http(s) links are ever rendered as links (no javascript: etc.).
const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };
// Hover tooltip: first name + last initial for up to 5 people, then "+N more".
const shortName = (p) => [p.first_name, p.last_name ? p.last_name.trim()[0] + "." : ""].filter(Boolean).join(" ").trim();
const hoverNames = (list) => {
  const names = list.map(shortName).filter(Boolean);
  if (!names.length) return "";
  const more = names.length > 5 ? ` <span class="more">+${names.length - 5} more</span>` : "";
  return `<span class="names">${names.slice(0, 5).map(esc).join(", ")}${more}</span>`;
};

// ---- toasts ----------------------------------------------------------------
const stack = $("#toasts");
const icons = {
  ok: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  err: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"><path d="M12 7v6M12 17h.01"/></svg>',
  info: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="5"/></svg>',
};
function layoutToasts() {
  [...stack.querySelectorAll(".toast:not(.out)")].reverse().forEach((t, i) => {
    t.style.setProperty("--i", i); t.style.zIndex = 100 - i; t.classList.toggle("hidden", i > 2);
  });
}
function toast(kind, title, text = "", ms = 4000) {
  const t = document.createElement("div");
  t.className = `toast ${kind}`; t.setAttribute("role", kind === "err" ? "alert" : "status");
  t.innerHTML = `<div class="dot">${icons[kind]}</div><div><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ""}</div>`;
  stack.appendChild(t); layoutToasts();
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add("in")));
  const close = () => { t.classList.add("out"); layoutToasts(); setTimeout(() => { t.remove(); layoutToasts(); }, 260); };
  t.addEventListener("click", close); setTimeout(close, ms);
}

// ---- load libs + globe ---------------------------------------------------------
const loadCountries = () => fetch(new URL("./countries.geojson", import.meta.url)).then((r) => { if (!r.ok) throw new Error("countries"); return r.json(); });
let K = 1;
const [{ default: Globe }, world, { createClient }, { enhanceGlobe }] = await Promise.all([
  import(new URL("./vendor/globe.gl-2.46.2.js", import.meta.url).href),
  loadCountries(),
  import(new URL("./vendor/supabase-js-2.120.1.js", import.meta.url).href),
  import(new URL("./planet-globe.js", import.meta.url).href),
]);
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

const countries = world.features.filter((f) => (f.properties.name || f.properties.ADMIN) !== "Antarctica");
const el = $("#globe");
const globe = new Globe(el, { animateIn: false })
  .backgroundColor("rgba(0,0,0,0)")
  .showAtmosphere(true).atmosphereColor("#ff3b2e").atmosphereAltitude(0.16)
  .hexPolygonsData(countries).hexPolygonResolution(3).hexPolygonMargin(0.42).hexPolygonUseDots(true)
  .hexPolygonColor(() => "rgba(241,240,238,0.55)").hexPolygonLabel(() => "")
  .pointAltitude((d) => (0.02 + Math.min(d.people.length, 25) * 0.012) * K)
  .pointRadius((d) => ((d === selected ? 0.9 : 0.55) + Math.min(d.people.length, 10) * 0.05) * K)
  .pointColor((d) => (d === selected ? "#3ddc97" : "#ff3b2e"))
  .pointsTransitionDuration(reduce ? 0 : 600)
  .pointLabel((d) => `<div class="glabel">${esc(d.city || "Unknown")} · ${d.people.length} ${d.people.length === 1 ? "person" : "people"}${d.country ? `<small>${esc(d.country)}</small>` : ""}${hoverNames(d.people)}</div>`)
  .onPointClick((d) => openSpot(d))
  .ringColor(() => (t) => `rgba(255,59,46,${0.5 * (1 - t)})`)
  .ringMaxRadius(() => 2.2 * K).ringPropagationSpeed(() => 0.9 * K).ringRepeatPeriod(2400);
const mat = globe.globeMaterial(); mat.color.set("#141519"); mat.shininess = 6;
const size = () => globe.width(el.clientWidth).height(el.clientHeight);
size(); addEventListener("resize", () => setTimeout(size, 0));
const A0 = { alt: globe.pointAltitude(), rad: globe.pointRadius(), ring: globe.ringMaxRadius(), speed: globe.ringPropagationSpeed() };
const planet = enhanceGlobe(globe, { el, reduce, countries, keepStill: () => document.body.classList.contains("drawer-open"), homeAltitude: mobile.matches ? 2.8 : 2.2, onScale: (k) => {
  K = k;
  globe.pointsTransitionDuration(0).pointAltitude((d) => A0.alt(d)).pointRadius((d) => A0.rad(d))
    .ringMaxRadius((d) => A0.ring(d)).ringPropagationSpeed((d) => A0.speed(d));
  setTimeout(() => globe.pointsTransitionDuration(reduce ? 0 : 600), 0);
} });
const drawerShift = () => (mobile.matches ? 0 : Math.min(440, innerWidth * 0.4) / 2);
const ctl = globe.controls();
ctl.autoRotate = !reduce; ctl.autoRotateSpeed = 0.35; ctl.enableDamping = true; ctl.dampingFactor = 0.08; ctl.minDistance = 105; ctl.maxDistance = 600;
globe.pointOfView({ lat: 30, lng: 18, altitude: mobile.matches ? 2.8 : 2.2 }, 0);
setTimeout(() => body.classList.add("ready"), reduce ? 0 : 120);

// ---- data ---------------------------------------------------------------------
let people = [], spots = [], selected = null, mode = null; // mode: "spot" | "all" | "search"
const areaSel = $("#area");
const shown = () => (areaSel.value ? people.filter((p) => p.role_area === areaSel.value) : people);

function groupSpots() {
  const m = new Map();
  for (const p of shown()) {
    if (!p.pin) continue;
    const k = `${p.pin.lat},${p.pin.lng}`;
    if (!m.has(k)) m.set(k, { lat: +p.pin.lat, lng: +p.pin.lng, city: p.pin.city || p.city, country: p.pin.country || p.country, people: [] });
    m.get(k).people.push(p);
  }
  return [...m.values()];
}
function render() {
  spots = groupSpots();
  if (selected) selected = spots.find((s) => s.lat === selected.lat && s.lng === selected.lng) || null;
  globe.pointsData(spots).ringsData(spots.map((s) => ({ lat: s.lat, lng: s.lng })));
  const vis = shown();
  $("#allN").textContent = vis.length;
  $("#sPeople").textContent = vis.length;
  $("#sCities").textContent = spots.length;
  $("#sCountries").textContent = new Set(vis.map((p) => p.pin?.country || p.country).filter(Boolean)).size;
}
async function loadPeople() {
  const { data, error } = await sb.from("planet_hire_applicants")
    .select("id,first_name,last_name,email,phone,address,role_area,role_title,portfolio_url,cv_path,city,country,created_at,pin:planet_hire_pins(lat,lng,city,country)")
    .order("created_at", { ascending: false }).limit(5000);
  if (error) { toast("err", "Couldn't load candidates", error.message); return; }
  people = data; render();
  if (mode === "spot" && selected) showList(selected.people, selected.city || "Unknown", selected.country);
}

// ---- drawer -------------------------------------------------------------------
const list = $("#list");
const initials = (p) => ((p.first_name?.[0] || "") + (p.last_name?.[0] || "")).toUpperCase() || "?";
const fmtDate = (s) => new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
function showList(rows, title, sub, eyebrow = "candidates in") {
  $("#dEyebrow").textContent = eyebrow;
  $("#dTitle").innerHTML = `${esc(title)}<small>${rows.length} ${rows.length === 1 ? "person" : "people"}${sub ? " · " + esc(sub) : ""}</small>`;
  list.innerHTML = rows.length ? "" : `<div class="empty">No candidates match.</div>`;
  rows.forEach((p, i) => {
    const r = document.createElement("div");
    r.className = "row"; r.style.setProperty("--i", Math.min(i, 14));
    r.innerHTML = `<div class="av">${esc(initials(p))}</div>
      <div class="who2"><b>${esc(p.first_name)} ${esc(p.last_name)}</b>
        <div class="em"><a href="mailto:${esc(p.email)}">${esc(p.email)}</a><button class="copy" type="button" aria-label="Copy email"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg></button></div>
        ${p.role_title || p.role_area ? `<div class="role">${esc(p.role_title || "")}${p.role_area ? `<i>${esc(p.role_area)}</i>` : ""}</div>` : ""}
    ${safeUrl(p.portfolio_url) ? `<div class="pf"><a href="${esc(safeUrl(p.portfolio_url))}" target="_blank" rel="noopener noreferrer">${esc(p.portfolio_url.replace(/^https?:\/\//i, "").replace(/\/$/, ""))} ↗</a></div>` : ""}
    ${p.phone ? `<div class="em"><a href="tel:${esc(p.phone.replace(/[^\d+]/g, ""))}">${esc(p.phone)}</a></div>` : ""}
        <div class="meta">${esc(p.address ? p.address + ", " : "")}${esc(p.pin?.city || p.city || "—")} · ${fmtDate(p.created_at)}</div></div>
      <button class="cvbtn" type="button">CV <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>`;
    r.querySelector(".copy").addEventListener("click", async () => { await navigator.clipboard.writeText(p.email); toast("ok", "Email copied", p.email, 2200); });
    r.querySelector(".cvbtn").addEventListener("click", () => openCv(p));
    if (mode !== "spot" && p.pin) r.querySelector(".meta").addEventListener("click", () => flyTo(p.pin));
    list.appendChild(r);
  });
  ctl.autoRotate = false;
  if (!body.classList.contains("drawer-open")) planet.shiftTo(drawerShift());
  body.classList.add("drawer-open");
}
function closeDrawer() {
  if (body.classList.contains("drawer-open")) planet.shiftTo(0);
  body.classList.remove("drawer-open"); mode = null; selected = null;
  globe.pointsData(spots); ctl.autoRotate = !reduce;
}
function flyTo(pin) { ctl.autoRotate = false; globe.pointOfView({ lat: +pin.lat, lng: +pin.lng, altitude: 0.45 }, reduce ? 0 : 1400); planet.follow(reduce ? 0 : 1400); }
function openSpot(d) {
  mode = "spot"; selected = d; ctl.autoRotate = false;
  globe.pointsData(spots);
  flyTo(d);
  showList(d.people, d.city || "Unknown", d.country);
}
$("#dClose").addEventListener("click", closeDrawer);
$("#all").addEventListener("click", () => { mode = "all"; ctl.autoRotate = false; showList(shown(), areaSel.value || "Everyone", "newest first", "all candidates"); });
areaSel.addEventListener("change", () => {
  render();
  if (mode === "all") showList(shown(), areaSel.value || "Everyone", "newest first", "all candidates");
  else if (mode === "search") $("#q").dispatchEvent(new Event("input"));
  else if (mode === "spot") { if (selected) showList(selected.people, selected.city || "Unknown", selected.country); else closeDrawer(); }
});
let qt;
$("#q").addEventListener("input", (e) => {
  clearTimeout(qt);
  qt = setTimeout(() => {
    const q = e.target.value.trim().toLowerCase();
    if (!q) { if (mode === "search") closeDrawer(); return; }
    mode = "search";
    const hits = shown().filter((p) => [p.first_name, p.last_name, p.email, p.phone, p.address, p.role_area, p.role_title, p.portfolio_url, p.city, p.country, p.pin?.city, p.pin?.country].join(" ").toLowerCase().includes(q));
    showList(hits, `“${e.target.value.trim()}”`, "", "search");
  }, 150);
});

// ---- CV preview ---------------------------------------------------------------------
const modal = $("#modal"), mBody = $("#mBody");
async function openCv(p) {
  $("#mAv").textContent = initials(p);
  $("#mName").textContent = `${p.first_name} ${p.last_name}`;
  const a = $("#mEmail"); a.textContent = p.email; a.href = `mailto:${p.email}`;
  const ph = $("#mPhone"); ph.textContent = p.phone ? "· " + p.phone : ""; ph.href = p.phone ? `tel:${p.phone.replace(/[^\d+]/g, "")}` : "#"; ph.hidden = !p.phone;
  mBody.innerHTML = `<div class="msg"><span class="spin">${Array.from({ length: 8 }, (_, i) => `<i style="transform:rotate(${i * 45}deg);animation-delay:${-800 + i * 100}ms"></i>`).join("")}</span></div>`;
  $("#mDl").removeAttribute("href");
  modal.classList.add("open"); modal.setAttribute("aria-hidden", "false");
  sb.from("planet_hire_cv_views").insert({ applicant_id: p.id }).then(() => {});
  const isPdf = /\.pdf$/i.test(p.cv_path);
  const [view, dl] = await Promise.all([
    sb.storage.from("planet-hire-cvs").createSignedUrl(p.cv_path, 300),
    sb.storage.from("planet-hire-cvs").createSignedUrl(p.cv_path, 300, { download: `CV ${p.first_name} ${p.last_name}.${p.cv_path.split(".").pop()}` }),
  ]);
  if (view.error) { mBody.innerHTML = `<div class="msg">Couldn't open this CV.<br>${esc(view.error.message)}</div>`; return; }
  $("#mDl").href = dl.data?.signedUrl || view.data.signedUrl;
  mBody.innerHTML = isPdf
    ? `<iframe title="CV preview" src="${esc(view.data.signedUrl)}#view=FitH"></iframe>`
    : `<div class="msg">Word documents can't be previewed in the browser.<br>Use Download to open it.</div>`;
}
function closeCv() { modal.classList.remove("open"); modal.setAttribute("aria-hidden", "true"); setTimeout(() => { if (!modal.classList.contains("open")) mBody.innerHTML = ""; }, 300); }
$("#mClose").addEventListener("click", closeCv);
modal.addEventListener("click", (e) => { if (e.target === modal) closeCv(); });
addEventListener("keydown", (e) => { if (e.key !== "Escape") return; if (modal.classList.contains("open")) closeCv(); else if (body.classList.contains("drawer-open")) closeDrawer(); });

// ---- auth -------------------------------------------------------------------------------
const lbtn = $("#lbtn");
function lstate(s) {
  lbtn.dataset.state = s; lbtn.disabled = s !== "idle";
  const order = ["idle", "loading", "done"];
  lbtn.querySelectorAll(".st").forEach((x) => { x.classList.toggle("on", x.dataset.s === s); x.classList.toggle("up", order.indexOf(x.dataset.s) < order.indexOf(s)); });
}
function flag(el) { el.classList.remove("bad"); void el.offsetWidth; el.classList.add("bad"); }
let channel;
async function enter(session) {
  const { data: ok } = await sb.rpc("planet_hire_is_recruiter");
  if (!ok) {
    await sb.auth.signOut();
    lstate("idle");
    toast("err", "No recruiter access", "This account isn't on the recruiter list.");
    return;
  }
  $("#who").textContent = session.user.email;
  sb.rpc("planet_hire_is_admin").then(({ data }) => { $("#adminLink").hidden = !data; });
  body.classList.remove("locked"); body.classList.add("authed");
  await loadPeople();
  channel = sb.channel("recruiter-pins")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "planet_hire_pins" }, ({ new: p }) => {
      toast("info", `New candidate in ${p.city || p.country || "the world"}`, "Just joined the planet.");
      setTimeout(loadPeople, 800);
    }).subscribe();
}
$("#login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#lemail").value.trim(), password = $("#lpass").value;
  if (!email) return flag($("#lemail").parentElement);
  if (!password) return flag($("#lpass").parentElement);
  lstate("loading");
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    lstate("idle"); flag($("#lpass").parentElement);
    return toast("err", "Couldn't sign in", error.message === "Invalid login credentials" ? "Wrong email or password." : error.message);
  }
  lstate("done");
  $("#lpass").value = "";
  await enter(data.session);
  setTimeout(() => lstate("idle"), 600);
});
$("#out").addEventListener("click", async () => {
  await sb.auth.signOut();
  channel && sb.removeChannel(channel);
  people = []; render(); closeDrawer();
  body.classList.remove("authed"); body.classList.add("locked");
  globe.pointOfView({ lat: 30, lng: 18, altitude: mobile.matches ? 2.8 : 2.2 }, reduce ? 0 : 1000);
  planet.follow(reduce ? 0 : 1000);
});

const { data: { session } } = await sb.auth.getSession();
if (session) enter(session);
