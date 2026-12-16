// Shared Planet Hire globe helpers: country borders, city names on zoom,
// pins that shrink as you zoom in, and a smooth sideways shift for side panels.

const CSS = `
.gcity{display:flex;align-items:center;gap:5px;font:500 11px/1 "JetBrains Mono",ui-monospace,monospace;color:rgba(241,240,238,.78);white-space:nowrap;pointer-events:none;transform:translate(-3px,-50%);text-shadow:0 1px 3px #0b0c0e,0 0 8px #0b0c0e;opacity:0;animation:gcityIn 300ms cubic-bezier(.23,1,.32,1) forwards}
.gcity i{width:4px;height:4px;border-radius:50%;background:rgba(241,240,238,.6);flex:none}
.gcity.big{font-size:12px;color:rgba(241,240,238,.92)}
@keyframes gcityIn{to{opacity:1}}
@media(prefers-reduced-motion:reduce){.gcity{animation:none;opacity:1}}`;

const easeOut = (t) => 1 - Math.pow(1 - t, 4);
const toRad = Math.PI / 180;
function angDist(lat1, lng1, lat2, lng2) {
  const a = Math.sin((lat2 - lat1) * toRad / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin((lng2 - lng1) * toRad / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(a))) / toRad;
}

export function enhanceGlobe(globe, { el, base = new URL(".", import.meta.url).href, reduce = false, homeAltitude = 2.2, onScale, countries } = {}) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  // borders (thin 1px lines)
  fetch(base + "borders.json").then((r) => r.json()).then((lines) => {
    globe.pathsData(lines)
      .pathPointLat((p) => p[0]).pathPointLng((p) => p[1]).pathPointAlt(0.0015)
      .pathColor(() => "rgba(241,240,238,0.22)").pathStroke(null).pathTransitionDuration(0);
  }).catch(() => {});

  // flat land underneath the dots, so land still reads when dots shrink on zoom
  if (countries) {
    globe.polygonsData(countries).polygonCapColor(() => "rgba(241,240,238,0.045)").polygonSideColor(() => "rgba(0,0,0,0)")
      .polygonStrokeColor(() => false).polygonAltitude(0.0006).polygonsTransitionDuration(0).polygonLabel(() => "");
  }

  // dots get finer as you zoom in (bigger margin = smaller dot)
  let margin = globe.hexPolygonMargin();
  const baseMargin = margin;
  function dots(pov) {
    const m = pov.altitude < 0.55 ? 0.86 : pov.altitude < 1.1 ? 0.72 : baseMargin;
    if (m === margin) return;
    margin = m;
    globe.hexPolygonsTransitionDuration(reduce ? 0 : 400).hexPolygonMargin(m);
  }

  // city names: only when zoomed in, only the biggest ones in view, spaced apart
  let cities = [];
  fetch(base + "cities.json").then((r) => r.json()).then((c) => { cities = c; update(); }).catch(() => {});
  const nodes = new Map();
  function node(c) {
    let n = nodes.get(c[0] + c[1]);
    if (!n) {
      n = document.createElement("div");
      n.className = "gcity" + (c[3] > 1e6 ? " big" : "");
      n.innerHTML = "<i></i><span></span>";
      n.lastChild.textContent = c[0];
      nodes.set(c[0] + c[1], n);
    }
    return n;
  }
  let shownKey = "";
  function showCities(pov) {
    if (!cities.length || pov.altitude > 1.15) {
      if (shownKey) { globe.htmlElementsData([]); shownKey = ""; }
      return;
    }
    const radius = Math.min(60, pov.altitude * 42);
    const minSep = pov.altitude * 3.6;
    const max = pov.altitude < 0.5 ? 45 : 28;
    const picked = [];
    for (const c of cities) {
      if (angDist(pov.lat, pov.lng, c[1], c[2]) > radius) continue;
      if (picked.some((p) => angDist(p[1], p[2], c[1], c[2]) < minSep)) continue;
      picked.push(c);
      if (picked.length >= max) break;
    }
    const key = picked.map((c) => c[0]).join("|");
    if (key === shownKey) return;
    shownKey = key;
    globe.htmlElementsData(picked.map((c) => ({ lat: c[1], lng: c[2], c })))
      .htmlElement((d) => node(d.c)).htmlAltitude(0.002).htmlTransitionDuration(0);
  }

  // pins shrink as you zoom in so a city stays a city
  let lastK = 1;
  function scale(pov) {
    const k = Math.max(0.07, Math.min(1.15, pov.altitude / homeAltitude));
    if (Math.abs(k - lastK) / lastK < 0.06) return;
    lastK = k;
    onScale && onScale(k);
  }

  let raf = 0;
  function update() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const pov = globe.pointOfView();
      scale(pov);
      dots(pov);
      showCities(pov);
    });
  }
  globe.onZoom(update);

  // smooth horizontal shift of the rendered globe (for a side drawer), no canvas resize
  const cam = globe.camera();
  let shift = 0, shiftAnim = 0;
  function applyShift(x) {
    const w = el.clientWidth, h = el.clientHeight;
    if (Math.abs(x) < 0.5) cam.clearViewOffset();
    else cam.setViewOffset(w, h, x, 0, w, h);
    cam.updateProjectionMatrix();
  }
  function shiftTo(px, ms = 500) {
    cancelAnimationFrame(shiftAnim);
    const from = shift, t0 = performance.now(), d = reduce ? 0 : ms;
    const step = (now) => {
      const t = d ? Math.min(1, (now - t0) / d) : 1;
      shift = from + (px - from) * easeOut(t);
      applyShift(shift);
      if (t < 1) shiftAnim = requestAnimationFrame(step);
    };
    shiftAnim = requestAnimationFrame(step);
  }
  addEventListener("resize", () => requestAnimationFrame(() => applyShift(shift)));

  // keep labels/pins in sync during programmatic camera moves (pointOfView tweens)
  let followT = 0;
  function follow(ms) {
    clearInterval(followT);
    const end = performance.now() + ms + 100;
    followT = setInterval(() => { update(); if (performance.now() > end) clearInterval(followT); }, 90);
  }

  return { update, shiftTo, follow, get scaleK() { return lastK; } };
}
