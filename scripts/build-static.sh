#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

bash wasm-markdown/build.sh
pnpm build

# Support direct article links and static hosting without a Jekyll build.
cp dist/index.html dist/404.html
touch dist/.nojekyll

echo "Static site ready in dist/"
