#!/usr/bin/env bash
# Rebuilds tailwind.css from index.html with Tailwind CSS 3.4.17 (the version the Play CDN served).
# Run after adding or changing Tailwind classes, then commit tailwind.css.
set -euo pipefail
cd "$(dirname "$0")/.."
npx --yes tailwindcss@3.4.17 -c tailwind.config.js -i tools/tailwind-input.css -o tailwind.css --minify
