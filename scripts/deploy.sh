#!/bin/sh
# Deploys the built page, the Worker and its database. Safe to run again. Needs CLOUDFLARE_API_TOKEN
# (Workers Scripts, D1 and, for a custom domain, Workers Routes: edit) and CLOUDFLARE_ACCOUNT_ID.
set -eu
cd "$(dirname "$0")/.."
export WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
test -s web/longtail-wasm.js || { echo "web/longtail-wasm.js is missing: run scripts/build.sh first" >&2; exit 1; }
find_db() { npx wrangler d1 list --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const d=JSON.parse(s).find(d=>d.name==="longtail");console.log(d?d.uuid:"")})'; }
id=$(find_db)
if [ -z "$id" ]; then npx wrangler d1 create longtail --location weur; id=$(find_db); fi
test -n "$id" || { echo "could not find or create the longtail database" >&2; exit 1; }
cp wrangler.jsonc wrangler.deploy.jsonc
trap 'rm -f wrangler.deploy.jsonc' EXIT
sed -i.bak "s/REPLACE_AT_DEPLOY/$id/" wrangler.deploy.jsonc && rm wrangler.deploy.jsonc.bak
npx wrangler d1 migrations apply DB --remote -c wrangler.deploy.jsonc
log=$(npx wrangler deploy -c wrangler.deploy.jsonc)
echo "$log"
# First deploy only: the key that signs flights. Nobody needs to know it.
secrets=$(npx wrangler secret list -c wrangler.deploy.jsonc)
if ! echo "$secrets" | grep -q '"RUN_SECRET"'; then
  node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))' | npx wrangler secret put RUN_SECRET -c wrangler.deploy.jsonc
fi
# A signed run id proves the site, the Worker and its key are all live.
url=$(echo "$log" | grep -Eo 'https://[^ ]+\.workers\.dev' | head -1 || true)
test -n "$url" || { echo "no workers.dev address in the output: skipping the live check"; exit 0; }
for i in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "$url/" | grep -q '<title>Longtail' && curl -fsS -X POST "$url/api/run" | grep -q '"run"'; then echo "live: $url"; exit 0; fi
  sleep 6
done
echo "deployed, but $url is not answering properly" >&2; exit 1
