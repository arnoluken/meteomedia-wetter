// ============================================================
// Vorhersagediagramm — App-Logik
//
// Zeitachse: Der Stundenwert mit Index i liegt bei
//     x = (i + 0.5) · Spurbreite / N         (geo.x)
// Achsen, Symbole, Kurven, Balken und Cursor rechnen alle mit dieser
// einen Abbildung und werden in Pixeln absolut gesetzt, nie über die
// Inhaltsbreite (Flex). Deshalb fluchten alle Zeilen auf jeder Breite.
//
// Mengen von Open-Meteo (Niederschlag, Schnee, Strahlung, Wahrscheinlichkeit)
// gelten für die vorangehende Stunde: Balken i reicht von x(i-1) bis x(i).
// ============================================================

const SVG_NS = 'http://www.w3.org/2000/svg';
const STORAGE_KEY = 'wetterapp.settings';
const SCROLL_PX_PER_HOUR = 3.75;    // ab 7 Tagen: schmaler wird horizontal gescrollt (6-h-Symbole passen)
const SLOT_HOURS = [1, 3, 6, 12, 24];
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WEEKDAYS_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

const HOURLY_VARS = [
  'temperature_2m', 'apparent_temperature', 'weather_code', 'is_day',
  'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m',
  'precipitation_probability', 'precipitation', 'snowfall',
  'direct_radiation', 'cloud_cover', 'pressure_msl',
];

// --- Vordefinierte Stationen ---
const PRESET_STATIONS = [
  { name: 'Hamburg', lat: 53.5511, lon: 9.9937 },
  { name: 'Berlin', lat: 52.5200, lon: 13.4050 },
  { name: 'München', lat: 48.1351, lon: 11.5820 },
  { name: 'Köln', lat: 50.9375, lon: 6.9603 },
  { name: 'Frankfurt', lat: 50.1109, lon: 8.6821 },
  { name: 'Stuttgart', lat: 48.7758, lon: 9.1829 },
  { name: 'Düsseldorf', lat: 51.2277, lon: 6.7735 },
  { name: 'Leipzig', lat: 51.3397, lon: 12.3731 },
  { name: 'Dresden', lat: 51.0504, lon: 13.7373 },
  { name: 'Hannover', lat: 52.3759, lon: 9.7320 },
  { name: 'Bremen', lat: 53.0793, lon: 8.8017 },
  { name: 'Nürnberg', lat: 49.4521, lon: 11.0767 },
  { name: 'Freiburg', lat: 47.9990, lon: 7.8421 },
  { name: 'Freudenstadt', lat: 48.4628, lon: 8.4108 },
  { name: 'Sylt', lat: 54.9079, lon: 8.3278 },
  { name: 'Zugspitze', lat: 47.4211, lon: 10.9853 },
  { name: 'Wien', lat: 48.2082, lon: 16.3738 },
  { name: 'Zürich', lat: 47.3769, lon: 8.5417 },
];

const state = {
  station: { name: 'Hamburg', lat: 53.5511, lon: 9.9937 },
  days: 4,
  data: null,      // aufbereitete Vorhersage (parseForecast)
  geo: null,       // Geometrie des letzten Renderns
  pinned: null,    // angetippte Stunde (Index) oder null = jetzt
  hover: null,     // Stunde unter dem Mauszeiger
  markers: [],     // Punkte auf den Kurven, folgen dem Cursor
  requestId: 0,
  searchId: 0,
  lastWidth: 0,
};

// ============================================================
// HILFSFUNKTIONEN
// ============================================================

const $ = id => document.getElementById(id);
const pad2 = n => String(n).padStart(2, '0');
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const crisp = v => Math.round(v) + 0.5;   // 1-px-Linien scharf auf das Pixelraster

function fmtNum(v, digits = 0, grouping = true) {
  if (v == null || Number.isNaN(v)) return '–';
  return (v + 0).toLocaleString('de-DE', {
    minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: grouping,
  }).replace('-', '−');
}

function svgEl(tag, attrs, parent) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

// "2026-10-30T14:00" → Wanduhrzeit der Station, ohne Umweg über die Browser-Zeitzone
function parseLocalTime(s) {
  const y = +s.slice(0, 4), mo = +s.slice(5, 7), d = +s.slice(8, 10), h = +s.slice(11, 13);
  return { y, mo, d, h, dow: new Date(Date.UTC(y, mo - 1, d)).getUTCDay() };
}

// Bruchteil-Index der aktuellen Uhrzeit (Ortszeit der Station)
function nowFraction(d) {
  const t = d.times[0];
  const start = Date.UTC(t.y, t.mo - 1, t.d, t.h);
  return (Date.now() + d.utcOffset * 1000 - start) / 3.6e6;
}

function stationClock(d, ms) {
  const t = new Date(ms + d.utcOffset * 1000);
  return `${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}`;
}

function dayStarts(d) {
  const starts = [];
  d.times.forEach((t, i) => { if (i === 0 || t.h === 0) starts.push(i); });
  return starts;
}

