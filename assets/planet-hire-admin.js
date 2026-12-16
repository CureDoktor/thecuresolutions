const SUPABASE_URL = "https://dzjszztjnqsaehpvvipn.supabase.co";
const SUPABASE_KEY = "sb_publishable_M9J7X3XXJcMEa-krDcZyiQ_HixyOC0M";
const { createClient } = await import(new URL("./vendor/supabase-js-2.120.1.js", import.meta.url).href);
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
document.querySelectorAll(".spin").forEach((s) => s.innerHTML = Array.from({ length: 8 }, (_, i) => `<i style="transform:rotate(${i * 45}deg);animation-delay:${-800 + i * 100}ms"></i>`).join(""));

const stack = $("#toasts");
function layoutToasts() { [...stack.querySelectorAll(".toast:not(.out)")].reverse().forEach((t, i) => { t.style.setProperty("--i", i); t.style.zIndex = 100 - i; t.classList.toggle("hidden", i > 2); }); }
function toast(kind, title, text = "", ms = 4000) {
  const t = document.createElement("div");
  t.className = `toast ${kind}`; t.setAttribute("role", kind === "err" ? "alert" : "status");
  const ic = kind === "ok" ? '<path d="M5 12.5l4.5 4.5L19 7.5"/>' : '<path d="M12 7v6M12 17h.01"/>';
  t.innerHTML = `<div class="dot"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">${ic}</svg></div><div><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ""}</div>`;
  stack.appendChild(t); layoutToasts();
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add("in")));
  const close = () => { t.classList.add("out"); layoutToasts(); setTimeout(() => { t.remove(); layoutToasts(); }, 260); };
  t.addEventListener("click", close); setTimeout(close, ms);
}
function btnState(btn, s) {
  btn.dataset.state = s; btn.disabled = s !== "idle";
  const order = ["idle", "loading", "done"];
  btn.querySelectorAll(".st").forEach((x) => { x.classList.toggle("on", x.dataset.s === s); x.classList.toggle("up", order.indexOf(x.dataset.s) < order.indexOf(s)); });
}
function flag(el) { el.classList.remove("bad"); void el.offsetWidth; el.classList.add("bad"); }

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
function ago(s) {
  if (!s) return "never";
  const sec = (new Date(s) - Date.now()) / 1000, a = Math.abs(sec);
  if (a < 60) return rtf.format(Math.round(sec), "second");
  if (a < 3600) return rtf.format(Math.round(sec / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(sec / 3600), "hour");
  if (a < 86400 * 30) return rtf.format(Math.round(sec / 86400), "day");
  return new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
const week = Date.now() - 7 * 86400e3;

let me = "";
async function load() {
  const [rec, views, cand] = await Promise.all([
    sb.rpc("planet_hire_admin_recruiters"),
    sb.rpc("planet_hire_admin_views", { max_rows: 200 }),
    sb.from("planet_hire_pins").select("id", { count: "exact", head: true }),
  ]);
  if (rec.error) return toast("err", "Couldn't load recruiters", rec.error.message);
  const rows = rec.data || [], vs = views.data || [];
  $("#tRec").textContent = rows.length;
  $("#tActive").textContent = rows.filter((r) => r.last_sign_in_at && new Date(r.last_sign_in_at) > week).length;
  $("#tViews").textContent = vs.filter((v) => new Date(v.viewed_at) > week).length;
  $("#tCand").textContent = cand.count ?? 0;
  $("#recSub").textContent = `${rows.length} with access`;
  const tb = $("#recRows"); tb.innerHTML = "";
  rows.forEach((r) => {
    const tr = document.createElement("tr");
    const recent = r.last_sign_in_at && Date.now() - new Date(r.last_sign_in_at) < 3600e3;
    tr.innerHTML = `<td><b>${esc(r.name || r.email.split("@")[0])}</b>${r.is_admin ? '<span class="tag admin">admin</span>' : ""}${r.has_account ? "" : '<span class="tag noacc">no account</span>'}<div class="em">${esc(r.email)}</div></td>
      <td class="num">${recent ? '<span class="dotlive"></span>' : ""}${esc(ago(r.last_sign_in_at))}</td>
      <td class="num hide-sm">${r.cv_views}${r.last_view_at ? `<div class="em">last ${esc(ago(r.last_view_at))}</div>` : ""}</td>
      <td style="text-align:right">${r.email === me ? "" : '<button class="rm" type="button">Remove</button>'}</td>`;
    const rm = tr.querySelector(".rm");
    if (rm) {
      let t;
      rm.addEventListener("click", async () => {
        if (!rm.classList.contains("sure")) { rm.classList.add("sure"); rm.textContent = "Sure?"; clearTimeout(t); t = setTimeout(() => { rm.classList.remove("sure"); rm.textContent = "Remove"; }, 3000); return; }
        rm.disabled = true; rm.textContent = "Removing…";
        const res = await callAdmin({ action: "remove", email: r.email });
        if (res.ok) { toast("ok", "Access removed", `${r.email} can no longer sign in.`); load(); }
        else { rm.disabled = false; rm.classList.remove("sure"); rm.textContent = "Remove"; toast("err", "Couldn't remove", res.error); }
      });
    }
    tb.appendChild(tr);
  });
  const feed = $("#feed"); feed.innerHTML = vs.length ? "" : '<li class="empty" style="display:block">No CVs opened yet.</li>';
  vs.forEach((v) => {
    const li = document.createElement("li");
    li.innerHTML = `<div class="ic"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg></div>
      <div><b>${esc(v.recruiter_email)}</b> opened <b>${esc(v.first_name)} ${esc(v.last_name)}</b>'s CV<small>${esc(v.city || "—")} · ${esc(ago(v.viewed_at))}</small></div>`;
    feed.appendChild(li);
  });
}

async function callAdmin(payload) {
  const { data: { session } } = await sb.auth.getSession();
  try {
    const r = await fetch(SUPABASE_URL + "/functions/v1/planet-hire-admin", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: `Bearer ${session?.access_token}` },
      body: JSON.stringify(payload),
    });
    const d = await r.json().catch(() => ({}));
    const msg = { email_invalid: "That email doesn't look right.", password_short: "Password needs at least 10 characters.", cannot_remove_self: "You can't remove yourself.", forbidden: "Admins only." };
    return r.ok ? { ok: true, ...d } : { ok: false, error: msg[d.error] || d.detail || d.error || "Server error" };
  } catch { return { ok: false, error: "Network error" }; }
}

