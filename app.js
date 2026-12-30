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

// Nur in der Winter-Fassung zusätzlich abgerufen
const HOURLY_WINTER = ['snow_depth', 'freezing_level_height', 'visibility', 'cloud_cover_low', 'sunshine_duration', 'wet_bulb_temperature_2m'];
const PISTE_FROM = 9, PISTE_TO = 16;   // Pistenzeit der Tageskarten (Uhr)
const PAST_DAYS = 3;                   // Vorgeschichte der Winter-Fassung: Neuschnee, Tauwetter, Regen der letzten Tage
const TREND_FROM = 5;                  // ab dem sechsten Tag gilt die Bewertung nur als Tendenz
const SNOW_CM_PER_MM = 0.7;            // Open-Meteo: 7 cm Schnee je 10 mm Wasser
// Regen-Wettercodes als Schnee, wenn die gewählte Höhe über der Nullgradgrenze liegt
const RAIN_TO_SNOW = { 51: 71, 53: 71, 55: 73, 56: 71, 57: 73, 61: 71, 63: 73, 65: 75, 66: 71, 67: 75, 80: 85, 81: 85, 82: 86 };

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

// Skigebiete für die Winter-Fassung. Ort und Talhöhe aus der Open-Meteo-Ortssuche,
// Berghöhe = oberste Liftstation laut Betreiber, auf 10 m gerundet.
const SKI_RESORTS = [
  { name: 'Sölden', lat: 46.967, lon: 11.008, tal: 1370, berg: 3340 },
  { name: 'Obergurgl', lat: 46.87, lon: 11.027, tal: 1930, berg: 3080 },
  { name: 'Ischgl', lat: 47.0126, lon: 10.2918, tal: 1380, berg: 2870 },
  { name: 'St. Anton am Arlberg', lat: 47.1275, lon: 10.2637, tal: 1310, berg: 2810 },
  { name: 'Lech am Arlberg', lat: 47.208, lon: 10.1418, tal: 1440, berg: 2450 },
  { name: 'Serfaus', lat: 47.0402, lon: 10.6034, tal: 1450, berg: 2830 },
  { name: 'Kitzbühel', lat: 47.4464, lon: 12.3922, tal: 750, berg: 2000 },
  { name: 'Saalbach', lat: 47.3914, lon: 12.6364, tal: 1000, berg: 2100 },
  { name: 'Kaprun (Kitzsteinhorn)', lat: 47.2724, lon: 12.7599, tal: 790, berg: 3030 },
  { name: 'Mayrhofen', lat: 47.1667, lon: 11.8667, tal: 630, berg: 2500 },
  { name: 'Hintertux', lat: 47.111, lon: 11.681, tal: 1500, berg: 3250 },
  { name: 'Stubaier Gletscher', lat: 47.0, lon: 11.16, tal: 1750, berg: 3210 },
  { name: 'Obertauern', lat: 47.2496, lon: 13.5577, tal: 1770, berg: 2310 },
  { name: 'Schladming', lat: 47.3929, lon: 13.687, tal: 740, berg: 2020 },
  { name: 'Flachau', lat: 47.3441, lon: 13.3915, tal: 910, berg: 1980 },
  { name: 'Kühtai', lat: 47.2135, lon: 11.0231, tal: 2020, berg: 2520 },
  { name: 'Garmisch-Partenkirchen (Zugspitze)', lat: 47.4921, lon: 11.0958, tal: 700, berg: 2720 },
  { name: 'Oberstdorf', lat: 47.4072, lon: 10.2794, tal: 820, berg: 2220 },
  { name: 'Feldberg (Schwarzwald)', lat: 47.86, lon: 8.035, tal: 1280, berg: 1450 },
  { name: 'Winterberg', lat: 51.195, lon: 8.535, tal: 670, berg: 810 },
  { name: 'Braunlage (Wurmberg)', lat: 51.7265, lon: 10.6109, tal: 560, berg: 970 },
  { name: 'Oberwiesenthal', lat: 50.4194, lon: 12.9684, tal: 930, berg: 1210 },
  { name: 'Zermatt', lat: 46.02, lon: 7.7486, tal: 1610, berg: 3880 },
  { name: 'Saas-Fee', lat: 46.108, lon: 7.9274, tal: 1800, berg: 3500 },
  { name: 'Verbier', lat: 46.1002, lon: 7.2265, tal: 1520, berg: 3330 },
  { name: 'Davos', lat: 46.8043, lon: 9.8372, tal: 1560, berg: 2840 },
  { name: 'Laax', lat: 46.8045, lon: 9.2579, tal: 1010, berg: 3020 },
  { name: 'St. Moritz', lat: 46.4994, lon: 9.8433, tal: 1840, berg: 3300 },
  { name: 'Engelberg', lat: 46.8211, lon: 8.4013, tal: 1020, berg: 3030 },
  { name: 'Andermatt', lat: 46.6356, lon: 8.5939, tal: 1440, berg: 2960 },
  { name: 'Livigno', lat: 46.5363, lon: 10.1335, tal: 1820, berg: 2800 },
  { name: 'Wolkenstein in Gröden', lat: 46.5547, lon: 11.7604, tal: 1570, berg: 2520 },
  { name: 'Sulden', lat: 46.5271, lon: 10.5891, tal: 1840, berg: 3250 },
  { name: 'Cortina d’Ampezzo', lat: 46.5369, lon: 12.139, tal: 1210, berg: 2830 },
  { name: 'Val Thorens', lat: 45.2978, lon: 6.5838, tal: 2330, berg: 3230 },
  { name: 'Tignes', lat: 45.496, lon: 6.9246, tal: 1800, berg: 3450 },
  { name: 'Les Deux Alpes', lat: 45.0116, lon: 6.1255, tal: 1650, berg: 3570 },
];