// Gerundetes Skalenmaximum für Balken
function niceBarMax(rawMax) {
  for (const m of [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]) if (rawMax <= m) return m;
  return Math.ceil(rawMax / 500) * 500;
}

// Wertebereich = Daten (mindestens minSpan breit), damit die Kurve die Höhe nutzt.
// Skalenstriche auf runden Werten: kleinste Schrittweite mit mindestens minGap Pixeln Abstand.
function fitScale(min, max, plotPx, steps, minGap, minSpan = 0) {
  if (max - min < minSpan) {
    const c = (min + max) / 2;
    min = c - minSpan / 2;
    max = c + minSpan / 2;
  }
  const span = Math.max(max - min, 1e-9);
  const step = steps.find(s => plotPx * s / span >= minGap) || steps[steps.length - 1];
  const ticks = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + 1e-9; v += step) ticks.push(+v.toFixed(6));
  return { lo: min, hi: max, ticks: ticks.reverse() };
}

// Monotone kubische Kurve (Fritsch–Carlson): glatt, aber ohne erfundene Spitzen
function smoothPath(xs, ys) {
  const n = xs.length;
  if (n === 1) return `M${xs[0].toFixed(1)} ${ys[0].toFixed(1)}h0.01`;
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = xs[i + 1] - xs[i];
    m[i] = (ys[i + 1] - ys[i]) / dx[i];
  }
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  let p = `M${xs[0].toFixed(1)} ${ys[0].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    p += `C${(xs[i] + h).toFixed(1)} ${(ys[i] + h * t[i]).toFixed(1)} `
      + `${(xs[i + 1] - h).toFixed(1)} ${(ys[i + 1] - h * t[i + 1]).toFixed(1)} `
      + `${xs[i + 1].toFixed(1)} ${ys[i + 1].toFixed(1)}`;
  }
  return p;
}

// Indizes zusammenhängender Werte (Lücken = null)
function segments(values) {
  const out = [];
  let cur = [];
  values.forEach((v, i) => {
    if (v == null) { if (cur.length) out.push(cur); cur = []; } else cur.push(i);
  });
  if (cur.length) out.push(cur);
  return out;
}

// ============================================================
// ORTSSUCHE
// ============================================================

const searchInput = $('search-input');
const searchResults = $('search-results');
let debounceTimer = null;

function showResults(items) {
  searchResults.textContent = '';
  items.forEach(item => {
    const div = document.createElement('div');
    div.className = 'result-item' + (item.station || item.action ? '' : ' result-empty') + (item.action ? ' result-action' : '');
    div.setAttribute('role', 'option');
    div.textContent = item.label;
    if (item.station) div.addEventListener('click', () => selectStation(item.station));
    if (item.action) div.addEventListener('click', item.action);
    searchResults.appendChild(div);
  });
  searchResults.style.display = items.length ? 'block' : 'none';
}

function presetMatches(q) {
  const lq = q.toLowerCase();
  return PRESET_STATIONS.filter(s => s.name.toLowerCase().includes(lq));
}

searchInput.addEventListener('focus', () => {
  searchInput.select();
  const here = canLocate() ? [{ label: 'Mein Standort', action: () => { searchResults.style.display = 'none'; locateMe(); } }] : [];
  showResults(here.concat(PRESET_STATIONS.map(s => ({ label: s.name, station: s }))));
});

searchInput.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  const q = searchInput.value.trim();
  const matches = presetMatches(q);
  if (matches.length || q.length < 2) {
    showResults(matches.map(s => ({ label: s.name, station: s })));
    return;
  }
  debounceTimer = setTimeout(() => searchLocation(q), 300);
});

searchInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    clearTimeout(debounceTimer);
    const q = searchInput.value.trim();
    const matches = presetMatches(q);
    if (q && matches.length) selectStation(matches[0]);
    else if (q.length >= 2) searchLocation(q, true);
  } else if (e.key === 'Escape') {
    searchInput.value = state.station.name;
    searchResults.style.display = 'none';
    searchInput.blur();
  }
});

searchInput.addEventListener('blur', () => {
  setTimeout(() => { if (!searchInput.value.trim()) searchInput.value = state.station.name; }, 200);
});

document.addEventListener('click', e => {
  if (!searchResults.contains(e.target) && e.target !== searchInput) searchResults.style.display = 'none';
});

async function searchLocation(query, pickFirst = false) {
  const id = ++state.searchId;
  try {
    const resp = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=de`);
    const data = await resp.json();
    if (id !== state.searchId) return;
    const results = (data.results || []).map(r => ({
      label: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
      station: { name: r.name, lat: r.latitude, lon: r.longitude },
    }));
    if (pickFirst && results.length) { selectStation(results[0].station); return; }
    showResults(results.length ? results : [{ label: `Kein Ort gefunden für „${query}“` }]);
  } catch (e) {
    console.error('Geocoding error:', e);
    if (id === state.searchId) showResults([{ label: 'Ortssuche nicht erreichbar' }]);
  }
}

function selectStation(station) {
  state.station = { name: station.name, lat: station.lat, lon: station.lon };
  searchInput.value = station.name;
  searchResults.style.display = 'none';
  searchInput.blur();
  loadForecast();
}

