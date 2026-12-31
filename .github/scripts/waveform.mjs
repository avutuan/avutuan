// Draws the last four years of GitHub contributions as an audio waveform.
// One bar per two weeks. Usage: GITHUB_TOKEN=... node waveform.mjs <login> <output dir>
import { mkdir, writeFile } from 'node:fs/promises';

const [login, outDir] = process.argv.slice(2);
const token = process.env.GITHUB_TOKEN;
if (!login || !outDir || !token) throw new Error('Need a login, an output dir and GITHUB_TOKEN');

const DAY = 86_400_000;
const WEEKS = 208;
const WEEKS_PER_BAR = 2;
const BARS = WEEKS / WEEKS_PER_BAR;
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

// The API returns at most one year per collection, so ask for 52 weeks at a time.
const spans = [];
for (let from = start; from <= today; from += 364 * DAY) {
  const to = Math.min(from + 364 * DAY - 1000, today + DAY - 1000);
  spans.push(`s${spans.length}: contributionsCollection(from: "${new Date(from).toISOString()}", to: "${new Date(to).toISOString()}") {
    contributionCalendar { weeks { contributionDays { date contributionCount } } }
  }`);
}
const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { Authorization: `bearer ${token}`, 'User-Agent': 'contribution-waveform' },
  body: JSON.stringify({ query: `query($login: String!) { user(login: $login) { ${spans.join('\n')} } }`, variables: { login } }),
});
const body = await res.json();
if (!res.ok || body.errors || !body.data?.user) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body)}`);

const days = new Map();
for (const { contributionCalendar } of Object.values(body.data.user))
  for (const week of contributionCalendar.weeks)
    for (const d of week.contributionDays) days.set(Date.parse(d.date), d.contributionCount);

const counts = Array(BARS).fill(0);
for (const [date, count] of days) {
  const i = Math.floor((date - start) / (WEEKS_PER_BAR * 7 * DAY));
  if (i >= 0 && i < BARS) counts[i] += count;
}
const total = counts.reduce((a, b) => a + b, 0);
const peak = Math.max(...counts, 1);

const W = 840, H = 208, MID = 82, AMP = 72, PITCH = W / BARS, BAR = 5;
const x = (i) => i * PITCH + (PITCH - BAR) / 2;

function svg({ bar, hit, text, line }) {
  const bars = counts.map((count, i) => {
    const half = Math.max(count ? 2.5 : 1, (count / peak) * AMP);
    const delay = ((i / BARS) * LOOP_SECONDS).toFixed(2);
    return `<rect class="${count ? 'b' : 'q'}" x="${x(i).toFixed(2)}" y="${(MID - half).toFixed(1)}" width="${BAR}" height="${(half * 2).toFixed(1)}" rx="${count ? 2.5 : 1}"${count ? ` style="animation-delay:${delay}s"` : ''}/>`;
  });
  const years = [];
  for (let y = new Date(start).getUTCFullYear(); y <= now.getUTCFullYear(); y++) {
    const xOf = (year) => Math.max(0, ((Date.UTC(year, 0, 1) - start) / (WEEKS * 7 * DAY)) * W);
    // Skip a year whose label would run into the next one or off the edge.
    if (Math.min(xOf(y + 1), W) - xOf(y) < 40) continue;
    years.push(`<text x="${xOf(y).toFixed(1)}" y="180">${y}</text>`);
  }
  const label = `${total} contributions in the last four years`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}, drawn as a waveform with one bar per two weeks">
<style>
text{font:12px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;fill:${text}}
.b{fill:${bar};transform-box:fill-box;transform-origin:center;animation:hit ${LOOP_SECONDS}s linear infinite}
.q{fill:${line}}
.head{fill:${hit};animation:play ${LOOP_SECONDS}s linear infinite}
@keyframes hit{0%{fill:${hit};transform:scaleY(1.12)}5%,100%{fill:${bar};transform:none}}
@keyframes play{from{transform:translateX(0)}to{transform:translateX(${W}px)}}
@media (prefers-reduced-motion:reduce){.b,.head{animation:none}.head{display:none}}
</style>
${bars.join('\n')}
<rect class="head" x="0" y="2" width="1.5" height="160"/>
${years.join('\n')}
<text x="0" y="202">${label}, two weeks per bar</text>
</svg>
`;
}

await mkdir(outDir, { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) await writeFile(`${outDir}/waveform-${name}.svg`, svg(theme));
console.log(`${total} contributions, busiest two weeks ${peak}`);