const state = {
  station: { name: 'Hamburg', lat: 53.5511, lon: 9.9937 },   // dazu elev (Geländehöhe), tal/berg bei Skigebieten
  days: 4,
  mode: 'standard',  // 'standard' oder 'winter'
  alt: null,         // Winter: Höhe der Vorhersage in m, null = Höhe des Orts
  altTimer: null,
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
  return (+(+v).toFixed(digits) || 0).toLocaleString('de-DE', {   // "|| 0" macht aus −0 eine 0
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

// Skigebiete tragen ihre Höhen im Namen der Liste
const presetLabel = s => (s.berg ? `${s.name}, ${fmtNum(s.tal, 0)}–${fmtNum(s.berg, 0)} m` : s.name);
const presetItem = s => ({ label: presetLabel(s), station: s });

function presetMatches(q) {
  const lq = q.toLowerCase();
  const lists = state.mode === 'winter' ? [SKI_RESORTS, PRESET_STATIONS] : [PRESET_STATIONS, SKI_RESORTS];
  return lists.flat().filter(s => s.name.toLowerCase().includes(lq));
}

searchInput.addEventListener('focus', () => {
  searchInput.select();
  const here = canLocate() ? [{ label: 'Mein Standort', action: () => { searchResults.style.display = 'none'; locateMe(); } }] : [];
  showResults(here.concat((state.mode === 'winter' ? SKI_RESORTS : PRESET_STATIONS).map(presetItem)));
});

searchInput.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  const q = searchInput.value.trim();
  const matches = presetMatches(q);
  if (matches.length || q.length < 2) {
    showResults(matches.map(presetItem));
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
      station: { name: r.name, lat: r.latitude, lon: r.longitude, elev: r.elevation },
    }));
    if (pickFirst && results.length) { selectStation(results[0].station); return; }
    showResults(results.length ? results : [{ label: `Kein Ort gefunden für „${query}“` }]);
  } catch (e) {
    console.error('Geocoding error:', e);
    if (id === state.searchId) showResults([{ label: 'Ortssuche nicht erreichbar' }]);
  }
}

function selectStation(station) {
  const { name, lat, lon, elev, tal, berg } = station;
  state.station = { name, lat, lon };
  if (berg) Object.assign(state.station, { tal, berg, elev: tal });
  else if (Number.isFinite(elev)) state.station.elev = elev;
  state.alt = berg ? midAltitude(state.station) : null;   // Skigebiet: Mitte zwischen Tal und Berg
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
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ station: state.station, days: state.days, mode: state.mode, alt: state.alt }));
  } catch (e) { /* privater Modus: dann eben ohne Merken */ }
}

function restoreSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (s && s.station && Number.isFinite(s.station.lat) && Number.isFinite(s.station.lon)) state.station = s.station;
    if (s && [1, 2, 4, 7, 15].includes(s.days)) state.days = s.days;
    if (s && s.mode === 'winter') state.mode = 'winter';
    if (s && Number.isFinite(s.alt)) state.alt = s.alt;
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
  // Das Radar bekommt den Ort sofort, nicht erst mit der fertigen Vorhersage (die Zeitzone folgt in render())
  if (window.radarSetStation) radarSetStation(lat, lon, state.data ? state.data.utcOffset : null);
  const winter = state.mode === 'winter';
  // Skigebiete rechnen außerhalb der Winter-Fassung mit ihrer Talhöhe (der Ortspunkt liegt oft am Hang)
  const alt = winter ? state.alt : (state.station.tal != null ? state.station.tal : null);
  setMeta('Vorhersage wird geladen …', 'loading');
  const params = new URLSearchParams({
    latitude: lat, longitude: lon,
    hourly: HOURLY_VARS.concat(winter ? HOURLY_WINTER : []).join(','),
    forecast_days: state.days,
    timezone: 'auto',
    wind_speed_unit: winter ? 'kmh' : 'kn',
  });
  if (winter) params.set('past_days', PAST_DAYS);   // Vorgeschichte für Tageskarten und Bewertung
  if (alt != null) params.set('elevation', alt); // Open-Meteo rechnet die Vorhersage auf diese Höhe um
  try {
    const resp = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    if (id !== state.requestId) return;   // inzwischen anderer Ort/Zeitraum gewählt
    state.data = parseForecast(json, winter);
    if (alt == null && Number.isFinite(json.elevation)) state.station.elev = json.elevation;   // Geländehöhe des Orts (ohne Vorgabe)
    state.pinned = null;
    saveSettings();
    render();
  } catch (e) {
    console.error('Forecast error:', e);
    if (id === state.requestId) setMeta('Vorhersage konnte nicht geladen werden. Verbindung prüfen und Ort oder Zeitraum erneut wählen.', 'error');
  }
}