// --- Standort per GPS/WLAN-Ortung (nur über HTTPS oder localhost) ---
const canLocate = () => 'geolocation' in navigator && window.isSecureContext;

function locateMe() {
  if (!canLocate()) return;
  searchInput.blur();
  setMeta('Standort wird ermittelt …', 'loading');
  navigator.geolocation.getCurrentPosition(async pos => {
    const lat = +pos.coords.latitude.toFixed(4), lon = +pos.coords.longitude.toFixed(4);
    selectStation({ name: await placeName(lat, lon), lat, lon });
  }, err => {
    const why = err.code === 1 ? 'Ortung nicht erlaubt. Bitte in den Browser-Einstellungen den Standort für diese Seite freigeben.'
      : err.code === 3 ? 'Ortung hat zu lange gedauert. Bitte noch einmal versuchen.'
      : 'Standort nicht verfügbar. Bitte den Ort über die Suche wählen.';
    setMeta(why, 'error');
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 });
}

// Ortsname zu Koordinaten (OpenStreetMap Nominatim); ohne Netz bleibt „Mein Standort“
async function placeName(lat, lon) {
  try {
    const resp = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10&accept-language=de`);
    const a = (await resp.json()).address || {};
    // Erster Name in lateinischer Schrift (in Griechenland ist „city“ oft griechisch, „county“ deutsch)
    const latin = /^[\p{Script=Latin}\d\s\-'.,()]+$/u;
    const name = [a.city, a.town, a.village, a.municipality, a.county].find(n => n && latin.test(n));
    return name ? name.replace(/^(Regionalbezirk|Landkreis|Kreis|Bezirk|Gemeinde)\s+/, '') : 'Mein Standort';
  } catch (e) {
    return 'Mein Standort';
  }
}

$('locate-btn').hidden = !canLocate();
$('locate-btn').addEventListener('click', locateMe);

// ============================================================
// LADEN
// ============================================================

document.querySelectorAll('.range-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.days = parseInt(btn.dataset.days, 10);
    syncRangeButtons();
    loadForecast();
  });
});

function syncRangeButtons() {
  document.querySelectorAll('.range-btn').forEach(b => {
    const on = parseInt(b.dataset.days, 10) === state.days;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ station: state.station, days: state.days }));
  } catch (e) { /* privater Modus: dann eben ohne Merken */ }
}

function restoreSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (s && s.station && Number.isFinite(s.station.lat) && Number.isFinite(s.station.lon)) state.station = s.station;
    if (s && [1, 2, 4, 7, 15].includes(s.days)) state.days = s.days;
  } catch (e) { /* ungültiger Speicherstand: Standard verwenden */ }
}

function setMeta(text, kind) {
  const el = $('meta');
  el.textContent = text;
  el.className = 'meta' + (kind ? ' meta-' + kind : '');
}

async function loadForecast() {
  const id = ++state.requestId;
  const { lat, lon } = state.station;
  setMeta('Vorhersage wird geladen …', 'loading');
  const params = new URLSearchParams({
    latitude: lat, longitude: lon,
    hourly: HOURLY_VARS.join(','),
    forecast_days: state.days,
    timezone: 'auto',
    wind_speed_unit: 'kn',
  });
  try {
    const resp = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    if (id !== state.requestId) return;   // inzwischen anderer Ort/Zeitraum gewählt
    state.data = parseForecast(json);
    state.pinned = null;
    saveSettings();
    render();
  } catch (e) {
    console.error('Forecast error:', e);
    if (id === state.requestId) setMeta('Vorhersage konnte nicht geladen werden. Verbindung prüfen und Ort oder Zeitraum erneut wählen.', 'error');
  }
}

function parseForecast(json) {
  const h = json.hourly;
  const times = h.time.map(parseLocalTime);
  return {
    times, N: times.length,
    temp: h.temperature_2m, feel: h.apparent_temperature,
    code: h.weather_code, isDay: h.is_day,
    wind: h.wind_speed_10m, gust: h.wind_gusts_10m, dir: h.wind_direction_10m,
    prob: h.precipitation_probability, precip: h.precipitation, snow: h.snowfall,
    sun: h.direct_radiation, cloud: h.cloud_cover, pressure: h.pressure_msl,
    utcOffset: json.utc_offset_seconds || 0,
    tzName: json.timezone,
    tzAbbr: json.timezone_abbreviation,
    elevation: json.elevation,
    fetchedAt: Date.now(),
  };
}

// Deutsche Zonenbezeichnung (MEZ, MESZ, OEZ …); Open-Meteo liefert nur „GMT+1“
function tzLabel(d) {
  try {
    const part = new Intl.DateTimeFormat('de-DE', { timeZone: d.tzName, timeZoneName: 'short' })
      .formatToParts(new Date(d.fetchedAt)).find(p => p.type === 'timeZoneName');
    if (part) return part.value;
  } catch (e) { /* unbekannte Zone: Kürzel von Open-Meteo */ }
  return d.tzAbbr || 'Ortszeit';
}

function metaText(d) {
  const { lat, lon } = state.station;
  const deg = v => fmtNum(Math.abs(v), 2);
  const pos = `${deg(lat)}° ${lat >= 0 ? 'N' : 'S'} ${deg(lon)}° ${lon >= 0 ? 'O' : 'W'}`;
  const elev = d.elevation != null ? `, ${fmtNum(d.elevation, 0)} m` : '';
  return `Stand ${stationClock(d, d.fetchedAt)} Uhr ${tzLabel(d)} (Ortszeit), ${pos}${elev}`;
}

// ============================================================
// RENDERN
// ============================================================

function render() {
  const d = state.data;
  if (!d) return;
  const N = d.N;
  const hasSnow = d.snow.some(v => v > 0);
  $('panel-snow').hidden = !hasSnow;

  // Bis 4 Tage passt alles in die Breite; 7/15 Tage werden bei Bedarf gescrollt
  const scroll = $('diagram-scroll');
  const inner = $('diagram-inner');
  const scaleW = inner.querySelector('.scale').offsetWidth;
  inner.style.minWidth = '';
  if (state.days > 4 && (scroll.clientWidth - scaleW) / N < SCROLL_PX_PER_HOUR) {
    inner.style.minWidth = Math.ceil(N * SCROLL_PX_PER_HOUR + scaleW) + 'px';
  }
  // Ohne Scrollen darf ein waagerechtes Wischen den Cursor ziehen
  inner.classList.toggle('scrubbable', !inner.style.minWidth);

  const W = $('temp-track').clientWidth;
  // Unsichtbarer Tab oder Fenster ohne Breite: später beim Resize zeichnen
  if (!W) { state.lastWidth = 0; return; }
  const pxPerHour = W / N;
  const iconPx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--icon')) || 20;
  // Stundenraster für Beschriftung und Symbole: so dicht, wie die Breite erlaubt
  const step = SLOT_HOURS.find(s => s * pxPerHour >= (s === 1 ? 34 : iconPx + 2)) || 24;
  const geo = { W, N, step, x: i => (i + 0.5) * W / N };
  state.geo = geo;
  state.markers = [];
  state.lastWidth = scroll.clientWidth;

  setMeta(metaText(d));
  const every = step === 1 ? 'je Stunde' : `je ${step} Stunden`;
  $('weather-note').textContent = `ein Symbol ${every}`;
  $('precip-note').textContent = step >= 3 ? `Zahlen: Summe ${every}` : '';
  $('snow-note').textContent = step >= 3 ? `Zahlen: Summe ${every}` : '';

  renderDayAxis(geo, d);
  renderHourAxis(geo, d, 'hour-labels');
  renderHourAxis(geo, d, 'hour-labels-bottom');
  renderTemperature(geo, d);
  renderWeather(geo, d);
  renderWind(geo, d);
  renderBarPanel(geo, d, { id: 'prob', values: d.prob, max: 100, cls: 'bar-prob' });
  renderBarPanel(geo, d, { id: 'precip', values: d.precip, minMax: 1, cls: 'bar-precip', sums: step >= 3 });
  if (hasSnow) renderBarPanel(geo, d, { id: 'snow', values: d.snow, minMax: 0.5, cls: 'bar-snow', sums: step >= 3 });
  renderBarPanel(geo, d, { id: 'sun', values: d.sun, minMax: 100, cls: 'bar-sun' });
  renderCloud(geo, d);
  renderPressure(geo, d);
  refreshCursor();
  if (window.radarSetStation) radarSetStation(state.station.lat, state.station.lon, d.utcOffset);
}

// Leert eine Spur und legt eine SVG-Fläche in Spurgröße an
function prepareTrack(id) {
  const track = $(id);
  track.textContent = '';
  const W = track.clientWidth, H = track.clientHeight;
  const svg = svgEl('svg', { class: 'track-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}` }, track);
  return { track, svg, W, H };
}

