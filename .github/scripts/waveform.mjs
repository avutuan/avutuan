// Draws the last four years of commits as an audio waveform, one bar per week.
// Counts commits on the default branch of public repos and of the user's own private repos.
// Usage: COMMITS_TOKEN=... node waveform.mjs <login> <output dir>
// This runs in a public repo, so its logs are public: never print repo names or raw API errors.
import { mkdir, writeFile } from 'node:fs/promises';

const [login, outDir] = process.argv.slice(2);
const token = process.env.COMMITS_TOKEN;
if (!login || !outDir || !token) throw new Error('Need a login, an output dir and COMMITS_TOKEN');

const DAY = 86_400_000;
const WEEKS = 208;
const LOOP_SECONDS = 16;
const THEMES = {
  light: { bar: '#c2410c', hit: '#1f2328', text: '#59636e', line: '#d1d9e0' },
  dark: { bar: '#f97316', hit: '#ffffff', text: '#9198a1', line: '#3d444d' },
};

// Weeks start on Sunday (UTC), like the calendar on the profile page.
const now = new Date();
const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
const thisSunday = today - now.getUTCDay() * DAY;
const start = thisSunday - (WEEKS - 1) * 7 * DAY;

async function graphql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'User-Agent': 'commit-waveform' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub API ${res.status} ${(body.errors ?? []).map((e) => e.type).join(' ')}`);
  return body.data;
}

const repos = new Map();
const addRepo = (r) => {
  if (!r.isPrivate || r.owner.login.toLowerCase() === login.toLowerCase()) repos.set(r.id, r);
};
const REPO = 'id isPrivate owner { login }';

const { user } = await graphql('query($login: String!) { user(login: $login) { id contributionsCollection { contributionYears } } }', { login });

for (let after = null, more = true; more; ) {
  const page = (await graphql(`query($login: String!, $after: String) { user(login: $login) {
    repositories(ownerAffiliations: OWNER, first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${REPO} } }
  } }`, { login, after })).user.repositories;
  page.nodes.forEach(addRepo);
  more = page.pageInfo.hasNextPage;
  after = page.pageInfo.endCursor;
}
// Without this, a token that lost its access would quietly shrink the graph.
if (![...repos.values()].some((r) => r.isPrivate)) throw new Error('COMMITS_TOKEN cannot see any private repos');

// Other people's repos, from each year of the contribution history.
const byYear = await graphql(`query($login: String!) { user(login: $login) { ${user.contributionsCollection.contributionYears.map((y) => `
  y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") {
    commitContributionsByRepository(maxRepositories: 100) { repository { ${REPO} } }
  }`).join('')} } }`, { login });
for (const { commitContributionsByRepository } of Object.values(byYear.user))
  for (const { repository } of commitContributionsByRepository) addRepo(repository);

// Keyed by commit hash, so a commit that is also in a fork counts once.
const commits = new Map();
async function readCommits(id) {
  for (let after = null, more = true; more; ) {
    const { node } = await graphql(`query($id: ID!, $author: ID!, $after: String) { node(id: $id) { ... on Repository {
      defaultBranchRef { target { ... on Commit { history(first: 100, after: $after, author: { id: $author }) {
        pageInfo { hasNextPage endCursor } nodes { oid authoredDate }
      } } } }
    } } }`, { id, author: user.id, after });
    const history = node.defaultBranchRef?.target.history;
    if (!history) return; // empty repo
    for (const c of history.nodes) commits.set(c.oid, Date.parse(c.authoredDate));
    more = history.pageInfo.hasNextPage;
    after = history.pageInfo.endCursor;
  }
}
const queue = [...repos.keys()];
await Promise.all(Array.from({ length: 6 }, async () => {
  while (queue.length) await readCommits(queue.pop());
}));

const counts = Array(WEEKS).fill(0);
const perYear = new Map();
for (const date of commits.values()) {
  const year = new Date(date).getUTCFullYear();
  perYear.set(year, (perYear.get(year) ?? 0) + 1);
  const i = Math.floor((date - start) / (7 * DAY));
  if (i >= 0 && i < WEEKS) counts[i]++;
}
const total = commits.size;
const peak = Math.max(...counts, 1);

const W = 840, H = 264, MID = 128, AMP = 72, PITCH = W / WEEKS, BAR = 2.8;
const x = (i) => i * PITCH + (PITCH - BAR) / 2;

function svg({ bar, hit, text, line }) {
  // Square root, so one huge week doesn't flatten all the others.
  const bars = counts.map((count, i) => {
    const half = Math.max(1, Math.sqrt(count / peak) * AMP);
    const delay = ((i / WEEKS) * LOOP_SECONDS).toFixed(2);
    return `<rect class="${count ? 'b' : 'q'}" x="${x(i).toFixed(2)}" y="${(MID - half).toFixed(1)}" width="${BAR}" height="${(half * 2).toFixed(1)}" rx="${count ? 1.4 : 1}"${count ? ` style="animation-delay:${delay}s"` : ''}/>`;
  });
  const years = [];
  for (let y = new Date(start).getUTCFullYear(); y <= now.getUTCFullYear(); y++) {
    const xOf = (year) => Math.max(0, ((Date.UTC(year, 0, 1) - start) / (WEEKS * 7 * DAY)) * W);
    // Skip a year whose label would run into the next one or off the edge.
    if (Math.min(xOf(y + 1), W) - xOf(y) < 40) continue;
    years.push(`<text x="${xOf(y).toFixed(1)}" y="228">${y}</text><text class="n" x="${xOf(y).toFixed(1)}" y="252">${perYear.get(y) ?? 0}</text>`);
  }
  const totalText = total.toLocaleString('en-US');
  const since = Math.min(...perYear.keys());
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${totalText} commits since ${since}. The last four years are drawn as a waveform with one bar per week.">
<style>
text{font:16px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;fill:${text}}
.b{fill:${bar};transform-box:fill-box;transform-origin:center;animation:hit ${LOOP_SECONDS}s linear infinite}
.n{fill:${hit};font-weight:600}
.big{font-size:32px}
.q{fill:${line}}
.head{fill:${hit};animation:play ${LOOP_SECONDS}s linear infinite}
@keyframes hit{0%{fill:${hit};transform:scaleY(1.12)}5%,100%{fill:${bar};transform:none}}
@keyframes play{from{transform:translateX(0)}to{transform:translateX(${W}px)}}
@media (prefers-reduced-motion:reduce){.b,.head{animation:none}.head{display:none}}
</style>
<text x="0" y="30"><tspan class="n big">${totalText}</tspan> commits since ${since}</text>
<text x="${W}" y="30" text-anchor="end">1 bar = 1 week</text>
${bars.join('\n')}
<rect class="head" x="0" y="50" width="1.5" height="156"/>
${years.join('\n')}
</svg>
`;
}

await mkdir(outDir, { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) await writeFile(`${outDir}/waveform-${name}.svg`, svg(theme));
console.log(`${total} commits, busiest week ${peak}`);
