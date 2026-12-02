// Pricing logic for the lodge demo. Pure functions only: no DOM, no fetch, no
// clock. The same file runs in the browser and in Node, so the tests cover the
// code the page uses.

const HOUR_MS = 3600 * 1000;
const EARTH_RADIUS_KM = 6371;

// Species that must never be published, priced or drawn. A price jump near a
// lodge would tell a poacher where the animal is. This list is the only place
// that names them. The generator and the page filter with isSensitive().
export const SENSITIVE_SPECIES = ['Diceros bicornis', 'Ceratotherium simum'];

const sensitive = new Set(SENSITIVE_SPECIES.map((name) => name.toLowerCase()));

export function isSensitive(scientificName) {
  return sensitive.has(String(scientificName).trim().toLowerCase());
}

export const DEFAULT_CONFIG = {
  cameraRadiusKm: 2,
  cameraWindowHours: 7 * 24,
  collarRadiusKm: 1,
  collarWindowHours: 24,
  collarBonus: 10, // score points per collared animal near the lodge
  uplift: 0.3, // highest price increase, as a share of the base rate
  s0: 100, // score at which the lodge gets about three quarters of the uplift
  // Weight per detected animal. Rare species weigh more. Herd species weigh
  // little because the score multiplies by count. Species not listed weigh 0.
  speciesWeights: {
    'Panthera pardus': 10,
    'Acinonyx jubatus': 8,
    'Panthera leo': 6,
    'Loxodonta africana': 3,
    'Giraffa tippelskirchi': 1,
    'Crocuta crocuta': 1,
    'Syncerus caffer': 0.5,
    'Phacochoerus africanus': 0.3,
    'Damaliscus lunatus': 0.2,
    'Nanger granti': 0.2,
    'Aepyceros melampus': 0.2,
    'Eudorcas thomsonii': 0.1,
    'Equus quagga': 0.1,
    'Connochaetes taurinus': 0.05,
  },
};

// Camtrap DP uses ISO 8601 with a time zone. Movebank uses
// "yyyy-MM-dd HH:mm:ss.SSS" in UTC without a zone, which Date.parse would
// read as local time.
export function parseTimestamp(text) {
  const movebank = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/;
  return Date.parse(movebank.test(text) ? text.replace(' ', 'T') + 'Z' : text);
}

// Distance in km between two points given as { latitude, longitude }.
export function haversineKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

function inWindow(time, asOf, hours) {
  return time <= asOf && time >= asOf - hours * HOUR_MS;
}

// S for one lodge. Returns the score and its two parts.
export function wildlifeScore(lodge, data, config = DEFAULT_CONFIG) {
  const asOf = parseTimestamp(data.asOf);

  const nearbyCameras = new Set(
    data.deployments
      .filter((d) => haversineKm(lodge, d) <= config.cameraRadiusKm)
      .map((d) => d.deploymentID),
  );
  let detections = 0;
  for (const obs of data.observations) {
    if (isSensitive(obs.scientificName)) continue;
    if (!nearbyCameras.has(obs.deploymentID)) continue;
    if (!inWindow(parseTimestamp(obs.eventStart), asOf, config.cameraWindowHours)) continue;
    detections += (config.speciesWeights[obs.scientificName] ?? 0) * obs.count;
  }

  const nearbyAnimals = new Set();
  for (const fix of data.collarFixes) {
    if (isSensitive(fix['individual-taxon-canonical-name'])) continue;
    if (!inWindow(parseTimestamp(fix.timestamp), asOf, config.collarWindowHours)) continue;
    const position = { latitude: fix['location-lat'], longitude: fix['location-long'] };
    if (haversineKm(lodge, position) <= config.collarRadiusKm) {
      nearbyAnimals.add(fix['individual-local-identifier']);
    }
  }
  const collars = nearbyAnimals.size * config.collarBonus;

  return { score: detections + collars, detections, collars };
}

// price = clamp(base × (1 + uplift × tanh(S / S0)), floor, ceiling), in whole USD.
export function nightlyPrice(lodge, score, config = DEFAULT_CONFIG) {
  const raw = lodge.baseRate * (1 + config.uplift * Math.tanh(score / config.s0));
  return Math.round(Math.min(Math.max(raw, lodge.floor), lodge.ceiling));
}

// One row per lodge: the lodge fields plus score, detections, collars and price.
export function priceLodges(data, config = DEFAULT_CONFIG) {
  return data.lodges.map((lodge) => {
    const result = wildlifeScore(lodge, data, config);
    return { ...lodge, ...result, price: nightlyPrice(lodge, result.score, config) };
  });
}