// Senkrechte Linien: Tagesgrenzen immer, Stundenraster optional
function drawTimeGrid(svg, geo, d, H, withHours) {
  let hours = '', days = '';
  for (let i = 1; i < geo.N; i++) {
    const h = d.times[i].h;
    if (h === 0) days += `M${crisp(geo.x(i))} 0V${H}`;
    else if (withHours && h % geo.step === 0) hours += `M${crisp(geo.x(i))} 0V${H}`;
  }
  if (hours) svgEl('path', { d: hours, class: 'grid-hour' }, svg);
  if (days) svgEl('path', { d: days, class: 'grid-day' }, svg);
}

// Waagerechte Hilfslinien auf Skalenwerten
function drawValueGrid(svg, W, ticks, yOf) {
  let p = '';
  ticks.forEach(v => { p += `M0 ${crisp(yOf(v))}H${W}`; });
  if (p) svgEl('path', { d: p, class: 'grid-value' }, svg);
}

// Skala links; jede Zahl sitzt mittig auf ihrer Hilfslinie
function renderScale(id, ticks, yOf, H, fmt) {
  const scale = $(id);
  scale.textContent = '';
  ticks.forEach(v => {
    const t = document.createElement('span');
    const y = yOf(v);
    t.className = 'tick' + (y < 6 ? ' tick-top' : y > H - 6 ? ' tick-bottom' : '');
    t.style.top = y + 'px';
    t.textContent = fmt(v);
    scale.appendChild(t);
  });
}

