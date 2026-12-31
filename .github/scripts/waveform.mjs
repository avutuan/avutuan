// Draws the last four years of GitHub contributions as an audio waveform, with a table of all-time counts by type.
// One bar per week. Includes private contributions if the profile shows them. Usage: GITHUB_TOKEN=... node waveform.mjs <login> <output dir>
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [login, outDir] = process.argv.slice(2);
const token = process.env.GITHUB_TOKEN;
if (!login || !outDir || !token) throw new Error('Need a login, an output dir and GITHUB_TOKEN');

// Doto Black, cut down to basic ASCII. Other characters fall back to monospace.
// Embedded because GitHub blocks SVG images from loading anything external.
const FONT = await readFile(new URL('fonts/doto-subset.woff2', import.meta.url), 'base64');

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

async function graphql(query) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'User-Agent': 'contribution-waveform' },
    body: JSON.stringify({ query: `query($login: String!) { user(login: $login) { ${query} } }`, variables: { login } }),
  });
  const body = await res.json();
  if (!res.ok || body.errors || !body.data?.user) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body)}`);
  return body.data.user;
}

// The API returns at most one year per collection, so ask for each calendar year.
const { contributionsCollection } = await graphql('contributionsCollection { contributionYears }');
const activeYears = contributionsCollection.contributionYears;
const calendars = await graphql(activeYears.map((y) => {
  const to = Math.min(Date.UTC(y + 1, 0, 1), today + DAY) - 1000;
  return `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${new Date(to).toISOString()}") {
    contributionCalendar { weeks { contributionDays { date contributionCount } } }
    totalCommitContributions totalIssueContributions totalPullRequestContributions
    totalRepositoryContributions totalPullRequestReviewContributions restrictedContributionsCount
    joinedGitHubContribution { occurredAt }
  }`;
}).join('\n'));

const counts = Array(WEEKS).fill(0);
const perYear = new Map();
let total = 0;
for (const { contributionCalendar } of Object.values(calendars))
  for (const { date, contributionCount } of contributionCalendar.weeks.flatMap((w) => w.contributionDays)) {
    const year = Number(date.slice(0, 4));
    perYear.set(year, (perYear.get(year) ?? 0) + contributionCount);
    total += contributionCount;
    const i = Math.floor((Date.parse(date) - start) / (7 * DAY));
    if (i >= 0 && i < WEEKS) counts[i] += contributionCount;
  }
// GitHub gives only a count for private contributions, not their types.
const sum = (pick) => Object.values(calendars).reduce((n, c) => n + pick(c), 0);
const types = [
  ['Commits', sum((c) => c.totalCommitContributions)],
  ['Issues', sum((c) => c.totalIssueContributions)],
  ['Pull requests', sum((c) => c.totalPullRequestContributions)],
  ['New repos', sum((c) => c.totalRepositoryContributions)],
  ['Code reviews', sum((c) => c.totalPullRequestReviewContributions)],
  ['Joined GitHub', sum((c) => (c.joinedGitHubContribution ? 1 : 0))],
  ['Private (type hidden)', sum((c) => c.restrictedContributionsCount)],
].filter(([, count]) => count);
const peak = Math.max(...counts, 1);

const W = 840, CHART_H = 264, MID = 128, AMP = 72, PITCH = W / WEEKS, BAR = 2.8;
const ROW = 32, CHAR = 24 * 0.6; // table rows are 24px Doto, 0.6em per character
const H = CHART_H + 12 + types.length * ROW;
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
    years.push(`<text x="${xOf(y).toFixed(1)}" y="228">${y}</text><text class="n" x="${xOf(y).toFixed(1)}" y="252">${(perYear.get(y) ?? 0).toLocaleString('en-US')}</text>`);
  }
  const rows = types.map(([name, count], i) => {
    const y = CHART_H + 36 + i * ROW;
    const value = count.toLocaleString('en-US');
    return `<text class="t" x="0" y="${y}">${name}</text><path class="dots" d="M${((name.length + 1) * CHAR).toFixed(0)} ${y - 3}H${(W - (value.length + 1) * CHAR).toFixed(0)}"/><text class="t n" x="${W}" y="${y}" text-anchor="end">${value}</text>`;
  });
  const totalText = total.toLocaleString('en-US');
  const since = Math.min(...activeYears);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${totalText} contributions since ${since}. The last four years are drawn as a waveform with one bar per week. All-time counts: ${types.map(([name, count]) => `${name} ${count}`).join(', ')}.">
<style>
@font-face{font-family:Doto;font-weight:900;font-display:swap;src:url(data:font/woff2;base64,${FONT})}
text{font:900 18px Doto,ui-monospace,Menlo,Consolas,monospace;fill:${text}}
.b{fill:${bar};transform-box:fill-box;transform-origin:center;animation:hit ${LOOP_SECONDS}s linear infinite}
.n{fill:${hit}}
.big{font-size:36px}
.t{font-size:24px}
.dots{stroke:${line};stroke-width:3;stroke-dasharray:3 9;fill:none}
.q{fill:${line}}
.head{fill:${hit};animation:play ${LOOP_SECONDS}s linear infinite}
@keyframes hit{0%{fill:${hit};transform:scaleY(1.12)}5%,100%{fill:${bar};transform:none}}
@keyframes play{from{transform:translateX(0)}to{transform:translateX(${W}px)}}
@media (prefers-reduced-motion:reduce){.b,.head{animation:none}.head{display:none}}
</style>
<text x="0" y="30"><tspan class="n big">${totalText}</tspan> contributions since ${since}</text>
<text x="${W}" y="30" text-anchor="end">1 bar = 1 week</text>
${bars.join('\n')}
<rect class="head" x="0" y="50" width="1.5" height="156"/>
${years.join('\n')}
${rows.join('\n')}
</svg>
`;
}

await mkdir(outDir, { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) await writeFile(`${outDir}/waveform-${name}.svg`, svg(theme));
console.log(`${types.map(([name, count]) => `${name}: ${count}`).join(', ')} (sum ${types.reduce((n, [, count]) => n + count, 0)})`);
console.log(`${total} contributions, busiest week ${peak}`);
