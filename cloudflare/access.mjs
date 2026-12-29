// The sign-in: a one-time code by e-mail, one rule for people, one for the keys of programs, one application.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plain = (email) => email.trim().toLowerCase();
const peopleOf = (rule) => (rule?.include ?? []).map((who) => who.email?.email).filter(Boolean);

function only(things, name, what) {
  const found = things.filter((thing) => thing.name === name);
  if (found.length > 1) throw new Error(`there are ${found.length} ${what} named "${name}"; delete the ones not in use by hand`);
  return found[0];
}

/** The addresses of a Pages project, or the Worker itself, which covers all its addresses and previews. */
function destinations({ hosts, workerId, open = [] }) {
  const overrides = open.length ? { overrides: open.map((path_pattern) => ({ path_pattern, behavior: 'public' })) } : {};
  if (workerId) return [{ type: 'worker', worker_id: workerId, ...overrides }];
  return hosts.map((uri) => ({ type: 'public', uri, ...overrides }));
}
const shown = (list = []) =>
  list
    .map((d) => [d.type ?? 'public', d.uri ?? d.worker_id, (d.overrides ?? []).map((o) => `${o.path_pattern} ${o.behavior}`).sort()])
    .map((d) => JSON.stringify(d))
    .sort();

/** For a preview: the application has to exist and to cover it, because a preview without a sign-in must not exist. */
export async function existingAccess({ api, a, settings, target }) {
  const app = only(await api.list(`${a}/access/apps`), settings.app, 'applications');
  const covered = shown(app?.destinations).map((d) => JSON.parse(d)[1]);
  const wanted = target.workerId ? [target.workerId] : target.hosts;
  if (!app || !wanted.every((address) => covered.includes(address)) || !(app.policies ?? []).length) {
    throw new Error(`the sign-in "${settings.app}" does not cover this site yet: put the main branch online first`);
  }
  return app;
}

async function identity({ api, a, say }) {
  const ways = await api.list(`${a}/access/identity_providers`);
  const code = ways.find((way) => way.type === 'onetimepin');
  if (code) return code;
  say('sign-in', 'one-time code by e-mail added');
  return { id: '(new)', ...(await api.write('POST', `${a}/access/identity_providers`, { name: 'One-time PIN', type: 'onetimepin', config: {} })) };
}

async function rule({ api, a, say }, rules, body) {
  const now = only(rules, body.name, 'rules');
  const who = (list = []) => list.map((x) => JSON.stringify(x).toLowerCase()).sort();
  const equal = now && now.decision === body.decision && same(who(now.include), who(body.include))
    && !now.exclude?.length && !now.require?.length
    && (body.session_duration === undefined || now.session_duration === body.session_duration);
  if (equal) return now;
  say('sign-in', `rule "${body.name}" ${now ? 'changed' : 'made'}: ${body.include.length} allowed`);
  return now
    ? { ...now, ...(await api.write('PUT', `${a}/access/policies/${now.id}`, body)) }
    : { id: '(new)', ...(await api.write('POST', `${a}/access/policies`, body)) };
}

async function application(context, apps, body) {
  const { api, a, say } = context;
  const now = only(apps, body.name, 'applications');
  const equal = now
    && Object.entries(body).every(([key, value]) => {
      if (key === 'destinations') return same(shown(now.destinations), shown(value));
      if (key === 'policies') return same((now.policies ?? []).map((p) => p.id), value.map((p) => p.id));
      return same(now[key], value);
    });
  if (equal) return now;
  say('sign-in', `application "${body.name}" ${now ? 'changed' : 'made'}: ${body.destinations.map((d) => d.uri ?? 'the Worker with all its addresses').join(', ')}`);
  return now
    ? { ...now, ...(await api.write('PUT', `${a}/access/apps/${now.id}`, body)) }
    : { id: '(new)', aud: '(new)', ...(await api.write('POST', `${a}/access/apps`, body)) };
}

/** Signs everybody out of every application that has the rule. */
async function endSessions({ api, a, say }, ruleId, removed) {
  const using = (await api.list(`${a}/access/apps`)).filter((app) => (app.policies ?? []).some((p) => p.id === ruleId));
  for (const app of using) await api.write('POST', `${a}/access/apps/${app.id}/revoke_tokens`);
  say('sign-in', `${removed} account(s) removed, sessions of ${using.length} application(s) ended`);
}

export async function ensureAccess(context) {
  const { api, a, settings, env, target, say } = context;
  const session = settings.session ?? '24h';
  const emails = env.emails(settings.people.emails.env);
  const wantedIds = settings.tokens ? env.ids(settings.tokens.clientIds.env) : [];
  // Everything is read and compared before the first write.
  const rules = await api.list(`${a}/access/policies`);
  const apps = await api.list(`${a}/access/apps`);
  const tokens = wantedIds.length ? await api.list(`${a}/access/service_tokens`) : [];
  const include = wantedIds.map((id, i) => {
    const token = tokens.find((t) => t.client_id === id);
    if (!token) throw new Error(`${settings.tokens.clientIds.env}: Cloudflare knows no service token for number ${i + 1}`);
    return { service_token: { token_id: token.id } };
  });
  const way = await identity(context);

  const before = only(rules, settings.people.rule, 'rules');
  const peopleBody = {
    name: settings.people.rule,
    decision: 'allow',
    include: emails.map((email) => ({ email: { email } })),
    session_duration: session,
  };
  const now = new Set(emails.map(plain));
  const removed = peopleOf(before).filter((email) => !now.has(plain(email)));
  removed.forEach((email) => context.hide.add(email));
  const people = await rule(context, rules, peopleBody);
  try {
    const policies = [{ id: people.id, precedence: 1 }];
    if (include.length) {
      const keys = await rule(context, rules, { name: settings.tokens.rule, decision: 'non_identity', include });
      policies.push({ id: keys.id, precedence: 2 });
    } else if (settings.tokens) say('sign-in', `${settings.tokens.clientIds.env} is empty: no rule for keys`);
    const app = await application(context, apps, {
      name: settings.app,
      type: 'self_hosted',
      ...(target.hosts ? { domain: target.hosts[0] } : {}),
      destinations: destinations({ ...target, open: settings.open }),
      session_duration: session,
      allowed_idps: [way.id],
      auto_redirect_to_identity: true,
      app_launcher_visible: false,
      policies,
    });
    if (removed.length && settings.endSessions !== false) await endSessions(context, people.id, removed.length);
    else if (removed.length) say('sign-in', `${removed.length} account(s) removed; an open session lasts up to ${session}`);
    return app;
  } catch (error) {
    // The next run has to see the removal again, or old sessions would go on unnoticed.
    if (removed.length && settings.endSessions !== false && !api.check) {
      await api.write('PUT', `${a}/access/policies/${before.id}`, { ...peopleBody, include: before.include });
      throw new Error(`the accounts of before are back in the rule, because the sign-in could not be finished: ${error.message}`);
    }
    throw error;
  }
}