function drawLine(svg, geo, values, yOf, cls, baseY) {
  segments(values).forEach(seg => {
    const xs = seg.map(i => geo.x(i));
    const ys = seg.map(i => yOf(values[i]));
    const p = smoothPath(xs, ys);
    if (baseY != null) {
      svgEl('path', { d: `${p}L${xs[xs.length - 1].toFixed(1)} ${baseY}L${xs[0].toFixed(1)} ${baseY}Z`, class: cls + '-area' }, svg);
    }
    svgEl('path', { d: p, class: cls }, svg);
  });
}

function addMarker(svg, cls, values, yOf) {
  const c = svgEl('circle', { r: 3.2, class: 'marker ' + cls, visibility: 'hidden' }, svg);
  state.markers.push({ c, values, yOf });
}

// Zeitfenster für Symbole: Grenzen auf vollen Uhrzeiten (Vielfache von step).
// Werte gelten für die vorangehende Stunde, Fenster [a, b] nutzt die Indizes a+1 … b.
function slotWindows(geo, d) {
  const bounds = [];
  for (let i = 0; i < d.N; i++) if (d.times[i].h % geo.step === 0) bounds.push(i);
  if (bounds[0] !== 0) bounds.unshift(0);
  if (bounds[bounds.length - 1] !== d.N - 1) bounds.push(d.N - 1);
  const wins = [];
  for (let k = 0; k + 1 < bounds.length; k++) {
    wins.push({ a: bounds[k], b: bounds[k + 1], c: (bounds[k] + bounds[k + 1]) / 2 });
  }
  return wins;
}

// --- Zeitachsen ---
function renderDayAxis(geo, d) {
  const { track, svg, H } = prepareTrack('day-labels');
  drawTimeGrid(svg, geo, d, H, false);
  const starts = dayStarts(d);
  starts.forEach((s, k) => {
    const last = k + 1 === starts.length;
    const x0 = k === 0 ? 0 : geo.x(s);
    const x1 = last ? geo.W : geo.x(starts[k + 1]);
    const w = x1 - x0;
    const t = d.times[s];
    const date = `${pad2(t.d)}.${pad2(t.mo)}.`;
    const label = document.createElement('div');
    label.className = 'day-label';
    label.style.left = x0 + 'px';
    label.style.width = w + 'px';
    label.textContent = w >= 130 ? `${WEEKDAYS_LONG[t.dow]}, ${date}`
      : w >= 64 ? `${WEEKDAYS[t.dow]} ${date}`
      : w >= 34 ? `${WEEKDAYS[t.dow]} ${t.d}.`
      : WEEKDAYS[t.dow];
    track.appendChild(label);
  });
}

function renderHourAxis(geo, d, id) {
  const { track, svg, H } = prepareTrack(id);
  drawTimeGrid(svg, geo, d, H, false);
  for (let i = 0; i < geo.N; i++) {
    const h = d.times[i].h;
    if (h === 0 || h % geo.step !== 0) continue;   // 00 Uhr markiert die Tageslinie
    const s = document.createElement('span');
    s.className = 'hour-label';
    s.style.left = geo.x(i) + 'px';
    s.textContent = pad2(h);
    track.appendChild(s);
  }
}

// --- Temperatur ---
function renderTemperature(geo, d) {
  const { svg, W, H } = prepareTrack('temp-track');
  const vals = d.temp.concat(d.feel).filter(v => v != null);
  const padT = 14, padB = 14;   // Platz für Tageshöchst-/-tiefstwerte
  const { lo, hi, ticks } = fitScale(Math.min(...vals), Math.max(...vals), H - padT - padB, [1, 2, 5, 10, 20], 18, 6);
  const yOf = v => padT + (hi - v) / (hi - lo) * (H - padT - padB);
  const zeroInside = lo < 0 && hi > 0;
  drawValueGrid(svg, W, ticks.filter(v => !(zeroInside && v === 0)), yOf);
  drawTimeGrid(svg, geo, d, H, true);
  if (zeroInside) svgEl('path', { d: `M0 ${crisp(yOf(0))}H${W}`, class: 'grid-zero' }, svg);
  drawLine(svg, geo, d.feel, yOf, 'line-feel');
  drawLine(svg, geo, d.temp, yOf, 'line-temp');
  drawDailyExtremes(svg, geo, d, yOf);
  addMarker(svg, 'mk-feel', d.feel, yOf);
  addMarker(svg, 'mk-temp', d.temp, yOf);
  renderScale('temp-scale', ticks, yOf, H, v => fmtNum(v, 0) + '°');
}

