#!/usr/bin/env bash
# Follows the relay's logs: one line per recording that matched a route, with the session URL.
#   scripts/logs.sh [--since 1h]
set -euo pipefail
group=$(aws cloudformation describe-stacks --stack-name IndexRelay \
  --query "Stacks[0].Outputs[?OutputKey=='LogGroup'].OutputValue" --output text)
aws logs tail "$group" --follow --format short "${@:---since=1h}"
