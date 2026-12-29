// Compares the settings of a repository on GitHub with what the safety set asks for. It only reads. No packages.
// node safety/settings/settings.mjs <owner/repository> [--pushes-to-main | <required check>...]    says what is missing
// node safety/settings/settings.mjs --rule [--pushes-to-main | <required check>...]                prints the branch rule for GitHub
import { spawnSync } from 'node:child_process';

const ACTIONS = 15368; // GitHub Actions; a check of the same name from another app does not count
const words = process.argv.slice(2);
const flag = (name) => words.includes(name) && words.splice(words.indexOf(name), 1).length > 0;
const print = flag('--rule');
const basic = flag('--pushes-to-main');
const repository = print ? undefined : words.shift();
const checks = words;
const stop = (why) => { console.error(why); process.exit(2); };
if (!print && !/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) stop('name a repository as owner/name');
if (words.some((w) => w.startsWith('--'))) stop(`unknown: ${words.find((w) => w.startsWith('--'))}`);
if (basic === checks.length > 0) stop('name the required checks, or say --pushes-to-main, not both');

if (print) {
  const rules = [{ type: 'deletion' }, { type: 'non_fast_forward' }];
  if (!basic) rules.push(
    { type: 'pull_request', parameters: { required_approving_review_count: 0, dismiss_stale_reviews_on_push: false, require_code_owner_review: false, require_last_push_approval: false, required_review_thread_resolution: false } },
    { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: false, required_status_checks: checks.map((context) => ({ context, integration_id: ACTIONS })) } },
  );
  console.log(JSON.stringify({ name: 'main', target: 'branch', enforcement: 'active', bypass_actors: [], conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } }, rules }, null, 2));
  process.exit(0);
}

/** `off` is the text of a refusal that is itself the answer. Any other refusal stops the script, so nothing unread passes. */
function get(path, off) {
  const { status, stdout, stderr, error } = spawnSync('gh', ['api', `repos/${repository}${path}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (status === 0) return JSON.parse(stdout);
  if (off && `${stdout}${stderr}`.includes(off)) return undefined;
  return stop(`could not read ${path || 'the repository'}: ${(stderr || String(error ?? stdout)).trim()}`);
}

const faults = [];
const about = get('');
const open = about.visibility === 'public';
const rules = get(`/rules/branches/${encodeURIComponent(about.default_branch)}`, 'Upgrade to GitHub Pro');
if (!rules) console.log('note: GitHub offers branch rules for a private repository only on a paid plan');
else {
  const has = (type) => rules.filter((r) => r.type === type);
  if (!has('deletion').length) faults.push('the main branch can be deleted');
  if (!has('non_fast_forward').length) faults.push('the history of the main branch can be rewritten');
  if (!basic) {
    if (!has('pull_request').length) faults.push('main can be changed without a pull request');
    const required = has('required_status_checks').flatMap((r) => r.parameters.required_status_checks);
    for (const c of checks) {
      const found = required.filter((r) => r.context === c);
      if (!found.length) faults.push(`the check "${c}" is not required`);
      else if (!found.some((r) => r.integration_id === ACTIONS)) faults.push(`the check "${c}" may come from any app, not only from GitHub Actions`);
    }
    if (has('pull_request').some((r) => r.parameters.required_approving_review_count > 0)) console.log('note: an approval is required; the assembly line and one person alone cannot give it');
    // A required check that does not run leaves the pull request waiting for ever.
    const merged = get('/pulls?state=closed&sort=updated&direction=desc&per_page=20').filter((p) => p.merged_at && p.base.ref === about.default_branch).slice(0, 10);
    for (const p of merged) {
      const ran = new Set(get(`/commits/${p.head.sha}/check-runs?per_page=100`).check_runs.map((r) => r.name));
      const absent = checks.filter((c) => !ran.has(c));
      if (absent.length) console.log(`note: #${p.number} was merged without a run of ${absent.join(', ')}; under the rule it would wait until it runs`);
    }
  }
}
if (open) {
  const scans = about.security_and_analysis;
  if (!scans) stop('GitHub shows the security settings only to an administrator of the repository');
  if (scans.secret_scanning?.status !== 'enabled') faults.push('secret scanning is off');
  if (scans.secret_scanning_push_protection?.status !== 'enabled') faults.push('push protection for secrets is off');
  if (!get('/private-vulnerability-reporting').enabled) faults.push('private vulnerability reporting is off');
  if (scans.dependabot_security_updates?.status !== 'enabled') faults.push('Dependabot security updates are off');
} else console.log('note: secret scanning is free only for public repositories; the key scan of the check has to do');
if (!get('/dependabot/alerts?per_page=1', 'alerts are disabled')) faults.push('Dependabot alerts are off');

for (const f of faults) console.log(`missing: ${f}`);
console.log(`${repository}: ${faults.length ? `${faults.length} settings missing` : 'all settings as asked'}`);
process.exit(faults.length ? 1 : 0);
