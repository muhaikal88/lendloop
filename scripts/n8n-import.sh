#!/usr/bin/env bash
# Import the three LendLoop workflows into the running n8n container and publish them.
# The error handler goes first so the other workflows can reference it.
set -euo pipefail
cd "$(dirname "$0")/../infra"

for f in error-handler request-notification overdue-reminders; do
  docker compose exec -T n8n n8n import:workflow --input="/workflows/$f.json"
done
for id in LendLoopErrorWf1 LendLoopNotify01 LendLoopRemind01; do
  docker compose exec -T n8n n8n publish:workflow --id="$id"
done
echo "Restarting n8n so the published webhooks and schedule are registered..."
docker compose restart n8n