function parseForecast(json, winter) {
  const h = json.hourly;
  // Winter: Die Antwort beginnt PAST_DAYS Tage früher. Das Diagramm zeigt ab heute 0 Uhr,
  // die Stunden davor bleiben als Vorgeschichte für Tageskarten und Bewertung (d.past).
  let skip = 0;
  for (let i = 1, days = 0; winter && i < h.time.length && days < PAST_DAYS; i++) {
    if (h.time[i].slice(0, 10) !== h.time[i - 1].slice(0, 10)) { days++; skip = i; }
  }
  const snow = h.snowfall.slice(), code = h.weather_code.slice();
  const wetBulb = h.wet_bulb_temperature_2m || h.temperature_2m;   // Taumaß: Schnee schmilzt erst über 0 °C Feuchtkugeltemperatur
  let rain = null;
  if (winter) {
    // Flüssiger Anteil = Niederschlag ohne den Schnee (Schauer eingeschlossen)
    rain = h.precipitation.map((p, i) => {
      const wet = (p || 0) - (h.snowfall[i] || 0) / SNOW_CM_PER_MM;
      return wet >= 0.05 ? wet : 0;
    });
    // Niederschlagsart auf die gewählte Höhe umrechnen: Die Modellzelle liegt oft tiefer als der Berg
    // und meldet Regen, wo es über der Nullgradgrenze schneit (Zugspitze, Feldberg).
    const zero = h.freezing_level_height;
    for (let i = 0; i < rain.length; i++) {
      if (rain[i] > 0 && zero && zero[i] != null && json.elevation >= zero[i]) {
        snow[i] = (snow[i] || 0) + rain[i] * SNOW_CM_PER_MM;
        rain[i] = 0;
        if (RAIN_TO_SNOW[code[i]]) code[i] = RAIN_TO_SNOW[code[i]];
      }
    }
  }
  const cut = a => (a ? a.slice(skip) : null);
  const times = h.time.slice(skip).map(parseLocalTime);
  return {
    times, N: times.length,
    temp: cut(h.temperature_2m), feel: cut(h.apparent_temperature),
    code: cut(code), isDay: cut(h.is_day),
    wind: cut(h.wind_speed_10m), gust: cut(h.wind_gusts_10m), dir: cut(h.wind_direction_10m),
    prob: cut(h.precipitation_probability), precip: cut(h.precipitation), snow: cut(snow), rain: cut(rain),
    wetBulb: winter ? cut(wetBulb) : null,
    sun: cut(h.direct_radiation), cloud: cut(h.cloud_cover), pressure: cut(h.pressure_msl),
    winter,
    windUnit: winter ? 'km/h' : 'kn',
    past: winter ? { n: skip, temp: h.temperature_2m.slice(0, skip), wetBulb: wetBulb.slice(0, skip), snow: snow.slice(0, skip), rain: rain.slice(0, skip) } : null,
    snowDepth: winter ? cut(h.snow_depth).map(v => (v == null ? null : v * 100)) : null,   // m → cm
    zeroLevel: cut(h.freezing_level_height),
    visibility: cut(h.visibility),
    cloudLow: cut(h.cloud_cover_low),
    sunDur: cut(h.sunshine_duration),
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
  const ground = state.station.elev;
  const elev = d.elevation == null ? ''
    : d.winter && state.alt != null
      ? `, Vorhersage für ${fmtNum(d.elevation, 0)} m` + (ground != null ? ` (Ort ${fmtNum(ground, 0)} m)` : '')
      : `, ${fmtNum(d.elevation, 0)} m`;
  return `Stand ${stationClock(d, d.fetchedAt)} Uhr ${tzLabel(d)} (Ortszeit), ${pos}${elev}`;
}

// ============================================================
// RENDERN
// ============================================================

function render() {
  const d = state.data;
  if (!d) return;
  const N = d.N;
  const winter = d.winter;
  const hasSnow = winter || d.snow.some(v => v > 0);
  $('panel-snow').hidden = !hasSnow;
  $('panel-zero').hidden = !winter;
  $('panel-depth').hidden = !winter;
  $('panel-press').hidden = winter;
  $('cloud-legend').hidden = !winter;
  $('wind-cap').textContent = winter ? 'Wind in km/h' : 'Wind in Knoten';
  renderAltbar();
  renderDayCards(d);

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
  if (winter) {
    renderZeroLevel(geo, d);
    renderSnowDepth(geo, d);
  } else {
    renderPressure(geo, d);
  }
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
    cell.title = `${pad2(d.times[i].h)} Uhr: Wind aus ${degreesToDirection(d.dir[i])}, ${fmtNum(d.wind[i], 0)} ${d.windUnit}, Böen ${fmtNum(d.gust[i], 0)} ${d.windUnit}`;
    arrows.track.appendChild(cell);
  });

  const { svg, W, H } = prepareTrack('wind-track');
  const all = d.wind.concat(d.gust).filter(v => v != null);
  const padT = 4;
  // Mindestens 0–15 kn (30 km/h), damit eine Flaute nicht wie Sturm aussieht
  const { hi, ticks } = fitScale(0, Math.max(d.winter ? 30 : 15, ...all), H - padT, [2, 5, 10, 20, 50], 14);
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
  const ticks = H - top >= 30 ? [vmax, vmax / 2, 0] : [vmax, 0];   // Zwischenwert nur, wenn die Zahlen nicht kollidieren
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
  if (d.winter && d.cloudLow) drawLine(svg, geo, d.cloudLow, yOf, 'line-cloud-low');   // Wolken am Berg: Nebel, flaches Licht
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
// WINTER-FASSUNG
// ============================================================

