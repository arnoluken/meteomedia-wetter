# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

German-language weather forecast visualization web app (meteogram in the style of the Meteomedia "Vorhersagediagramm", reference screenshot `526222703-….png`). Pure static HTML/CSS/JS — no build system, no framework, no package.json, no external libraries.

## How to Run

Serve files with any static HTTP server (e.g. `py -m http.server 8765`). `.claude/launch.json` has the config `wetterapp` for the browser preview. No install or build step needed.

Browser caching: `python -m http.server` sends old `Last-Modified` headers, so browsers keep stale JS/CSS for weeks. `index.html` loads `style.css?v=N`, `app.js?v=N`, `weather-icons.js?v=N`, `radar.js?v=N` — **bump `v` on every change** that ships.

Testing: the built-in browser pane draws no frames while hidden, so layout tests there can mislead. Playwright (`py`, Chromium) against `localhost:8765` works; set station and mode through `localStorage` before load. For rain sentences without real rain, intercept `api.brightsky.dev` with `page.route` and answer with a synthetic grid. For the rating, intercept `api.open-meteo.com/v1/forecast` the same way and answer with a synthetic weather situation (20 cases were used: old snow, powder, thaw then frost, dry warmth, fog, storm, rain, model rain above the freezing level); then run the real data of all resorts once and look at the distribution of the levels. For table against diagram: a synthetic situation with snow in the evening, at night and at noon, a day with 250 W/m² direct radiation and a day with thin high cloud; then compare the table cells with the `text.sum` labels in `#snow-track` and `#sun-track` (they must be the same strings).

## Architecture

