#!/usr/bin/env bash
set -euo pipefail
region=${1:?region required}
work=${2:?work directory required}
case "$region" in hokkaido|tohoku|kanto|chubu|kinki|chugoku|shikoku|kyushu) ;; *) echo 'Unknown region' >&2; exit 2;; esac
mkdir -p "$work/report"
test ! -e "$work/stage"
url="https://download.geofabrik.de/asia/japan/${region}-latest.osm.pbf"
curl --fail --location --retry 3 --max-time 1200 "$url" -o "$work/source.pbf"
stamp=$(osmium fileinfo -g header.option.osmosis_replication_timestamp "$work/source.pbf")
test -n "$stamp"
version="osm-${region}-$(date -u -d "$stamp" +%Y%m%dT%H%M%SZ)"
printf 'source=%s\ndataAt=%s\n' "$url" "$stamp" > "$work/report/source.txt"
sha256sum "$work/source.pbf" >> "$work/report/source.txt"
# Retain road ways and all referenced nodes; preserve restriction/connectivity members.
# Keep full source for the initial trial: no potentially incomplete boundary filtering.
 /usr/bin/time -v -o "$work/report/resources.txt" python tools/build_lane_osm.py "$work/source.pbf" "$work/stage" --version "$version" --data-at "$stamp"
node tools/validate_lane_release.cjs "$work/stage" > "$work/report/validation.json"
node tools/publish_lane_local.cjs "$work/stage" "$work/static" > "$work/report/publication.json"
node tools/validate_lane_release.cjs "$work/static" > "$work/report/recheck.json"
cmp "$work/report/validation.json" "$work/report/recheck.json"
