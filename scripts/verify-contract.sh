#!/usr/bin/env bash
# Builds the contract and checks that it is byte for byte the one deployed on testnet.
set -euo pipefail
cd "$(dirname "$0")/.."

stellar contract build
expected=$(node -p 'require("./deployments/testnet.json").wasmHash')
actual=$(shasum -a 256 target/wasm32v1-none/release/solar_kiosk_loans.wasm | cut -d ' ' -f 1)
if [ "$actual" != "$expected" ]; then
  echo "This source builds $actual, but $expected is deployed." >&2
  exit 1
fi
echo "This source matches the deployed contract: $actual"
