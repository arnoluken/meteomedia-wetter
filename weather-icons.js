// WMO-Wettercodes → Beschreibung (deutsch) und SVG-Symbol
// Referenz: https://open-meteo.com/en/docs#weathervariables
//
// Symbole werden im 32×32-Raster aus wenigen Teilen zusammengesetzt
// (Sonne, Mond, Wolke, Niederschlag). Farben kommen aus style.css (.wx-*).
// sky: clear | fair | partly | overcast | fog | shower | storm
// fall: rain | drizzle | snow, n = Anzahl Striche/Flocken (Intensität)
const WMO_CODES = {
  0:  { desc: 'Klar', sky: 'clear' },
  1:  { desc: 'Überwiegend klar', sky: 'fair' },
  2:  { desc: 'Teilweise bewölkt', sky: 'partly' },
  3:  { desc: 'Bedeckt', sky: 'overcast' },
  45: { desc: 'Nebel', sky: 'fog' },
  48: { desc: 'Reifnebel', sky: 'fog' },
  51: { desc: 'Leichter Nieselregen', sky: 'overcast', fall: 'drizzle', n: 2 },
  53: { desc: 'Mäßiger Nieselregen', sky: 'overcast', fall: 'drizzle', n: 3 },
  55: { desc: 'Dichter Nieselregen', sky: 'overcast', fall: 'drizzle', n: 4 },
  56: { desc: 'Leichter gefrierender Nieselregen', sky: 'overcast', fall: 'drizzle', n: 2 },
  57: { desc: 'Dichter gefrierender Nieselregen', sky: 'overcast', fall: 'drizzle', n: 4 },
  61: { desc: 'Leichter Regen', sky: 'overcast', fall: 'rain', n: 2 },
  63: { desc: 'Mäßiger Regen', sky: 'overcast', fall: 'rain', n: 3 },
  65: { desc: 'Starker Regen', sky: 'overcast', fall: 'rain', n: 4 },
  66: { desc: 'Leichter gefrierender Regen', sky: 'overcast', fall: 'rain', n: 2 },
  67: { desc: 'Starker gefrierender Regen', sky: 'overcast', fall: 'rain', n: 4 },
  71: { desc: 'Leichter Schneefall', sky: 'overcast', fall: 'snow', n: 2 },
  73: { desc: 'Mäßiger Schneefall', sky: 'overcast', fall: 'snow', n: 3 },
  75: { desc: 'Starker Schneefall', sky: 'overcast', fall: 'snow', n: 4 },
  77: { desc: 'Schneegriesel', sky: 'overcast', fall: 'snow', n: 2 },
  80: { desc: 'Leichte Regenschauer', sky: 'shower', fall: 'rain', n: 2 },
  81: { desc: 'Mäßige Regenschauer', sky: 'shower', fall: 'rain', n: 3 },
  82: { desc: 'Heftige Regenschauer', sky: 'shower', fall: 'rain', n: 4 },
  85: { desc: 'Leichte Schneeschauer', sky: 'shower', fall: 'snow', n: 2 },
  86: { desc: 'Starke Schneeschauer', sky: 'shower', fall: 'snow', n: 4 },
  95: { desc: 'Gewitter', sky: 'storm' },
  96: { desc: 'Gewitter mit leichtem Hagel', sky: 'storm', hail: true },
  99: { desc: 'Gewitter mit starkem Hagel', sky: 'storm', hail: true },
};

function weatherDesc(code) {
  return WMO_CODES[code] ? WMO_CODES[code].desc : 'Unbekannt';
}

// --- Bausteine (Koordinaten im 32×32-Raster) ---
const f2 = v => +v.toFixed(2);

// Wolke aus drei Kreisbögen über einer geraden Unterkante (x 5,5–28, y 8,5–24,5)
const CLOUD_PATH = 'M10.5 24.5A5 5 0 0 1 10.07 14.52A7 7 0 0 1 23.94 14.59A5 5 0 0 1 23 24.5Z';

function sunPart(cx, cy, r) {
  let rays = '';
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    rays += `M${f2(cx + c * (r + 2.4))} ${f2(cy + s * (r + 2.4))}L${f2(cx + c * (r + 4.8))} ${f2(cy + s * (r + 4.8))}`;
  }
  return `<path class="wx-ray" d="${rays}"/><circle class="wx-sun" cx="${cx}" cy="${cy}" r="${r}"/>`;
}

