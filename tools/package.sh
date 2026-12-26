#!/bin/sh
# Makes dist/HomeBoxIPTV.wgt, NOT signed. A TV refuses unsigned packages: sign with your Samsung certificate, e.g.
#   tizen package -t wgt -s <certificate profile> -- dist/HomeBoxIPTV.wgt
set -e
cd "$(dirname "$0")/.."
node tools/inline-phone.js
for f in config.xml index.html icon.png service/service.js; do
  [ -f "app/$f" ] || { echo "Missing app/$f" >&2; exit 1; }
done
mkdir -p dist
rm -f dist/HomeBoxIPTV.wgt
cd app
zip -q -9 -r -X ../dist/HomeBoxIPTV.wgt . -x 'service/phone.html' -x '*.map' -x '*.md' -x '.*' -x '*/.*'
cd ..
unzip -tq dist/HomeBoxIPTV.wgt
ls -l dist/HomeBoxIPTV.wgt
