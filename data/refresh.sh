#!/usr/bin/env bash
# Rebuild every data file the app uses, from the GOV.UK export to the checked results.
# Usage: data/refresh.sh            (reuses .cache/payment-practices.csv when present)
#        data/refresh.sh --download (fetches a fresh export first)
set -euo pipefail
cd "$(dirname "$0")/.."
csv=.cache/payment-practices.csv
if [[ "${1:-}" == "--download" || ! -f "$csv" ]]; then
  mkdir -p .cache
  curl -fL --retry 3 -o "$csv.part" https://check-payment-practices.service.gov.uk/export/csv/
  mv "$csv.part" "$csv"
fi
[[ -x .venv/bin/python ]] || { python3 -m venv .venv && .venv/bin/pip install -q -r data/requirements.txt; }
.venv/bin/python data/build.py
.venv/bin/python data/backtest.py
python3 data/check_engine.py
