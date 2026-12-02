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

function drawTable(rows) {
  const body = document.querySelector('#lodges tbody');
  for (const row of rows) {
    const tr = body.insertRow();
    const parts = `cameras ${row.detections.toFixed(1)}, collars ${row.collars}`;
    const note = row.price === row.ceiling ? ' (ceiling)' : '';
    const cells = [row.name, usd(row.baseRate), `${row.score.toFixed(1)} (${parts})`, usd(row.price) + note];
    for (const text of cells) tr.insertCell().textContent = text;
  }
}

function drawMap(data, rows, asOf) {
  const satellite = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 17, attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics and the GIS User Community' },
  );
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 17,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });

  const lodges = L.layerGroup(
    rows.map((row) =>
      dot(row, LODGE_COLOUR, 8).bindTooltip(lines(usd(row.price), row.name), {
        permanent: true,
        direction: 'top',
        offset: [0, -8],
      }),
    ),
  );

  const since = asOf - DEFAULT_CONFIG.cameraWindowHours * HOUR_MS;
  const recent = new Map();
  for (const obs of data.observations) {
    const time = parseTimestamp(obs.eventStart);
    if (time >= since && time <= asOf) recent.set(obs.deploymentID, (recent.get(obs.deploymentID) ?? 0) + 1);
  }
  const cameras = L.layerGroup(
    data.deployments.map((deployment) =>
      dot(deployment, CAMERA_COLOUR, 4).bindPopup(
        lines(`Camera trap ${deployment.deploymentID}`, `${recent.get(deployment.deploymentID) ?? 0} detections in the last 7 days`),
      ),
    ),
  );

  // Fixes are in time order, so the last one seen per animal is its last position.
  const lastFix = new Map();
  for (const fix of data.collarFixes) lastFix.set(fix['individual-local-identifier'], fix);
  const animals = L.layerGroup(
    [...lastFix.values()].map((fix) => {
      const animal = ANIMALS[fix['individual-taxon-canonical-name']];
      const position = { latitude: fix['location-lat'], longitude: fix['location-long'] };
      return dot(position, animal.colour, 6).bindPopup(
        lines(fix['individual-local-identifier'], animal.label, `Last fix ${utc(parseTimestamp(fix.timestamp))}`),
      );
    }),
  );

  const map = L.map('map', { layers: [satellite, cameras, animals, lodges] });
  L.control
    .layers(
      { Satellite: satellite, OpenStreetMap: osm },
      { Lodges: lodges, 'Camera traps': cameras, 'Collared animals': animals },
      { collapsed: false },
    )
    .addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  const points = [...data.lodges, ...data.deployments].map((p) => [p.latitude, p.longitude]);
  map.fitBounds(points, { padding: [30, 30] });
}

function drawLegend() {
  const legend = document.querySelector('#legend');
  const entries = [
    ['Lodge', LODGE_COLOUR],
    ['Camera trap', CAMERA_COLOUR],
    ...Object.values(ANIMALS).map((animal) => [`${animal.label} (collared)`, animal.colour]),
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
const rows = priceLodges(data);

document.querySelector('#conservancy').textContent = data.conservancy;
document.querySelector('#as-of').textContent = utc(asOf);
drawTable(rows);
drawMap(data, rows, asOf);
drawLegend();
