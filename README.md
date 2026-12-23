# Citi Bike Wrapped · Local

Run your own ride export and make a six-slide year in review. This independent project is unaffiliated with Lyft or Citi Bike. It runs without a Citi Bike Social account, hosted database, developer keys or Vercel setup.

## Try the viewer first

From the repo root, serve **only** the static viewer with Python 3.

```sh
python3 -m http.server 8194 --bind 127.0.0.1 --directory site
```

Open [the viewer](http://127.0.0.1:8194), choose **Try a sample year**, then **View my Wrapped**. Use **Replay** for the story or **Download** for the selected slide. Stop the server with Ctrl+C. No npm install is needed for the viewer.

## Export your rides

The optional exporter needs Node.js 22+, npm and Google Chrome. Review [export.mjs](export.mjs) and [history.mjs](history.mjs) before running. It uses the website's unofficial history interface, which can change. Tests use synthetic rides. A live account sign-in has not been verified for this version.

In a second terminal in the repo root, run

```sh
npm ci --ignore-scripts
npm run rides
```

1. A separate Chrome window opens Citi Bike's ride history. Sign in on the official Citi Bike or Lyft website. Check the address before entering anything. Complete verification there. Never paste a code, cookie or token into the terminal or a message.
2. When your ride history appears, return to the terminal and press Enter. Keep that browser window open during export. If sign-in is blocked or the site does not look right, stop with Ctrl+C.
3. The exporter reads your own rides through the browser session, closes Chrome and writes a timestamped JSON file under `CitiBikeLocal` in your home directory. Choose that file in the viewer. Keep it outside the repo and outside `site/`.

### How data moves

- The exporter controls a temporary browser context with access to your signed-in session. Sign-in requires internet access. The script sends its ride queries directly to account.citibikenyc.com. It does not export browser cookies, save a browser profile for reuse or contact the hosted Wrapped app. Closing the browser does not guarantee revocation of a provider session.
- The file contains private trip times, stations, distances, durations, bike numbers and prices where available. It stays on disk until **you** delete it. Check backup and cloud sync settings. Don't post your JSON, screen recordings of login or unredacted logs in issues.
- The viewer reads the selected file in the tab. It uses local scripts, system fonts and canvas drawing, with browser network connections blocked by its content security policy. There are no analytics, weather requests, remote tiles or hosted comparisons. Close the tab to clear the viewer. Check exported pictures for identifying stations before sharing.

## Routes are optional

The exporter gets trip records, not GPS traces. Without geometry, totals still work and route-dependent slides may be sparse. The sample uses synthetic geometry. The viewer draws lines only from supplied NYC-area precision-5 encoded `polyline` strings.

For estimated routes, you can optionally run a **local** OSRM server with NYC cycling data on 127.0.0.1 port 5000. Supply a Citi Bike GBFS station information JSON file (a `data.stations` collection or an array of objects with `name`, `lat` and `lon`). Then run

```sh
node routes.mjs /path/to/rides.json /path/to/stations.json
```

Open the resulting `.routed.json` file. This step matches exact station names and asks the loopback router once per distinct pair. Historical or renamed stations may be missing. These paths and street coverage are estimates. The local version does not use the hosted route cache or scoring service.

## Bring your own JSON

Choose an array of rides. Only `start_ms` (Unix milliseconds) is required. Dates are grouped in New York time. Omitted measurements can produce zero or incomplete totals. This is a project-specific format, not a parser for every Lyft archive.

```json
[
  {
    "start_ms": 1750000000000,
    "duration_ms": 600000,
    "start_station": "Sample North",
    "end_station": "Sample South",
    "distance_miles": 1.1,
    "cents": 125,
    "polyline": "odnwF~btbMo}@o}@"
  }
]
```

## Tests

After installing dependencies, run `npm test`. Tests cover paging, deduplication, distance conversion, stalled pages, local uploads, rendering and JPEG download. Chrome requests in the viewer test are intercepted locally. No account is needed.
