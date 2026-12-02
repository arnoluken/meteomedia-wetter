# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

German-language weather forecast visualization web app (meteogram in the style of the Meteomedia "Vorhersagediagramm", reference screenshot `526222703-….png`). Pure static HTML/CSS/JS — no build system, no framework, no package.json, no external libraries.

## How to Run

Serve files with any static HTTP server (e.g. `py -m http.server 8765`). `.claude/launch.json` has the config `wetterapp` for the browser preview. No install or build step needed.

Browser caching: `python -m http.server` sends old `Last-Modified` headers, so browsers keep stale JS/CSS for weeks. `index.html` loads `style.css?v=N`, `app.js?v=N`, `weather-icons.js?v=N`, `radar.js?v=N` — **bump `v` on every change** that ships.

## Architecture

**Files:**
- `index.html` — Header (search, range buttons, meta line), sticky readout, diagram with axes + 9 panels (temperature, weather symbols, wind arrows + wind chart, precip probability, precipitation, snowfall, sun, clouds, pressure), cursor layer
- `app.js` — API calls, parsing, SVG rendering, cursor/readout, interaction, state
- `style.css` — Design tokens in `:root` (colors per measured quantity, row heights), mobile-first; breakpoints `max-width: 380px` and `min-width: 760px`
- `weather-icons.js` — WMO code → German description + composed SVG symbol (`weatherIconSvg(code, isDay)`), `degreesToDirection()`, `windArrowSvg()`
- `radar.js` — Regenradar in an IIFE (no shared globals except `window.radarSetStation(lat, lon, utcOffset)`, called at the end of `render()`). Fixed map section around the station, no map library: OSM tiles placed via Web-Mercator math; zoom nah/mittel/weit = 9/7/6. Inside Germany (box 47–55.2° N, 5.5–15.5° O) one DWD WMS image per 15-min step (`dwd:Niederschlagsradar`, −90 … +105 min, EPSG:3857 bbox = exactly the map view); elsewhere RainViewer tiles (last 2 h, max zoom 7). Collapsible `<details>`; nothing loads while closed. Own storage key `wetterapp.radar` (open, zoom).

**APIs (no auth required):**
- Open-Meteo Forecast API (`api.open-meteo.com/v1/forecast`) with `timezone=auto`, `wind_speed_unit=kn`, variables in `HOURLY_VARS`
- Open-Meteo Geocoding API (`geocoding-api.open-meteo.com/v1/search`) — location search
- Nominatim reverse (`nominatim.openstreetmap.org/reverse`, zoom 10) — place name for the location button (`locateMe()`/`placeName()` in `app.js`; first Latin-script name, prefixes like „Regionalbezirk“ stripped). Geolocation needs HTTPS or localhost.
- DWD GeoServer WMS (`maps.dwd.de/geoserver/dwd/wms`), RainViewer (`api.rainviewer.com/public/weather-maps.json`), OSM tiles — radar; attribution „© OpenStreetMap-Mitwirkende“ must stay visible

## Key Concepts

**One time axis (`geo.x`):** Hour index `i` sits at `x = (i + 0.5) · W / N` px of the track width. Every row (axes, symbols, curves, bars, cursor) uses this mapping and is positioned absolutely in px — never via content width/flex (that caused the old drifting weather icons and hour labels on phones). All `.track` elements share the same grid column, so they have identical left/width.

**Rendering:** Each panel's `.track` gets one SVG sized to the track (`prepareTrack()`); curves use a monotone cubic path (`smoothPath()`, no overshoot), bars are one `<path>`. Scales are DOM ticks in the sticky `.scale` column, positioned on their gridline (`renderScale()`). Re-render on width change (resize listener) — positions are in px.

**Data semantics:** Open-Meteo amounts (precipitation, snowfall, direct radiation, precip probability) refer to the *preceding* hour → bar `i` spans `x(i-1)…x(i)`. Instant values (temperature, wind, pressure, cloud cover) are points at `x(i)`. Day separators are at exact midnight `x(i)` with `h === 0`.

**Symbol windows:** `geo.step` (1/3/6/12/24 h) is chosen from px per hour (`SLOT_HOURS`, icon width) — not from the day count. `slotWindows()` splits the axis at full hours (multiples of step); a window `[a, b]` uses indices `a+1…b`. Weather icons (`pickWindowCode()`), wind arrows and the precipitation/snow sums all use these windows, so they line up with gridlines and bars.

**Forecast range:** 1, 2, 4, 7, 15 days (default 4). Up to 4 days fit the width; 7/15 days scroll horizontally if narrower than `SCROLL_PX_PER_HOUR` (3.75 px/h). Scale column and panel captions are sticky on horizontal scroll.

**Cursor + readout:** `currentIndex()` = mouse hover ?? pinned (tap/click/arrow keys) ?? now. `refreshCursor()` moves the cursor band, the markers on the curves and fills the readout. Dashed now-line shows when the cursor is elsewhere. Without horizontal scrolling the diagram has `touch-action: pan-y`, so a horizontal finger drag scrubs.

**Time:** `timezone=auto` → station local time. Times are parsed from the strings (`parseLocalTime()`), not via the browser zone; "now" uses `utc_offset_seconds`. Zone label via `Intl` (`tzLabel()`: MEZ, MESZ, OEZ …).

**State:** single `state` object (station, days, data, geo, pinned, hover, markers). Station + range persist in `localStorage` (`wetterapp.settings`, wrapped in try/catch).

**Station search:** Focus shows all `PRESET_STATIONS` (18 German/Austrian/Swiss places), typing filters them, otherwise geocoding API with 300 ms debounce; Enter picks the first hit.

## Conventions

- Language: German UI text, everything spelled out (no "WS", "Empf./KP")
- Default station: Hamburg
- Wind in knots (from the API), pressure reduced to sea level (`pressure_msl`)
- Snow panel is hidden when the period has no snowfall
- Number formatting via `fmtNum()` (German locale, real minus sign; pressure without thousands separator)
- Colors only via CSS tokens/classes (`.line-*`, `.bar-*`, `.wx-*`), not inline in JS
