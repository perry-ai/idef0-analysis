#!/usr/bin/env sh
# Start the local editor and open the browser.
cd "$(dirname "$0")" || exit 1
exec node server.mjs --open