// --- Nullgradgrenze gegen die gewählte Höhe ---
function renderZeroLevel(geo, d) {
  const { svg, W, H } = prepareTrack('zero-track');
  const alt = d.elevation;   // Höhe, für die die Vorhersage gilt
  const st = state.station;
  // Tal und Berg des Skigebiets als Bezugslinien, sofern sie nicht auf der gewählten Höhe liegen
  const marks = [['Berg', st.berg], ['Tal', st.tal]].filter(m => m[1] != null && Math.abs(m[1] - alt) > 60);
  const vals = d.zeroLevel.filter(v => v != null);
  if (!vals.length) { renderScale('zero-scale', [], () => 0, H, String); return; }
  const all = vals.concat(alt, marks.map(m => m[1]));
  const pad = 9;
  const { lo, hi, ticks } = fitScale(Math.min(...all), Math.max(...all), H - 2 * pad, [100, 200, 500, 1000, 2000], 15, 600);
  const yOf = v => pad + (hi - v) / (hi - lo) * (H - 2 * pad);
  drawValueGrid(svg, W, ticks, yOf);
  drawTimeGrid(svg, geo, d, H, true);
  // Liegt die Nullgradgrenze über der gewählten Höhe, ist es dort wärmer als 0 °C: Fläche dazwischen tönen
  drawLine(svg, geo, d.zeroLevel.map(v => (v == null ? null : Math.max(v, alt))), yOf, 'line-thaw', yOf(alt));
  marks.forEach(([name, h]) => {
    svgEl('path', { d: `M0 ${crisp(yOf(h))}H${W}`, class: 'line-mark' }, svg);
    svgEl('text', { x: 4, y: yOf(h) - 3, class: 'mark-label' }, svg).textContent = `${name} ${fmtNum(h, 0)} m`;
  });
  svgEl('path', { d: `M0 ${crisp(yOf(alt))}H${W}`, class: 'line-alt' }, svg);
  drawLine(svg, geo, d.zeroLevel, yOf, 'line-zero');
  addMarker(svg, 'mk-zero', d.zeroLevel, yOf);
  renderScale('zero-scale', ticks, yOf, H, v => fmtNum(v, 0));
}

// --- Schneehöhe laut Modell ---
function renderSnowDepth(geo, d) {
  const { svg, W, H } = prepareTrack('depth-track');
  const vals = d.snowDepth.filter(v => v != null);
  const padT = 5;
  const { hi, ticks } = fitScale(0, Math.max(10, ...vals), H - padT, [5, 10, 20, 50, 100, 200], 13);
  const yOf = v => padT + (1 - v / hi) * (H - padT);
  drawValueGrid(svg, W, ticks.filter(v => v > 0), yOf);
  drawTimeGrid(svg, geo, d, H, true);
  drawLine(svg, geo, d.snowDepth, yOf, 'line-depth', H);
  addMarker(svg, 'mk-depth', d.snowDepth, yOf);
  renderScale('depth-scale', ticks, yOf, H, v => fmtNum(v, 0));
}

// Wert einer Stunde, auch vor dem Diagrammbeginn (i < 0 = Vorgeschichte)
const histAt = (d, key, i) => (i >= 0 ? d[key][i] : d.past[key][d.past.n + i]);
const median = v => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : null);

