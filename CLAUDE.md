# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A demo of dynamic nightly prices for five fictional safari lodges in a made-up
conservancy in the Maasai Mara. All data is synthetic. It is a static site:
plain JavaScript ES modules, no framework, no build step, no dependencies, one
data file. Keep it that way.

## Commands

```
npm test                                      # all tests (Node built-in runner)
node --test --test-name-pattern="rhino"       # only tests whose name matches
npm run generate                              # new data.json for the current hour
node generate-data.js --as-of 2026-12-02T14:00:00Z   # data.json for a fixed whole hour
npm start                                     # serves the folder with npx http-server
```

There is no install, build or lint step. The default Node on this machine is
18, and the code must keep running on it. The page needs a web server, because
ES modules do not load from `file://`. `python3 -m http.server 8765` also works.

## Publishing

GitHub Pages serves the `main` branch root at
https://petervanlunteren.github.io/lodge-pricing-r4/. Every push to `main` goes
live, and the repo is public. Everything committed is published.

## Architecture

* `pricing.js` is the core: pure functions, no DOM, no fetch, no clock. The
  page and the tests import the same file, so it must stay runnable in both the
  browser and Node. All tunable numbers (radii, time windows, `s0`, collar
  bonus, species weights) are in `DEFAULT_CONFIG`.
* `generate-data.js` (Node only) has two steps. `simulate(asOf)` returns the
  raw simulation, which contains rhino and must never be written to disk.
  `publish(raw)` removes sensitive species and then numbers the observations.
  Only the result of `publish` goes into `data.json`.
* `app.js` fetches `data.json`, calls `priceLodges` and draws the Leaflet map
  and the table. It holds no pricing maths. The look-back slider only passes
  another `cameraWindowHours` in the config to `priceLodges` and redraws.
  Leaflet comes from a CDN with an
  integrity hash and is used as the global `L`.
* `data.json` is generated and committed. Do not edit it by hand: a test
  compares it with `publish(simulate(data.asOf))`.

Price: `clamp(base × (1 + 0.3 × tanh(S / S0)), floor, ceiling)`. `S` is species
weight × count over detections within 2 km in the last 7 days, plus a flat
bonus for each collared animal within 1 km in the last 24 hours.

## Rules that are easy to break

* **Sensitive species.** Rhino must never be in `data.json`, affect a price or
  show on the map, because a price jump near a lodge would tell a poacher where
  a rhino is. `SENSITIVE_SPECIES` in `pricing.js` is the only place that names
  them, and `isSensitive()` is used in three places: `publish()` in the
  generator, `wildlifeScore()` in the pricing, and the load step in `app.js`.
  Keep all three. A test fails if the text of `data.json` contains a rhino name.
* **Known gap.** `isSensitive()` matches the exact species names, ignoring case
  and spaces. A subspecies name such as `Diceros bicornis michaeli` does not
  match. It gets no weight, so the price is safe, but it would pass the data
  filter. The synthetic data has no such name. Close this before using real
  data.
* **Observation IDs** are assigned after sensitive records are removed, so the
  numbering has no gaps that show where a record was taken out.
* **"Now" is `data.asOf`**, never the wall clock. The data is committed, so with
  the real clock the 7 day and 24 hour windows would empty out over time.
* **Determinism.** The generator output depends only on `--as-of` and the
  `SEED` constant. Each part has its own random stream (cameras, rhino, one per
  animal), so a change in one does not change the others. After any change to
  the generator, regenerate with the `asOf` already in `data.json` or the
  comparison test fails.
* **Timestamps.** Camtrap DP fields are ISO 8601 with a zone. Movebank
  timestamps are `yyyy-MM-dd HH:mm:ss.SSS` in UTC without a zone, which
  `Date.parse` reads as local time. Always go through `parseTimestamp()`.
* **Field names** follow Camtrap DP (`deploymentID`, `eventStart`,
  `scientificName`, `count`) and Movebank (`timestamp`, `location-long`,
  `location-lat`, `individual-local-identifier`,
  `individual-taxon-canonical-name`). Do not rename them.
* **New species.** A species added to the generator needs a weight in
  `DEFAULT_CONFIG.speciesWeights`. A test checks this. Herd species get low
  weights because the score multiplies by `count`.

## Properties of the formula

* The floor never applies: `tanh(S / S0)` is never negative, so the price is
  never below the base rate.
* The ceiling only applies when it is below 1.3 × base. Acacia Ridge Lodge is
  set up that way on purpose, so the clamp shows in the demo.
