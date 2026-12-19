# Cup

[Open the Rubber Duck archive](https://cianmanrun.github.io/Cup/)

This is a copy of the Rubber Duck public frontend and its December 11, 2026, 18:42 UTC snapshot. Orders, shipments and transaction history reflect that snapshot. External sites and map tiles beyond the cache require internet access.

## Run locally

Run `python server.py --open` with Python 3.9+ or double-click `start.cmd` on Windows. The local server listens on 127.0.0.1:8746.

## GitHub Pages

Each push to main builds and publishes a static copy with GitHub Actions. The build reads the Pages base path, creates direct links for the archived details and uses the browser to filter and paginate the saved JSON. No live order processing or payment backend is included.

To preview the same build, run `python pages/build.py dist/Cup --base /Cup` with a fresh output directory and then `python -m http.server 8123 --bind 127.0.0.1 --directory dist`. Open http://127.0.0.1:8123/Cup/.
