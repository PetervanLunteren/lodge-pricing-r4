// Generates the synthetic data for the demo and writes data.json.
//
//   node generate-data.js [--as-of 2026-12-02T12:00:00Z]
//
// The output only depends on the as-of time, so the same time gives the same
// file. Field names follow Camtrap DP (deployments, observations) and Movebank
// (collar fixes).

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isSensitive } from './pricing.js';

const SEED = 4;
const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DAYS = 30;
const UTC_OFFSET_HOURS = 3; // East Africa Time

// The conservancy is a 10 × 10 km square. Positions below are in km east and
// north of its south-west corner.
export const CONSERVANCY = { name: 'Ilkisaruni Conservancy', latitude: -1.345, longitude: 35.155, sizeKm: 10 };
const KM_PER_DEGREE = 111.195;

const LODGES = [
  { name: 'Riverbend Tented Camp', at: [2.5, 7.0], baseRate: 650, floor: 500, ceiling: 900 },
  { name: 'Kopje House', at: [7.0, 7.5], baseRate: 480, floor: 380, ceiling: 650 },
  // Ceiling below 1.3 × base, so the clamp shows in the demo.
  { name: 'Acacia Ridge Lodge', at: [6.5, 2.5], baseRate: 820, floor: 650, ceiling: 900 },
  { name: 'Plains Edge Camp', at: [2.0, 2.0], baseRate: 320, floor: 250, ceiling: 450 },
  { name: 'Twiga Hill Camp', at: [7.0, 9.0], baseRate: 560, floor: 450, ceiling: 780 },
];

// eventsPerDay sets how busy a camera is, rareFactor how often it sees the
// rare species.
const CAMERAS = [
  { id: 'CT01', at: [2.0, 7.8], eventsPerDay: 5, rareFactor: 2 },
  { id: 'CT02', at: [3.4, 6.4], eventsPerDay: 4, rareFactor: 1.5 },
  { id: 'CT03', at: [1.6, 6.0], eventsPerDay: 3, rareFactor: 1.5 },
  { id: 'CT04', at: [3.2, 8.2], eventsPerDay: 4, rareFactor: 2 },
  { id: 'CT05', at: [7.6, 8.3], eventsPerDay: 3, rareFactor: 1 },
  { id: 'CT06', at: [6.2, 6.6], eventsPerDay: 3, rareFactor: 1 },
  { id: 'CT07', at: [8.2, 6.8], eventsPerDay: 2, rareFactor: 1 },
  { id: 'CT08', at: [7.2, 3.2], eventsPerDay: 3, rareFactor: 1.2 },
  { id: 'CT09', at: [5.6, 1.8], eventsPerDay: 2, rareFactor: 1 },
  { id: 'CT10', at: [2.9, 2.6], eventsPerDay: 1.5, rareFactor: 0.5 },
  { id: 'CT11', at: [4.8, 4.8], eventsPerDay: 3, rareFactor: 1 },
  { id: 'CT12', at: [9.0, 4.8], eventsPerDay: 2, rareFactor: 1 },
];

// frequency is the relative chance of a detection, group the mean group size.
const SPECIES = [
  { name: 'Connochaetes taurinus', frequency: 20, group: 15 },
  { name: 'Equus quagga', frequency: 16, group: 6 },
  { name: 'Eudorcas thomsonii', frequency: 14, group: 8 },
  { name: 'Aepyceros melampus', frequency: 12, group: 6 },
  { name: 'Damaliscus lunatus', frequency: 8, group: 4 },
  { name: 'Nanger granti', frequency: 6, group: 4 },
  { name: 'Phacochoerus africanus', frequency: 6, group: 2 },
  { name: 'Syncerus caffer', frequency: 5, group: 6 },
  { name: 'Giraffa tippelskirchi', frequency: 5, group: 2 },
  { name: 'Crocuta crocuta', frequency: 5, group: 1.3 },
  { name: 'Loxodonta africana', frequency: 3, group: 4, rare: true },
  { name: 'Panthera leo', frequency: 1.5, group: 2, rare: true },
  { name: 'Acinonyx jubatus', frequency: 0.6, group: 1.2, rare: true },
  { name: 'Panthera pardus', frequency: 0.5, group: 1, rare: true },
];

// Black rhino is simulated, as real cameras would record it, and removed in
// publish(). It has its own random stream, so it does not change other records.
const RHINO = { name: 'Diceros bicornis', events: { CT04: 3, CT11: 2 } };

