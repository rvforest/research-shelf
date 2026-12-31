#!/usr/bin/env bash
set -euo pipefail

project_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
dist_root="$project_root/dist"

node "$project_root/scripts/licenses.mjs" --check
rm -rf "$dist_root"
mkdir -p "$dist_root/server" "$dist_root/.openai"
cp "$project_root/THIRD_PARTY.md" "$dist_root/"
node_modules/.bin/esbuild src/worker/index.ts --bundle --platform=browser --conditions=workerd --format=esm --target=es2022 --minify --outfile=dist/server/index.js
if [[ -f "$project_root/.openai/hosting.json" ]]; then
  cp "$project_root/.openai/hosting.json" "$dist_root/.openai/hosting.json"
fi

echo "Built $dist_root"
