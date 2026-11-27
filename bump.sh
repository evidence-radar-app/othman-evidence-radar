#!/bin/sh
V=$(date +%Y%m%d%H%M%S)
sed -i -E "s/app\.js\?v=[0-9]+/app.js?v=$V/; s/var V=\"[0-9]+\"/var V=\"$V\"/" docs/index.html
sed -i -E "s/(config|export|conferences)\.js\?v=[0-9]+/\1.js?v=$V/g" docs/app.js
echo "{\"v\":\"$V\"}" > docs/version.json
