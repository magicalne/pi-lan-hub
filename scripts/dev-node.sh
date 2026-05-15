#!/usr/bin/env bash
set -euo pipefail
bun run apps/node/src/cli.ts "$@"
