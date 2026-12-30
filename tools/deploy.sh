#!/bin/bash
# Builds the site for https://alejo-end.github.io/h2h/ and publishes dist/ as one commit on the
# gh-pages branch, which GitHub Pages serves.
set -euo pipefail
cd "$(dirname "$0")/.."
BASE=/h2h/ npm run build
cd dist
touch .nojekyll
rm -rf .git
git init -q -b gh-pages
git add -A
git commit -q -m "deploy $(git -C .. rev-parse --short HEAD)"
git push -q -f https://github.com/Alejo-end/h2h.git gh-pages
rm -rf .git
echo "published: https://alejo-end.github.io/h2h/"
