---
name: add-lodge
description: Add a lodge to the demo data. Takes a lodge name and a position in words or coordinates, picks a base rate, floor and ceiling in line with the other lodges, regenerates data.json, runs the tests and commits. Use when asked to add a lodge or with /add-lodge.
argument-hint: <name>, <position in words or as latitude, longitude>
---

Add the lodge described in: $ARGUMENTS

1. Read `LODGES`, `CAMERAS` and `CONSERVANCY` in `generate-data.js`. Lodges are stored as
   `at: [km east, km north]` of the south-west corner, inside a 10 × 10 km square.
2. Work out the position.
   - Coordinates: `north = (lat + 1.345) × 111.195`, `east = (lon − 35.155) × 111.195 × cos(1.345°)`.
   - Words ("north-east corner", "1 km south of Kopje House"): place it relative to the existing
     lodges and cameras, and say which position you chose.
3. Stop and ask, without changing anything, if the name is missing or already used, if the
   position is outside the square, or if no camera is within 2 km. Without a camera the lodge
   has almost no score and a test fails. Do not add a camera to make it fit.
4. Pick rates in line with the others: a base rate inside the current range, a floor of about
   0.8 × base and a ceiling of about 1.4 × base, all rounded to 10.
5. Add one entry to `LODGES`. Lodges use no random numbers, so all other records stay the same.
6. Regenerate with the time already in the data file, never with the current time:
   `node generate-data.js --as-of <asOf from data.json>`
7. Update the lodge count in the test `data.json has the expected shape` in `pricing.test.js`,
   and "four" in `README.md` and `CLAUDE.md`.
8. Run `npm test`. If a test fails, fix the cause or stop and report. Do not commit a red run.
9. Check that `git diff --stat` only shows the files above, then commit as `Add lodge <name>`.
   Do not push: a push to `main` goes live on GitHub Pages. Report the lodge's rates and price.