// step: mean hourly step in km while staying in one area.
// travel: hourly step in km while walking to another area.
// travelChance: chance per active hour to start such a walk.
// activity: share of normal movement at a given local hour.
const MOVEMENT = {
  'Loxodonta africana': { step: 0.15, travel: 1.2, travelChance: 0.012, activity: () => 1 },
  'Panthera leo': { step: 0.1, travel: 1.0, travelChance: 0.02, activity: (h) => (h >= 7 && h < 18 ? 0.03 : 1) },
  'Acinonyx jubatus': { step: 0.12, travel: 1.3, travelChance: 0.015, activity: (h) => (h >= 6 && h < 19 ? 1 : 0.1) },
};

const ANIMALS = [
  { name: 'Naserian', taxon: 'Loxodonta africana', tag: 'TAG-2101', centres: [[3.0, 7.6], [5.0, 5.0], [8.0, 6.0], [4.0, 2.5]] },
  { name: 'Lemayian', taxon: 'Loxodonta africana', tag: 'TAG-2102', centres: [[7.5, 3.0], [8.8, 5.0], [6.0, 8.5], [2.5, 4.5]] },
  { name: 'Sankau', taxon: 'Panthera leo', tag: 'TAG-2103', centres: [[2.2, 7.2], [3.6, 8.6], [1.2, 5.4]] },
  { name: 'Nashipai', taxon: 'Panthera leo', tag: 'TAG-2104', centres: [[7.4, 7.0], [8.6, 8.6], [6.0, 5.6]] },
  { name: 'Kisaru', taxon: 'Acinonyx jubatus', tag: 'TAG-2105', centres: [[5.0, 3.0], [6.8, 2.0], [3.0, 3.0], [8.5, 3.5]] },
];

// --- random numbers ---------------------------------------------------------