// Mondsichel: Kreis (cx, cy, R) minus nach rechts oben versetzter Kreis
function moonPart(cx, cy, R) {
  const q = [cx - 0.1025 * R, cy - 0.995 * R];   // Schnittpunkt oben
  const p = [cx + 0.955 * R, cy + 0.297 * R];    // Schnittpunkt rechts
  const rc = 0.85 * R;
  return `<path class="wx-moon" d="M${f2(q[0])} ${f2(q[1])}A${R} ${R} 0 1 0 ${f2(p[0])} ${f2(p[1])}A${f2(rc)} ${f2(rc)} 0 0 1 ${f2(q[0])} ${f2(q[1])}Z"/>`;
}

function cloudPart(transform, tone) {
  return `<path class="wx-cloud${tone ? ' wx-cloud-' + tone : ''}" d="${CLOUD_PATH}" transform="${transform}"/>`;
}

function flakePart(cx, cy, r) {
  let d = '';
  for (let k = 0; k < 3; k++) {
    const a = Math.PI / 2 + k * Math.PI / 3, c = Math.cos(a) * r, s = Math.sin(a) * r;
    d += `M${f2(cx - c)} ${f2(cy - s)}L${f2(cx + c)} ${f2(cy + s)}`;
  }
  return `<path class="wx-flake" d="${d}"/>`;
}

// Niederschlag unter der Wolke, Oberkante bei y = top
function fallPart(kind, n, top) {
  const xs = { 2: [13, 19], 3: [11, 16, 21], 4: [9.5, 14, 18.5, 23] }[n] || [13, 19];
  if (kind === 'rain') {
    return xs.map(x => `<path class="wx-drop" d="M${x + 1.2} ${top}L${x - 1.2} ${top + 5.5}"/>`).join('');
  }
  if (kind === 'drizzle') {
    return xs.map((x, k) => `<circle class="wx-dot" cx="${x}" cy="${top + 1.5 + (k % 2) * 3.5}" r="1.4"/>`).join('');
  }
  return xs.map((x, k) => flakePart(x, top + 2.5 + (k % 2) * 3, 2.3)).join('');
}

const BOLT = '<path class="wx-bolt" d="M17.5 17L12.5 24.5H16L14 31L21.5 22H18L20.5 17Z"/>';
const HAIL = '<circle class="wx-hail" cx="9" cy="26" r="1.7"/><circle class="wx-hail" cx="24" cy="27.5" r="1.7"/>';
const FOG = '<path class="wx-fog" d="M6 10.5H22M10 15.5H26M6 20.5H22M10 25.5H26"/>';

const ICON_CACHE = new Map();

function weatherIconSvg(code, isDay) {
  const key = code + (isDay ? 'd' : 'n');
  if (ICON_CACHE.has(key)) return ICON_CACHE.get(key);
  const w = WMO_CODES[code];
  const light = (cx, cy, r) => isDay ? sunPart(cx, cy, r) : moonPart(cx, cy, r * 1.25);
  let body = '';
  if (!w) {
    body = '<text class="wx-unknown" x="16" y="22" text-anchor="middle">?</text>';
  } else if (w.sky === 'clear') {
    body = isDay ? sunPart(16, 16, 6) : moonPart(16, 16, 8.5);
  } else if (w.sky === 'fair') {
    body = light(13.5, 13, 5.5) + cloudPart('translate(12.5 13.5) scale(0.6)');
  } else if (w.sky === 'partly') {
    body = light(11, 11, 4.5) + cloudPart('translate(2.5 3)');
  } else if (w.sky === 'overcast') {
    body = w.fall
      ? cloudPart('translate(-1 -5)', 'grey') + fallPart(w.fall, w.n, 22)
      : cloudPart('translate(-0.75 0)', 'grey');
  } else if (w.sky === 'shower') {
    body = light(9.5, 8.5, 4) + cloudPart('translate(2 -3)')
      + `<g transform="translate(2 0)">${fallPart(w.fall, w.n, 24)}</g>`;
  } else if (w.sky === 'storm') {
    body = cloudPart('translate(-1 -5)', 'dark') + BOLT + (w.hail ? HAIL : '');
  } else if (w.sky === 'fog') {
    body = FOG;
  }
  const svg = `<svg class="wx" viewBox="0 0 32 32" aria-hidden="true">${body}</svg>`;
  ICON_CACHE.set(key, svg);
  return svg;
}

// --- Wind ---
function degreesToDirection(deg) {
  if (deg == null) return '–';
  const dirs = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

// Pfeil zeigt, wohin der Wind weht (Wind aus Norden → Pfeil nach Süden)
function windArrowSvg(deg) {
  return `<svg class="warrow" viewBox="-8 -8 16 16" aria-hidden="true">`
    + `<path d="M0 -6.5L4.6 5.2L0 2.6L-4.6 5.2Z" transform="rotate(${Math.round((deg + 180) % 360)})"/></svg>`;
}
