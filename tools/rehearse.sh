#!/bin/bash
# rehearse.sh <folder of the product> <owner/name> <issue> [python environment]
# Runs every command of the line on one issue, with the folders exactly as GitHub lays them out, before the real start.
# Nothing is sent to GitHub. The coder is not asked, so only an issue whose texts all wait in the product gets past "code".
set -u
product=$(realpath "$1"); name=$2; issue=$3; line=$(realpath "$(dirname "$0")/..")
[ -n "${4:-}" ] && export PATH="$(realpath "$4")/bin:$PATH"
work=$(mktemp -d); cd "$work"; mkdir work
git clone -q "$product" product; git -C product fetch -q "$product" refs/remotes/origin/main
git -C product checkout -q --detach FETCH_HEAD; git -C product update-ref refs/remotes/origin/main HEAD
cp -r "$line" .line; rm -rf .line/.git
gh api "repos/$name/issues/$issue" > issue.json
node --input-type=module -e "
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { emptyCounters } from './.line/dist/src/state.js';
const i = JSON.parse(readFileSync('issue.json', 'utf8'));
const base = execSync('git -C product rev-parse HEAD', { encoding: 'utf8' }).trim();
writeFileSync('work/start.json', JSON.stringify({ issue: i.number, title: i.title, body: i.body, base, counters: emptyCounters(), failures: [], result: 'open', why: [] }));
writeFileSync('work/ticket.json', JSON.stringify({ body: i.body, undone: false }));"
station() { echo "== $*"; GEMINI_API_KEY=none node .line/dist/src/index.js "$@" 2>&1 | grep -vE '^(reworks|base)=' | tail -8; }
for s in review code; do station $s; git -C product reset -q --hard; git -C product clean -fdqx; done
for s in apply install test; do station $s; done
for t in files rules unit scenarios accessibility data keys; do station pr-test $t; done
echo "The folder stays for a look: $work"
