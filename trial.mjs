import { appendFileSync, readFileSync } from 'node:fs';
import { openText } from './dist/src/round/text.js';
const text = openText('zohelo/zohelo-data', '01', 120, JSON.parse(readFileSync('trial-held.json', 'utf8'))).join('\n');
appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
console.log(text.slice(0, 1500));
