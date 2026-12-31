import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { afterLive, again, changesAt, corrected, failedFile, finish, lookAtPulls, lostLiveCheck, mergeOf, pick, settings, undoTicket, type App, type Merged } from './app.js';
import { appKey } from './apptoken.js';
import { updateBoard } from './board.js';
import { productCommand, TESTS, verdictLines, type TestName } from './check.js';
import { loadConfig } from './config.js';
import { switchesFrom } from './control/pause.js';
import { patientFetch, restCall, restGitHub } from './github.js';
import { doneTickets, importBacklog, taskOf, type BacklogTicket } from './import.js';
import { alignIssues, setLinks } from './links.js';
import { reviewWaiting } from './waiting.js';
import { hierarchyText, isAgreed, PLAN, planOf, renderPlan } from './plan.js';
import { checkLive, deploys, deployState, pageFaults } from './live/check.js';
import { claude, signOf } from './claude.js';
import { net, type Net } from './model.js';
import { notifyOwner } from './notify.js';
import { openProduct, sizeIn } from './product.js';
import { reading } from './reading.js';
import { breakIt } from './breaks.js';
import { applyStep, codeStep, pullTests, review, reworkStep, testStep, writtenOnto, type Start } from './stations.js';
import { loadAccounts } from './trust.js';
import { openBacklog } from './gates/steps.js';
import { mayRun } from './released.js';
import { closeRound, codeAll, latest, lostRound, openRound, takeOver, part, report, reviewAll, soundStart, testAll, testGroup, type Batch } from './round/round.js';
import { buildWorkflow, clashes, grownTooLarge, missingTests, partOf, unfitTests, withoutCheck, PICTURE, pictureWorkflow, resumeWorkflow } from './round/workflow.js';
import { land, LANDING } from './round/land.js';
import { closeText, landText, leftText, openText } from './round/text.js';
import { askedIn, isOpen, mayPay, moneyText, neverPaid, ofOldRound, setAside, settle, standsThere, writeSpent } from './round/spent.js';
import { addEnded, endedIn, lastText } from './round/last.js';
import { scoreOf, scoreText } from './round/score.js';
import { answered, LEARN, learn, lessonsText, readRun, tellArchitect } from './lessons.js';

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing environment variable ${name}`);
  return value;
}

/** A backlog that something is made from: its step is closed. */
function closedBacklog(path: string): { tickets: BacklogTicket[] } {
  const beside = (f: string) => resolve(dirname(path), f);
  const open = openBacklog((f) => (existsSync(beside(f)) ? readFileSync(beside(f), 'utf8') : undefined));
  if (open) throw new Error(`${path}: ${open}`);
  return JSON.parse(readFileSync(path, 'utf8')) as { tickets: BacklogTicket[] };
}

function output(line: string) {
  console.log(line);
  const file = process.env['GITHUB_OUTPUT'];
  if (file) appendFileSync(file, `${line}\n`);
}

/** The folder with the product, as a full path: a command that runs inside it would look for a short one inside it again. */
const PRODUCT = resolve(process.env['PRODUCT'] ?? 'product');
/** The file that travels from job to job. */
const START = process.env['START'] ?? 'work/start.json';
const FAILED = 'work/failed.txt';

const readStart = (): Start | undefined => (existsSync(START) ? (JSON.parse(readFileSync(START, 'utf8')) as Start) : undefined);
function save(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
function saveStart(s: Start) {
  save(START, JSON.stringify(s));
  output(`result=${s.result}`);
  output(`reworks=${s.counters.reworks}`);
  output(`base=${s.base}`);
  output(`answered=${s.answer !== undefined}`);
  output(`ready=${s.files !== undefined && s.result !== 'for-architect'}`);
  if (s.why.length) console.log(s.why.join('\n'));
}

/** Jobs without the app's key. `rework` and `code` hold the model's key; every other one holds none. */
const STATIONS: Record<string, (s: Start) => Start | Promise<Start>> = {
  review: (s) => review(PRODUCT, s),
  rework: (s) => reworkStep(PRODUCT, s, net(need('GEMINI_API_KEY'))),
  code: (s) => codeStep(PRODUCT, s, net(need('GEMINI_API_KEY'))),
  apply: (s) => applyStep(PRODUCT, s),
  test: (s) => testStep(PRODUCT, s),
};

/** One test of a pull request, as a step of its own, so that the merge gate can read how GitHub says it ended. */
function pullTest(name: string): void {
  const { body, undone } = JSON.parse(readFileSync('work/ticket.json', 'utf8')) as { body: string | string[]; undone: boolean };
  if (!TESTS.includes(name as TestName)) throw new Error(`no such test: ${name}`);
  const [result] = pullTests(PRODUCT, body, undone, [name as TestName]);
  console.log(result ? `${result.result}\n${result.log}` : 'not applicable');
  if (result && verdictLines(result)) console.log(verdictLines(result));
  if (result?.result === 'failed') {
    save(FAILED, `[${name}]\n${result.log}`);
    process.exitCode = 1;
  }
}

/**
 * The results of all earlier jobs of a round, in the order of their names. `beside`: a worker leaves out those of the workers
 * beside it, which are there when it is started again, so that every worker always cuts the same list into parts.
 */
function readBatch(beside = false): Batch {
  const all = readdirSync('in', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('batch.json')).sort();
  const step = Math.max(...all.map((f) => Number(/-(\d)-a\//.exec(f)?.[1] ?? -1)));
  const files = beside ? all.filter((f) => !f.includes(`-${step}-b-`)) : all;
  return latest(files.map((f) => JSON.parse(readFileSync(`in/${f}`, 'utf8')) as Batch));
}
const saveBatch = (b: Batch) => save('out/batch.json', JSON.stringify(b));
const mine = (b: Batch) => part(b, Number(need('WORKER')), Number(need('WORKERS')));

const HOLD = 'out/hold/dollars.txt';
const PAID = 'out/paid/dollars.txt';

/** What GitHub shows about this run; reading only. */
const seen = () => restCall(need('GITHUB_REPOSITORY'), need('GITHUB_TOKEN'));
const thisRun = () => Number(need('GITHUB_RUN_ID'));

/** Before the paid coder is asked: how much this job may use at most. The workflow names a step after it. */
async function roundHold(): Promise<void> {
  const { coder } = openProduct(PRODUCT).config;
  output(`paid=${!!coder}`);
  if (!coder) return;
  const most = moneyText(await mayPay(seen(), PRODUCT, thisRun(), need('ROUND'), coder.dollars));
  save(HOLD, most);
  save(PAID, moneyText(0));
  output(`dollars=${most}`);
}

/** The model that codes: the paid one of the settings, up to what was set aside for this job, or the free ones. Never both. */
async function coderOf(): Promise<Net> {
  const { coder } = openProduct(PRODUCT).config;
  if (!coder) return net(need('GEMINI_API_KEY'));
  const sign = signOf(process.env['CLAUDE_SIGN']);
  if (!sign) throw new Error('the organisation does not name how to sign in to Claude: ANTHROPIC_FEDERATION_RULE_ID, ANTHROPIC_ORGANIZATION_ID, ANTHROPIC_SERVICE_ACCOUNT_ID and ANTHROPIC_WORKSPACE_ID');
  const keep = (dollars: number) => { // in one step, so that a job that is stopped here leaves a whole number behind
    save(`${PAID}.new`, moneyText(dollars));
    renameSync(`${PAID}.new`, PAID);
  };
  const paid = claude(coder.model, sign, { url: need('ACTIONS_ID_TOKEN_REQUEST_URL'), token: need('ACTIONS_ID_TOKEN_REQUEST_TOKEN') }, Number(readFileSync(HOLD, 'utf8')), undefined, undefined, undefined, keep);
  await paid.ready();
  return { ...net(''), claude: paid };
}

/** Does an earlier round of this run still go live? */
async function goesLive(a: App): Promise<boolean> {
  const id = a.run.split('/').at(-1);
  for (let page = 1; ; page++) {
    const { jobs } = await a.actions<{ jobs: { name: string; status: string }[] }>('GET', `/actions/runs/${id}/jobs?per_page=100&page=${page}`);
    if (jobs.some((j) => j.name.startsWith('Go live') && j.status !== 'completed')) return true;
    if (jobs.length < 100) return false;
  }
}

/** A machine that GitHub took away leaves its answers to the next try. When none of a try answered, the fault is the line's. */
export function machinesAnswered(files: string[], mark: number): boolean {
  const of = (part: string) => files.some((f) => f.includes(`-${mark - 1}-${part}`));
  return mark < 2 || !of('a') || of('b-');
}

async function roundCode(): Promise<void> {
  const b = readBatch();
  if (!machinesAnswered(readdirSync('in'), Number(need('TRY')))) throw new Error('no test machine of the try before gave a result, so nothing more is asked');
  const coder = await coderOf();
  const mark = need('TRY');
  try {
    const { batch, quota } = await codeAll(PRODUCT, b, coder, coder.claude ? 300 : 5000, mark === '6');
    saveBatch(batch);
    output(`answered=${batch.starts.some((s) => s.result === 'reviewed' && s.answer !== undefined)}`);
    if (quota) console.log('::warning::The limit of the model is used up. What is finished goes live.');
  } finally {
    if (coder.claude) {
      const { requests, input, output: out, dollars } = coder.claude.used;
      console.log(`::notice title=Paid coder::${coder.claude.model}: ${requests} answers, ${input} tokens in, ${out} out, $${dollars.toFixed(3)}`);
    }
  }
}

/** The jobs of a round that hold no key, and the one that holds only the model's. */
async function roundStation(command: string): Promise<boolean> {
  if (command === 'round-review') {
    if (need('WORKER') === '0') soundStart(PRODUCT, readBatch());
    saveBatch(await reviewAll(PRODUCT, mine(readBatch(true))));
  }
  else if (command === 'round-test') saveBatch(await testAll(PRODUCT, mine(readBatch(true)), readBatch(true)));
  else if (command === 'round-group') saveBatch(testGroup(PRODUCT, readBatch(), () => 335 - process.uptime() / 60, saveBatch)); // the job ends after 350 minutes
  else if (command === 'round-hold') await roundHold();
  else if (command === 'round-held') await standsThere(seen(), thisRun(), Number(need('GITHUB_RUN_ATTEMPT')), readFileSync(HOLD, 'utf8').trim());
  else if (command === 'round-code') await roundCode();
  else return false;
  return true;
}

async function withoutKey(command: string, arg = ''): Promise<boolean> {
  if (await roundStation(command)) return true;
  if (STATIONS[command]) {
    const start = readStart();
    if (!start) throw new Error(`no start: ${START}`);
    saveStart(await STATIONS[command](start));
  } else if (command === 'install') {
    const { install } = openProduct(PRODUCT).config.commands;
    const done = install ? productCommand(PRODUCT, install) : { ok: true, log: 'nothing to install' };
    console.log(done.log.split('\n').slice(-5).join('\n'));
    if (!done.ok) throw new Error('the product does not install');
  } else if (command === 'tests') {
    // `tests <backlog.json>[:ID,ID]`, started in the product: may the waiting tests decide on the work of the coder?
    const [path, ids] = arg.split(':');
    const { tickets } = JSON.parse(readFileSync(path!, 'utf8')) as { tickets: BacklogTicket[] };
    const judged = reviewWaiting('.', tickets.filter((t) => !ids || ids.split(',').includes(t.ticket_id)));
    for (const [id, faults] of judged) console.log(faults.length ? faults.map((f) => `${id}: ${f}`).join('\n') : `${id}: ready`);
    if ([...judged.values()].some((f) => f.length)) process.exitCode = 1;
  } else if (command === 'breaks') {
    // `breaks <check>`, started in the product with a solution as the last commit: which faults does the check not notice?
    const { tried, missed } = breakIt('.', 'HEAD~1', { create: [arg], change: [], divide: [] }, 60, 10);
    console.log(`${missed.map((m) => `not noticed: ${m}\n`).join('')}${tried} faults made, ${missed.length} not noticed`);
  } else if (command === 'pr-test') {
    pullTest(arg);
  } else if (command === 'pr-ticket') {
    const branch = /^line\/(undo-|group-|back-)?([\da-f-]+)$/.exec(arg);
    if (!branch) throw new Error(`not a branch of the line: ${arg}`);
    const gh = restGitHub(need('GITHUB_REPOSITORY'), need('GITHUB_TOKEN'));
    const several = branch[1] === 'group-' || branch[1] === 'back-';
    const numbers = several ? [...need('PULL_BODY').matchAll(/^Closes #(\d+)$/gm)].map((m) => Number(m[1])) : [Number(branch[2])];
    const body: string[] = [];
    for (const n of numbers) body.push((await gh.getIssue(n)).body);
    save('work/ticket.json', JSON.stringify({ body, undone: branch[1] === 'undo-' || branch[1] === 'back-' }));
  } else if (command === 'live') {
    const call = restCall(need('GITHUB_REPOSITORY'), need('GITHUB_TOKEN'));
    const { live } = openProduct(PRODUCT).config;
    if (!live || !deploys(await changesAt(call, arg), live)) {
      console.log('nothing is deployed by this change; the next normal run uses it');
      return true;
    }
    const state = async () => deployState((await call<{ check_runs: { name: string; status: string; conclusion: string | null }[] }>('GET', `/commits/${arg}/check-runs?per_page=100`)).check_runs, live.deploy);
    const found = await checkLive(live, state, () => pageFaults(live), (ms) => new Promise((r) => setTimeout(r, ms)));
    save('work/faults.json', JSON.stringify(found.faults));
    console.log(found.live ? 'live, and every main page opens' : found.faults.join('\n'));
  } else return false;
  return true;
}

export async function main([command = '', arg]: string[]) {
  if (await withoutKey(command, arg)) return;
  const repository = need('GITHUB_REPOSITORY');
  const own = command.startsWith('round-') ? await appKey(need('APP_CLIENT_ID'), need('APP_PRIVATE_KEY'), repository) : undefined;
  const token = own ? '' : need('APP_TOKEN');
  const send = own && patientFetch(own.fetch);
  const gh = restGitHub(repository, token, send);
  const login = own?.login ?? need('APP_LOGIN');
  const accounts = loadAccounts(readFileSync(need('LINE_ACCOUNTS'), 'utf8'));
  const app: App = {
    gh, login, accounts, call: restCall(repository, token, send), actions: restCall(repository, process.env['GITHUB_TOKEN'] ?? ''), owner: repository.split('/')[0]!, switches: switchesFrom(process.env),
    run: `https://github.com/${repository}/actions/runs/${process.env['GITHUB_RUN_ID'] ?? ''}`,
  };

  const numbers = (text: string) => [...new Set(text.split(/\s+/).filter(Boolean).map(Number))];
  const summary = (lines: string[]) => {
    console.log(lines.join('\n'));
    if (process.env['GITHUB_STEP_SUMMARY']) appendFileSync(process.env['GITHUB_STEP_SUMMARY'], `${lines.join('\n')}\n`);
  };
  if (command === 'round-lost') {
    const lost = Number(need('ROUND')) === 1 ? await lostRound(app) : undefined;
    output(`run=${lost?.run ?? ''}`);
    output(`round=${lost?.round ?? ''}`);
  } else if (command === 'round-take-over') {
    const lost = `${need('LOST_RUN')}/${need('LOST_ROUND')}`;
    // `round-open` settles it from the list. Only a version before 29 Dec 2026 set nothing aside.
    if (ofOldRound() && !isOpen(PRODUCT, lost)) writeSpent(PRODUCT, lost, ofOldRound());
    const kept = await takeOver(app, PRODUCT, readBatch());
    summary([`Round ${need('LOST_ROUND')} of run ${need('LOST_RUN')} was cut off. ${kept.length} answers that had passed are tested again without asking the coder${kept.length ? `: ${kept.map((n) => `#${n}`).join(' ')}` : ''}.`]);
  } else if (command === 'round-open') {
    await mayRun(app.call, openProduct(PRODUCT).config);
    // Between two rounds of a run the issues stay as they are: an answer to an older text would be dropped.
    const backlog = resolve(PRODUCT, openProduct(PRODUCT).config.spec ?? '.spec-engine', '03_BACKLOG.json');
    if (Number(need('ROUND')) === 1 && existsSync(backlog)) {
      const { tickets } = JSON.parse(readFileSync(backlog, 'utf8')) as { tickets: BacklogTicket[] };
      const { texts, added, removed } = await alignIssues(gh, tickets, login);
      summary([`The issues say what the backlog says: ${texts} texts changed, ${added} links added, ${removed} removed.`]);
    }
    const { coder } = openProduct(PRODUCT).config;
    if (coder) {
      await neverPaid(app.call, app.actions, PRODUCT, login, thisRun());
      summary(await settle(app.actions, PRODUCT));
    }
    const first = process.env['FIRST'] || undefined; // a trial with a few issues
    if (first !== undefined && !/^[1-9]\d*$/.test(first)) throw new Error(`"first" is a number of issues, not "${first}"`);
    const open = () => openRound(app, PRODUCT, numbers(need('ISSUES')), first === undefined ? undefined : Number(first));
    let { batch, held } = await open();
    // An earlier round still goes live beside this one. When nothing can be written, what comes back from there can.
    for (let i = 0; !batch.starts.length && i < 100; i++) {
      await new Promise((r) => setTimeout(r, i ? 180_000 : 60_000));
      if (!(await goesLive(app))) break;
      ({ batch, held } = await open());
    }
    if (coder && batch.starts.length) setAside(PRODUCT, `${thisRun()}/${need('ROUND')}`, coder.dollars);
    saveBatch(batch);
    const workers = Math.min(16, Math.ceil(batch.starts.length / 8));
    output(`base=${batch.base}`);
    output(`workers=${workers}`);
    output(`list=${JSON.stringify([...Array(workers).keys()])}`);
    summary(openText(repository, process.env['ROUND'] ?? '', batch.starts.length, held));
  } else if (command === 'round-close') {
    const name = `${thisRun()}/${need('ROUND')}`;
    const cost = isOpen(PRODUCT, name) ? ((await askedIn(app.actions, thisRun())).get(Number(need('ROUND'))) ?? 0) : undefined;
    const paid = cost === undefined ? [] : [`Paid for the coder: $${cost.toFixed(2)} in this round, $${writeSpent(PRODUCT, name, cost).toFixed(2)} in all`];
    const last = readBatch();
    const { written, left } = await closeRound(app, PRODUCT, last);
    let coder: string[];
    try {
      coder = lastText(addEnded(PRODUCT, endedIn(last.starts, written)));
    } catch (e) {
      coder = [`The count over the last issues failed: ${(e as Error).message}`]; // the round is saved; a count never makes it red
    }
    summary([...closeText(written, left), ...paid, '', ...scoreText(scoreOf()), ...coder]);
  } else if (command === 'round-land') {
    await mayRun(app.call, openProduct(PRODUCT).config);
    const done = await land(app, PRODUCT, { wait: (ms) => new Promise((r) => setTimeout(r, ms)), pages: pageFaults, minutes: LANDING, sparing: process.env['SPARING'] === 'true', issues: numbers(process.env['ISSUES'] ?? ''), left: () => 350 - process.uptime() / 60 });
    summary(landText(done));
  } else if (command === 'round-left' || command === 'round-report') {
    const { done, open } = await report(app, PRODUCT, numbers(need('ISSUES')));
    output(`left=${open.map((o) => o.issue).join(' ')}`);
    summary(leftText(done, open, process.env['LEFT_OUT']?.split(/\s+/).filter(Boolean)));
    if (command === 'round-report' && open.length) process.exitCode = 1;
  } else if (command === 'lessons') {
    // `lessons <folder with the saved batches of a run>`: why tries failed, grouped by script. The architect answers the groups.
    const lessons = learn(readRun(arg!));
    const name = `run ${process.env['GITHUB_RUN_ID'] ?? arg}`;
    const text = lessonsText(lessons, name);
    save('work/lessons.md', text);
    save('work/lessons.json', `${JSON.stringify(lessons, null, 1)}\n`);
    summary([text]);
    await tellArchitect(gh, login, lessons, answered(readFileSync(new URL('../../LESSONS.md', import.meta.url), 'utf8')), name);
  } else if (command === 'plan') {
    const config = loadConfig(readFileSync('.assembly/config.json', 'utf8'));
    const backlog = closedBacklog(arg!);
    const plan = planOf(backlog.tickets, { done: await doneTickets(gh, login), first: config.first ?? [], agreed: (path) => isAgreed(path, existsSync) });
    save('work/plan.json', `${JSON.stringify(plan, null, 1)}\n`);
    console.log(renderPlan(plan));
  } else if (command === 'workflow') {
    const config = loadConfig(readFileSync('.assembly/config.json', 'utf8'));
    // `workflow <backlog.json>[:name,name]`: a part of the backlog, by issues or modules, with everything these wait for (LIFECYCLE.md, step 2, point 12).
    const [path, ...rest] = arg!.split(':');
    const names = rest.length ? rest.join(':').split(',').map((n) => n.trim()).filter(Boolean) : undefined;
    if (names && !names.length) throw new Error('a part of the backlog needs at least one issue or module after the colon');
    const whole = closedBacklog(path!).tickets;
    if ((await gh.listIssues()).some((i) => i.title === LEARN && i.author === login && !i.closed)) throw new Error(`the issue "${LEARN}" is still open: its causes get their answers first`);
    const live = await doneTickets(gh, login);
    const tickets = partOf(whole, names, live);
    const left = whole.filter((t) => !live.has(t.ticket_id) && !tickets.includes(t)).map((t) => t.ticket_id);
    const done = new Set([...live, ...left]);
    if (tickets.every((t) => live.has(t.ticket_id))) throw new Error('every issue of this part is live already');
    const bare = withoutCheck(tickets.filter((t) => !live.has(t.ticket_id)));
    if (bare.length) throw new Error(`${bare.length} issues have scenarios and name no check, so nothing could decide on their code (docs/runbook.md, "Adding checks after the import"):\n${bare.join(' ')}`);
    const missing = missingTests(tickets, live, existsSync);
    if (missing.length) throw new Error(`${missing.length} tests are not written yet:\n${missing.join('\n')}`);
    const unfit = unfitTests(whole, done, existsSync, (path) => readFileSync(path, 'utf8'));
    if (unfit.lacks.length) throw new Error(`${unfit.lacks.length} tests no answer can pass:\n${unfit.lacks.join('\n')}`);
    if (unfit.early.length) console.log(`${unfit.early.length} tests name a file that only a later issue writes. In a note that is right, a check may not read it:\n${unfit.early.join('\n')}\n`);
    const text = (path: string) => readFileSync(path, 'utf8');
    const large = grownTooLarge(tickets, done, openProduct('.').design.generated, existsSync, text, sizeIn('.'));
    if (large.length) throw new Error(`${large.length} times an issue is over a limit of size on the product of today, so it has to be divided again:\n${large.join('\n')}`);
    const { unordered, lost } = clashes(tickets, done, existsSync, text, (id, file) => writtenOnto('.', id, file)?.text);
    if (unordered.length) throw new Error(`${unordered.length} times two ready answers hold the same file in no order:\n${unordered.join('\n')}`);
    if (lost.length) console.log(`${lost.length} times a later ready answer takes away what an earlier one adds. Unless that is meant, correct the later one:\n${lost.join('\n')}\n`);
    const plan = planOf(whole, { done, first: config.first ?? [], agreed: (path) => isAgreed(path, existsSync) });
    const numbers = Object.fromEntries((await gh.listIssues()).filter((i) => i.author === login && taskOf(i.body)).map((i) => [taskOf(i.body)!, i.number]));
    const python = existsSync('.python-version') ? readFileSync('.python-version', 'utf8').trim() : undefined;
    save('.github/workflows/build.yml', buildWorkflow(need('LINE_VERSION'), plan, numbers, python, config.coder !== undefined, left));
    save(PICTURE, pictureWorkflow(need('LINE_VERSION')));
    save(PLAN, hierarchyText(plan, new Map(whole.map((x) => [x.ticket_id, x.title])), numbers, left));
    // Only a free limit starts again by itself. More money is the owner's decision.
    if (config.coder) rmSync('.github/workflows/build-go-on.yml', { force: true });
    else save('.github/workflows/build-go-on.yml', resumeWorkflow());
    console.log(renderPlan(plan, left));
  } else if (command === 'pick') {
    const start = await pick(app, arg ? Number(arg) : undefined);
    if (start) saveStart(start);
    output(`ticket=${start?.issue ?? ''}`);
    console.log(start ? `#${start.issue}: ${start.title}` : 'nothing to start');
  } else if (command === 'finish') {
    await finish(app, readStart(), Number(arg));
    await updateBoard(app, repository);
  } else if (command === 'pulls') {
    let merged = await lookAtPulls(app, (head) => (process.env['HEAD_SHA'] === head ? failedFile(FAILED)() : undefined));
    // GitHub skips most of its own scheduled runs, so the end of any workflow the settings name is a clock as well.
    const clock = ['schedule', 'workflow_run'].includes(process.env['GITHUB_EVENT_NAME'] ?? '');
    if (clock && !merged) {
      merged = await lostLiveCheck(app);
      if (process.env['GITHUB_EVENT_NAME'] === 'workflow_run' && !app.switches.stopped) await again(app); // a schedule starts by itself
    }
    if (merged) save('work/merged.json', JSON.stringify(merged));
    if (merged || clock) await updateBoard(app, repository);
    output(`merge=${merged?.merge ?? ''}`);
  } else if (command === 'after-live') {
    await afterLive(app, JSON.parse(readFileSync('work/merged.json', 'utf8')) as Merged, existsSync('work/faults.json') ? (JSON.parse(readFileSync('work/faults.json', 'utf8')) as string[]) : []);
    await updateBoard(app, repository);
  } else if (command === 'reading') {
    // With a paid coder in the settings no free model is asked for anything.
    console.log((await settings(app, 'main')).config.coder ? 'not needed' : await reading(app, Number(arg), net(need('GEMINI_API_KEY'))));
  } else if (command === 'undo') {
    await undoTicket(app, await gh.getIssue(Number(arg)), await mergeOf(app, Number(arg)), `Undo was started by hand: ${app.run}`, false);
  } else if (command === 'corrected') {
    for (const n of (arg ?? '').split(/\s+/).filter(Boolean)) await corrected(app, Number(n));
  } else if (command === 'import' && arg) {
    const backlog = closedBacklog(arg);
    const result = await importBacklog(gh, backlog.tickets, login, undefined, process.env['ISSUE_TYPE']);
    output(`created=${result.created.length}`);
    output(`remaining=${result.remaining.length}`);
  } else if (command === 'links' && arg) {
    // `links <backlog.json>`: GitHub shows on every open issue what it waits for, as the backlog says.
    const { added, removed } = await setLinks(gh, (JSON.parse(readFileSync(arg, 'utf8')) as { tickets: BacklogTicket[] }).tickets, login);
    output(`added=${added}`);
    output(`removed=${removed}`);
  } else {
    throw new Error('usage: pick [issue] | review | rework | code | apply | test | finish <issue> | pr-ticket <branch> | pr-test <name> | pulls | live <commit> | after-live | reading <pull request> | undo <issue> | corrected <issue> | import <backlog.json> | links <backlog.json> | plan <backlog.json> | workflow <backlog.json> | round-...');
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main(process.argv.slice(2));
