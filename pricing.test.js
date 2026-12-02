import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { publish, simulate } from './generate-data.js';
import {
  DEFAULT_CONFIG,
  SENSITIVE_SPECIES,
  haversineKm,
  isSensitive,
  nightlyPrice,
  parseTimestamp,
  priceLodges,
  wildlifeScore,
} from './pricing.js';

const AS_OF = '2026-06-15T12:00:00Z';
const KM_PER_DEGREE = 111.195;
const lodge = { name: 'Test lodge', latitude: -1.3, longitude: 35.2, baseRate: 500, floor: 400, ceiling: 700 };

const northOf = (point, km) => ({ latitude: point.latitude + km / KM_PER_DEGREE, longitude: point.longitude });
const hoursAgo = (hours) => new Date(Date.parse(AS_OF) - hours * 3600e3).toISOString();
const movebank = (iso) => iso.replace('T', ' ').replace('Z', '');

// A lodge with one camera 1 km north of it.
function scene({ observations = [], collarFixes = [], cameraKm = 1 } = {}) {
  return {
    asOf: AS_OF,
    lodges: [lodge],
    deployments: [{ deploymentID: 'CT01', ...northOf(lodge, cameraKm) }],
    observations,
    collarFixes,
  };
}

const seen = (scientificName, { count = 1, hours = 1 } = {}) => ({
  deploymentID: 'CT01',
  eventStart: hoursAgo(hours),
  scientificName,
  count,
});

const fix = (name, { km = 0.5, hours = 1, taxon = 'Panthera leo' } = {}) => ({
  timestamp: movebank(hoursAgo(hours)),
  'location-lat': northOf(lodge, km).latitude,
  'location-long': lodge.longitude,
  'individual-local-identifier': name,
  'individual-taxon-canonical-name': taxon,
});

const score = (options) => wildlifeScore(lodge, scene(options)).score;

test('haversineKm measures distance in km', () => {
  assert.ok(Math.abs(haversineKm(lodge, northOf(lodge, 2)) - 2) < 0.001);
  assert.equal(haversineKm(lodge, lodge), 0);
});

test('parseTimestamp reads Movebank times as UTC', () => {
  assert.equal(parseTimestamp('2026-06-15 12:00:00.000'), Date.parse('2026-06-15T12:00:00Z'));
  assert.equal(parseTimestamp('2026-06-15T15:00:00+03:00'), Date.parse('2026-06-15T12:00:00Z'));
});

test('price is the base rate without wildlife', () => {
  assert.equal(nightlyPrice(lodge, 0), 500);
});

test('price rises with the score and stops at base × 1.3', () => {
  const roomy = { ...lodge, ceiling: 10000 };
  assert.equal(nightlyPrice(roomy, 100), Math.round(500 * (1 + 0.3 * Math.tanh(1))));
  assert.ok(nightlyPrice(roomy, 50) < nightlyPrice(roomy, 100));
  assert.equal(nightlyPrice(roomy, 1e6), 650);
});

test('price is clamped to floor and ceiling', () => {
  assert.equal(nightlyPrice({ ...lodge, ceiling: 550 }, 1e6), 550);
  assert.equal(nightlyPrice({ ...lodge, floor: 520 }, 0), 520);
});

test('only cameras within 2 km count', () => {
  const observations = [seen('Panthera leo')];
  assert.equal(score({ observations, cameraKm: 1.9 }), 6);
  assert.equal(score({ observations, cameraKm: 2.1 }), 0);
});

test('only detections from the last 7 days count', () => {
  assert.equal(score({ observations: [seen('Panthera leo', { hours: 6 * 24 })] }), 6);
  assert.equal(score({ observations: [seen('Panthera leo', { hours: 8 * 24 })] }), 0);
  assert.equal(score({ observations: [seen('Panthera leo', { hours: -1 })] }), 0);
});

test('the detection window follows the config, the collar window does not', () => {
  const data = scene({
    observations: [seen('Panthera leo', { hours: 8 * 24 })],
    collarFixes: [fix('Sankau', { hours: 25 })],
  });
  const wide = { ...DEFAULT_CONFIG, cameraWindowHours: 30 * 24 };
  assert.deepEqual(wildlifeScore(lodge, data, wide), { score: 6, detections: 6, collars: 0 });
  const narrow = { ...DEFAULT_CONFIG, cameraWindowHours: 24 };
  assert.equal(wildlifeScore(lodge, scene({ observations: [seen('Panthera leo', { hours: 30 })] }), narrow).score, 0);
});

test('detections are weighted by species and multiplied by count', () => {
  assert.equal(score({ observations: [seen('Loxodonta africana', { count: 4 })] }), 12);
  assert.ok(score({ observations: [seen('Panthera pardus')] }) > score({ observations: [seen('Aepyceros melampus')] }));
  assert.equal(score({ observations: [seen('Felis catus')] }), 0);
});

