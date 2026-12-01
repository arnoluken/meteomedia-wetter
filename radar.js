// ============================================================
// Regenradar — Karte um die Station, ohne Kartenbibliothek
//
// Grundkarte: OpenStreetMap-Kacheln (Web-Mercator), fester Ausschnitt.
// Radar in Deutschland: DWD-WMS „Niederschlagsradar“ (1 km, 5 min,
// bis +2 h Vorhersage), ein Bild je Zeitschritt in Kartengröße.
// Sonst: RainViewer-Kacheln der letzten 2 Stunden (weltweit).
// Schnittstelle für app.js: radarSetStation(lat, lon, utcOffsetSek)
// ============================================================

(() => {
  const TILE = 256;
  const R = 20037508.342789244;              // halbe Erdumfangsbreite in Web-Mercator-Metern
  const ZOOMS = { nah: 9, mittel: 7, weit: 6 };
  const RAINVIEWER_MAX_ZOOM = 7;             // feiner liefert RainViewer keine Kacheln
  const STEP_MIN = 15;                       // Abstand der Zeitschritte
  const STORAGE_KEY = 'wetterapp.radar';

  const $ = id => document.getElementById(id);
  const box = $('radar-box');
  const map = $('radar-map');
  const slider = $('radar-slider');
  const playBtn = $('radar-play');

  const st = {
    lat: null, lon: null, utcOffset: 0,
    zoomKey: 'mittel',
    frames: [],      // { ms, url | tiles, forecast, layer }
    idx: 0,
    builtKey: '',
    builtAt: 0,
    timer: null,
    view: null,      // { z, left, top, W, H }
  };

  // --- Einstellungen merken (aufgeklappt, Ausschnitt) ---
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (s && ZOOMS[s.zoom]) st.zoomKey = s.zoom;
    if (s && s.open) box.open = true;
  } catch (e) { /* ohne gespeicherten Stand */ }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ open: box.open, zoom: st.zoomKey })); } catch (e) { /* privater Modus */ }
  }

  // --- Web-Mercator: Koordinate → Weltpixel bei Zoom z ---
  const worldX = (lon, z) => (lon + 180) / 360 * TILE * 2 ** z;
  function worldY(lat, z) {
    const s = Math.sin(lat * Math.PI / 180);
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z;
  }

  const inGermany = (lat, lon) => lat >= 47 && lat <= 55.2 && lon >= 5.5 && lon <= 15.5;

  function stationClock(ms) {
    const t = new Date(ms + st.utcOffset * 1000);
    return `${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`;
  }

  // Kacheln für den Ausschnitt; jede Kachel mit ihrer Bildschirmposition
  function tilesFor(view, z) {
    const out = [];
    const n = 2 ** z;
    for (let ty = Math.floor(view.top / TILE); ty <= Math.floor((view.top + view.H) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = Math.floor(view.left / TILE); tx <= Math.floor((view.left + view.W) / TILE); tx++) {
        out.push({ x: ((tx % n) + n) % n, y: ty, left: tx * TILE - view.left, top: ty * TILE - view.top });
      }
    }
    return out;
  }

  function tileImg(src, left, top, size) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.loading = 'eager';
    img.draggable = false;
    img.style.cssText = `left:${left}px;top:${top}px;width:${size}px;height:${size}px`;
    return img;
  }

  // ============================================================
  // AUFBAU
  // ============================================================

  async function build(force) {
    if (!box.open || st.lat == null) return;
    const W = map.clientWidth, H = map.clientHeight;
    if (!W || !H) return;
    const key = [st.lat, st.lon, st.zoomKey, W, H].join('|');
    if (!force && key === st.builtKey && Date.now() - st.builtAt < 10 * 60 * 1000) return;
    st.builtKey = key;
    st.builtAt = Date.now();
    stop();

    const dwd = inGermany(st.lat, st.lon);
    let z = ZOOMS[st.zoomKey];
    if (!dwd) z = Math.min(z, RAINVIEWER_MAX_ZOOM);
    const view = { z, W, H, left: worldX(st.lon, z) - W / 2, top: worldY(st.lat, z) - H / 2 };
    st.view = view;

    document.querySelectorAll('.radar-zoom button').forEach(b => {
      b.classList.toggle('active', b.dataset.zoom === st.zoomKey);
      b.setAttribute('aria-pressed', String(b.dataset.zoom === st.zoomKey));
    });

    // Grundkarte
    const base = $('radar-base');
    base.textContent = '';
    tilesFor(view, z).forEach(t => base.appendChild(
      tileImg(`https://tile.openstreetmap.org/${z}/${t.x}/${t.y}.png`, t.left, t.top, TILE)));

    $('radar-layers').textContent = '';
    st.frames = [];
    $('radar-note').textContent = 'Radar wird geladen …';

    try {
      if (dwd) dwdFrames(view);
      else await rainviewerFrames(view);
    } catch (e) {
      console.error('Radar error:', e);
      $('radar-note').textContent = 'Radardaten nicht erreichbar.';
      return;
    }
    $('radar-src').textContent = dwd ? 'DWD' : 'RainViewer';
    $('radar-note').textContent = dwd
      ? 'Radar: Deutscher Wetterdienst, 1 km; Zeiten nach „jetzt“ sind Vorhersage. Farbe: hell schwach, dunkel/rot stark.'
      : 'Radar: RainViewer; außerhalb Deutschlands nur die letzten 2 Stunden, keine Vorhersage.';
    slider.max = String(st.frames.length - 1);
    show(st.frames.findIndex(f => f.now) >= 0 ? st.frames.findIndex(f => f.now) : st.frames.length - 1);
  }

  // DWD: ein WMS-Bild je Zeitschritt, Ausschnitt exakt wie die Grundkarte
  function dwdFrames(view) {
    const mpp = 2 * R / (TILE * 2 ** view.z);   // Meter pro Pixel
    const bbox = [
      view.left * mpp - R, R - (view.top + view.H) * mpp,
      (view.left + view.W) * mpp - R, R - view.top * mpp,
    ].map(v => v.toFixed(1)).join(',');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(view.W * dpr), h = Math.round(view.H * dpr);
    // letzte sichere Analyse: 10 min Verzug, auf volle 5 min abgerundet
    const step5 = 5 * 60 * 1000;
    const nowMs = Math.floor((Date.now() - 10 * 60 * 1000) / step5) * step5;
    for (let m = -90; m <= 105; m += STEP_MIN) {
      const ms = nowMs + m * 60 * 1000;
      const time = new Date(ms).toISOString().replace('.000Z', 'Z');
      st.frames.push({
        ms, now: m === 0, forecast: m > 0,
        url: 'https://maps.dwd.de/geoserver/dwd/wms?service=WMS&version=1.3.0&request=GetMap'
          + '&layers=dwd:Niederschlagsradar&styles=&format=image/png&transparent=true'
          + `&crs=EPSG:3857&bbox=${bbox}&width=${w}&height=${h}&time=${time}`,
      });
    }
  }

  // RainViewer: Liste der verfügbaren Zeitschritte, dann Kacheln je Schritt
  async function rainviewerFrames(view) {
    const resp = await fetch('https://api.rainviewer.com/public/weather-maps.json');
    const data = await resp.json();
    const past = (data.radar && data.radar.past) || [];
    const tiles = tilesFor(view, view.z);
    past.forEach((p, k) => {
      st.frames.push({
        ms: p.time * 1000, now: k === past.length - 1, forecast: false,
        tiles: tiles.map(t => ({ ...t, src: `${data.host}${p.path}/256/${view.z}/${t.x}/${t.y}/2/1_1.png` })),
      });
    });
    if (!st.frames.length) throw new Error('keine RainViewer-Zeitschritte');
  }

  // ============================================================
  // ANZEIGE UND ABSPIELEN
  // ============================================================

  // Ebene eines Zeitschritts erst bei Bedarf anlegen (lädt dann die Bilder)
  function layerFor(f) {
    if (f.layer) return f.layer;
    const layer = document.createElement('div');
    layer.className = 'radar-frame';
    if (f.url) {
      const img = tileImg(f.url, 0, 0, 0);
      img.style.cssText = 'left:0;top:0;width:100%;height:100%';
      img.addEventListener('error', () => { f.failed = true; if (st.frames[st.idx] === f) label(); });
      layer.appendChild(img);
    } else {
      f.tiles.forEach(t => layer.appendChild(tileImg(t.src, t.left, t.top, TILE)));
    }
    $('radar-layers').appendChild(layer);
    f.layer = layer;
    return layer;
  }

  function label() {
    const f = st.frames[st.idx];
    if (!f) return;
    const kind = f.now ? ' (jetzt)' : f.forecast ? ' Vorhersage' : '';
    $('radar-time').textContent = `${stationClock(f.ms)} Uhr${kind}${f.failed ? ', kein Bild' : ''}`;
    $('radar-time').classList.toggle('is-forecast', f.forecast);
  }

  function show(i) {
    if (!st.frames.length) return;
    st.idx = (i + st.frames.length) % st.frames.length;
    st.frames.forEach((f, k) => { if (f.layer) f.layer.hidden = k !== st.idx; });
    layerFor(st.frames[st.idx]).hidden = false;
    slider.value = String(st.idx);
    label();
    // nächsten Schritt schon vorladen, damit das Abspielen nicht ruckelt
    if (st.frames[st.idx + 1]) layerFor(st.frames[st.idx + 1]).hidden = true;
  }

  function stop() {
    clearInterval(st.timer);
    st.timer = null;
    playBtn.textContent = '▶';
    playBtn.setAttribute('aria-label', 'Abspielen');
  }

  playBtn.addEventListener('click', () => {
    if (st.timer) { stop(); return; }
    playBtn.textContent = '❚❚';
    playBtn.setAttribute('aria-label', 'Anhalten');
    st.timer = setInterval(() => show(st.idx + 1), 700);
  });

  slider.addEventListener('input', () => { stop(); show(+slider.value); });

  document.querySelectorAll('.radar-zoom button').forEach(b => b.addEventListener('click', () => {
    st.zoomKey = b.dataset.zoom;
    save();
    build(true);
  }));

  box.addEventListener('toggle', () => {
    save();
    if (box.open) build(false);
    else stop();
  });

  // Aufruf aus app.js nach jedem Rendern (Ortswechsel, Breite, Neuladen)
  window.radarSetStation = (lat, lon, utcOffset) => {
    st.lat = lat;
    st.lon = lon;
    st.utcOffset = utcOffset || 0;
    build(false);
  };
})();
