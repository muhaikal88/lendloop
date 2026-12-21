#!/usr/bin/env bash
# Push the server-side settings Convex needs. Reads secrets from infra/.env,
# the Clerk issuer from CLERK_JWT_ISSUER_DOMAIN (or derives it from the publishable key).
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f infra/.env ] || { echo "infra/.env missing: cp infra/.env.example infra/.env and fill it"; exit 1; }
set -a; . infra/.env; set +a
# .env.local is not shell-safe (the Convex admin key contains "|"), so read the one value we need.
if [ -z "${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-}" ] && [ -f .env.local ]; then
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="$(grep -E '^NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=' .env.local | cut -d= -f2-)"
fi

if [ -z "${CLERK_JWT_ISSUER_DOMAIN:-}" ]; then
  pk="${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:?set NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY in .env.local}"
  CLERK_JWT_ISSUER_DOMAIN="https://$(PK="$pk" node -e 'const b = process.env.PK.split("_")[2]; process.stdout.write(Buffer.from(b, "base64").toString().replace(/\$$/, ""))')"
fi

# Inside docker compose Convex reaches n8n by service name.
N8N_WEBHOOK_URL="${N8N_WEBHOOK_URL:-http://n8n:5678/webhook/lendloop-request-events}"

npx convex env set CLERK_JWT_ISSUER_DOMAIN "$CLERK_JWT_ISSUER_DOMAIN" >/dev/null
npx convex env set N8N_WEBHOOK_URL "$N8N_WEBHOOK_URL" >/dev/null
npx convex env set CONVEX_TO_N8N_SECRET "${CONVEX_TO_N8N_SECRET:?}" >/dev/null
npx convex env set N8N_TO_CONVEX_SECRET "${N8N_TO_CONVEX_SECRET:?}" >/dev/null
echo "Convex environment set:"
npx convex env list | sed -E 's/=.*//'
