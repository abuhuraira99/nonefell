import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { looksLikeN8n, readFlow } from '../packages/flowmap/src/index.ts';

/**
 * Collects n8n workflows that people published themselves under an open
 * licence, for the study in docs/study.md. n8n's own template library isn't
 * used: its robots file asks programs to stay away.
 *
 * Kept out: repositories that say they gathered files from elsewhere, forks,
 * more than eight files from one author, and flows that look the same.
 * The files stay on this computer. Only totals and the list of repositories
 * are published.
 */
const OUT = join('local', 'study');
const PER_AUTHOR = 8;
const LICENCES = [
  'mit',
  'apache-2.0',
  'cc0-1.0',
  'bsd-3-clause',
  'unlicense',
  'gpl-3.0',
  'agpl-3.0',
  'cc-by-4.0',
];
const QUERIES = [
  'topic:n8n-workflows',
  'topic:n8n-workflow',
  'topic:n8n-automation',
  'topic:n8n',
  'n8n workflow in:name,description',
];
const GATHERED =
  /\b(?:awesome|collection of|curated|collected|aggregat|scrap(?:ed|ing) from|from (?:the )?(?:web|internet|n8n\.io)|found (?:online|on)|thousands|\d{3,}\+? (?:n8n )?(?:workflows|templates|automations)|ultimate|all n8n|mirror|backup of|library of)\b/i;

const gh = (path: string): unknown =>
  JSON.parse(
    execFileSync('gh', ['api', path], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  );
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Repo {
  full_name: string;
  description: string | null;
  fork: boolean;
  default_branch: string;
  license: { spdx_id: string } | null;
  owner: { login: string };
}

mkdirSync(join(OUT, 'files'), { recursive: true });
const repos = new Map<string, Repo>();
for (const q of QUERIES) {
  for (const licence of LICENCES) {
    for (let page = 1; page <= 3; page += 1) {
      const found = gh(
        `search/repositories?q=${encodeURIComponent(`${q} license:${licence} fork:false`)}&per_page=100&page=${page}`,
      ) as { items: Repo[]; total_count: number };
      for (const r of found.items) repos.set(r.full_name, r);
      await pause(2_200);
      if (found.items.length < 100) break;
    }
  }
}
console.log(repos.size, 'repositories');

const listFile = join(OUT, 'sources.json');
const done = existsSync(listFile)
  ? (JSON.parse(readFileSync(listFile, 'utf8')) as {
      repo: string;
      licence: string;
      commit: string;
      files: number;
    }[])
  : [];
const shapes = new Set<string>();
const perAuthor = new Map<string, number>();
let kept = 0;
let gathered = 0;
for (const r of [...repos.values()].sort((a, b) => (a.full_name < b.full_name ? -1 : 1))) {
  if (GATHERED.test(`${r.full_name} ${r.description ?? ''}`)) {
    gathered += 1;
    continue;
  }
  if ((perAuthor.get(r.owner.login) ?? 0) >= PER_AUTHOR) continue;
  try {
    const tree = gh(`repos/${r.full_name}/git/trees/${r.default_branch}?recursive=1`) as {
      sha: string;
      truncated: boolean;
      tree: { path: string; type: string; size?: number; sha: string }[];
    };
    const files = tree.tree.filter(
      (f) =>
        f.type === 'blob' &&
        f.path.endsWith('.json') &&
        !/package|tsconfig|node_modules|\.vscode|manifest|composer|credentials/i.test(f.path) &&
        (f.size ?? 0) > 400 &&
        (f.size ?? 0) < 600_000,
    );
    // A repository with hundreds of flows is a collection, whatever it says.
    if (files.length === 0 || files.length > 150 || tree.truncated) continue;
    const readme = tree.tree.find((f) => /^readme(?:\.\w+)?$/i.test(f.path));
    if (readme) {
      const text = Buffer.from(
        (gh(`repos/${r.full_name}/git/blobs/${readme.sha}`) as { content: string }).content,
        'base64',
      ).toString('utf8');
      if (
        /found (?:online|on the (?:web|internet))|collected from|gathered from|(?:from|via) (?:the )?n8n(?:\.io)?(?:'s)? (?:template|workflow|community|librar)|not (?:my|our) (?:own )?work|credits? (?:to|go to) (?:the )?original/i.test(
          text,
        )
      ) {
        gathered += 1;
        continue;
      }
    }
    let used = 0;
    for (const f of files) {
      if ((perAuthor.get(r.owner.login) ?? 0) >= PER_AUTHOR) break;
      const text = Buffer.from(
        (gh(`repos/${r.full_name}/git/blobs/${f.sha}`) as { content: string }).content,
        'base64',
      ).toString('utf8');
      let flow: unknown;
      try {
        flow = JSON.parse(text);
      } catch {
        continue;
      }
      if (!looksLikeN8n(flow)) continue;
      const map = readFlow(flow);
      if (map.steps.length < 3 || map.links.length < 2) continue;
      const shape = createHash('sha256')
        .update(JSON.stringify([map.steps.map((s) => s.type).sort(), map.links.length]))
        .digest('hex')
        .slice(0, 24);
      if (shapes.has(shape)) continue;
      shapes.add(shape);
      writeFileSync(
        join(OUT, 'files', `${String(kept + 1).padStart(4, '0')}.json`),
        JSON.stringify(flow),
      );
      kept += 1;
      used += 1;
      perAuthor.set(r.owner.login, (perAuthor.get(r.owner.login) ?? 0) + 1);
    }
    if (used > 0) {
      done.push({
        repo: r.full_name,
        licence: r.license?.spdx_id ?? '',
        commit: tree.sha,
        files: used,
      });
      writeFileSync(listFile, JSON.stringify(done, null, 1));
    }
    if (kept > 0 && used > 0 && done.length % 10 === 0)
      console.log(kept, 'flows from', done.length, 'repositories');
  } catch {
    // Empty, renamed or removed since the search.
  }
  await pause(300);
}
writeFileSync(
  join(OUT, 'summary.json'),
  JSON.stringify({
    seen: repos.size,
    gathered,
    used: done.length,
    flows: kept,
    authors: perAuthor.size,
    at: new Date().toISOString().slice(0, 10),
  }),
);
console.log(
  'done',
  kept,
  'flows,',
  done.length,
  'repositories,',
  perAuthor.size,
  'authors,',
  gathered,
  'left out as gathered',
);