// Höchst- und Tiefstwert je Kalendertag direkt an der Kurve
function drawDailyExtremes(svg, geo, d, yOf) {
  const starts = dayStarts(d);
  const placed = [];   // fällt ein Extrem auf die Tagesgrenze, liegen zwei Zahlen übereinander
  starts.forEach((s, k) => {
    const e = k + 1 < starts.length ? starts[k + 1] : d.N;
    let iMax = -1, iMin = -1;
    for (let i = s; i < e; i++) {
      const v = d.temp[i];
      if (v == null) continue;
      if (iMax < 0 || v > d.temp[iMax]) iMax = i;
      if (iMin < 0 || v < d.temp[iMin]) iMin = i;
    }
    if (iMax < 0) return;
    const label = (i, dy, cls) => {
      const x = clamp(geo.x(i), 12, geo.W - 12), y = yOf(d.temp[i]) + dy;
      if (placed.some(p => Math.abs(p.x - x) < 28 && Math.abs(p.y - y) < 12)) return;
      placed.push({ x, y });
      const t = svgEl('text', { x, y, class: 'ext ' + cls, 'text-anchor': 'middle' }, svg);
      t.textContent = fmtNum(d.temp[i], 0) + '°';
    };
    label(iMax, -5, 'ext-max');
    if (iMin !== iMax) label(iMin, 12, 'ext-min');
  });
}

// --- Wettersymbol für ein Zeitfenster ---
// Ein Symbol steht für mehrere Stunden (je nach Bildschirmbreite 1 bis 24).
// codes: WMO-Codes der Stunden im Fenster, chronologisch und ohne Lücken,
//        z. B. [3, 3, 61, 63, 61, 3] für sechs Stunden
// Rückgabe: der eine Code, dessen Symbol über dem Fenster steht
// Regel: Gewitter vor Niederschlag vor allem anderen. Innerhalb der Gruppe
// gewinnt der häufigste Code, bei Gleichstand der stärkere (höhere) Code.
function pickWindowCode(codes) {
  const storm = codes.filter(c => c >= 95);
  if (storm.length) return mostFrequent(storm);
  const precip = codes.filter(c => c >= 51);
  if (precip.length) return mostFrequent(precip);
  return mostFrequent(codes);
}

function mostFrequent(codes) {
  const count = new Map();
  codes.forEach(c => count.set(c, (count.get(c) || 0) + 1));
  let best = codes[0];
  count.forEach((n, c) => {
    const nb = count.get(best);
    if (n > nb || (n === nb && c > best)) best = c;
  });
  return best;
}

function renderWeather(geo, d) {
  const { track, svg, H } = prepareTrack('weather-track');
  drawTimeGrid(svg, geo, d, H, false);
  slotWindows(geo, d).forEach(w => {
    const codes = [];
    for (let i = w.a + 1; i <= w.b; i++) if (d.code[i] != null) codes.push(d.code[i]);
    if (!codes.length) return;
    const code = pickWindowCode(codes);
    const cell = document.createElement('div');
    cell.className = 'slot';
    cell.style.left = geo.x(w.c) + 'px';
    cell.innerHTML = weatherIconSvg(code, d.isDay[Math.round(w.c)] === 1);
    cell.title = `${weatherDesc(code)}, ${pad2(d.times[w.a].h)}–${pad2(d.times[w.b].h)} Uhr`;
    track.appendChild(cell);
  });
}

// --- Wind: Pfeilzeile + Kurven Mittel/Böen ---
function renderWind(geo, d) {
  const arrows = prepareTrack('wind-arrows');
  drawTimeGrid(arrows.svg, geo, d, arrows.H, false);
  slotWindows(geo, d).forEach(w => {
    const i = Math.round(w.c);
    if (d.wind[i] == null || d.dir[i] == null) return;
    const cell = document.createElement('div');
    cell.className = 'slot slot-wind';
    cell.style.left = geo.x(w.c) + 'px';
    cell.innerHTML = windArrowSvg(d.dir[i]) + `<span>${fmtNum(d.wind[i], 0)}</span>`;
    cell.title = `${pad2(d.times[i].h)} Uhr: Wind aus ${degreesToDirection(d.dir[i])}, ${fmtNum(d.wind[i], 0)} kn, Böen ${fmtNum(d.gust[i], 0)} kn`;
    arrows.track.appendChild(cell);
  });

  const { svg, W, H } = prepareTrack('wind-track');
  const all = d.wind.concat(d.gust).filter(v => v != null);
  const padT = 4;
  // Mindestens 0–15 kn, damit eine Flaute nicht wie Sturm aussieht
  const { hi, ticks } = fitScale(0, Math.max(15, ...all), H - padT, [2, 5, 10, 20, 50], 14);
  const yOf = v => padT + (1 - v / hi) * (H - padT);
  drawValueGrid(svg, W, ticks.filter(v => v > 0), yOf);
  drawTimeGrid(svg, geo, d, H, true);
  drawLine(svg, geo, d.wind, yOf, 'line-wind', H);
  drawLine(svg, geo, d.gust, yOf, 'line-gust');
  addMarker(svg, 'mk-gust', d.gust, yOf);
  addMarker(svg, 'mk-wind', d.wind, yOf);
  renderScale('wind-scale', ticks, yOf, H, v => fmtNum(v, 0));
}

