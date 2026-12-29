// A site has one way to go live: the deploy of its own workflow. A Git connection at Cloudflare is a second one. It
// publishes every push by itself, for a Pages project without a build command the files of the repository as they are.
const MENU = 'Cloudflare dashboard, Workers & Pages,';

function ofPages(project) {
  const { type, config } = project.source ?? {};
  if (!config || config.deployments_enabled === false) return [];
  const from = `${type ?? 'Git'} repository ${config.owner}/${config.repo_name}`;
  const at = `${MENU} ${project.name}, Settings, Build, Branch control:`;
  const ways = [];
  if (config.production_deployments_enabled !== false) {
    ways.push({ kind: 'production', text: `Cloudflare also publishes every push to ${config.production_branch ?? 'the production branch'} of the ${from} as the live site. Switch it off: ${at} turn off "Enable automatic production branch deployments"` });
  }
  if ((config.preview_deployment_setting ?? 'all') !== 'none') {
    ways.push({ kind: 'preview', text: `Cloudflare also publishes pushes to other branches of the ${from} as previews. Switch it off: ${at} set "Preview branch" to None` });
  }
  return ways;
}

function ofWorker(name, build) {
  const repo = build?.git_repository;
  if (!repo) return [];
  const from = `${repo.provider_type ?? 'Git'} repository ${repo.provider_account_name}/${repo.repo_name}`;
  const off = `Switch it off: ${MENU} ${name}, Settings, Builds, Disconnect`;
  const ways = [];
  // "wrangler versions upload" stores a version and does not put it online.
  if (!/\bversions\s+upload\b/.test(build.production_settings?.deploy_command ?? '')) {
    ways.push({ kind: 'production', text: `Cloudflare also builds and deploys every push to ${repo.branch ?? 'the production branch'} of the ${from}. ${off}` });
  }
  if (build.previews_enabled) ways.push({ kind: 'preview', text: `Cloudflare also builds previews of other branches of the ${from}. ${off}` });
  return ways;
}

/** `project` is the Pages project as Cloudflare holds it, or `worker` its Worker. Reads only. */
export async function otherWays({ api, a, project, worker }) {
  if (project) return ofPages(project);
  if (!worker || worker.id === '(new)') return [];
  try {
    return ofWorker(worker.name, await api.get(`${a}/builds/workers/${worker.id}`));
  } catch (error) {
    return [{ kind: 'unknown', text: `could not look whether a Git connection deploys ${worker.name} too (${error.message}). Look by hand: ${MENU} ${worker.name}, Settings, Builds. The key needs Workers Builds Configuration: read, and Cloudflare takes only a key of a user for this` }];
  }
}
