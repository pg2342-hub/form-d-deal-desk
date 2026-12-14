#!/usr/bin/env bash
# Finds (or creates) the D1 database, writes its id into wrangler.toml and applies the schema.
# Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
set -euo pipefail
NAME=form-d-deal-desk
find_id() { npx wrangler d1 list --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const d=JSON.parse(s).find(x=>x.name===process.argv[1]);console.log(d?d.uuid:"")})' "$NAME"; }
id=$(find_id)
if [ -z "$id" ]; then npx wrangler d1 create "$NAME" >/dev/null; id=$(find_id); fi
sed -i "s/^database_id = .*/database_id = \"$id\"/" wrangler.toml
npx wrangler d1 execute "$NAME" --remote --file schema.sql
echo "D1 ready"