// Rückblick von 9 Uhr über 72 Stunden: Wie viel Neuschnee ist kalt geblieben,
// wurde die Schneedecke angetaut oder verregnet?
const HISTORY_HOURS = 72, COVER_CM = 10, THAW_LIGHT = 6, THAW_STRONG = 25, WET_LIGHT = 1, WET_STRONG = 5;
function snowHistory(d, i9) {
  const age = k => (k < 24 ? 1 : k < 48 ? 0.5 : 0.25);   // Älteres zählt weniger: die Piste wird jede Nacht gewalzt
  let fresh = 0, freshCm = 0, fresh24 = 0, thaw = 0, wet = 0, newer = 0;
  for (let k = 0; k < HISTORY_HOURS; k++) {
    const T = histAt(d, 'temp', i9 - k);
    if (T == null) break;
    const snow = histAt(d, 'snow', i9 - k) || 0, rain = histAt(d, 'rain', i9 - k) || 0;
    const wetBulb = histAt(d, 'wetBulb', i9 - k);
    // Schnee zählt als frisch, wenn er kalt fiel und seither weder Tauwetter noch Regen kam
    if (snow > 0 && T <= 1 && thaw < THAW_LIGHT && wet < WET_LIGHT) {
      fresh += snow * age(k); freshCm += snow;
      if (k < 24) fresh24 += snow;
    }
    // Tauwetter (Gradstunden der Feuchtkugeltemperatur über null) und Regen zählen,
    // bis 10 cm jüngerer Schnee darüber liegen. Trockene Wärme taut nicht.
    if (newer < COVER_CM) { thaw += Math.max(0, wetBulb != null ? wetBulb : T) * age(k); wet += rain * age(k); }
    newer += snow;
  }
  return { fresh, freshCm, fresh24, thaw, wet };
}

// --- Tageskarten: Kennzahlen der Pistenzeit je Kalendertag ---
function pisteDays(d) {
  const starts = dayStarts(d);
  const pick = (arr, ii) => (arr ? ii.map(i => arr[i]).filter(v => v != null) : []);
  const sum = (arr, ii) => pick(arr, ii).reduce((a, b) => a + b, 0);
  const span = (arr, ii, fn) => { const v = pick(arr, ii); return v.length ? fn(...v) : null; };
  const out = [];
  starts.forEach((s, k) => {
    const e = k + 1 < starts.length ? starts[k + 1] : d.N;
    const hours = [];   // Momentanwerte 9, 10, … 16 Uhr
    for (let i = s; i < e; i++) if (d.times[i].h >= PISTE_FROM && d.times[i].h <= PISTE_TO) hours.push(i);
    if (hours.length < PISTE_TO - PISTE_FROM + 1) return;   // angebrochener Tag
    const spans = hours.slice(1);   // Mengen gelten für die Stunde davor: zusammen 9–16 Uhr
    // Neuschnee über Nacht: Vortag 16 Uhr bis heute 9 Uhr. Vortag 17–23 Uhr, dann heute 0–9 Uhr.
    let night = 0;
    for (let i = s - 7; i <= hours[0]; i++) night += histAt(d, 'snow', i) || 0;
    out.push({
      t: d.times[s], noon: hours[12 - PISTE_FROM],
      ahead: k,   // 0 = heute
      night, daySnow: sum(d.snow, spans), precip: sum(d.precip, spans), rain: sum(d.rain, spans),
      // Schneefall bis 13 Uhr zählt für die Bewertung als Neuschnee des Tages
      amSnow: spans.filter(i => d.times[i].h <= 13 && d.temp[i] <= 1).reduce((a, i) => a + (d.snow[i] || 0), 0),
      hist: snowHistory(d, hours[0]),
      visMed: median(pick(d.visibility, hours)),
      tMin: span(d.temp, hours, Math.min), tMax: span(d.temp, hours, Math.max),
      feelMin: span(d.feel, hours, Math.min), wetMax: span(d.wetBulb, hours, Math.max),
      gust: span(d.gust, hours, Math.max),
      sunH: pick(d.sunDur, spans).length ? sum(d.sunDur, spans) / 3600 : null, sunMax: spans.length,
      lowCloud: pick(d.cloudLow, hours).length ? sum(d.cloudLow, hours) / pick(d.cloudLow, hours).length : null,
      zeroMax: span(d.zeroLevel, hours, Math.max),
      code: pick(d.code, hours).length ? pickWindowCode(pick(d.code, hours)) : null,
    });
  });
  return out;
}

// Einschätzung des Pistentags. Reihenfolge = Vorrang; die Schwellen stehen in CLAUDE.md.
function pisteVerdict(p) {
  if (p.gust >= 70) return { text: 'Sturm', cls: 'storm' };                       // Lifte können stehen
  if (p.rain >= 2 && p.daySnow < 1) return { text: 'Regen', cls: 'rain' };
  if (p.night >= 10) return { text: p.sunH >= 4 ? 'Powder und Sonne' : 'Powder', cls: 'powder' };
  if (p.daySnow >= 5) return { text: 'Schneefall', cls: 'snow' };
  if (p.sunH >= 5) return { text: 'Sonnig', cls: 'sun' };
  if (p.lowCloud >= 70 && p.sunH < 1) return { text: 'Trüb, flaches Licht', cls: 'flat' };
  return { text: 'Wechselhaft', cls: 'mixed' };
}