// --- Balken (Wert der vorangehenden Stunde) ---
function renderBarPanel(geo, d, { id, values, max, minMax = 1, cls, sums }) {
  const { svg, W, H } = prepareTrack(id + '-track');
  const top = sums ? 14 : 3;   // oben Platz für die Summenzahlen
  const valid = values.filter(v => v != null);
  const vmax = max || niceBarMax(Math.max(minMax, ...valid));
  const yOf = v => H - (v / vmax) * (H - top);
  const ticks = H >= 34 ? [vmax, vmax / 2, 0] : [vmax, 0];
  drawValueGrid(svg, W, ticks.filter(v => v > 0), yOf);
  drawTimeGrid(svg, geo, d, H, true);

  const colW = W / geo.N;
  const gap = colW >= 6 ? 1 : colW >= 3 ? 0.6 : 0;
  let p = '';
  values.forEach((v, i) => {
    if (!(v > 0)) return;
    const x0 = Math.max(0, geo.x(i - 1) + gap / 2);
    const x1 = geo.x(i) - gap / 2;
    const y = Math.min(yOf(v), H - 1.5);   // auch Spuren bleiben sichtbar
    p += `M${x0.toFixed(2)} ${H}V${y.toFixed(2)}H${x1.toFixed(2)}V${H}Z`;
  });
  if (p) svgEl('path', { d: p, class: cls }, svg);
  if (sums) drawWindowSums(svg, geo, d, values);

  const digits = v => (v > 0 && v < 1 ? (v < 0.5 ? 2 : 1) : v % 1 ? 1 : 0);
  renderScale(id + '-scale', ticks, yOf, H, v => fmtNum(v, digits(v)));
}

// Summe je Symbolfenster als Zahl über den Balken (wie die 6-h-Werte bei Meteomedia)
function drawWindowSums(svg, geo, d, values) {
  slotWindows(geo, d).forEach(w => {
    let sum = 0;
    for (let i = w.a + 1; i <= w.b; i++) sum += values[i] || 0;
    if (sum < 0.1) return;
    const t = svgEl('text', {
      x: clamp(geo.x(w.c), 9, geo.W - 9), y: 10.5, class: 'sum', 'text-anchor': 'middle',
    }, svg);
    t.textContent = fmtNum(sum, sum < 10 ? 1 : 0);
  });
}

// --- Bewölkung (Momentanwert → Fläche) ---
function renderCloud(geo, d) {
  const { svg, W, H } = prepareTrack('cloud-track');
  const yOf = v => 2 + (1 - v / 100) * (H - 2);
  drawValueGrid(svg, W, [100, 50], yOf);
  drawTimeGrid(svg, geo, d, H, true);
  drawLine(svg, geo, d.cloud, yOf, 'line-cloud', H);
  addMarker(svg, 'mk-cloud', d.cloud, yOf);
  renderScale('cloud-scale', H >= 34 ? [100, 50, 0] : [100, 0], yOf, H, v => fmtNum(v, 0));
}

// --- Luftdruck ---
function renderPressure(geo, d) {
  const { svg, W, H } = prepareTrack('press-track');
  const vals = d.pressure.filter(v => v != null);
  const pad = 6;
  const { lo, hi, ticks } = fitScale(Math.min(...vals), Math.max(...vals), H - 2 * pad, [1, 2, 5, 10, 20], 13, 4);
  const yOf = v => pad + (hi - v) / (hi - lo) * (H - 2 * pad);
  drawValueGrid(svg, W, ticks, yOf);
  drawTimeGrid(svg, geo, d, H, true);
  drawLine(svg, geo, d.pressure, yOf, 'line-press');
  addMarker(svg, 'mk-press', d.pressure, yOf);
  renderScale('press-scale', ticks, yOf, H, v => fmtNum(v, 0, false));
}

// ============================================================
// ABLESE-CURSOR UND ABLESEZEILE
// ============================================================

function currentIndex() {
  const d = state.data;
  if (state.hover != null) return state.hover;
  if (state.pinned != null) return state.pinned;
  return clamp(Math.round(nowFraction(d)), 0, d.N - 1);
}

function refreshCursor() {
  const d = state.data, geo = state.geo;
  if (!d || !geo) return;
  const layer = $('cursor-layer');
  const tr = $('temp-track').getBoundingClientRect();
  const ir = $('diagram-inner').getBoundingClientRect();
  layer.style.left = (tr.left - ir.left) + 'px';
  layer.style.width = tr.width + 'px';

  const i = currentIndex();
  const isNow = state.hover == null && state.pinned == null;
  const fNow = nowFraction(d);
  const nowLine = $('now-line');
  nowLine.hidden = isNow || fNow < -0.5 || fNow > d.N - 0.5;
  nowLine.style.left = geo.x(fNow) + 'px';

  const cur = $('cursor-line');
  cur.style.left = geo.x(i) + 'px';
  cur.style.width = Math.max(3, geo.W / geo.N) + 'px';

  state.markers.forEach(m => {
    const v = m.values[i];
    if (v == null) { m.c.setAttribute('visibility', 'hidden'); return; }
    m.c.setAttribute('visibility', 'visible');
    m.c.setAttribute('cx', geo.x(i).toFixed(1));
    m.c.setAttribute('cy', m.yOf(v).toFixed(1));
  });
  updateReadout(i, isNow);
}

