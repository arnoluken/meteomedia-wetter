// ============================================================
// Regenradar — Karte um die Station, ohne Kartenbibliothek
//
// Grundkarte: OpenStreetMap-Kacheln (Web-Mercator), fester Ausschnitt.
// Deutschland: Radar-Rohdaten des DWD über Bright Sky (1 km, 5 min,
//   letzte Stunde + 2 h Vorhersage) in EINER Anfrage. Die App zeichnet
//   sie selbst auf eine Canvas (DWD-Raster → Kartenpixel) und liest den
//   Verlauf am Ort ab. Der DWD-Kartendienst (WMS) braucht je Bild
//   2–15 s und ist deshalb nicht mehr im Einsatz.
// Sonst und als Ersatz: RainViewer-Kacheln (letzte 2 h, weltweit).
// Schnittstelle für app.js: radarSetStation(lat, lon, utcOffsetSek)
// ============================================================

(() => {
  const TILE = 256;
  const ZOOMS = { nah: 9, mittel: 7, weit: 6 };
  const RV_MAX_ZOOM = 7;                 // feiner liefert RainViewer nicht; darüber wird vergrößert
  const STORAGE_KEY = 'wetterapp.radar';
  const PAST_MIN = 60, AHEAD_MIN = 120;  // Zeitraum der DWD-Daten um „jetzt“
  const MAX_CANVAS_PX = 400000;          // Zeichenfläche begrenzen (Rechenzeit am Telefon)
  const MAX_CELLS = 350000;              // größere Rasterausschnitte werden halbiert (Speicher)
  const STALE_MS = 5 * 60 * 1000;        // der DWD liefert alle 5 Minuten neu
  const FETCH_TIMEOUT_MS = 15000;

  // Niederschlagsklassen: untere Grenzen in mm/h; Farben aus den CSS-Tokens --radar-1 … --radar-8.
  // Klasse 1 ist der kleinste Rohwert (Spuren): nur als blasser Schleier, zählt am Ort nicht als Niederschlag.
  const CLASSES_MMH = [0.1, 0.2, 1, 2.5, 5, 10, 25, 50];
  const CLASS_ALPHA = [0.35, 0.7, 0.78, 0.8, 0.85, 0.85, 0.85, 0.85];
  const MMH_PER_RAW = 0.12;              // Rohwert = 0,01 mm in 5 Minuten
  const WET_RAW = 2;                     // ab hier gilt der Ort als nass (0,24 mm/h)

  // Grenze Deutschlands, vereinfacht (OpenStreetMap, auf etwa 5 km genau): [Länge, Breite]
  const GERMANY = [[10.45,47.56],[11.27,47.4],[11.64,47.59],[12.2,47.61],[12.16,47.7],[12.26,47.74],[12.5,47.63],[12.78,47.67],[12.8,47.55],[13.0,47.46],[13.08,47.69],[12.91,47.72],[13.0,47.85],[12.76,48.13],[13.33,48.32],[13.51,48.59],[13.73,48.51],[13.83,48.62],[13.74,48.89],[12.66,49.43],[12.4,49.75],[12.55,49.92],[12.09,50.25],[12.18,50.32],[12.34,50.17],[12.51,50.4],[12.95,50.4],[13.55,50.71],[14.39,50.9],[14.26,50.99],[14.3,51.06],[14.51,51.04],[14.62,50.86],[14.79,50.82],[14.98,51.08],[14.97,51.44],[14.73,51.53],[14.76,51.66],[14.59,51.82],[14.76,52.07],[14.53,52.39],[14.64,52.57],[14.12,52.84],[14.45,53.26],[14.0,54.65],[13.65,54.84],[13.16,54.86],[12.32,54.58],[12.17,54.39],[11.64,54.33],[11.14,54.58],[10.65,54.51],[9.89,54.84],[9.29,54.8],[8.04,55.1],[7.93,54.73],[8.16,54.33],[7.85,54.39],[7.58,54.31],[7.53,54.14],[7.73,53.99],[6.73,53.86],[6.35,53.72],[6.93,53.34],[7.19,53.32],[7.22,53.01],[7.06,52.64],[6.75,52.65],[6.68,52.55],[6.99,52.47],[7.06,52.23],[6.69,52.07],[6.83,51.99],[6.72,51.9],[5.95,51.82],[6.23,51.36],[6.07,51.24],[6.18,51.16],[5.87,51.05],[6.09,50.92],[5.97,50.8],[6.27,50.64],[6.2,50.53],[6.38,50.45],[6.41,50.32],[6.18,50.24],[6.11,50.06],[6.32,49.84],[6.53,49.81],[6.37,49.47],[6.55,49.42],[6.74,49.16],[7.45,49.18],[7.63,49.05],[8.23,48.97],[7.8,48.59],[7.58,48.12],[7.52,47.66],[7.68,47.53],[8.58,47.6],[8.63,47.65],[8.41,47.7],[8.66,47.8],[8.89,47.65],[9.97,47.55],[10.1,47.35],[10.24,47.38],[10.17,47.27],[10.44,47.38]];

  // DWD-Radarraster: polarstereografisch (längentreu bei 60° N, Mittelmeridian 10° O),
  // 1100 Spalten × 1200 Zeilen zu je 1 km, Ursprung links oben. Zelle i ist um die Koordinate i zentriert.
  const GRID = (() => {
    const a = 6378137, b = 6356752.3142451802, e = Math.sqrt(1 - b * b / (a * a));
    const t = phi => { const s = Math.sin(phi); return Math.tan(Math.PI / 4 - phi / 2) / Math.pow((1 - e * s) / (1 + e * s), e / 2); };
    const m = phi => { const s = Math.sin(phi); return Math.cos(phi) / Math.sqrt(1 - e * e * s * s); };
    const ts = 60 * Math.PI / 180, k = a * m(ts) / t(ts);
    return {
      cols: 1100, rows: 1200, lon0: 10, x0: 543196.83521776402, y0: 3622588.8619310018,
      rho: latRad => k * t(latRad),      // Abstand vom Pol in der Kartenebene (m)
    };
  })();

  const RAD = Math.PI / 180;
  const $ = id => document.getElementById(id);
  const box = $('radar-box');
  const map = $('radar-map');
  const slider = $('radar-slider');
  const playBtn = $('radar-play');

  const st = {
    lat: null, lon: null, utcOffset: 0,
    zoomKey: 'mittel',
    source: '',      // 'dwd' oder 'rv'
    frames: [],      // dwd: { ms, forecast, data, at } · rv: { ms, forecast, tiles, size, layer, ready, failed }
    now: 0,          // Index des letzten gemessenen Bilds
    idx: 0,
    dwd: null,       // Zeichengeometrie der Canvas
    view: null,      // { z, left, top, W, H }
    builtKey: '', builtAt: 0, buildId: 0,
    abort: null, timer: null,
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
    const s = Math.sin(lat * RAD);
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z;
  }

  // Breite/Länge → Spalte und Zeile im DWD-Raster (Bruchteile)
  function gridCell(lat, lon) {
    const r = GRID.rho(lat * RAD), dl = (lon - GRID.lon0) * RAD;
    return [(GRID.x0 + r * Math.sin(dl)) / 1000, (r * Math.cos(dl) - GRID.y0) / 1000];
  }

  function inGermany(lat, lon) {
    let inside = false;
    for (let i = 0, j = GERMANY.length - 1; i < GERMANY.length; j = i++) {
      const [x1, y1] = GERMANY[i], [x2, y2] = GERMANY[j];
      if ((y1 > lat) !== (y2 > lat) && lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1) inside = !inside;
    }
    return inside;
  }

  function stationClock(ms) {
    const t = new Date(ms + st.utcOffset * 1000);
    return `${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`;
  }

  function setStatus(text, kind) {
    const el = $('radar-status');
    el.textContent = text;
    el.className = 'radar-status' + (kind ? ' is-' + kind : '');
  }

  // Kacheln für einen Ausschnitt; jede Kachel mit ihrer Bildschirmposition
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

  function tileImg(src, left, top, size, readable) {
    const img = document.createElement('img');
    if (readable) img.crossOrigin = 'anonymous';   // erlaubt das Auslesen der Bildpunkte (Niederschlag am Ort)
    img.alt = '';
    img.draggable = false;
    img.style.cssText = `left:${left}px;top:${top}px;width:${size}px;height:${size}px`;
    img.src = src;
    return img;
  }

  // JSON holen; bricht nach FETCH_TIMEOUT_MS ab und beim nächsten Aufbau (st.abort)
  async function fetchJson(url) {
    const ctl = new AbortController();
    st.abort = ctl;
    const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
    try {
      const resp = await fetch(url, { signal: ctl.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } finally {
      clearTimeout(timer);
    }
  }

  // ============================================================
  // AUFBAU
  // ============================================================

  async function build(force) {
    if (!box.open || st.lat == null) return;
    const W = map.clientWidth, H = map.clientHeight;
    if (!W || !H) return;
    const key = [st.lat, st.lon, st.zoomKey, W, H].join('|');
    if (!force && key === st.builtKey && Date.now() - st.builtAt < STALE_MS) return;
    st.builtKey = key;
    st.builtAt = Date.now();
    const id = ++st.buildId;
    if (st.abort) st.abort.abort();
    stop();

    const z = ZOOMS[st.zoomKey];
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
    st.dwd = null;
    st.source = '';
    slider.max = '0';
    slider.value = '0';
    slider.disabled = true;
    playBtn.disabled = true;
    $('radar-src').textContent = '';
    $('radar-time').textContent = '';
    $('radar-legend').textContent = '';
    $('radar-note').textContent = '';
    setStatus('Radar wird geladen …', 'loading');

    let note = '';
    try {
      let done = false;
      if (inGermany(st.lat, st.lon) && 'DecompressionStream' in window) {
        try {
          done = await loadDwd(view, id);
        } catch (e) {
          if (id !== st.buildId) return;
          console.error('Radar (DWD über Bright Sky):', e);
          note = 'DWD-Radar gerade nicht erreichbar, ersatzweise RainViewer. ';
        }
        if (id !== st.buildId) return;
      }
      if (!done) await loadRainviewer(view, id);
    } catch (e) {
      if (id !== st.buildId) return;
      console.error('Radar:', e);
      st.builtKey = '';   // beim nächsten Anlass neu versuchen
      setStatus('Radardaten sind gerade nicht erreichbar. Zum Wiederholen hier tippen.', 'error');
      return;
    }
    if (id !== st.buildId) return;

    slider.max = String(st.frames.length - 1);
    slider.disabled = false;
    playBtn.disabled = st.frames.length < 2;
    $('radar-src').textContent = st.source === 'dwd' ? 'DWD' : 'RainViewer';
    renderLegend();
    $('radar-note').textContent = note + (st.source === 'dwd'
      ? 'Radardaten: Deutscher Wetterdienst über Bright Sky, 1 km fein, alle 5 Minuten. Zeiten nach „aktuell“ sind Vorhersage.'
      : 'Radardaten: RainViewer, letzte 2 Stunden, keine Vorhersage.'
        + (view.z > RV_MAX_ZOOM ? ' Im nahen Ausschnitt vergrößert, Auflösung etwa 1 km.' : ''));
    show(st.now);
  }

  // ============================================================
  // DEUTSCHLAND: Rohdaten des DWD (Bright Sky)
  // ============================================================

  // base64 + zlib → 16-Bit-Werte (0,01 mm je 5 min), zeilenweise von links oben
  async function inflate(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint16Array(await new Response(stream).arrayBuffer());
  }

  // Raster auf halbe Auflösung: je 2 × 2 Zellen der größte Wert
  function halve(data, w, h) {
    const gw = w >> 1, gh = h >> 1;
    const out = new Uint16Array(gw * gh);
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const k = 2 * j * w + 2 * i;
        out[j * gw + i] = Math.max(data[k], data[k + 1], data[k + w], data[k + w + 1]);
      }
    }
    return out;
  }

  async function loadDwd(view, id) {
    // Rasterausschnitt, der die Karte abdeckt (Ecken und Kantenmitten umrechnen)
    const n = TILE * 2 ** view.z;
    const cells = [];
    for (const fx of [0, 0.5, 1]) {
      for (const fy of [0, 0.5, 1]) {
        const lon = (view.left + fx * view.W) / n * 360 - 180;
        const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (view.top + fy * view.H) / n))) / RAD;
        cells.push(gridCell(lat, lon));
      }
    }
    const lim = (v, hi) => Math.min(Math.max(Math.round(v), 0), hi);
    const left = lim(Math.min(...cells.map(c => c[0])) - 2, GRID.cols - 1);
    const right = lim(Math.max(...cells.map(c => c[0])) + 2, GRID.cols - 1);
    const top = lim(Math.min(...cells.map(c => c[1])) - 2, GRID.rows - 1);
    const bottom = lim(Math.max(...cells.map(c => c[1])) + 2, GRID.rows - 1);
    if (right - left < 8 || bottom - top < 8) return false;   // Karte liegt neben dem DWD-Raster

    const t0 = Date.now();
    const iso = ms => new Date(ms).toISOString().slice(0, 16) + 'Z';
    const json = await fetchJson('https://api.brightsky.dev/radar?format=compressed'
      + `&bbox=${top},${left},${bottom},${right}`
      + `&date=${iso(t0 - PAST_MIN * 60000)}&last_date=${iso(t0 + AHEAD_MIN * 60000)}`);
    if (id !== st.buildId) return true;
    const recs = json.radar || [];
    if (!recs.length) throw new Error('keine Radarbilder');
    const bb = json.bbox || [top, left, bottom, right];
    const w = bb[3] - bb[1] + 1, h = bb[2] - bb[0] + 1;
    const sub = w * h > MAX_CELLS ? 2 : 1;

    const frames = [];
    for (const r of recs) {
      let data = await inflate(r.precipitation_5);
      if (data.length !== w * h) throw new Error('Rastergröße passt nicht zur Anfrage');
      if (sub > 1) data = halve(data, w, h);
      const ms = Date.parse(r.timestamp);
      const run = Date.parse(String(r.source || '').split('::')[2]);   // Rechenlauf: spätere Zeiten sind Vorhersage
      frames.push({ ms, forecast: Number.isFinite(run) ? ms > run : ms > t0, data, ready: true });
    }
    if (id !== st.buildId) return true;
    frames.sort((a, b) => a.ms - b.ms);

    // Zeichenfläche und die je Spalte/Zeile festen Teile der Umrechnung Karte → Raster
    const scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_CANVAS_PX / (view.W * view.H)));
    const cw = Math.max(1, Math.round(view.W * scale)), ch = Math.max(1, Math.round(view.H * scale));
    const sinL = new Float64Array(cw), cosL = new Float64Array(cw), rho = new Float64Array(ch);
    for (let i = 0; i < cw; i++) {
      const dl = ((view.left + (i + 0.5) * view.W / cw) / n * 360 - 180 - GRID.lon0) * RAD;
      sinL[i] = Math.sin(dl);
      cosL[i] = Math.cos(dl);
    }
    for (let j = 0; j < ch; j++) {
      rho[j] = GRID.rho(Math.atan(Math.sinh(Math.PI * (1 - 2 * (view.top + (j + 0.5) * view.H / ch) / n))));
    }
    const canvas = document.createElement('canvas');
    canvas.className = 'radar-canvas';
    canvas.width = cw;
    canvas.height = ch;
    $('radar-layers').appendChild(canvas);
    const ctx = canvas.getContext('2d');

    // Rohwert → Farbe (Uint32 in Bytefolge R, G, B, A)
    const css = getComputedStyle(document.documentElement);
    const colors = new Uint32Array(CLASSES_MMH.length + 1);
    CLASSES_MMH.forEach((_, k) => {
      const v = parseInt(css.getPropertyValue(`--radar-${k + 1}`).trim().slice(1), 16) || 0x2a65b0;
      colors[k + 1] = (Math.round(CLASS_ALPHA[k] * 255) << 24 | (v & 0xff) << 16 | (v & 0xff00) | v >>> 16) >>> 0;
    });
    const lut = new Uint32Array(4096);
    for (let v = 1; v < lut.length; v++) {
      let c = 0;
      while (c < CLASSES_MMH.length && v * MMH_PER_RAW >= CLASSES_MMH[c] - 1e-9) c++;
      lut[v] = colors[c];
    }

    const gw = sub > 1 ? w >> 1 : w, gh = sub > 1 ? h >> 1 : h;
    st.dwd = {
      ctx, img: ctx.createImageData(cw, ch), cw, ch, sinL, cosL, rho, lut, gw, gh, sub,
      offX: bb[1] + (sub - 1) / 2, offY: bb[0] + (sub - 1) / 2,
    };

    // Verlauf am Ort: Median der 3 × 3 Zellen um die Station (einzelne Störpixel zählen nicht)
    const [sc, sr] = gridCell(st.lat, st.lon);
    const cx = Math.round((sc - st.dwd.offX) / sub), cy = Math.round((sr - st.dwd.offY) / sub);
    const inside = cx >= 1 && cy >= 1 && cx < gw - 1 && cy < gh - 1;
    frames.forEach(f => {
      if (!inside) { f.at = null; return; }
      const v = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) v.push(f.data[(cy + dy) * gw + cx + dx]);
      f.at = v.sort((p, q) => p - q)[4];
    });

    st.frames = frames;
    st.source = 'dwd';
    st.now = Math.max(0, frames.map(f => f.forecast).lastIndexOf(false));
    setStatus(dwdStatus(frames, st.now));
    return true;
  }

  // Ein Satz zum Niederschlag am Ort aus Messung und Kurzfristvorhersage
  function dwdStatus(frames, iNow) {
    const cur = frames[iNow];
    if (cur.at == null) return '';
    const wet = f => f.at >= WET_RAW;
    const fut = frames.slice(iNow + 1);
    const until = fut.length ? `bis mindestens ${stationClock(frames[frames.length - 1].ms)} Uhr` : '';
    if (!wet(cur)) {
      const dry = cur.at > 0 ? 'Am Ort nur Spuren von Niederschlag' : 'Am Ort trocken';
      const first = fut.find(wet);
      if (first) return `${dry}. Niederschlag ab etwa ${stationClock(first.ms)} Uhr.`;
      if (!fut.length) return `${dry}.`;
      return cur.at > 0 ? `${dry}, ${until} nichts Nennenswertes.` : `${dry}, laut Vorhersage ${until}.`;
    }
    const mmh = cur.at * MMH_PER_RAW;
    const what = `${mmh < 2.5 ? 'leichter' : mmh < 10 ? 'mäßiger' : 'starker'} Niederschlag`;
    if (!fut.length) return `Am Ort ${what}.`;
    // Ende = zwei Schritte in Folge ohne nennenswerten Niederschlag
    const end = fut.findIndex((f, k) => !wet(f) && (k + 1 >= fut.length || !wet(fut[k + 1])));
    return end >= 0
      ? `Am Ort ${what}, lässt gegen ${stationClock(fut[end].ms)} Uhr nach.`
      : `Am Ort ${what}, hält ${until} an.`;
  }

  // Ein Zeitschritt auf die Canvas: je Kartenpixel die Rasterzelle suchen, zwischen den vier Nachbarn mitteln
  function drawDwd(f) {
    const g = st.dwd;
    const out = new Uint32Array(g.img.data.buffer);
    const { cw, ch, sinL, cosL, rho, lut, gw, gh, sub, offX, offY } = g;
    const data = f.data, kx = 1 / (1000 * sub), x0m = GRID.x0, y0m = GRID.y0;
    const ox = offX / sub, oy = offY / sub;
    let p = 0;
    for (let j = 0; j < ch; j++) {
      const r = rho[j];
      for (let i = 0; i < cw; i++, p++) {
        const gx = (x0m + r * sinL[i]) * kx - ox;
        const gy = (r * cosL[i] - y0m) * kx - oy;
        const ix = Math.floor(gx), iy = Math.floor(gy);
        if (ix < 0 || iy < 0 || ix >= gw - 1 || iy >= gh - 1) { out[p] = 0; continue; }
        const k = iy * gw + ix, fx = gx - ix, fy = gy - iy;
        const v = (data[k] * (1 - fx) + data[k + 1] * fx) * (1 - fy)
          + (data[k + gw] * (1 - fx) + data[k + gw + 1] * fx) * fy;
        out[p] = v < 0.5 ? 0 : lut[v < 4095 ? Math.round(v) : 4095];
      }
    }
    g.ctx.putImageData(g.img, 0, 0);
  }

  // ============================================================
  // WELTWEIT: RainViewer-Kacheln
  // ============================================================

  async function loadRainviewer(view, id) {
    const data = await fetchJson('https://api.rainviewer.com/public/weather-maps.json');
    if (id !== st.buildId) return;
    const past = (data.radar && data.radar.past) || [];
    if (!past.length) throw new Error('keine RainViewer-Zeitschritte');
    // Über Zoom 7 hinaus dieselben Kacheln vergrößert zeichnen (dann in doppelter Bildgröße holen)
    const zr = Math.min(view.z, RV_MAX_ZOOM), up = 2 ** (view.z - zr);
    const tiles = tilesFor({ left: view.left / up, top: view.top / up, W: view.W / up, H: view.H / up }, zr)
      .map(t => ({ x: t.x, y: t.y, left: t.left * up, top: t.top * up }));
    const px = up > 1 ? 512 : 256;
    st.frames = past.map(p => ({
      ms: p.time * 1000, forecast: false, ready: false, size: TILE * up,
      tiles: tiles.map(t => ({ ...t, src: `${data.host}${p.path}/${px}/${zr}/${t.x}/${t.y}/2/1_1.png` })),
    }));
    st.source = 'rv';
    st.now = st.frames.length - 1;
  }

  // Ebene eines Zeitschritts anlegen (lädt die Bilder); meldet sich, wenn alle da sind
  function tileLayer(f) {
    if (f.layer) return f.layer;
    const id = st.buildId;
    const layer = document.createElement('div');
    layer.className = 'radar-frame';
    layer.hidden = true;
    let open = f.tiles.length, ok = 0;
    f.tiles.forEach(t => {
      const img = tileImg(t.src, t.left, t.top, f.size, true);
      t.img = img;
      const done = good => {
        if (good) ok++;
        if (--open > 0 || id !== st.buildId) return;
        f.ready = true;
        f.failed = ok === 0;
        frameReady(f);
      };
      img.addEventListener('load', () => done(true));
      img.addEventListener('error', () => done(false));
      layer.appendChild(img);
    });
    $('radar-layers').appendChild(layer);
    f.layer = layer;
    return layer;
  }

  function frameReady(f) {
    if (st.frames[st.idx] === f) label();
    if (st.frames[st.now] === f) setStatus(f.failed ? 'Das aktuelle Radarbild ließ sich nicht laden.' : rvStatus(f), f.failed ? 'error' : '');
    // Die übrigen Zeitschritte nacheinander im Hintergrund holen, den jüngsten zuerst
    for (let k = st.frames.length - 1; k >= 0; k--) {
      if (!st.frames[k].layer) { tileLayer(st.frames[k]); break; }
    }
  }

  // Niederschlag am Ort aus den Bildpunkten des aktuellen Bilds (deckend = Echo)
  function rvStatus(f) {
    try {
      const { W, H } = st.view;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d', { willReadFrequently: true });
      f.tiles.forEach(t => { if (t.img.naturalWidth) g.drawImage(t.img, t.left, t.top, f.size, f.size); });
      const px = g.getImageData(0, 0, W, H).data;
      let any = 0;
      for (let k = 3; k < px.length; k += 16) if (px[k] > 24) any++;
      if (!any) return 'Im Kartenausschnitt zeigt das Radar keinen Niederschlag.';
      const cx = Math.round(W / 2), cy = Math.round(H / 2);
      let hit = 0, all = 0;
      for (let y = cy - 3; y <= cy + 3; y++) {
        for (let x = cx - 3; x <= cx + 3; x++, all++) if (px[(y * W + x) * 4 + 3] > 24) hit++;
      }
      return hit / all >= 0.4 ? 'Am Ort zeigt das Radar Niederschlag.' : 'Am Ort zeigt das Radar keinen Niederschlag.';
    } catch (e) {
      return '';   // Bildpunkte nicht lesbar: dann ohne Satz
    }
  }

  // ============================================================
  // ANZEIGE UND ABSPIELEN
  // ============================================================

  function renderLegend() {
    const el = $('radar-legend');
    el.textContent = '';
    if (st.source !== 'dwd') {
      el.textContent = 'Farben: grau-beige sehr schwach, blau Regen, gelb bis rot stark, hellblau bis weiß Schnee.';
      return;
    }
    el.append('schwach ');
    CLASSES_MMH.forEach((_, k) => {
      const sw = document.createElement('i');
      sw.className = `radar-sw radar-sw-${k + 1}`;
      el.appendChild(sw);
    });
    el.append(' stark. Regen oder Schnee; ganz blass sind Spuren.');
  }

  function label() {
    const f = st.frames[st.idx];
    if (!f) return;
    const dMin = Math.round((f.ms - st.frames[st.now].ms) / 60000);
    const rel = dMin === 0 ? 'aktuell' : dMin > 0 ? `+${dMin} min${f.forecast ? ', Vorhersage' : ''}` : `−${-dMin} min`;
    const state = f.failed ? ', kein Bild' : f.ready ? '' : ', lädt …';
    $('radar-time').textContent = `${stationClock(f.ms)} Uhr (${rel})${state}`;
    $('radar-time').classList.toggle('is-forecast', f.forecast);
  }

  function show(i) {
    if (!st.frames.length) return;
    st.idx = (i + st.frames.length) % st.frames.length;
    const f = st.frames[st.idx];
    if (st.source === 'dwd') {
      drawDwd(f);
    } else {
      tileLayer(f);
      st.frames.forEach((o, k) => { if (o.layer) o.layer.hidden = k !== st.idx; });
    }
    slider.value = String(st.idx);
    label();
  }

  function stop() {
    clearInterval(st.timer);
    st.timer = null;
    playBtn.textContent = '▶';
    playBtn.setAttribute('aria-label', 'Abspielen');
  }

  playBtn.addEventListener('click', () => {
    if (st.timer) { stop(); return; }
    if (st.frames.length < 2) return;
    playBtn.textContent = '❚❚';
    playBtn.setAttribute('aria-label', 'Anhalten');
    // ganzer Durchlauf in rund 8 Sekunden; ein Schritt, dessen Bild noch lädt, wartet
    const stepMs = Math.min(600, Math.max(180, Math.round(8000 / st.frames.length)));
    st.timer = setInterval(() => {
      const next = st.frames[(st.idx + 1) % st.frames.length];
      if (st.source === 'rv' && !next.ready) { tileLayer(next); return; }
      show(st.idx + 1);
    }, stepMs);
  });

  slider.addEventListener('input', () => { stop(); show(+slider.value); });

  document.querySelectorAll('.radar-zoom button').forEach(b => b.addEventListener('click', () => {
    st.zoomKey = b.dataset.zoom;
    save();
    build(true);
  }));

  $('radar-status').addEventListener('click', () => {
    if ($('radar-status').classList.contains('is-error')) build(true);
  });

  box.addEventListener('toggle', () => {
    save();
    if (box.open) build(false);
    else stop();
  });

  // Alle 5 Minuten gibt es neue Bilder: nachladen, solange niemand abspielt
  setInterval(() => { if (box.open && !document.hidden && !st.timer) build(false); }, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !st.timer) build(false); });

  // Aufruf aus app.js nach jedem Rendern (Ortswechsel, Breite, Neuladen)
  // utcOffset fehlt, solange die Vorhersage noch lädt: dann gilt vorläufig die Zeitzone des Geräts
  window.radarSetStation = (lat, lon, utcOffset) => {
    const offset = utcOffset != null ? utcOffset : -new Date().getTimezoneOffset() * 60;
    const zoneChanged = offset !== st.utcOffset;
    st.lat = lat;
    st.lon = lon;
    st.utcOffset = offset;
    if (zoneChanged && st.frames.length) {
      // Uhrzeiten in Beschriftung und Satz stimmen sonst nicht mit der Ortszeit überein
      label();
      if (st.source === 'dwd') setStatus(dwdStatus(st.frames, st.now));
    }
    build(false);
  };
})();
