// Cookie banner. Google Tag Manager loads only after the visitor accepts.
// Any element with data-cookie-settings reopens the banner.
// <script src="/assets/consent.js" data-pos="top"> puts the banner top left under the header (on phones: above the
// floating button) instead of at the bottom right.
(() => {
  const GTM = 'GTM-KQ86NRK9', KEY = 'cookie-consent', MAX_AGE = 365 * 864e5;
  const top = document.currentScript.dataset.pos === 'top';
  let loaded = false, banner = null, saved = null;

  const read = () => {
    try { const c = JSON.parse(localStorage.getItem(KEY)); return c && Date.now() - c.at < MAX_AGE ? c.choice : null; } catch { return null; }
  };
  const save = choice => { saved = choice; try { localStorage.setItem(KEY, JSON.stringify({ choice, at: Date.now() })); } catch {} };

  const loadGtm = () => {
    if (loaded) return; loaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    // The banner asks about analytics only, so advertising stays off.
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    gtag('js', new Date());
    const s = document.createElement('script'); s.async = true;
    s.src = 'https://www.googletagmanager.com/gtm.js?id=' + GTM;
    document.head.append(s);
  };

  const clearCookies = () => {
    const parts = location.hostname.split('.');
    const domains = ['', ...parts.map((_, i) => '; domain=.' + parts.slice(i).join('.'))];
    document.cookie.split('; ').map(c => c.split('=')[0]).filter(n => /^_ga(_|$)/.test(n))
      .forEach(n => domains.forEach(d => { document.cookie = n + '=; path=/; max-age=0' + d; }));
  };

  const css = `
.ck{position:fixed;z-index:45;right:max(4vw,16px);bottom:max(24px,env(safe-area-inset-bottom));box-sizing:border-box;width:min(400px,calc(100vw - 32px));padding:20px;border-radius:18px;border:1px solid #2c2d32;background:#121316;color:#f1f0ee;box-shadow:0 30px 70px -20px rgba(0,0,0,.6);font:14px/1.55 Inter,system-ui,sans-serif;opacity:0;transform:translateY(12px);transition:opacity 300ms cubic-bezier(.23,1,.32,1),transform 300ms cubic-bezier(.23,1,.32,1)}
.ck.top{right:auto;left:max(4vw,16px);bottom:auto;top:72px;transform:translateY(-12px)}
.ck.on{opacity:1;transform:none}
.ck p{margin:0 0 14px;color:#c9cad0;max-width:none;font-size:14px}
.ck a{color:#f1f0ee;text-underline-offset:3px}
.ck div{display:flex;gap:10px}
.ck button{flex:1;min-height:44px;border-radius:999px;border:1px solid #f1f0ee;background:#f1f0ee;color:#0b0c0e;font:600 14px Inter,system-ui,sans-serif;cursor:pointer;transition:transform 160ms cubic-bezier(.23,1,.32,1)}
.ck button:active{transform:scale(.97)}
.ck button:focus-visible,.ck a:focus-visible,[data-cookie-settings]:focus-visible{outline:2px solid #ff3b2e;outline-offset:3px}
@media(max-width:900px){.ck.top{z-index:14;top:auto;bottom:calc(92px + env(safe-area-inset-bottom));transform:translateY(12px)}.ck.top.on{transform:none}}
@media(max-width:480px){.ck{right:16px;bottom:max(16px,env(safe-area-inset-bottom));padding:16px}.ck.top{left:16px}}
@media(prefers-reduced-motion:reduce){.ck{transition:none}}
[data-cookie-settings]{padding:0;border:0;background:none;color:inherit;font:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}`;

  const close = () => { const b = banner; banner = null; if (!b) return; b.classList.remove('on'); setTimeout(() => b.remove(), 300); };
  const choose = choice => {
    save(choice); close();
    if (choice === 'accepted') loadGtm();
    else { clearCookies(); if (loaded) location.reload(); }
  };
  const open = focus => {
    if (!banner) {
      banner = document.createElement('section');
      banner.className = 'ck' + (top ? ' top' : '');
      banner.setAttribute('aria-label', 'Cookies');
      banner.innerHTML = '<p>Can we use Google Analytics cookies to see how this site is used? Nothing from Google Analytics loads unless you accept. <a href="/developer-planet/privacy">Privacy notice</a></p><div><button type="button" data-c="declined">Decline</button><button type="button" data-c="accepted">Accept</button></div>';
      banner.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) choose(b.dataset.c); });
      document.body.append(banner);
      banner.getBoundingClientRect(); banner.classList.add('on');
    }
    if (focus) banner.querySelector('button').focus();
  };

  saved = read();
  if (saved === 'accepted') loadGtm();
  else clearCookies(); // Analytics can rewrite a cookie while the page unloads after a withdrawal
  document.addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style'); st.textContent = css; document.head.append(st);
    document.addEventListener('click', e => { if (e.target.closest('[data-cookie-settings]')) open(true); });
    if (!saved) open(false);
  });
})();
