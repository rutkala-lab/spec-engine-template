#!/bin/sh
# Measures every table of proof/ side by side. RUNS sets how many made-up series each number stands on.
cd "$(dirname "$0")/.." || exit 1
for part in trend found harder links linked growing growing-linked leads range later few; do
  PART=$part npx vitest run --root . --config proof/vitest.config.ts >"/tmp/proof-$part.log" 2>&1 || { cat "/tmp/proof-$part.log"; touch /tmp/proof-failed; } &
done
wait
test ! -e /tmp/proof-failed || { rm /tmp/proof-failed; exit 1; }
