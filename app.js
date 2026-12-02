// Loads data.json, prices the lodges with pricing.js and draws the map and the
// table. No pricing maths in this file.

import { DEFAULT_CONFIG, isSensitive, parseTimestamp, priceLodges } from './pricing.js';

const L = window.L;
const HOUR_MS = 3600 * 1000;

const ANIMALS = {
  'Loxodonta africana': { label: 'Elephant', colour: '#4fc3f7' },
  'Panthera leo': { label: 'Lion', colour: '#ff9800' },
  'Acinonyx jubatus': { label: 'Cheetah', colour: '#f06292' },
};
const LODGE_COLOUR = '#ffeb3b';
const CAMERA_COLOUR = '#ffffff';

const usd = (amount) => `$${amount.toLocaleString('en-US')}`;
const utc = (ms) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const daysText = (days) => (days === 1 ? '1 day' : `${days} days`);

// Builds an element with one line of text per entry, the first one bold.
function lines(...texts) {
  const box = document.createElement('div');
  texts.forEach((text, index) => {
    const line = document.createElement(index === 0 ? 'strong' : 'div');
    line.textContent = text;
    box.append(line);
  });
  return box;
}

function dot(position, colour, radius) {
  return L.circleMarker([position.latitude, position.longitude], {
    radius,
    color: '#000',
    weight: 1,
    fillColor: colour,
    fillOpacity: 1,
  });
}

function drawLegend() {
  const legend = document.querySelector('#legend');
  const entries = [
    ['Lodge', LODGE_COLOUR],
    ['Camera trap', CAMERA_COLOUR],
    ...Object.values(ANIMALS).map((animal) => [`${animal.label} (collared, with track)`, animal.colour]),
  ];
  for (const [label, colour] of entries) {
    const item = document.createElement('span');
    const swatch = document.createElement('i');
    swatch.style.background = colour;
    item.append(swatch, label);
    legend.append(item);
  }
}

const data = await (await fetch('data.json')).json();

// data.json holds no sensitive species. This filter is a second lock, so a
// wrong data file still shows nothing on the map.
data.observations = data.observations.filter((obs) => !isSensitive(obs.scientificName));
data.collarFixes = data.collarFixes.filter((fix) => !isSensitive(fix['individual-taxon-canonical-name']));

const asOf = parseTimestamp(data.asOf);

// One track per collared animal, in time order as in the data file.
const tracks = new Map();
for (const fix of data.collarFixes) {
  const name = fix['individual-local-identifier'];
  if (!tracks.has(name)) tracks.set(name, { name, animal: ANIMALS[fix['individual-taxon-canonical-name']], fixes: [] });
  tracks.get(name).fixes.push({
    time: parseTimestamp(fix.timestamp),
    latitude: fix['location-lat'],
    longitude: fix['location-long'],
  });
}

// --- map, built once --------------------------------------------------------

const satellite = L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  { maxZoom: 17, attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics and the GIS User Community' },
);
const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 17,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
});
const layers = {
  tracks: L.layerGroup(),
  cameras: L.layerGroup(),
  animals: L.layerGroup(),
  lodges: L.layerGroup(),
};
const map = L.map('map', { layers: [satellite, ...Object.values(layers)] });
L.control
  .layers(
    { Satellite: satellite, OpenStreetMap: osm },
    { Lodges: layers.lodges, 'Camera traps': layers.cameras, 'Collared animals': layers.animals, Tracks: layers.tracks },
    { collapsed: false },
  )
  .addTo(map);
L.control.scale({ imperial: false }).addTo(map);
map.fitBounds(
  [...data.lodges, ...data.deployments].map((p) => [p.latitude, p.longitude]),
  { padding: [30, 30] },
);

// --- everything that depends on the look-back window ------------------------

// The window sets how far back camera detections count and how much of each
// track is drawn. The collar bonus keeps its own 24 hour window.
function draw(days) {
  const config = { ...DEFAULT_CONFIG, cameraWindowHours: days * 24 };
  const since = asOf - config.cameraWindowHours * HOUR_MS;
  const rows = priceLodges(data, config);

  document.querySelectorAll('.window-days').forEach((el) => (el.textContent = daysText(days)));

  const body = document.querySelector('#lodges tbody');
  body.replaceChildren();
  for (const row of rows) {
    const tr = body.insertRow();
    const parts = `cameras ${row.detections.toFixed(1)}, collars ${row.collars}`;
    const note = row.price === row.ceiling ? ' (ceiling)' : '';
    const cells = [row.name, usd(row.baseRate), `${row.score.toFixed(1)} (${parts})`, usd(row.price) + note];
    for (const text of cells) tr.insertCell().textContent = text;
  }

  // Redrawn in this order, so tracks lie under the markers.
  Object.values(layers).forEach((layer) => layer.clearLayers());

  for (const track of tracks.values()) {
    const path = track.fixes.filter((fix) => fix.time >= since).map((fix) => [fix.latitude, fix.longitude]);
    L.polyline(path, { color: track.animal.colour, weight: 2, opacity: 0.9, interactive: false }).addTo(layers.tracks);
  }

  const detections = new Map();
  for (const obs of data.observations) {
    const time = parseTimestamp(obs.eventStart);
    if (time >= since && time <= asOf) detections.set(obs.deploymentID, (detections.get(obs.deploymentID) ?? 0) + 1);
  }
  for (const deployment of data.deployments) {
    const count = detections.get(deployment.deploymentID) ?? 0;
    dot(deployment, CAMERA_COLOUR, 4)
      .bindPopup(lines(`Camera trap ${deployment.deploymentID}`, `${count} detections in the last ${daysText(days)}`))
      .addTo(layers.cameras);
  }

  for (const track of tracks.values()) {
    const last = track.fixes[track.fixes.length - 1];
    dot(last, track.animal.colour, 6)
      .bindPopup(lines(track.name, track.animal.label, `Last fix ${utc(last.time)}`))
      .addTo(layers.animals);
  }

  for (const row of rows) {
    dot(row, LODGE_COLOUR, 8)
      .bindTooltip(lines(usd(row.price), row.name), { permanent: true, direction: 'top', offset: [0, -8] })
      .addTo(layers.lodges);
  }
}

document.querySelector('#conservancy').textContent = data.conservancy;
document.querySelector('#as-of').textContent = utc(asOf);
drawLegend();

const slider = document.querySelector('#window');
slider.addEventListener('input', () => draw(Number(slider.value)));
draw(Number(slider.value));