**Files:**
- `index.html` — Header (search, range buttons, winter switch, meta line), altitude bar and day table (winter only), sticky readout, radar, diagram with axes + 11 panels (temperature, weather symbols, wind arrows + wind chart, precip probability, precipitation, snowfall, freezing level, snow depth, sun, clouds, pressure), cursor layer
- `app.js` — API calls, parsing, SVG rendering, cursor/readout, interaction, state
- `style.css` — Design tokens in `:root` (colors per measured quantity, row heights), mobile-first; breakpoints `max-width: 380px` and `min-width: 760px`
- `weather-icons.js` — WMO code → German description + composed SVG symbol (`weatherIconSvg(code, isDay)`), `degreesToDirection()`, `windArrowSvg()`
- `radar.js` — Regenradar in an IIFE (no shared globals except `window.radarSetStation(lat, lon, utcOffset)`; called at the start of `loadForecast()` so the radar does not wait for the forecast, and again in `render()` with the station's UTC offset). Fixed map section around the station, no map library: OSM tiles placed via Web-Mercator math; zoom nah/mittel/weit = 9/7/6. Collapsible `<details>`; nothing loads while closed. Own storage key `wetterapp.radar` (open, zoom). Two sources:
  - **Station inside Germany** (`inGermany()`: simplified border polygon, 110 points; needs `DecompressionStream`): raw DWD radar data via Bright Sky, **one** request for −60 … +120 min in 5-min steps (`format=compressed`, `bbox=top,left,bottom,right` in grid cells). The app draws the frames itself on a canvas (`drawDwd()`): DWD grid = polar stereographic, 1100 × 1200 cells of 1 km (`GRID`, `gridCell()`), bilinear between cells. Raw value = 0.01 mm per 5 min; classes in `CLASSES_MMH`, colours from the tokens `--radar-1…8`. Raw value 1 (traces) is drawn faint and does not count as rain at the station (`WET_RAW = 2`). The sentence above the map (`dwdStatus()`) comes from the median of the 3 × 3 cells around the station.
  - **Elsewhere, and as fallback**: RainViewer tiles (last 2 h, 10-min steps, no forecast, max zoom 7; above that the same tiles are drawn enlarged). Frames load one after the other in the background; the sentence (`rvStatus()`) reads the pixels of the current frame (images are loaded with `crossOrigin`).
  - Do **not** go back to the DWD WMS (`maps.dwd.de`): one image takes 2–15 s, which made the radar look broken (found 25.12.2026). Projection and alignment were checked against the WMS image (best match at zero shift).

**APIs (no auth required):**
- Open-Meteo Forecast API (`api.open-meteo.com/v1/forecast`) with `timezone=auto`, `wind_speed_unit=kn`, variables in `HOURLY_VARS`
- Open-Meteo Geocoding API (`geocoding-api.open-meteo.com/v1/search`) — location search
- Nominatim reverse (`nominatim.openstreetmap.org/reverse`, zoom 10) — place name for the location button (`locateMe()`/`placeName()` in `app.js`; first Latin-script name, prefixes like „Regionalbezirk“ stripped). Geolocation needs HTTPS or localhost.
- Nominatim search (`nominatim.openstreetmap.org/search`) — second place search for names Open-Meteo does not know (hamlets, alps, ski areas; „Sportgastein“ was not selectable, found 31.12.2026). `searchOsm()` runs only on tap („… in OpenStreetMap suchen“) or Enter, never while typing: Nominatim forbids autocomplete. Postal codes are cut from the label, equal labels shown once.
- Bright Sky (`api.brightsky.dev/radar`, DWD radar data, CORS `*`), RainViewer (`api.rainviewer.com/public/weather-maps.json`), OSM tiles — radar; attribution „© OpenStreetMap-Mitwirkende“ and the data source line must stay visible
- Open-Meteo rate limit: about 600 location calls per minute; a request with many coordinates counts once per coordinate (hit on 25.12.2026 with the elevation API)

## Key Concepts

**One time axis (`geo.x`):** Hour index `i` sits at `x = (i + 0.5) · W / N` px of the track width. Every row (axes, symbols, curves, bars, cursor) uses this mapping and is positioned absolutely in px — never via content width/flex (that caused the old drifting weather icons and hour labels on phones). All `.track` elements share the same grid column, so they have identical left/width.

**Rendering:** Each panel's `.track` gets one SVG sized to the track (`prepareTrack()`); curves use a monotone cubic path (`smoothPath()`, no overshoot), bars are one `<path>`. Scales are DOM ticks in the sticky `.scale` column, positioned on their gridline (`renderScale()`). Re-render on width change (`ResizeObserver` on `#diagram-scroll`, not the window) — positions are in px. `render()` returns early at width 0 (hidden tab). Panels are ordered by CSS `order` on the flex column `.diagram-inner`; the winter mode moves snow, freezing level and snow depth up.

**Data semantics:** Open-Meteo amounts (precipitation, snowfall, direct radiation, precip probability) refer to the *preceding* hour → bar `i` spans `x(i-1)…x(i)`. Instant values (temperature, wind, pressure, cloud cover) are points at `x(i)`. Day separators are at exact midnight `x(i)` with `h === 0`.

**Symbol windows:** `geo.step` (1/3/6/12/24 h) is chosen from px per hour (`SLOT_HOURS`, icon width) — not from the day count. `slotWindows()` splits the axis at full hours (multiples of step); a window `[a, b]` uses indices `a+1…b`. Weather icons (`pickWindowCode()`), wind arrows and the precipitation/snow sums all use these windows, so they line up with gridlines and bars.

**Forecast range:** 1, 2, 4, 7, 15 days (default 4). Up to 4 days fit the width; 7/15 days scroll horizontally if narrower than `SCROLL_PX_PER_HOUR` (3.75 px/h). Scale column and panel captions are sticky on horizontal scroll.

**Cursor + readout:** `currentIndex()` = mouse hover ?? pinned (tap/click/arrow keys) ?? now. `refreshCursor()` moves the cursor band, the markers on the curves and fills the readout. Dashed now-line shows when the cursor is elsewhere. Without horizontal scrolling the diagram has `touch-action: pan-y`, so a horizontal finger drag scrubs.

**Time:** `timezone=auto` → station local time. Times are parsed from the strings (`parseLocalTime()`), not via the browser zone; "now" uses `utc_offset_seconds`. Zone label via `Intl` (`tzLabel()`: MEZ, MESZ, OEZ …).

**State:** single `state` object (station, days, mode, alt, data, geo, pinned, hover, markers). Station, range, mode and altitude persist in `localStorage` (`wetterapp.settings`, wrapped in try/catch).

**Winter mode (`state.mode === 'winter'`, switch „Winter“):** version for skiing and snowboarding.
- **Altitude:** Open-Meteo computes the whole forecast for a given height (`elevation=` parameter; it also picks a matching grid cell, so precipitation and snow change too). `state.alt` = height in m, `null` = the place itself. Altitude bar: for ski resorts Tal / Mitte / Berg, otherwise „Ort“, plus a stepper in 100-m steps (debounced). `state.station.elev` = ground height of the place (learned from a response without `elevation`).
- **Ski resorts:** `SKI_RESORTS` (40 entries with `tal`/`berg`); coordinates and valley height from the Open-Meteo geocoding API, summit = top lift station as published, rounded to 10 m. Sportgastein is unknown to that API: position from OpenStreetMap, valley = valley station. They replace the city presets in the search list. Outside winter mode a resort is computed at its valley height (the geocoded point often lies on a slope).
- **Request:** extra variables `HOURLY_WINTER`, `wind_speed_unit=kmh`, `past_days=3` (`PAST_DAYS`). `parseForecast()` cuts the past days off again (the diagram starts today 0:00) and keeps their temperature, wet-bulb temperature, snowfall and rain in `d.past` as the history for day cards and rating; `histAt(d, key, i)` reads an hour with `i < 0` from there.
- **Precipitation type at the chosen height:** the model cell is often lower than the mountain and reports rain where it snows (Zugspitze, Feldberg, Oberstdorf summit; checked 27.12.2026: 34 mm „rain“ at 2,720 m, all of it above the freezing level). In winter mode `parseForecast()` derives the liquid part (`d.rain` = precipitation − snowfall / 0.7) and turns it into snow (0.7 cm per mm, `SNOW_CM_PER_MM`) in every hour where the chosen height lies at or above `freezing_level_height`; rain weather codes become snow codes (`RAIN_TO_SNOW`). Snow panel, day cards and rating all use these corrected values.
- **Sun hours (`d.sunMin`):** minutes of sunshine per hour from `direct_normal_irradiance`: 0 below 120 W/m², full from 450 W/m², linear in between (`SUN_DNI_MIN`, `SUN_DNI_FULL`). Do **not** go back to the model's `sunshine_duration`: it counts an hour fully from about 180 W/m², a quarter of a clear winter day, and gave 6 sun hours with 86 % cloud and showers (Bad Gastein 1,600 m, 31.12.2026). Checked on 260 real piste days: cloudless days give 6.6–7.0 of 7 hours, days with ≥ 70 % low cloud 0.5 h on average (model value 1.4 h). A clear-sky formula as reference was tried and dropped: radiation is the value of the model cell, whose height is unknown once `elevation=` is set (same radiation for Garmisch at 700 m and at 2,720 m), so cloudless days came out at 5 of 7 hours. By day the weather code follows the sun: codes 2 and 3 become 1 from 45 min, code 3 becomes 2 from 20 min, because the model reports „bedeckt“ behind thin high cloud that lets the sun through. Codes are only lightened, never darkened. Shadow from the terrain is not in the data.
- **Day table (`pisteDays()`, `renderDayTable()`, `syncDayTable()`):** one column per calendar day, one row per figure (`DAY_ROWS`), titles and units once in a sticky first column; day columns are at least 40 px wide (`--dt-col`), below that the table scrolls. It replaced the day cards and the strip on 31.12.2026 (Tim: rows shifted from card to card, labels repeated in every card). Figures cover the piste time 9–16 h (`PISTE_FROM/TO`); „über Nacht“ = snowfall from 16 h the day before until 9 h. The column of the day under the cursor is highlighted; level, verdict and reasons of that day stand below the table (`#day-detail`, minimum height for three reasons so the diagram does not jump). Tapping a column pins the cursor at 12 h. Verdict (`pisteVerdict()`), first match wins: Sturm (gusts ≥ 70 km/h), Regen (≥ 2 mm liquid with < 1 cm snow), Powder (≥ 10 cm overnight; „und Sonne“ from 4 h sun), Schneefall (≥ 5 cm during the day), Sonnig (≥ 5 h sun), Trüb (low cloud ≥ 70 % and < 1 h sun), otherwise Wechselhaft.
- **Table = diagram (rule):** every number of the table must be readable in the diagram, with the same window and the same rounding. In winter mode the numbers above the snow bars are the sums over night and piste time (`snowLabels()`, same `fmtSnowSum()` as the table), the sun panel shows minutes per hour with the hours of the piste time above (`sunLabels()`), and the piste time is shaded in every panel (`.piste-band` in `drawTimeGrid()`). Before that the table counted 9–16 h and the diagram 6-hour windows of the calendar day (1.3 cm against 6.4 cm), and the table showed sun hours where the diagram showed W/m² (Tim, 31.12.2026).
- **Rating of the piste day (`pisteRating()`, `snowHistory()`):** points 0–10, start value 5, plus and minus with a reason each; the card shows the three strongest reasons. Levels: 9–10 Sehr gut, 7–8 Gut, 4–6 Mittel, 0–3 Schlecht (`RATING_LEVELS`). There is no free source for such a rating (The Weather Company has a „Ski Index“, licence only), so it is computed here; the thresholds are our own setting.
  - *Fresh snow:* `snowHistory()` walks 72 h back from 9 h. Snow counts as fresh if it fell at ≤ 1 °C and no thaw or rain came after it; weight 1 for the last 24 h, ½ for 24–48 h, ¼ for 48–72 h, plus snowfall until 13 h. Bonus 0.12 points per weighted cm, at most 3.
  - *Thaw and rain before:* degree hours of the **wet-bulb** temperature above 0 °C (same age weights) and rain in mm, counted until 10 cm of newer snow lie on top (`COVER_CM`). Thaw ≥ 6 → −1, ≥ 25 → −2 (halved if the day itself is warm); rain ≥ 1 mm → −1, ≥ 5 mm → −2; together at most −2.5. Air temperature is the wrong measure: in dry high-pressure weather it gave 59 degree hours at 2,750 m (Zermatt, +5 °C at 25 % humidity) where nothing thaws.
  - *Warmth during piste time (wet-bulb maximum):* ≤ −1 °C → +1, > 0.5 °C → −1, > 3 °C → −2.5. Felt temperature ≤ −20 °C → −1.
  - *Sight:* sun from 2 h sliding ((h − 1) / 2, at most +2); snowfall ≥ 3 cm during the day → −0.5; low cloud ≥ 70 % with < 1 h sun → −1; fog (median visibility < 1 km **and** low cloud ≥ 70 %, < 2 h sun, no snowfall) → −3. The model's visibility alone is not usable (often below 1 km despite sun).
  - *Wind and rain:* gusts ≥ 45 km/h → −1, ≥ 60 → −2, ≥ 70 → −3 and the day is capped at 3 points; rain ≥ 0.5 mm → −1.5, ≥ 2 mm → −3 and capped at 3.
  - Above the table: sentence with the best of the next five days (`bestDayText()`). The rating row shows points and level per day; from the sixth day (`TREND_FROM`) paler as a trend. The fresh-snow reason names its window („seit dem Vortag“ or „in drei Tagen“), because it is not the night figure of the table. Not known to the rating: grooming, artificial snow, open lifts, real snow depth (the model value jumps between model runs and is not used).
- **Panels:** freezing level against the chosen height (area = above 0 °C there; Tal/Berg as dotted lines), snow depth (model value). Cloud panel: the area is the low cloud (it hides sun and sight), the total is only a dashed line, because thin high cloud counts fully there. Sun panel in minutes per hour (W/m² only in standard mode). Pressure is hidden. Wind in km/h.
- Elements switched with the `hidden` attribute need a `[hidden] { display: none }` rule if their class sets `display` (`.legend`, `.altbar`, `.locate-btn`).

**Station search:** Focus shows all `PRESET_STATIONS` (18 German/Austrian/Swiss places), typing filters them, otherwise geocoding API with 300 ms debounce; Enter picks the first hit. Without a hit the list offers the OpenStreetMap search (Enter runs it directly).

## Conventions

- Language: German UI text, everything spelled out (no "WS", "Empf./KP")
- Default station: Hamburg
- Wind in knots (from the API; km/h in winter mode, unit in `d.windUnit`), pressure reduced to sea level (`pressure_msl`)
- Snow panel is hidden when the period has no snowfall (always shown in winter mode)
- Number formatting via `fmtNum()` (German locale, real minus sign; pressure without thousands separator)
- Colors only via CSS tokens/classes (`.line-*`, `.bar-*`, `.wx-*`), not inline in JS
