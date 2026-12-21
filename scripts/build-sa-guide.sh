#!/bin/sh
# Rebuilds public/session-assignments-guide.pdf from docs/session-assignments-guide/guide.html (headless Chrome).
set -e
cd "$(dirname "$0")/.."
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --disable-gpu --no-pdf-header-footer \
  --print-to-pdf=public/session-assignments-guide.pdf "file://$PWD/docs/session-assignments-guide/guide.html"