// mulberry32: small seeded generator, returns numbers in [0, 1).
function randomStream(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function poisson(random, mean) {
  const limit = Math.exp(-mean);
  let k = 0;
  let p = random();
  while (p > limit) {
    k += 1;
    p *= random();
  }
  return k;
}

function normal(random) {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

function pickWeighted(random, items, weightOf) {
  let r = random() * items.reduce((sum, item) => sum + weightOf(item), 0);
  for (const item of items) {
    r -= weightOf(item);
    if (r < 0) return item;
  }
  return items[items.length - 1];
}

// --- helpers ----------------------------------------------------------------

const round5 = (value) => Math.round(value * 1e5) / 1e5;

function toLatLon([x, y]) {
  const kmPerDegreeLon = KM_PER_DEGREE * Math.cos((CONSERVANCY.latitude * Math.PI) / 180);
  return {
    latitude: round5(CONSERVANCY.latitude + y / KM_PER_DEGREE),
    longitude: round5(CONSERVANCY.longitude + x / kmPerDegreeLon),
  };
}

const isoTime = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const movebankTime = (ms) => new Date(ms).toISOString().replace('T', ' ').replace('Z', '');

// --- simulation -------------------------------------------------------------

function simulateObservations(asOf) {
  const start = asOf - DAYS * DAY_MS;
  const observations = [];

  const random = randomStream(SEED);
  for (const camera of CAMERAS) {
    const frequency = (s) => s.frequency * (s.rare ? camera.rareFactor : 1);
    for (let day = 0; day < DAYS; day += 1) {
      const events = poisson(random, camera.eventsPerDay);
      for (let i = 0; i < events; i += 1) {
        const species = pickWeighted(random, SPECIES, frequency);
        observations.push({
          deploymentID: camera.id,
          eventStart: isoTime(start + Math.floor((day + random()) * DAY_MS / 1000) * 1000),
          scientificName: species.name,
          count: 1 + poisson(random, species.group - 1),
        });
      }
    }
  }

  const rhinoRandom = randomStream(SEED + 1);
  for (const [deploymentID, events] of Object.entries(RHINO.events)) {
    for (let i = 0; i < events; i += 1) {
      observations.push({
        deploymentID,
        eventStart: isoTime(start + Math.floor(rhinoRandom() * DAYS * DAY_MS / 1000) * 1000),
        scientificName: RHINO.name,
        count: 1,
      });
    }
  }

  return observations.sort(
    (a, b) => a.eventStart.localeCompare(b.eventStart) || a.deploymentID.localeCompare(b.deploymentID),
  );
}

// One track of hourly fixes. The animal stays around an activity centre with
// short steps, and now and then walks to another centre.
function simulateTrack(animal, asOf, random) {
  const move = MOVEMENT[animal.taxon];
  const hours = DAYS * 24;
  const keepInside = (v) => Math.min(Math.max(v, 0.2), CONSERVANCY.sizeKm - 0.2);

  let centre = animal.centres[0];
  let target = null;
  let [x, y] = centre;
  let heading = random() * 2 * Math.PI;
  const track = [];

  for (let i = 0; i < hours; i += 1) {
    const time = asOf - (hours - 1 - i) * HOUR_MS;
    const localHour = (new Date(time).getUTCHours() + UTC_OFFSET_HOURS) % 24;
    const activity = move.activity(localHour);

    if (!target && random() < move.travelChance * activity) {
      const others = animal.centres.filter((c) => c !== centre);
      target = others[Math.floor(random() * others.length)];
    }

    if (target) {
      const dx = target[0] - x;
      const dy = target[1] - y;
      const distance = Math.hypot(dx, dy);
      const step = Math.min(distance, move.travel * activity * (0.7 + 0.6 * random()));
      const sideways = normal(random) * 0.1 * step;
      if (distance > 0) {
        x += (dx / distance) * step - (dy / distance) * sideways;
        y += (dy / distance) * step + (dx / distance) * sideways;
      }
      if (distance - step < 0.2) {
        centre = target;
        target = null;
      }
    } else {
      heading += normal(random) * 0.9;
      const step = -Math.log(1 - random()) * move.step * activity;
      x += step * Math.cos(heading) + 0.05 * activity * (centre[0] - x);
      y += step * Math.sin(heading) + 0.05 * activity * (centre[1] - y);
    }
    x = keepInside(x);
    y = keepInside(y);

    // About 5 m of GPS error on the recorded fix.
    const fix = toLatLon([x + normal(random) * 0.005, y + normal(random) * 0.005]);
    track.push({ time, ...fix });
  }
  return track;
}

function simulateCollarFixes(asOf) {
  const fixes = [];
  ANIMALS.forEach((animal, index) => {
    const random = randomStream(SEED + 10 + index);
    for (const fix of simulateTrack(animal, asOf, random)) {
      fixes.push({
        'event-id': fixes.length + 1,
        timestamp: movebankTime(fix.time),
        'location-long': fix.longitude,
        'location-lat': fix.latitude,
        'individual-local-identifier': animal.name,
        'individual-taxon-canonical-name': animal.taxon,
        'tag-local-identifier': animal.tag,
      });
    }
  });
  return fixes;
}

// The raw simulation. It contains sensitive species and must not be written
// to disk. asOf is a time in ms, on a whole hour.
export function simulate(asOf) {
  return {
    asOf: isoTime(asOf),
    conservancy: CONSERVANCY.name,
    lodges: LODGES.map(({ at, ...lodge }) => ({ name: lodge.name, ...toLatLon(at), ...lodge })),
    deployments: CAMERAS.map((camera) => ({
      deploymentID: camera.id,
      ...toLatLon(camera.at),
      deploymentStart: isoTime(asOf - DAYS * DAY_MS),
      deploymentEnd: isoTime(asOf),
    })),
    observations: simulateObservations(asOf),
    collarFixes: simulateCollarFixes(asOf),
  };
}

// What may be published: the simulation without sensitive species.
// Observation IDs are given after the removal, so the numbering has no gaps
// that show where a record was taken out.
export function publish(raw) {
  return {
    ...raw,
    observations: raw.observations
      .filter((obs) => !isSensitive(obs.scientificName))
      .map((obs, index) => ({ observationID: `obs-${String(index + 1).padStart(5, '0')}`, ...obs })),
    collarFixes: raw.collarFixes.filter((fix) => !isSensitive(fix['individual-taxon-canonical-name'])),
  };
}

// One record per line keeps the file readable and the git diffs small.
function toJson(data) {
  const parts = Object.entries(data).map(([key, value]) => {
    if (!Array.isArray(value)) return `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`;
    const rows = value.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
    return `  ${JSON.stringify(key)}: [\n${rows}\n  ]`;
  });
  return `{\n${parts.join(',\n')}\n}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const flag = process.argv.indexOf('--as-of');
  const asOf = flag === -1 ? Math.floor(Date.now() / HOUR_MS) * HOUR_MS : Date.parse(process.argv[flag + 1]);
  if (Number.isNaN(asOf) || asOf % HOUR_MS !== 0) {
    console.error('--as-of must be a time on a whole hour, for example 2026-12-02T12:00:00Z');
    process.exit(1);
  }
  const data = publish(simulate(asOf));
  const file = fileURLToPath(new URL('data.json', import.meta.url));
  writeFileSync(file, toJson(data));
  console.log(
    `data.json written for ${data.asOf}: ${data.lodges.length} lodges, ${data.deployments.length} cameras, ` +
      `${data.observations.length} observations, ${data.collarFixes.length} collar fixes`,
  );
}