// add recruiter
$("#gen").addEventListener("click", async () => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const pw = Array.from(crypto.getRandomValues(new Uint32Array(14)), (n) => abc[n % abc.length]).join("");
  $("#aPass").value = pw;
  try { await navigator.clipboard.writeText(pw); toast("ok", "Password copied", "Paste it into your message to the recruiter."); } catch {}
});
$("#add").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#aEmail").value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return flag($("#aEmail").parentElement);
  const btn = $("#abtn"); btnState(btn, "loading");
  const res = await callAdmin({ action: "add", email, name: $("#aName").value.trim(), password: $("#aPass").value, is_admin: $("#aAdmin").checked });
  if (!res.ok) { btnState(btn, "idle"); if (/password/i.test(res.error)) flag($("#aPass").parentElement); return toast("err", "Couldn't add recruiter", res.error); }
  btnState(btn, "done");
  toast("ok", "Recruiter added", res.created ? `${email} can sign in now.` : `${email} already had an account and now has access.`);
  $("#add").reset(); load();
  setTimeout(() => btnState(btn, "idle"), 1400);
});

// auth
async function enter(session) {
  const { data: ok } = await sb.rpc("planet_hire_is_admin");
  if (!ok) {
    await sb.auth.signOut(); showLogin();
    return toast("err", "Admins only", "This account can't open the admin page.");
  }
  me = session.user.email.toLowerCase();
  $("#who").textContent = me;
  $("#login").classList.add("hide"); $("#nav").classList.remove("hide"); $("#dash").classList.remove("hide");
  await load();
}
function showLogin() { $("#dash").classList.add("hide"); $("#nav").classList.add("hide"); $("#login").classList.remove("hide"); }
$("#login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("#lemail").value.trim(), password = $("#lpass").value;
  if (!email) return flag($("#lemail").parentElement);
  if (!password) return flag($("#lpass").parentElement);
  const btn = $("#lbtn"); btnState(btn, "loading");
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) { btnState(btn, "idle"); flag($("#lpass").parentElement); return toast("err", "Couldn't sign in", error.message === "Invalid login credentials" ? "Wrong email or password." : error.message); }
  btnState(btn, "done"); $("#lpass").value = "";
  await enter(data.session); btnState(btn, "idle");
});
$("#out").addEventListener("click", async () => { await sb.auth.signOut(); showLogin(); });
document.querySelectorAll("button.submit").forEach((b) => btnState(b, "idle"));

const { data: { session } } = await sb.auth.getSession();
if (session) enter(session); else showLogin();
