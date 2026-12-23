# Citi Bike Wrapped · Local

Run your own ride export and make a six-slide year in review. This independent project is unaffiliated with Lyft or Citi Bike. It runs without a Citi Bike Social account, hosted database, developer keys or Vercel setup.

## Try the viewer first

From the repo root, serve **only** the static viewer with Python 3.

```sh
python3 -m http.server 8194 --bind 127.0.0.1 --directory site
```

Open [the viewer](http://127.0.0.1:8194), choose **Try a sample year**, then **View my Wrapped**. Use **Replay** for the story or **Download** for the selected slide. Stop the server with Ctrl+C. No npm install is needed for the viewer.

## Export your rides

The optional exporter needs Node.js 22+, npm and Google Chrome. Review [export.mjs](export.mjs) and [history.mjs](history.mjs) before running. It uses the website's unofficial history interface, which can change. Tests use synthetic rides. A rider has reported a successful live export.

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

## Add lines from your ride receipts

Save individual Citi Bike or Lyft receipt emails as .eml or HTML files in a private folder outside the repo. With Python 3.10+ and New York time zone data installed, run

```sh
python3 receipts.py /path/to/rides.json /path/to/receipt-folder
```

Choose the new file ending in `.receipts.json` in the viewer. The original export stays unchanged. This optional step reads files locally without connecting to your inbox. It matches the receipt map line to a single trip within one minute, using the bike number or both station names. An existing path is never overwritten. Use individual receipts, since digests and some other formats have no usable map. A receipt line is not proof of a GPS recording.

## Weather

Daily NYC highs through December 22, 2026 are bundled for offline use. These are citywide highs for days you rode, not measurements at the time of a ride. Data from [Open-Meteo](https://open-meteo.com/en/docs/historical-weather-api), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), rearranged into a Fahrenheit calendar starting January 1, 2013.

## Automatic offline routes

Open an existing export or a fresh one in the viewer. There is no need to sign in again or set up a routing server. A browser worker fills missing lines in memory, leaving your JSON and any supplied paths unchanged. Keep the local server running while opening the file. No station pairs leave your device.

Each distinct ordered pair of known stations gets a cycling route estimate based on street direction and bike infrastructure. Repeated trips in the same direction share a route. Street coverage and heatmaps reflect those estimates. This does not reconstruct GPS or historical road conditions. Same-dock rides, unrecognized station names and unreachable pairs still count toward totals. The sample uses synthetic geometry.

The bundled street network uses [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via [BBBike New York](https://download.bbbike.org/osm/bbbike/NewYork/) (December 19, 2026 snapshot) and Citi Bike station locations. The derived network database is available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). To rebuild with Python and the osmium package, run `python3 build_network.py NewYork.osm.pbf station_information.json` from this directory with a GBFS station snapshot.

### Optional OSRM alternative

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
