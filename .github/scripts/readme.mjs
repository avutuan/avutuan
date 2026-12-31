// Writes README.md and draws its text as images, because GitHub doesn't allow custom fonts in READMEs.
// To change the README, edit BLOCKS and push: the workflow redraws everything.
// Usage: node readme.mjs (from the repo root)
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const WAVEFORM = 'waveform';
const BLOCKS = [
  { id: 'intro', text: "I'm Tuan. I studied computer science at the University of Kansas (class of 2026), and I mostly build small web and iPhone apps, a few of them as jokes." },
  WAVEFORM,
  { id: 'uvsa', title: 'UVSA Midwest App', href: 'https://apps.apple.com/us/app/uvsa-midwest/id6477414258', text: "The iPhone and Android app for the Union of Vietnamese Student Associations of the Midwest, with 2,000 users. I'm one of its developers." },
  { id: 'uvsa-store', link: 'UVSA Midwest on the App Store', href: 'https://apps.apple.com/us/app/uvsa-midwest/id6477414258' },
  { id: 'uvsa-admin', title: 'UVSA Midwest Admin Tool', text: "A separate web app for running UVSA Midwest's events: setup, registrations and waitlists. I wrote most of it. The code is private." },
  { id: 'soundboard', title: 'Soundboard', href: 'https://avutuan.github.io/soundboard.github.io/', text: "Plays meme sounds from your keyboard. You can record loops and share them as a link, or open a room so everyone's phone becomes a pad." },
  { id: 'soundboard-play', link: 'Play the Soundboard', href: 'https://avutuan.github.io/soundboard.github.io/' },
  { id: 'soundboard-code', link: 'Soundboard code', href: 'https://github.com/avutuan/soundboard.github.io' },
  { id: 'mobiletip', title: 'MobileTIP', href: 'https://github.com/avutuan/Mobile-Tech-Interview-Platform', text: "An iPhone app for LeetCode problems. If you haven't done the daily one by 5 PM, it reminds you." },
  { id: 'foodly', title: 'Foodly', href: 'https://github.com/Chuck919/582-project', text: 'Finds deals at restaurants near you and puts them on a map. A group project.' },
  { id: 'travel', title: 'Travel Planner', href: 'https://github.com/kauraraj/HackKU26', text: 'Turns TikTok travel videos into saved places and trip itineraries. Built with a team at HackKU 2026.' },
  { id: 'casino', title: '401k Casino', href: 'https://retirementcasino.vercel.app', text: 'Lets you gamble your fake retirement savings on blackjack, roulette and slots. A group project for a software engineering class.' },
  { id: 'casino-code', link: '401k Casino code', href: 'https://github.com/avutuan/581-project' },
  { id: 'brainrot', title: 'Brain Rot Language', href: 'https://github.com/avutuan/Brain-Rot-Language', text: 'A finite automaton that decides whether your sentence is valid brain rot. "the_sigma_mogged_the_rizzler" passes. Theory of computation final, with Raj Kaura and Kobe Jordan.' },
  { id: 'more', text: 'Not public yet: a portfolio site for a friend who takes photos.' },
  { id: 'languages', text: 'I write mostly Python, TypeScript and Swift, plus some C# and Angular.' },
  { id: 'linkedin', link: 'LinkedIn', href: 'https://linkedin.com/in/avutuan' },
];

const FONT = await readFile(new URL('fonts/doto-subset.woff2', import.meta.url), 'base64');
const THEMES = {
  light: { text: '#1f2328', link: '#c2410c' },
  dark: { text: '#ffffff', link: '#f97316' },
};
// Big enough to stay readable when a phone shrinks the image to about 360px wide.
const W = 840, SIZE = 24, LINE = 33, TITLE = 36;
const MAX_CHARS = Math.floor(W / (SIZE * 0.6)); // every Doto character is 0.6em wide

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function wrap(text) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const line = lines.at(-1);
    if (!line) lines[lines.length - 1] = word;
    else if (line.length + 1 + word.length <= MAX_CHARS) lines[lines.length - 1] += ` ${word}`;
    else lines.push(word);
  }
  return lines;
}

function svg({ title, link, text, href }, theme) {
  const rows = [];
  let y = 0;
  if (title) rows.push(`<text${href ? ' class="l"' : ''} x="0" y="${(y += TITLE - 6)}" font-size="${TITLE}">${escape(title)}</text>`);
  if (title) y += 6;
  if (link) rows.push(`<text class="l" x="0" y="${(y += SIZE)}">${escape(link)} &gt;</text>`);
  if (text) for (const line of wrap(text)) rows.push(`<text x="0" y="${(y += rows.length ? LINE : SIZE)}">${escape(line)}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y + 9}" font-size="${SIZE}">
<style>
@font-face{font-family:Doto;font-weight:900;font-display:swap;src:url(data:font/woff2;base64,${FONT})}
text{font-family:Doto,ui-monospace,Menlo,Consolas,monospace;font-weight:900;fill:${theme.text}}
.l{fill:${theme.link}}
</style>
${rows.join('\n')}
</svg>
`;
}

const picture = (path, alt) => `<picture><source media="(prefers-color-scheme: dark)" srcset="${path}-dark.svg"><img src="${path}-light.svg" width="100%" alt="${escape(alt)}"></picture>`;

await rm('assets/text', { recursive: true, force: true });
await mkdir('assets/text', { recursive: true });
const parts = ['<!-- Generated by .github/scripts/readme.mjs. Edit the text there, not here. -->'];
for (const block of BLOCKS) {
  if (block === WAVEFORM) {
    parts.push(picture('assets/waveform', 'My GitHub contributions over the last four years, drawn as a waveform with one bar per week, above a table of how many of each type I have made'));
    continue;
  }
  for (const [name, theme] of Object.entries(THEMES)) await writeFile(`assets/text/${block.id}-${name}.svg`, svg(block, theme));
  const image = picture(`assets/text/${block.id}`, [block.title, block.link, block.text].filter(Boolean).join(': '));
  parts.push(block.href ? `<a href="${block.href}">${image}</a>` : image);
}
await writeFile('README.md', `${parts.join('\n\n')}\n`);