// Bewertung des Pistentags: 5 Punkte Grundwert, dazu Zu- und Abschläge mit Begründung, Ergebnis 0 bis 10.
// Die Schwellen stehen in CLAUDE.md.
const RATING_LEVELS = [[9, 'Sehr gut', 'top'], [7, 'Gut', 'good'], [4, 'Mittel', 'mid'], [0, 'Schlecht', 'bad']];
function pisteRating(p) {
  const why = [];
  const add = (pts, text) => why.push({ pts, text });
  const deg = v => `${fmtNum(v, 0)} °C`;
  let cap = 10;

  // Neuschnee, der kalt geblieben ist. Schnee von vorgestern zählt halb, der Tag davor ein Viertel.
  const freshCm = p.hist.freshCm + p.amSnow, fresh24 = p.hist.fresh24 + p.amSnow;
  if (freshCm >= 2) {
    add(Math.min(3, (p.hist.fresh + p.amSnow) * 0.12), fresh24 >= 0.6 * freshCm
      ? `${fmtNum(fresh24, 0)} cm Neuschnee` : `${fmtNum(freshCm, 0)} cm Neuschnee in drei Tagen`);
  }

  // Wärme in der Pistenzeit, gemessen an der Feuchtkugeltemperatur (in trockener Luft bleibt Schnee auch über 0 °C fest)
  const soft = p.wetMax > 0.5, thawing = p.wetMax > 0;
  if (p.wetMax <= -1) add(1, p.tMax <= 0 ? 'kalt genug, Schnee bleibt griffig' : 'trockene Luft, Schnee bleibt griffig');
  else if (p.wetMax > 3) add(-2.5, `zu warm (bis ${deg(p.tMax)}): nasser Schnee`);
  else if (soft) add(-1, `bis ${deg(p.tMax)}: Schnee wird weich`);
  if (p.feelMin <= -20) add(-1, `sehr kalt, gefühlt bis ${deg(p.feelMin)}`);

  // Vorgeschichte: Regen und Tauwetter, zusammen höchstens 2,5 Punkte Abzug
  const wetPts = p.hist.wet >= WET_STRONG ? -2 : p.hist.wet >= WET_LIGHT ? -1 : 0;
  let thawPts = p.hist.thaw >= THAW_STRONG ? -2 : p.hist.thaw >= THAW_LIGHT ? -1 : 0;
  if (soft) thawPts /= 2;   // der warme Tag ist oben schon abgezogen
  thawPts = Math.max(thawPts, -2.5 - wetPts);
  if (wetPts) add(wetPts, thawing ? 'Regen davor: Schnee durchnässt' : 'Regen davor, jetzt gefroren: eisig');
  if (thawPts) add(thawPts, thawing ? 'Tauwetter davor: Schnee durchfeuchtet' : 'nach Tauwetter gefroren: hart');

  // Sicht. Der Sichtwert des Modells allein trägt nicht (oft niedrig trotz Sonne), deshalb zusammen mit tiefen Wolken.
  if (p.visMed != null && p.visMed < 1000 && p.lowCloud >= 70 && p.daySnow < 3 && p.sunH < 2) add(-3, 'Nebel oder Wolken auf der Piste');
  else if (p.sunH >= 2) add(Math.min(2, (p.sunH - 1) / 2), p.sunH >= 5 ? 'sonnig' : 'zeitweise Sonne');   // gleitend: 2 h = ½, 5 h = 2 Punkte
  else if (p.daySnow >= 3) add(-0.5, 'Schneefall, mäßige Sicht');
  else if (p.lowCloud >= 70 && p.sunH < 1) add(-1, 'trüb, flaches Licht');

  // Wind und Regen: Sturm und Regen deckeln den Tag bei 3 Punkten
  if (p.gust >= 70) { cap = 3; add(-3, 'Sturm: Lifte können stehen'); }
  else if (p.gust >= 60) add(-2, 'stürmischer Wind');
  else if (p.gust >= 45) add(-1, 'böiger Wind');
  if (p.rain >= 2) { cap = 3; add(-3, 'Regen auf der Piste'); }
  else if (p.rain >= 0.5) add(-1.5, 'etwas Regen');

  const pts = clamp(Math.round(5 + why.reduce((a, w) => a + w.pts, 0)), 0, cap);
  const [, text, cls] = RATING_LEVELS.find(l => pts >= l[0]);
  why.sort((a, b) => Math.abs(b.pts) - Math.abs(a.pts));
  return { pts, text, cls, why: why.filter(w => Math.abs(w.pts) >= 0.3).slice(0, 3) };
}

