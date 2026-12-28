#!/usr/bin/env bash
# Builds the contract and checks that it is byte for byte the one deployed on testnet.
#
# The compiler produces different output on each kind of machine, so the same source has a
# different hash on Linux. The deployed file was built on macOS with Apple Silicon.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "$(uname -sm)" != "Darwin arm64" ]; then
  echo "Only macOS on Apple Silicon can reproduce the deployed file. CI checks it on every change." >&2
  exit 1
fi

stellar contract build
expected=$(node -p 'require("./deployments/testnet.json").wasmHash')
actual=$(shasum -a 256 target/wasm32v1-none/release/solar_kiosk_loans.wasm | cut -d ' ' -f 1)
if [ "$actual" != "$expected" ]; then
  echo "This source builds $actual, but $expected is deployed." >&2
  exit 1
fi
echo "This source matches the deployed contract: $actual"
