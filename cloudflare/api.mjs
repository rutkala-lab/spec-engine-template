// The calls to Cloudflare. With `check` nothing is written: a call that would write is noted and answered with its body.
const API = 'https://api.cloudflare.com/client/v4';
const AGAIN = [429, 500, 502, 503, 504];

export function connect({ token, check = false, fetch = globalThis.fetch, wait = 2000 }) {
  const writes = [];

  async function ask(method, path, body) {
    for (let attempt = 1; ; attempt++) {
      let response;
      let answer;
      try {
        response = await fetch(API + path, {
          method,
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(60_000),
        });
        answer = await response.json().catch(() => null);
      } catch (error) {
        response = { status: 'no answer', reason: error.message };
      }
      // Only questions are asked again: a write whose answer got lost may have been done.
      if (method === 'GET' && attempt < 4 && (AGAIN.includes(response.status) || response.reason)) {
        await new Promise((done) => setTimeout(done, wait * attempt));
        continue;
      }
      return { status: response.status, answer, reason: response.reason };
    }
  }

  function fail(method, path, { status, answer, reason }) {
    const errors = (answer?.errors ?? []).map((e) => `${e.code} ${e.message}`).join('; ');
    throw new Error(`${method} ${path}: ${status} ${errors || reason || 'no reason given'}`);
  }

  // "Not there" is one thing, "could not route to it" (7000, 7003) another: a wrong number of the account.
  const missing = ({ status, answer }) => status === 404 && !(answer?.errors ?? []).some((e) => [7000, 7003].includes(e.code));

  /** One thing; null when it does not exist. */
  async function get(path) {
    const said = await ask('GET', path);
    if (missing(said)) return null;
    if (!said.answer?.success) fail('GET', path, said);
    return said.answer.result;
  }

  /** All things of a list, page after page. */
  async function list(path) {
    const all = [];
    for (let page = 1; ; page++) {
      const asked = `${path}${path.includes('?') ? '&' : '?'}page=${page}`;
      const said = await ask('GET', asked);
      // While only checking, the project that would be made is not there yet.
      if (check && missing(said)) return all;
      if (!said.answer?.success) fail('GET', asked, said);
      all.push(...(said.answer.result ?? []));
      if (page >= (said.answer.result_info?.total_pages ?? 1)) return all;
    }
  }

  async function write(method, path, body) {
    writes.push({ method, path, body });
    if (check) return { ...body };
    const said = await ask(method, path, body);
    if (!said.answer?.success) fail(method, path, said);
    return said.answer.result;
  }

  return { get, list, write, writes, check };
}
