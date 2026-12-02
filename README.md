# lodge-pricing-r4

Demo of dynamic nightly prices for five fictional safari lodges in a made-up
conservancy in the Maasai Mara. A lodge costs more when more wildlife is near
it. All data is synthetic.

## Run

```
npm start        # serves the folder, open the address it prints
npm test         # tests for the pricing and the data file
npm run generate # writes a new data.json for the current hour
```

There is nothing to install. The page needs a web server, because browsers do
not load JavaScript modules from a file on disk.

## Files

| File | What it does |
| --- | --- |
| `pricing.js` | The pricing logic. Pure functions, used by the page and the tests. |
| `generate-data.js` | Generates the synthetic data and writes `data.json`. |
| `data.json` | Lodges, camera traps and detections (Camtrap DP field names), collar fixes (Movebank field names). |
| `app.js`, `index.html` | The map and the table. |
| `pricing.test.js` | The tests. |

## Pricing

```
price = clamp(base × (1 + 0.3 × tanh(S / S0)), floor, ceiling)
```

`S` is the sum of species weight × count over the detections within 2 km of the
lodge in the last 7 days, plus 10 for each collared animal within 1 km in the
last 24 hours. Weights and `S0` are in `DEFAULT_CONFIG` in `pricing.js`.

The slider on the page sets the look-back window for the detections, from 1 to
30 days, and the length of the animal tracks on the map. The default is 7 days.
`S0` does not change with the window, so a longer window gives higher prices.

"Today" is the `asOf` time in `data.json`, not the clock of the browser, so the
demo keeps working when the data gets older.

## Sensitive species

Rhino is never published. A price jump near a lodge would tell a poacher where
a rhino is. `SENSITIVE_SPECIES` in `pricing.js` lists the species, and three
places use it:

* the generator simulates rhino detections but removes them before it writes
  `data.json`,
* the pricing skips them, also when they are in the input,
* the page filters them again before it draws anything.

The simulated rhino records are fake, so it does no harm that the generator is
public. With real data this filter must run before anything leaves the private
side.
