#!/usr/bin/env bash
# Sends a fake ring recording to the deployed relay, exactly as the Index app would.
#
#   scripts/say.sh "Ask Claude what's the tallest building in Chicago"
#
# A phrase that matches a route really does run it (an "Ask Claude" phrase starts a session).
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "usage: $0 \"<what you'd say to the ring>\"" >&2
  exit 2
fi

url=$(aws cloudformation describe-stacks --stack-name IndexRelay \
  --query "Stacks[0].Outputs[?OutputKey=='WebhookUrl'].OutputValue" --output text)
token=$(aws ssm get-parameter --name /index-relay/webhook-token --with-decryption \
  --query Parameter.Value --output text)

curl -sS -X POST "$url" \
  -H "Authorization: Bearer $token" \
  -H "X-Index-Webhook-Version: 1" \
  -H "X-Index-Trigger: single-click-hold" \
  -H "X-Index-Delivery: say-$(date +%s)-$RANDOM" \
  --form-string "transcription=$1" \
  --form-string "recordedAt=$(date +%s)000" \
  --form-string "client=ring" \
  -w '\nHTTP %{http_code}\n'