// Satz über den Karten: der beste der nächsten fünf Tage
function bestDayText(days) {
  const near = days.filter(x => x.p.ahead < TREND_FROM);
  if (near.length < 2) return '';
  const top = Math.max(...near.map(x => x.rate.pts));
  const name = x => (x.p.ahead === 0 ? 'heute' : x.p.ahead === 1 ? 'morgen' : WEEKDAYS_LONG[x.p.t.dow]);
  if (top < 4) return `Bis ${WEEKDAYS_LONG[near[near.length - 1].p.t.dow]} kein brauchbarer Pistentag in Sicht.`;
  const best = near.filter(x => x.rate.pts === top);
  const grade = `${best[0].rate.text}, ${top} von 10`;
  if (best.length === near.length) return `Alle ${near.length} Tage gleich: ${grade}.`;
  const names = best.map(name);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}` : names[0];
  return `${best.length > 1 ? 'Beste Tage' : 'Bester Tag'}: ${list} (${grade}).`;
}

function renderDayCards(d) {
  $('day-cards').hidden = !d.winter;
  if (!d.winter) return;
  const list = $('day-list');
  list.textContent = '';
  const cm = v => `${fmtNum(v, v < 10 ? 1 : 0)} cm`;
  const row = (k, v) => `<span class="dc-k">${k}</span><span>${v}</span>`;
  const days = pisteDays(d).map(p => ({ p, verdict: pisteVerdict(p), rate: pisteRating(p) }));
  $('day-best').textContent = bestDayText(days);
  // Leiste über den Karten: alle Tage auf einen Blick (am Handy passen nur zwei Karten nebeneinander)
  const strip = $('day-strip');
  strip.textContent = '';
  strip.hidden = days.length < 3;
  days.forEach(({ p, verdict, rate }) => {
    const fresh = [p.night >= 0.5 ? `${cm(p.night)} über Nacht` : '', p.daySnow >= 0.5 ? `${cm(p.daySnow)} am Tag` : '']
      .filter(Boolean).join('<br>') || 'keiner';
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `day-card v-${verdict.cls} r-${rate.cls}` + (p.ahead >= TREND_FROM ? ' is-trend' : '');
    card.innerHTML = `<span class="dc-head"><span class="dc-day">${WEEKDAYS[p.t.dow]} ${pad2(p.t.d)}.${pad2(p.t.mo)}.</span>`
      + `${p.code != null ? weatherIconSvg(p.code, true) : ''}</span>`
      + `<span class="dc-rate"><span class="dc-rate-word">${rate.text}</span><span class="dc-rate-pts">${rate.pts} von 10</span></span>`
      + `<span class="dc-verdict">${verdict.text}</span><span class="dc-why">`
      + rate.why.map(w => `<span class="${w.pts > 0 ? 'why-plus' : 'why-minus'}"><i>${w.pts > 0 ? '+' : '−'}</i> ${w.text}</span>`).join('')
      + '</span><span class="dc-grid">'
      + row('Neuschnee', fresh)
      + row('Temperatur', p.tMin == null ? '–'
        : fmtNum(p.tMin, 0) === fmtNum(p.tMax, 0) ? `${fmtNum(p.tMax, 0)} °C` : `${fmtNum(p.tMin, 0)} bis ${fmtNum(p.tMax, 0)} °C`)
      + row('gefühlt', p.feelMin == null ? '–' : `bis ${fmtNum(p.feelMin, 0)} °C`)
      + row('Böen', p.gust == null ? '–' : `bis ${fmtNum(p.gust, 0)} km/h`)
      + row('Sonne', p.sunH == null ? '–' : `${fmtNum(p.sunH, 0)} von ${p.sunMax} Stunden`)
      + row('Nullgrad', p.zeroMax == null ? '–' : `bis ${fmtNum(Math.round(p.zeroMax / 50) * 50, 0)} m`)
      + '</span>';
    card.title = 'Antippen: Werte um 12 Uhr ablesen';
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `day-chip r-${rate.cls}` + (p.ahead >= TREND_FROM ? ' is-trend' : '');
    chip.innerHTML = `<span class="chip-day">${WEEKDAYS[p.t.dow]}</span><span class="chip-pts">${rate.pts}</span>`
      + `<span class="chip-word">${rate.text}</span>`;
    chip.setAttribute('aria-label', `${WEEKDAYS_LONG[p.t.dow]}, ${pad2(p.t.d)}.${pad2(p.t.mo)}.: ${rate.text}, ${rate.pts} von 10`);
    chip.addEventListener('click', () => card.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' }));
    strip.appendChild(chip);
    card.addEventListener('click', () => {
      state.hover = null;
      state.pinned = p.noon;
      refreshCursor();
      keepCursorVisible();
    });
    list.appendChild(card);
  });
  $('day-note').textContent = `Pistenzeit ${PISTE_FROM}–${PISTE_TO} Uhr auf ${fmtNum(d.elevation, 0)} m. `
    + `Über Nacht heißt: seit ${PISTE_TO} Uhr am Vortag. `
    + 'Die Bewertung rechnet aus Wetter und Schnee der letzten drei Tage; Pistenpflege, Kunstschnee und Liftbetrieb kennt sie nicht.'
    + (days.some(x => x.p.ahead >= TREND_FROM) ? ' Ab dem sechsten Tag ist sie nur eine Tendenz.' : '');
}

// --- Höhe der Vorhersage ---
const midAltitude = s => Math.round((s.tal + s.berg) / 2 / 50) * 50;

function renderAltbar() {
  const st = state.station;
  // Skigebiet: Tal, Mitte, Berg. Sonst nur der Ort selbst (ohne Höhenvorgabe).
  const presets = st.berg ? [['Tal', st.tal], ['Mitte', midAltitude(st)], ['Berg', st.berg]] : [['Ort', null]];
  const box = $('alt-presets');
  box.textContent = '';
  presets.forEach(([name, alt]) => {
    const b = document.createElement('button');
    const h = alt != null ? alt : st.elev;
    const on = alt === state.alt;
    b.type = 'button';
    b.textContent = h != null ? `${name} ${fmtNum(h, 0)} m` : name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', () => setAltitude(alt));
    box.appendChild(b);
  });
  const cur = state.alt != null ? state.alt : st.elev;
  $('alt-value').textContent = cur != null ? `${fmtNum(cur, 0)} m` : '– m';
}

function setAltitude(alt, delay = 0) {
  state.alt = alt;
  renderAltbar();
  clearTimeout(state.altTimer);
  state.altTimer = setTimeout(loadForecast, delay);   // mehrere Schritte hintereinander: nur einmal laden
}

function stepAltitude(dir) {
  const from = state.alt != null ? state.alt : state.station.elev;
  if (from == null) return;
  // auf den nächsten vollen Hunderter in Schrittrichtung, höchstens 4.800 m
  const next = (dir > 0 ? Math.floor(from / 100) + 1 : Math.ceil(from / 100) - 1) * 100;
  setAltitude(clamp(next, 0, 4800), 600);
}

$('alt-down').addEventListener('click', () => stepAltitude(-1));
$('alt-up').addEventListener('click', () => stepAltitude(1));

function applyMode() {
  const winter = state.mode === 'winter';
  document.documentElement.dataset.mode = state.mode;
  $('mode-btn').classList.toggle('active', winter);
  $('mode-btn').setAttribute('aria-pressed', String(winter));
  $('altbar').hidden = !winter;
  $('footer-winter').hidden = !winter;
  searchInput.placeholder = winter ? 'Ort oder Skigebiet suchen' : 'Ort suchen';
  renderAltbar();
}

$('mode-btn').addEventListener('click', () => {
  state.mode = state.mode === 'winter' ? 'standard' : 'winter';
  applyMode();
  loadForecast();
});

function fmtVisibility(v) {
  if (v == null) return '–';
  if (v < 1000) return `${fmtNum(Math.round(v / 10) * 10, 0)} m`;
  if (v > 50000) return 'über 50 km';
  return `${fmtNum(v / 1000, v < 10000 ? 1 : 0)} km`;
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

  const u = d.windUnit;
  const items = [
    ['Wind', `aus ${degreesToDirection(d.dir[i])}, ${fmtNum(d.wind[i], 0)} ${u}, Böen ${fmtNum(d.gust[i], 0)} ${u}`],
    ['Niederschlag', `${fmtNum(d.precip[i], 1)} mm, Wahrscheinlichkeit ${fmtNum(d.prob[i], 0)} %`],
  ];
  if (!$('panel-snow').hidden) items.push(['Neuschnee', `${fmtNum(d.snow[i], 1)} cm`]);
  if (d.winter) {
    const zero = d.zeroLevel[i];
    items.push(
      ['Schneehöhe', `${fmtNum(d.snowDepth[i], 0)} cm`],
      ['Nullgradgrenze', `${fmtNum(zero == null ? null : Math.round(zero / 10) * 10, 0)} m`],
      ['Sicht', fmtVisibility(d.visibility[i])],
      ['Sonne', `${fmtNum(d.sun[i], 0)} W/m²`],
      ['Bewölkung', `${fmtNum(d.cloud[i], 0)} %, tief ${fmtNum(d.cloudLow[i], 0)} %`],
    );
  } else {
    items.push(
      ['Sonne', `${fmtNum(d.sun[i], 0)} W/m²`],
      ['Bewölkung', `${fmtNum(d.cloud[i], 0)} %`],
      ['Luftdruck', `${fmtNum(d.pressure[i], 0, false)} hPa`],
    );
  }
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
applyMode();
syncRangeButtons();
searchInput.value = state.station.name;
loadForecast();