function updateReadout(i, isNow) {
  const d = state.data;
  const t = d.times[i];
  $('ro-icon').innerHTML = d.code[i] != null ? weatherIconSvg(d.code[i], d.isDay[i] === 1) : '';
  $('ro-temp').textContent = `${fmtNum(d.temp[i], 1)} °C`;
  $('ro-desc').textContent = `${weatherDesc(d.code[i])}, gefühlt ${fmtNum(d.feel[i], 1)} °C`;
  $('ro-when-text').textContent = isNow
    ? `Jetzt, ${pad2(t.h)} Uhr`
    : `${WEEKDAYS[t.dow]} ${pad2(t.d)}.${pad2(t.mo)}., ${pad2(t.h)} Uhr`;
  $('ro-reset').hidden = state.pinned == null;

  const items = [
    ['Wind', `aus ${degreesToDirection(d.dir[i])}, ${fmtNum(d.wind[i], 0)} kn, Böen ${fmtNum(d.gust[i], 0)} kn`],
    ['Niederschlag', `${fmtNum(d.precip[i], 1)} mm, Wahrscheinlichkeit ${fmtNum(d.prob[i], 0)} %`],
  ];
  if (!$('panel-snow').hidden) items.push(['Neuschnee', `${fmtNum(d.snow[i], 1)} cm`]);
  items.push(
    ['Sonne', `${fmtNum(d.sun[i], 0)} W/m²`],
    ['Bewölkung', `${fmtNum(d.cloud[i], 0)} %`],
    ['Luftdruck', `${fmtNum(d.pressure[i], 0, false)} hPa`],
  );
  const box = $('ro-details');
  box.textContent = '';
  items.forEach(([k, v]) => {
    const item = document.createElement('span');
    item.className = 'ro-item';
    const key = document.createElement('span');
    key.className = 'ro-k';
    key.textContent = k;
    item.append(key, ' ' + v);
    box.appendChild(item);
  });
}

// Index der Stunde unter einer Bildschirm-x-Position
function indexAt(clientX) {
  const geo = state.geo;
  if (!geo) return null;
  const r = $('temp-track').getBoundingClientRect();
  const x = clientX - r.left;
  if (x < 0 || x > r.width) return null;
  return clamp(Math.round(x / r.width * geo.N - 0.5), 0, geo.N - 1);
}

const inner = $('diagram-inner');

inner.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') {
    state.hover = indexAt(e.clientX);
    refreshCursor();
  } else if (e.buttons && inner.classList.contains('scrubbable')) {
    const i = indexAt(e.clientX);   // Finger waagerecht ziehen: Cursor folgt
    if (i != null && i !== state.pinned) { state.pinned = i; refreshCursor(); }
  }
});

inner.addEventListener('pointerleave', e => {
  if (e.pointerType === 'mouse' && state.hover != null) { state.hover = null; refreshCursor(); }
});

inner.addEventListener('click', e => {
  const i = indexAt(e.clientX);
  if (i == null || !state.data) return;
  state.pinned = state.pinned === i && e.pointerType === 'mouse' ? null : i;
  refreshCursor();
});

inner.addEventListener('keydown', e => {
  if (!state.data) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const delta = (e.shiftKey ? state.geo.step : 1) * (e.key === 'ArrowRight' ? 1 : -1);
    state.hover = null;
    state.pinned = clamp(currentIndex() + delta, 0, state.data.N - 1);
    refreshCursor();
    keepCursorVisible();
    e.preventDefault();
  } else if (e.key === 'Escape') {
    state.pinned = null;
    refreshCursor();
  }
});

function keepCursorVisible() {
  const scroll = $('diagram-scroll');
  const x = state.geo.x(state.pinned) + $('temp-track').offsetLeft;
  const scaleW = inner.querySelector('.scale').offsetWidth;
  if (x < scroll.scrollLeft + scaleW + 20) scroll.scrollLeft = x - scaleW - 20;
  else if (x > scroll.scrollLeft + scroll.clientWidth - 20) scroll.scrollLeft = x - scroll.clientWidth + 20;
}

$('ro-reset').addEventListener('click', () => {
  state.pinned = null;
  refreshCursor();
});

// ============================================================
// START
// ============================================================

// Breite des Diagramms beobachten, nicht das Fenster: Auch ein Tab, der
// unsichtbar mit Breite 0 geladen wurde, zeichnet, sobald er Platz bekommt.
let resizeTimer = null;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    // Nur bei geänderter Breite neu zeichnen (Mobil-Adressleiste ändert nur die Höhe)
    if ($('diagram-scroll').clientWidth !== state.lastWidth) render();
  }, 120);
}).observe($('diagram-scroll'));

// Jetzt-Linie mitlaufen lassen; nach längerer Pause im Hintergrund neu laden
setInterval(() => { if (state.data) refreshCursor(); }, 60 * 1000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.data && Date.now() - state.data.fetchedAt > 30 * 60 * 1000) {
    loadForecast();
  }
});

restoreSettings();
syncRangeButtons();
searchInput.value = state.station.name;
loadForecast();
