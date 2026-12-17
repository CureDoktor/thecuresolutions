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

export function enhanceGlobe(globe, { el, base = new URL(".", import.meta.url).href, reduce = false, homeAltitude = 2.2, onScale, countries, keepStill } = {}) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  // borders (thin 1px lines)
  fetch(base + "borders.json").then((r) => r.json()).then((lines) => {
    globe.pathsData(lines)
      .pathPointLat((p) => p[0]).pathPointLng((p) => p[1]).pathPointAlt(0.003)
      .pathColor(() => "rgba(241,240,238,0.22)").pathStroke(null).pathTransitionDuration(0);
  }).catch(() => {});

  // flat land underneath the dots, so land still reads when dots shrink on zoom
  let capMat = null;
  if (countries) {
    // Lifted clear of the globe surface and never writing depth, so it can't
    // z-fight with the sphere or hide the dots (that showed up as flickering holes).
    capMat = globe.globeMaterial().clone();
    capMat.color.set("#000000");
    capMat.emissive && capMat.emissive.set("#f1f0ee");
    capMat.specular && capMat.specular.set("#000000");
    Object.assign(capMat, { transparent: true, opacity: 0.045, depthWrite: false });
    globe.polygonsData(countries).polygonCapMaterial(() => capMat).polygonSideColor(() => "rgba(0,0,0,0)")
      .polygonStrokeColor(() => false).polygonAltitude(0.004).polygonsTransitionDuration(0).polygonLabel(() => "");
  }

  // dots get finer as you zoom in (bigger margin = smaller dot)
  let margin = globe.hexPolygonMargin();
  const baseMargin = margin;
  function dots(pov) {
    const a = pov.altitude;
    const m = a < 0.12 ? 0.96 : a < 0.25 ? 0.92 : a < 0.55 ? 0.86 : a < 1.1 ? 0.72 : baseMargin;
    if (capMat) capMat.opacity = a < 0.25 ? 0.08 : 0.045; // land reads better up close
    if (m === margin) return;
    margin = m;
    // no transition: animating the margin rebuilds every dot's geometry each frame
    globe.hexPolygonsTransitionDuration(0).hexPolygonMargin(m);
  }

  // city names: only when zoomed in, only the biggest ones in view, spaced apart
  let cities = [];
  fetch(base + "cities.json").then((r) => r.json()).then((c) => { cities = c; update(); }).catch(() => {});
  // One stable datum + element per city, so the globe keeps existing labels
  // in place instead of rebuilding (and re-fading) all of them on every move.
  const data = new Map();
  function datum(c) {
    const k = c[0] + c[1] + c[2];
    let d = data.get(k);
    if (!d) {
      const n = document.createElement("div");
      n.className = "gcity" + (c[3] > 1e6 ? " big" : "");
      n.innerHTML = "<i></i><span></span>";
      n.lastChild.textContent = c[0];
      d = { lat: c[1], lng: c[2], c, n };
      data.set(k, d);
    }
    return d;
  }
  globe.htmlElement((d) => d.n).htmlAltitude(0.004).htmlTransitionDuration(0);
  let shown = [];
  let shownKey = "";
  function showCities(pov) {
    if (!cities.length || pov.altitude > 1.15) {
      if (shownKey) { globe.htmlElementsData([]); shownKey = ""; shown = []; }
      return;
    }
    const radius = Math.min(60, pov.altitude * 42);
    const minSep = pov.altitude * 3.6;
    const max = pov.altitude < 0.5 ? 45 : 28;
    const picked = [];
    // keep labels that are already on screen first, so the set barely changes while spinning
    for (const d of shown) {
      const c = d.c;
      if (angDist(pov.lat, pov.lng, c[1], c[2]) > radius) continue;
      if (picked.some((p) => angDist(p[1], p[2], c[1], c[2]) < minSep)) continue;
      picked.push(c);
      if (picked.length >= max) break;
    }
    for (const c of cities) {
      if (picked.length >= max) break;
      if (picked.includes(c)) continue;
      if (angDist(pov.lat, pov.lng, c[1], c[2]) > radius) continue;
      if (picked.some((p) => angDist(p[1], p[2], c[1], c[2]) < minSep)) continue;
      picked.push(c);
      if (picked.length >= max) break;
    }
    const key = picked.map((c) => c[0] + c[1]).sort().join("|");
    if (key === shownKey) return;
    shownKey = key;
    shown = picked.map(datum);
    globe.htmlElementsData(shown);
  }

  // pins shrink as you zoom in so a city stays a city
  let lastK = 1;
  function scale(pov) {
    const k = Math.max(0.02, Math.min(1.15, pov.altitude / homeAltitude));
    if (Math.abs(k - lastK) / lastK < 0.06) return;
    lastK = k;
    onScale && onScale(k);
    rescaleHits && rescaleHits();
  }

  // Keep the camera's near plane close to the surface: much finer depth
  // precision, so thin layers (dots, borders, land) stop flickering.
  const cam = globe.camera();
  function near(pov) {
    const n = Math.max(0.5, Math.min(40, pov.altitude * 100 * 0.4));
    if (Math.abs(cam.near - n) / n < 0.1) return;
    cam.near = n;
    cam.updateProjectionMatrix();
  }

  // the idle spin is an angle per second, so slow it down as you zoom in
  let baseSpin = 0, lastSpin = null;
  function spin(pov) {
    const c = globe.controls();
    if (lastSpin === null || Math.abs(c.autoRotateSpeed - lastSpin) > 1e-9) baseSpin = c.autoRotateSpeed; // page changed it
    lastSpin = baseSpin * Math.max(0.06, Math.min(1, pov.altitude / homeAltitude));
    c.autoRotateSpeed = lastSpin;
  }

  // Cheap things follow the camera every frame. Rebuilding the dots and pins is
  // expensive, so that waits until the zoom settles; city labels refresh at most
  // every 150 ms while moving.
  let raf = 0, settleT = 0, lastCities = 0;
  function settle() {
    const pov = globe.pointOfView();
    scale(pov);
    dots(pov);
    showCities(pov);
    lastCities = performance.now();
  }
  function update() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const pov = globe.pointOfView();
      near(pov);
      spin(pov);
      if (performance.now() - lastCities > 150) { showCities(pov); lastCities = performance.now(); }
      clearTimeout(settleT);
      settleT = setTimeout(settle, 160);
    });
  }

  // Retina screens draw 4x the pixels; 1.5x looks the same on a moving globe and is far lighter.
  globe.renderer().setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  globe.onZoom(update);

  // Bigger invisible hit area around each pin. Pins shrink as you zoom in, so the
  // drawn dot alone becomes a few pixels wide; this keeps it easy to hover and click.
  // Classes come from the globe's own scene, so no extra three.js import is needed.
  // The globe adds its meshes a moment after start-up, so wait for one to borrow from.
  const hitMeshes = new Set();
  let rescaleHits = null, hitTries = 0;
  function setupHits() {
  let sphereMesh = null;
  globe.scene().traverse((o) => { if (!sphereMesh && o.isMesh && o.geometry?.type === "SphereGeometry") sphereMesh = o; });
  if (!sphereMesh) { if (hitTries++ < 300) requestAnimationFrame(setupHits); return; }
  {
    const Mesh = sphereMesh.constructor, Geo = sphereMesh.geometry.constructor;
    const hitGeo = new Geo(1, 10, 8);
    const hitMat = globe.globeMaterial().clone();
    Object.assign(hitMat, { colorWrite: false, depthWrite: false, transparent: true, opacity: 0 });
    // hit radius: a bit bigger than the drawn pin, and never under ~20 px on screen
    const hitR = (d) => Math.max(r0(d) * 1.745 * 1.6, 2.2 * globe.pointOfView().altitude);
    const r0 = (d) => { const f = globe.pointRadius(); return (typeof f === "function" ? f(d) : f) || 0.5; };
    globe.objectLat((d) => d.lat).objectLng((d) => d.lng).objectAltitude(0).objectFacesSurface(false)
      .objectThreeObject((d) => {
        const m = new Mesh(hitGeo, hitMat);
        m.__pin = d;
        m.scale.setScalar(hitR(d)); // in globe units (globe radius 100)
        hitMeshes.add(m);
        return m;
      })
      .objectLabel((d) => { const f = globe.pointLabel(); return typeof f === "function" ? f(d) : ""; })
      .onObjectClick((d, ev, c) => { const f = globe.onPointClick(); if (typeof f === "function") f(d, ev, c); });
    const setPoints = globe.pointsData.bind(globe);
    globe.pointsData = function (data) {
      if (!arguments.length) return setPoints();
      hitMeshes.clear();
      globe.objectsData(data);
      return setPoints(data);
    };
    globe.objectsData(setPoints());
    globe.onObjectHover(onPinHover);
    // keep hit areas in step with pin size changes on zoom
    rescaleHits = () => hitMeshes.forEach((m) => { if (m.parent) m.scale.setScalar(hitR(m.__pin)); else hitMeshes.delete(m); });
  }
  }

  // stop the slow spin while the pointer is on a pin, resume when it leaves
  let hovering = false, resume = false;
  const onPinHover = (d) => {
    const c = globe.controls();
    el.style.cursor = d ? "pointer" : "";
    if (d && !hovering) { resume = c.autoRotate; c.autoRotate = false; }
    if (!d && hovering && resume && !(keepStill && keepStill())) c.autoRotate = !reduce;
    hovering = !!d;
  };
  globe.onPointHover(onPinHover);
  setupHits();

  // smooth horizontal shift of the rendered globe (for a side drawer), no canvas resize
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

  settle();
  return { update, shiftTo, follow, get scaleK() { return lastK; }, get hovering() { return hovering; } };
}
