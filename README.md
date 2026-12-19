# CHIPS

[Project site](https://cianmanrun.github.io/CHIPS/)

An independent proposal to fund potato chip deliveries to AI teams with creator fees. The public directory shows proposed destinations. It does not represent partnerships or confirmed deliveries.

This is a pre-launch frontend. The contract and X account are unset. There are no purchases, payments or fulfillment integrations running. The packaging is a concept. Public office descriptions, credits and map tiles support the directory.

## Local preview

Run `python server.py --open` with Python 3.9+ or double-click `start.cmd` on Windows. The local server listens at http://127.0.0.1:8746/.

## Publication

Pushes to main publish via GitHub Actions with the Pages base path. To preview the static build use `python pages/build.py dist/CHIPS --base /CHIPS` with a fresh output directory, then `python -m http.server 8123 --bind 127.0.0.1 --directory dist` and visit http://127.0.0.1:8123/CHIPS/.

Data comes from the public JSON files under `data`. The first render embeds the same state in `site/index.html`. The build checks that the two copies agree. Publish verified events only. Keep credentials outside this repository.