test('a collared animal within 1 km in the last 24 hours adds the bonus once', () => {
  assert.equal(score({ collarFixes: [fix('Sankau'), fix('Sankau', { hours: 2 }), fix('Sankau', { hours: 3 })] }), 10);
  assert.equal(score({ collarFixes: [fix('Sankau'), fix('Nashipai')] }), 20);
  assert.equal(score({ collarFixes: [fix('Sankau', { km: 1.1 })] }), 0);
  assert.equal(score({ collarFixes: [fix('Sankau', { hours: 25 })] }), 0);
});

test('score is the sum of detections and collar bonus', () => {
  const result = wildlifeScore(lodge, scene({ observations: [seen('Panthera leo')], collarFixes: [fix('Sankau')] }));
  assert.deepEqual(result, { score: 16, detections: 6, collars: 10 });
});

// --- sensitive species ------------------------------------------------------

test('black and white rhino are sensitive, however the name is written', () => {
  assert.ok(isSensitive('Diceros bicornis'));
  assert.ok(isSensitive(' diceros BICORNIS '));
  assert.ok(isSensitive('Ceratotherium simum'));
  assert.ok(!isSensitive('Panthera leo'));
});

test('rhino near a lodge does not change score or price', () => {
  const quiet = scene({ observations: [seen('Panthera leo')] });
  const withRhino = scene({
    observations: [seen('Panthera leo'), ...SENSITIVE_SPECIES.map((name) => seen(name, { count: 3 }))],
    collarFixes: SENSITIVE_SPECIES.map((name) => fix(`collared ${name}`, { taxon: name })),
  });
  assert.deepEqual(priceLodges(withRhino), priceLodges(quiet));
});

test('rhino stays out of the price even if someone gives it a weight', () => {
  const config = { ...DEFAULT_CONFIG, speciesWeights: { ...DEFAULT_CONFIG.speciesWeights, 'Diceros bicornis': 25 } };
  assert.equal(wildlifeScore(lodge, scene({ observations: [seen('Diceros bicornis')] }), config).score, 0);
});

// --- the generator and the published data file ------------------------------

const text = readFileSync(new URL('data.json', import.meta.url), 'utf8');
const data = JSON.parse(text);
const raw = simulate(Date.parse(data.asOf));

test('the simulation contains rhino and publish() removes it', () => {
  const rhinoIn = (dataset) => dataset.observations.filter((obs) => isSensitive(obs.scientificName)).length;
  assert.ok(rhinoIn(raw) > 0);
  const published = publish(raw);
  assert.equal(rhinoIn(published), 0);
  assert.equal(published.observations.length, raw.observations.length - rhinoIn(raw));
});

test('data.json is what the generator publishes', () => {
  assert.deepEqual(data, JSON.parse(JSON.stringify(publish(raw))));
});

test('data.json holds no sensitive species', () => {
  assert.doesNotMatch(text, /rhino|diceros|ceratotherium/i);
  assert.ok(data.observations.every((obs) => !isSensitive(obs.scientificName)));
  assert.ok(data.collarFixes.every((f) => !isSensitive(f['individual-taxon-canonical-name'])));
});

test('observation IDs have no gaps', () => {
  data.observations.forEach((obs, index) => {
    assert.equal(obs.observationID, `obs-${String(index + 1).padStart(5, '0')}`);
  });
});

test('data.json has the expected shape', () => {
  assert.equal(data.lodges.length, 5);
  assert.equal(data.deployments.length, 12);
  const animals = new Set(data.collarFixes.map((f) => f['individual-local-identifier']));
  assert.equal(animals.size, 5);
  assert.equal(data.collarFixes.length, 5 * 30 * 24);
  for (const key of ['deploymentID', 'eventStart', 'scientificName', 'count']) {
    assert.ok(key in data.observations[0], key);
  }
  for (const key of ['timestamp', 'location-long', 'location-lat', 'individual-local-identifier', 'individual-taxon-canonical-name']) {
    assert.ok(key in data.collarFixes[0], key);
  }
});

test('every generated species has a weight', () => {
  for (const obs of data.observations) {
    assert.ok(obs.scientificName in DEFAULT_CONFIG.speciesWeights, obs.scientificName);
  }
});

test('each lodge has a camera within 2 km', () => {
  for (const place of data.lodges) {
    assert.ok(data.deployments.some((d) => haversineKm(place, d) <= 2), place.name);
  }
});

test('lions rest during the day', () => {
  const steps = { day: [], night: [] };
  const lions = data.collarFixes.filter((f) => f['individual-taxon-canonical-name'] === 'Panthera leo');
  const at = (f) => ({ latitude: f['location-lat'], longitude: f['location-long'] });
  for (let i = 1; i < lions.length; i += 1) {
    if (lions[i]['individual-local-identifier'] !== lions[i - 1]['individual-local-identifier']) continue;
    const localHour = (new Date(parseTimestamp(lions[i].timestamp)).getUTCHours() + 3) % 24;
    steps[localHour >= 7 && localHour < 18 ? 'day' : 'night'].push(haversineKm(at(lions[i - 1]), at(lions[i])));
  }
  const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  assert.ok(median(steps.day) < 0.03);
  assert.ok(median(steps.night) > 2 * median(steps.day));
});
