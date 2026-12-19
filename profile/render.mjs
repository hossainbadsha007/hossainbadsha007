// Draw every profile card twice (light + dark) into profile/cards/, compose
// them into ONE big box (profile-onebox-light/dark.svg) that the README
// shows as a single picture, and write README.md + profile/preview.html.
//
// GitHub READMEs cannot run JavaScript, so each card is a self-contained
// SVG: CSS keyframe animation inside the file, JetBrains Mono subset and
// embedded as base64, no external references. Every card loops
// build -> hold -> clear -> build again; the resting state (and
// prefers-reduced-motion) is the finished card.

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));

// ---------------------------------------------------------------- data ----

let data = null;
const dataPath = join(here, 'data', 'github.json');
if (existsSync(dataPath)) {
  data = JSON.parse(await readFile(dataPath, 'utf8'));
}
const sample = !data;
if (sample) data = buildSampleData();
console.log(sample ? 'No fetched data — rendering with sample data.' : 'Rendering with real GitHub data.');

function seededRandom(seedText) {
  let state = 2166136261;
  for (const ch of seedText) {
    state ^= ch.codePointAt(0);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507);
    state = Math.imul(state ^ (state >>> 13), 3266489909);
    return ((state ^= state >>> 16) >>> 0) / 4294967296;
  };
}

function buildSampleData() {
  const rand = seededRandom(`${config.username}-sample-calendar`);
  const days = [];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  for (let i = 364; i >= 0; i -= 1) {
    const date = new Date(today.getTime() - i * 86400000);
    const age = 364 - i;
    // A forced long run so the streak highlight has something to light up.
    const inRun = age >= 210 && age <= 232;
    const active = inRun || age >= 359 || rand() > 0.55;
    const count = active ? 1 + Math.floor(rand() * 6) : 0;
    days.push({
      date: date.toISOString().slice(0, 10),
      count,
      level: count === 0 ? 0 : count <= 2 ? 1 : count <= 4 ? 2 : count <= 6 ? 3 : 4,
    });
  }
  let longest = { length: 0, start: null, end: null };
  let run = 0;
  let runStart = null;
  for (const day of days) {
    if (day.count > 0) {
      if (run === 0) runStart = day.date;
      run += 1;
      if (run > longest.length) longest = { length: run, start: runStart, end: day.date };
    } else {
      run = 0;
      runStart = null;
    }
  }
  let i = days.length - 1;
  if (days[i].count === 0) i -= 1;
  let current = { length: 0, start: null, end: null };
  if (i >= 0 && days[i].count > 0) {
    const end = days[i].date;
    let length = 0;
    while (i >= 0 && days[i].count > 0) {
      length += 1;
      i -= 1;
    }
    current = { length, start: days[i + 1].date, end };
  }
  return {
    totals: config.sampleData.totals,
    languages: config.sampleData.languages,
    calendar: days,
    streak: {
      total: days.reduce((sum, day) => sum + day.count, 0),
      current,
      longest,
    },
  };
}

// --------------------------------------------------------------- themes ----

const THEMES = {
  light: {
    card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', sub: '#7A5E5A',
    squares: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    face: ['#F1E2DD', '#F9D9D2', '#F7C6BF', '#F2A49B', '#F08A80', '#D63A36', '#9A0B10'],
    tile: '#FFF9F4',
  },
  dark: {
    card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', sub: '#A98F8B',
    squares: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    face: ['#24100F', '#8A4A44', '#D98A80', '#F2A49B', '#B0131A', '#7E1016', '#2E1A1C'],
    tile: '#1D0F10',
  },
};
const ACCENT = '#E1141A';

// -------------------------------------------------------------- helpers ----

const esc = (value) => String(value)
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');
const delay = (seconds) => ` style="animation-delay:${seconds.toFixed(2)}s"`;
const fmtDate = (iso) => {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[m - 1]} ${d}, ${y}`;
};
const shortHash = (text) => {
  let h = 2166136261;
  for (const ch of text) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0').slice(0, 7);
};
function wrapText(text, maxChars) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (`${line} ${word}`.trim().length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = `${line} ${word}`.trim();
    }
  }
  if (line) lines.push(line);
  return lines;
}

// ----------------------------------------------------------------- font ----

const fontFiles = {
  400: join(root, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'),
  700: join(root, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2'),
};
const fontBuffers = {
  400: await readFile(fontFiles[400]),
  700: await readFile(fontFiles[700]),
};
const fontCache = new Map();
async function fontCss(text) {
  const chars = [...new Set(text)].sort().join('');
  if (!fontCache.has(chars)) {
    const faces = [];
    for (const weight of [400, 700]) {
      const subset = await subsetFont(fontBuffers[weight], chars, { targetFormat: 'woff2' });
      faces.push(
        `@font-face{font-family:'JetBrains Mono';font-weight:${weight};` +
        `src:url(data:font/woff2;base64,${subset.toString('base64')}) format('woff2')}`,
      );
    }
    fontCache.set(chars, faces.join(''));
  }
  return fontCache.get(chars);
}

// ------------------------------------------------------------ svg shell ----

// One loop for every card: build (staggered by each element's delay),
// hold finished for most of the cycle, clear, build again. The resting
// state has no transform/opacity, so a still render is the finished card.
function animationCss(duration) {
  return `
    svg{--d:${duration}s}
    text{font-family:'JetBrains Mono',monospace}
    .a,.f,.flip,.drop,.grow{transform-box:fill-box;transform-origin:center}
    .a{animation:pop var(--d) ease infinite both}
    .f{animation:fade var(--d) ease infinite both}
    .flip{animation:flip var(--d) ease infinite both}
    .drop{animation:drop var(--d) cubic-bezier(.2,1.4,.4,1) infinite both}
    .grow{transform-origin:bottom center;animation:grow var(--d) ease infinite both}
    .pulse{animation:pulse var(--d) ease infinite both}
    @keyframes pop{0%{opacity:0;transform:scale(.2)}4%{opacity:1;transform:scale(1)}88%{opacity:1;transform:scale(1)}93%,100%{opacity:0;transform:scale(.2)}}
    @keyframes fade{0%{opacity:0;transform:translateY(8px)}5%{opacity:1;transform:translateY(0)}88%{opacity:1}93%,100%{opacity:0}}
    @keyframes flip{0%{opacity:0;transform:perspective(600px) rotateY(90deg)}6%{opacity:1;transform:perspective(600px) rotateY(0)}88%{opacity:1}93%,100%{opacity:0;transform:perspective(600px) rotateY(90deg)}}
    @keyframes drop{0%{opacity:0;transform:translateY(-46px)}6%{opacity:1;transform:translateY(0)}88%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(14px)}}
    @keyframes grow{0%{transform:scaleY(0)}6%{transform:scaleY(1)}88%{transform:scaleY(1)}93%,100%{transform:scaleY(0)}}
    @keyframes pulse{0%,88%{opacity:1}93%,100%{opacity:.25}}
    @media (prefers-reduced-motion:reduce){*{animation:none!important}}
  `;
}

async function cardSvg({ width, height, theme, title, duration = 12, body, bare = false }) {
  // Bare mode: hand the section body back for composing into the one-box
  // profile, instead of wrapping it in its own bordered card.
  if (bare) return { width, height, title, duration, body };
  const t = THEMES[theme];
  const plainText = body.replace(/<[^>]+>/g, ' ');
  const css = `${await fontCss(`${title} ${plainText}`)}${animationCss(duration)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>${css}</style>
<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18" fill="${t.card}" stroke="${t.border}" stroke-width="2"/>
${body}
</svg>
`;
}

function sampleLabel(t, x, y, anchor = 'end') {
  if (!sample) return '';
  return `<text class="f" x="${x}" y="${y}" text-anchor="${anchor}" font-size="15" fill="${t.sub}"${delay(0.4)}>Sample data</text>`;
}

function cardTitle(t, text, x = 44, y = 58) {
  return `<text class="f" x="${x}" y="${y}" font-size="27" font-weight="700" fill="${t.text}"${delay(0.1)}>${esc(text)}</text>` +
    `<rect class="a" x="${x}" y="${y + 14}" width="14" height="14" rx="3" fill="${ACCENT}"${delay(0.25)}/>` +
    `<rect class="a" x="${x + 20}" y="${y + 14}" width="14" height="14" rx="3" fill="${t.squares[2]}"${delay(0.35)}/>` +
    `<rect class="a" x="${x + 40}" y="${y + 14}" width="14" height="14" rx="3" fill="${t.squares[1]}"${delay(0.45)}/>`;
}

// ---------------------------------------------------------------- icons ----

const ICON_EXPORTS = {
  openjdk: 'siOpenjdk', javascript: 'siJavascript', html5: 'siHtml5', css: 'siCss',
  c: 'siC', cplusplus: 'siCplusplus', android: 'siAndroid', git: 'siGit',
  github: 'siGithub', supabase: 'siSupabase', neon: 'siNeon', mongodb: 'siMongodb',
};

function luminance(hex) {
  const n = parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

// Brand logo from simple-icons, or a simple hand-drawn line icon when the
// set has none (LinkedIn, mail, globe, BIM).
function iconSvg(slug, x, y, size, t) {
  const exported = ICON_EXPORTS[slug] && simpleIcons[ICON_EXPORTS[slug]];
  if (exported) {
    const lum = luminance(exported.hex);
    const fill = lum < 0.16 || lum > 0.92 ? t.text : `#${exported.hex}`;
    const scale = size / 24;
    return `<g transform="translate(${x} ${y}) scale(${scale.toFixed(4)})"><path d="${exported.path}" fill="${fill}"/></g>`;
  }
  const s = size / 24;
  const stroke = `fill="none" stroke="${ACCENT}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"`;
  const paths = {
    linkedin: `<rect x="2.5" y="2.5" width="19" height="19" rx="4" ${stroke}/><text x="12" y="16.5" text-anchor="middle" font-size="10.5" font-weight="700" fill="${ACCENT}">in</text>`,
    mail: `<rect x="2.5" y="5" width="19" height="14" rx="2.5" ${stroke}/><path d="M3.5 7l8.5 6 8.5-6" ${stroke}/>`,
    globe: `<circle cx="12" cy="12" r="9.5" ${stroke}/><path d="M2.5 12h19M12 2.5c2.8 2.6 4.2 5.8 4.2 9.5S14.8 19 12 21.5C9.2 19 7.8 15.8 7.8 12S9.2 5.1 12 2.5z" ${stroke}/>`,
    bim: `<path d="M4 21V8l8-5 8 5v13" ${stroke}/><path d="M2.5 21h19M9 21v-6h6v6" ${stroke}/><path d="M13.2 6.5L10.8 11h2l-1 3.5 3.4-4.7h-2.1z" fill="${ACCENT}"/>`,
  };
  const inner = paths[slug] ??
    `<rect x="3" y="3" width="18" height="18" rx="4" ${stroke}/>`;
  return `<g transform="translate(${x} ${y}) scale(${s.toFixed(4)})">${inner}</g>`;
}

// ------------------------------------------------------------- header ----

// 5x7 pixel font, rows top to bottom, '#' = lit square.
const PIXEL_FONT = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '.#.#.', '..#..', '..#..', '..#..', '.#.#.', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};

async function photoGrid() {
  let buffer;
  const jpgPath = join(here, 'avatar.jpg');
  if (existsSync(jpgPath)) {
    buffer = await readFile(jpgPath);
  } else {
    // Text-only push fallback: the photo also lives in avatar.b64.txt.
    const b64 = await readFile(join(here, 'avatar.b64.txt'), 'utf8');
    buffer = Buffer.from(b64.replace(/\s+/g, ''), 'base64');
  }
  const { data: pixels, info } = await sharp(buffer)
    .resize(40, 40, { fit: 'cover', position: 'centre' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const levels = [];
  for (let i = 0; i < 40 * 40; i += 1) {
    const luminanceValue = pixels[i * info.channels] / 255;
    // Plain light background -> empty square; darker -> fuller shade.
    // Contrast stretch so mid-tones still read at 40x40.
    const stretched = Math.min(1, Math.max(0, (luminanceValue - 0.08) / 0.84));
    levels.push(Math.round((1 - stretched) * 6));
  }
  return levels;
}

async function headerCard(theme, opts = {}) {
  const t = THEMES[theme];
  const levels = await photoGrid();
  const parts = [];

  // Photo as a 40x40 grid of rounded squares. Shades flip between light
  // and dark mode (the face[] ramp is built that way) so it always reads.
  const cell = 7;
  const gap = 1.6;
  const step = cell + gap;
  const fx = 44;
  const fy = 44;
  if (!opts.bare) {
    parts.push(`<rect x="${fx - 12}" y="${fy - 12}" width="${40 * step + 22}" height="${40 * step + 22}" rx="16" fill="none" stroke="${t.border}" stroke-width="2"/>`);
  }
  for (let y = 0; y < 40; y += 1) {
    for (let x = 0; x < 40; x += 1) {
      const level = levels[y * 40 + x];
      parts.push(
        `<rect class="a" x="${(fx + x * step).toFixed(1)}" y="${(fy + y * step).toFixed(1)}" ` +
        `width="${cell}" height="${cell}" rx="1.8" fill="${t.face[level]}"${delay((x + y) * 0.012)}/>`,
      );
    }
  }

  // Name: a random contribution graph first, then the name's squares
  // light up left to right with a soft sweep of delays.
  const name = config.name.toUpperCase();
  const cols = name.length * 6 - 1;
  const nCell = 15;
  const nGap = 3;
  const nStep = nCell + nGap;
  const nx = 1280 - 44 - (cols * nStep - nGap);
  const ny = 84;
  const rand = seededRandom(`${config.username}-name-graph`);
  const lit = new Set();
  [...name].forEach((ch, letterIndex) => {
    const glyph = PIXEL_FONT[ch] ?? PIXEL_FONT[' '];
    glyph.forEach((row, ry) => {
      [...row].forEach((mark, rx) => {
        if (mark === '#') lit.add(`${letterIndex * 6 + rx},${ry}`);
      });
    });
  });
  for (let y = 0; y < 7; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const px = nx + x * nStep;
      const py = ny + y * nStep;
      if (lit.has(`${x},${y}`)) {
        parts.push(
          `<rect class="a" x="${px}" y="${py}" width="${nCell}" height="${nCell}" rx="3.5" ` +
          `fill="${theme === 'dark' ? (y % 3 === 2 ? ACCENT : '#FF5A5E') : (y % 3 === 2 ? '#9A0B10' : ACCENT)}"${delay(0.5 + x * 0.045 + y * 0.02)}/>`,
        );
      } else {
        const level = rand() > 0.72 ? 1 : 0;
        parts.push(
          `<rect class="a" x="${px}" y="${py}" width="${nCell}" height="${nCell}" rx="3.5" ` +
          `fill="${t.squares[level]}"${delay(x * 0.02 + y * 0.03)}/>`,
        );
      }
    }
  }

  const textX = nx;
  parts.push(`<text class="f" x="${textX}" y="282" font-size="25" font-weight="700" fill="${t.text}"${delay(1.6)}>${esc(config.role)}</text>`);
  parts.push(`<text class="f" x="${textX}" y="326" font-size="22" fill="${t.sub}"${delay(1.8)}>${esc(config.location)}</text>`);
  parts.push(`<text class="f" x="${textX}" y="366" font-size="22" fill="${ACCENT}"${delay(2)}>@${esc(config.username)}</text>`);

  return cardSvg({
    width: 1280, height: 420, theme, duration: 13,
    title: `${config.fullName} — ${config.role}, ${config.location}`,
    body: parts.join('\n'), bare: opts.bare,
  });
}

// -------------------------------------------------------------- about ----

async function aboutCard(theme, opts = {}) {
  const t = THEMES[theme];
  const parts = [cardTitle(t, '$ git log --graph --oneline')];
  const x = 84;
  const firstY = 138;
  const rowH = 52;
  const lastY = firstY + (config.about.length - 1) * rowH;
  // Branch line draws down as the commits appear.
  parts.push(
    `<rect class="grow" x="${x - 2}" y="${firstY - 6}" width="4" height="${lastY - firstY + 12}" ` +
    `rx="2" fill="${t.squares[2]}" style="transform-origin:top center;animation-delay:0.2s"/>`,
  );
  config.about.forEach((entry, i) => {
    const y = firstY + i * rowH;
    const d = 0.35 + i * 0.45;
    parts.push(`<circle class="a" cx="${x}" cy="${y - 7}" r="9" fill="${t.card}" stroke="${ACCENT}" stroke-width="4"${delay(d)}/>`);
    let textX = x + 34;
    if (i === 0) {
      const badge = '(HEAD -> main)';
      parts.push(`<text class="f" x="${textX}" y="${y}" font-size="21" font-weight="700" fill="${ACCENT}"${delay(d + 0.1)}>${esc(badge)}</text>`);
      textX += badge.length * 12.6 + 18;
    }
    parts.push(`<text class="f" x="${textX}" y="${y}" font-size="21" fill="${t.squares[3]}"${delay(d + 0.1)}>${shortHash(entry.message)}</text>`);
    parts.push(`<text class="f" x="${textX + 112}" y="${y}" font-size="21" fill="${t.text}"${delay(d + 0.18)}>${esc(entry.message)}</text>`);
    parts.push(`<text class="f" x="1236" y="${y}" text-anchor="end" font-size="19" fill="${t.sub}"${delay(d + 0.25)}>${esc(entry.date)}</text>`);
  });
  return cardSvg({
    width: 1280, height: firstY + config.about.length * rowH + 34, theme, duration: 12,
    title: `About ${config.fullName}`,
    body: parts.join('\n'), bare: opts.bare,
  });
}

// -------------------------------------------------------------- stack ----

async function stackCard(theme, opts = {}) {
  const t = THEMES[theme];
  const parts = [cardTitle(t, 'Stack')];
  const perRow = 8;
  const gap = 16;
  const tile = (1280 - 88 - (perRow - 1) * gap) / perRow;
  const rows = Math.ceil(config.stack.length / perRow);
  config.stack.forEach((tool, i) => {
    const col = i % perRow;
    const row = Math.floor(i / perRow);
    const x = 44 + col * (tile + gap);
    const y = 112 + row * (tile + gap);
    const d = 0.3 + i * 0.16;
    const label = tool.name.length > 12 ? tool.name.replace(' Electrical', '') : tool.name;
    parts.push(
      `<g class="flip"${delay(d)}>` +
      `<rect x="${x}" y="${y}" width="${tile}" height="${tile}" rx="16" fill="${t.tile}" stroke="${t.border}" stroke-width="2"/>` +
      iconSvg(tool.icon, x + tile / 2 - 27, y + 26, 54, t) +
      `<text x="${x + tile / 2}" y="${y + tile - 24}" text-anchor="middle" font-size="18" fill="${t.text}">${esc(label)}</text>` +
      `<rect x="${x + tile / 2 - 17}" y="${y + tile - 15}" width="34" height="5" rx="2.5" fill="${t.squares[2]}"/>` +
      `</g>`,
    );
  });
  return cardSvg({
    width: 1280, height: 112 + rows * (tile + gap) + 28, theme, duration: 12,
    title: `${config.fullName}'s stack: ${config.stack.map((tool) => tool.name).join(', ')}`,
    body: parts.join('\n'), bare: opts.bare,
  });
}

// -------------------------------------------------------------- stats ----

async function statsCard(theme, opts = {}) {
  const t = THEMES[theme];
  const parts = [cardTitle(t, 'GitHub stats'), sampleLabel(t, 586, 58)];
  const metrics = [
    ['Commits', data.totals.commits],
    ['PRs', data.totals.pullRequests],
    ['Issues', data.totals.issues],
    ['Stars', data.totals.stars],
    ['Repos', data.totals.repos],
  ];
  const max = Math.max(...metrics.map(([, value]) => value), 1);
  const baseY = 372;
  const blockW = 62;
  const blockH = 20;
  const blockGap = 5;
  metrics.forEach(([label, value], i) => {
    const cx = 86 + i * 114;
    // Log scale so small numbers still show as a tower.
    const blocks = Math.max(1, Math.round(1 + 7 * (Math.log10(value + 1) / Math.log10(max + 1))));
    for (let b = 0; b < blocks; b += 1) {
      const y = baseY - (b + 1) * (blockH + blockGap);
      const level = Math.min(4, 1 + Math.floor((b / Math.max(blocks - 1, 1)) * 3.99));
      parts.push(
        `<rect class="drop" x="${cx - blockW / 2}" y="${y}" width="${blockW}" height="${blockH}" rx="4" ` +
        `fill="${t.squares[level]}"${delay(0.3 + i * 0.18 + b * 0.09)}/>`,
      );
    }
    const topY = baseY - blocks * (blockH + blockGap) - 14;
    parts.push(`<text class="f" x="${cx}" y="${topY}" text-anchor="middle" font-size="27" font-weight="700" fill="${t.text}"${delay(0.5 + i * 0.18 + blocks * 0.09)}>${value}</text>`);
    parts.push(`<text class="f" x="${cx}" y="${baseY + 30}" text-anchor="middle" font-size="18" fill="${t.sub}"${delay(0.4 + i * 0.18)}>${label}</text>`);
  });
  parts.push(`<rect x="44" y="${baseY + 2}" width="542" height="3" rx="1.5" fill="${t.border}"/>`);
  return cardSvg({
    width: 630, height: 432, theme, duration: 11,
    title: `GitHub stats${sample ? ' (sample data)' : ''}: ${metrics.map(([l, v]) => `${v} ${l}`).join(', ')}`,
    body: parts.join('\n'), bare: opts.bare,
  });
}

// ---------------------------------------------------------- languages ----

const LANGUAGE_SHADES = {
  light: ['#E1141A', '#F08A80', '#9A0B10', '#F7C6BF', '#7A5E5A', '#C9A9A3'],
  dark: ['#FF5A5E', '#E1141A', '#9A1218', '#F08A80', '#A98F8B', '#5A0D12'],
};

async function languagesCard(theme, opts = {}) {
  const t = THEMES[theme];
  const parts = [cardTitle(t, 'Languages'), sampleLabel(t, 586, 58)];
  const shades = LANGUAGE_SHADES[theme];
  // 100 squares, each one is 1% of the code.
  const cells = [];
  data.languages.forEach((language, i) => {
    for (let n = 0; n < language.percent; n += 1) cells.push(i);
  });
  while (cells.length < 100) cells.push(data.languages.length - 1);
  const cell = 25;
  const gap = 4;
  const step = cell + gap;
  cells.slice(0, 100).forEach((languageIndex, i) => {
    const x = 44 + (i % 10) * step;
    const y = 112 + Math.floor(i / 10) * step;
    parts.push(
      `<rect class="a" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="5" ` +
      `fill="${shades[languageIndex % shades.length]}"${delay(0.3 + i * 0.018)}/>`,
    );
  });
  data.languages.forEach((language, i) => {
    const y = 138 + i * 40;
    parts.push(`<rect class="a" x="368" y="${y - 16}" width="18" height="18" rx="4" fill="${shades[i % shades.length]}"${delay(0.6 + i * 0.15)}/>`);
    parts.push(`<text class="f" x="398" y="${y}" font-size="20" fill="${t.text}"${delay(0.65 + i * 0.15)}>${esc(language.name)}</text>`);
    parts.push(`<text class="f" x="586" y="${y}" text-anchor="end" font-size="20" font-weight="700" fill="${t.sub}"${delay(0.7 + i * 0.15)}>${language.percent}%</text>`);
  });
  return cardSvg({
    width: 630, height: 432, theme, duration: 12,
    title: `Languages${sample ? ' (sample data)' : ''}: ${data.languages.map((l) => `${l.name} ${l.percent}%`).join(', ')}`,
    body: parts.join('\n'), bare: opts.bare,
  });
}

// ------------------------------------------------------------- streak ----

async function streakCard(theme, opts = {}) {
  const t = THEMES[theme];
  const parts = [cardTitle(t, 'Contribution streak'), sampleLabel(t, 1236, 58)];
  const days = data.calendar.slice(-371);
  const weeks = Math.ceil(days.length / 7);
  const cell = 12;
  const gap = 3.4;
  const step = cell + gap;
  const gx = 44;
  const gy = 118;
  const { longest, current, total } = data.streak;
  const inLongest = (date) => longest.start && date >= longest.start && date <= longest.end;
  let highlightIndex = 0;
  days.forEach((day, i) => {
    const col = Math.floor(i / 7);
    const row = i % 7;
    const x = gx + col * step;
    const y = gy + row * step;
    if (inLongest(day.date)) {
      // Longest-streak squares light up one day at a time, brighter.
      parts.push(
        `<rect class="a" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cell}" height="${cell}" rx="3" ` +
        `fill="${t.squares[4]}" stroke="${ACCENT}" stroke-width="1.4"${delay(1.1 + highlightIndex * 0.07)}/>`,
      );
      highlightIndex += 1;
    } else {
      parts.push(
        `<rect class="a" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cell}" height="${cell}" rx="3" ` +
        `fill="${t.squares[Math.min(4, Math.max(0, day.level))]}"${delay(0.25 + col * 0.022 + row * 0.02)}/>`,
      );
    }
  });
  const graphBottom = gy + 7 * step;
  parts.push(`<text class="f" x="${gx}" y="${graphBottom + 30}" font-size="17" fill="${t.sub}"${delay(1.4)}>Less</text>`);
  t.squares.forEach((shade, i) => {
    parts.push(`<rect class="a" x="${gx + 58 + i * 20}" y="${graphBottom + 16}" width="14" height="14" rx="3" fill="${shade}"${delay(1.45 + i * 0.08)}/>`);
  });
  parts.push(`<text class="f" x="${gx + 168}" y="${graphBottom + 30}" font-size="17" fill="${t.sub}"${delay(1.6)}>More</text>`);
  parts.push(`<text class="f" x="${gx + weeks * step - 10}" y="${graphBottom + 30}" text-anchor="end" font-size="17" fill="${ACCENT}"${delay(1.7)}>longest streak highlighted</text>`);

  const sx = 920;
  const rows = [
    ['Total contributions', `${total}`, 'last 12 months'],
    ['Current streak', `${current.length} days`, current.start ? `${fmtDate(current.start)} - ${fmtDate(current.end)}` : '-'],
    ['Longest streak', `${longest.length} days`, longest.start ? `${fmtDate(longest.start)} - ${fmtDate(longest.end)}` : '-'],
  ];
  rows.forEach(([label, value, note], i) => {
    const y = 126 + i * 94;
    parts.push(`<rect class="a" x="${sx}" y="${y - 24}" width="14" height="14" rx="3" fill="${i === 2 ? t.squares[4] : ACCENT}"${delay(0.8 + i * 0.25)}/>`);
    parts.push(`<text class="f" x="${sx + 28}" y="${y - 10}" font-size="19" fill="${t.sub}"${delay(0.85 + i * 0.25)}>${label}</text>`);
    parts.push(`<text class="f" x="${sx + 28}" y="${y + 28}" font-size="34" font-weight="700" fill="${t.text}"${delay(0.95 + i * 0.25)}>${esc(value)}</text>`);
    parts.push(`<text class="f" x="${sx + 28}" y="${y + 54}" font-size="16" fill="${t.sub}"${delay(1.05 + i * 0.25)}>${esc(note)}</text>`);
  });
  return cardSvg({
    width: 1280, height: 392, theme, duration: 14,
    title: `Contribution streak${sample ? ' (sample data)' : ''}: ${total} total, current ${current.length} days, longest ${longest.length} days`,
    body: parts.join('\n'), bare: opts.bare,
  });
}

// ----------------------------------------------------------- projects ----

const LANGUAGE_DOTS = {
  JavaScript: '#F7DF1E', TypeScript: '#3178C6', Java: '#B07219',
  HTML: '#E34F26', CSS: '#663399', BIM: '#E1141A',
};

async function projectsHeadingCard(theme, opts = {}) {
  const t = THEMES[theme];
  const rand = seededRandom(`${config.username}-projects-heading`);
  const parts = [cardTitle(t, 'Projects', 44, 66)];
  for (let i = 0; i < 46; i += 1) {
    const level = Math.floor(rand() * 5);
    parts.push(
      `<rect class="a" x="${560 + i * 14.6}" y="${34 + (i % 3) * 18}" width="11" height="11" rx="2.5" ` +
      `fill="${t.squares[level]}"${delay(0.3 + i * 0.03)}/>`,
    );
  }
  return cardSvg({
    width: 1280, height: 118, theme, duration: 11,
    title: `${config.fullName}'s projects`,
    body: parts.join('\n'), bare: opts.bare,
  });
}

async function projectCard(theme, project, index, opts = {}) {
  const t = THEMES[theme];
  const rand = seededRandom(`${config.username}-${project.name}`);
  const parts = [];
  // Mini contribution graph in the corner.
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      const level = Math.floor(rand() * 5);
      parts.push(
        `<rect class="a" x="${492 + c * 15}" y="${34 + r * 15}" width="11" height="11" rx="2.5" ` +
        `fill="${t.squares[level]}"${delay(0.25 + (c + r) * 0.05)}/>`,
      );
    }
  }
  parts.push(`<text class="f" x="40" y="66" font-size="28" font-weight="700" fill="${t.text}"${delay(0.15)}>${esc(project.name)}</text>`);
  wrapText(project.description, 52).slice(0, 2).forEach((line, i) => {
    parts.push(`<text class="f" x="40" y="${104 + i * 28}" font-size="19" fill="${t.sub}"${delay(0.35 + i * 0.15)}>${esc(line)}</text>`);
  });
  const dot = LANGUAGE_DOTS[project.language] ?? ACCENT;
  parts.push(`<circle class="a" cx="50" cy="176" r="8" fill="${dot}"${delay(0.7)}/>`);
  parts.push(`<text class="f" x="68" y="183" font-size="19" fill="${t.text}"${delay(0.75)}>${esc(project.language)}</text>`);
  let tagX = 40 + project.language.length * 11.4 + 70;
  project.tags.forEach((tag, i) => {
    const w = tag.length * 10.2 + 24;
    parts.push(
      `<g class="flip"${delay(0.85 + i * 0.14)}>` +
      `<rect x="${tagX}" y="158" width="${w}" height="32" rx="16" fill="${t.squares[1]}"/>` +
      `<text x="${tagX + w / 2}" y="180" text-anchor="middle" font-size="16" fill="${theme === 'dark' ? t.text : t.squares[4]}">${esc(tag)}</text></g>`,
    );
    tagX += w + 12;
  });
  parts.push(`<text class="f" x="590" y="196" text-anchor="end" font-size="22" fill="${ACCENT}"${delay(1.1)}>-&gt;</text>`);
  return cardSvg({
    width: 630, height: 224, theme, duration: 11 + (index % 3),
    title: `${project.name} — ${project.description}`,
    body: parts.join('\n'), bare: opts.bare,
  });
}

// -------------------------------------------------------------- links ----

async function linkCard(theme, link, opts = {}) {
  const t = THEMES[theme];
  const parts = [
    `<g class="flip"${delay(0.2)}>${iconSvg(link.icon, 34, 26, 44, t)}</g>`,
    `<text class="f" x="96" y="60" font-size="24" font-weight="700" fill="${t.text}"${delay(0.35)}>${esc(link.name)}</text>`,
  ];
  for (let i = 0; i < 4; i += 1) {
    parts.push(`<rect class="a" x="${238 + i * 15}" y="70" width="11" height="11" rx="2.5" fill="${t.squares[i + 1]}"${delay(0.45 + i * 0.1)}/>`);
  }
  return cardSvg({
    width: 310, height: 96, theme, duration: 10,
    title: `${config.fullName} on ${link.name}`,
    body: parts.join('\n'), bare: opts.bare,
  });
}

// ------------------------------------------------------------- footer ----

async function footerCard(theme, opts = {}) {
  const t = THEMES[theme];
  const parts = [];
  parts.push(`<text class="f" x="44" y="66" font-size="27" font-weight="700" fill="${t.text}"${delay(0.15)}>$ git push origin main</text>`);
  const squares = 64;
  const cell = 15;
  const step = 18.4;
  for (let i = 0; i < squares; i += 1) {
    const level = i % 9 === 8 ? 2 : 3 + (i % 2);
    parts.push(
      `<rect class="a" x="${(44 + i * step).toFixed(1)}" y="96" width="${cell}" height="${cell}" rx="3.5" ` +
      `fill="${t.squares[level]}"${delay(0.5 + i * 0.035)}/>`,
    );
  }
  parts.push(`<text class="f" x="44" y="162" font-size="22" fill="${ACCENT}"${delay(2.9)}>Everything up-to-date</text>`);
  parts.push(`<text class="f" x="1236" y="162" text-anchor="end" font-size="19" fill="${t.sub}"${delay(3.1)}>@${esc(config.username)}</text>`);
  return cardSvg({
    width: 1280, height: 196, theme, duration: 12,
    title: 'Everything up-to-date',
    body: parts.join('\n'), bare: opts.bare,
  });
}

// --------------------------------------------------------------- main ----

const cards = [
  { name: 'header-face', make: headerCard, width: '100%', alt: `${config.fullName} — ${config.role}` },
  { name: 'about', make: aboutCard, width: '100%', alt: `About ${config.fullName}` },
  { name: 'stack', make: stackCard, width: '100%', alt: 'Stack' },
  { name: 'stats', make: statsCard, width: '49%', alt: 'GitHub stats', pair: true },
  { name: 'languages', make: languagesCard, width: '49%', alt: 'Languages', pair: true },
  { name: 'streak', make: streakCard, width: '100%', alt: 'Contribution streak' },
  { name: 'projects-heading', make: projectsHeadingCard, width: '100%', alt: 'Projects' },
  ...config.projects.map((project, i) => ({
    name: `project-${i + 1}`,
    make: (theme, opts) => projectCard(theme, project, i, opts),
    width: '49%',
    alt: project.name,
    url: project.url,
    pair: i % 2 === 0,
  })),
  ...config.links.map((link) => ({
    name: `link-${link.name.toLowerCase()}`,
    make: (theme, opts) => linkCard(theme, link, opts),
    width: '23%',
    alt: link.name,
    url: link.url,
    inline: true,
  })),
  { name: 'footer', make: footerCard, width: '100%', alt: 'Everything up-to-date' },
];

await mkdir(join(here, 'cards'), { recursive: true });
for (const card of cards) {
  for (const theme of ['light', 'dark']) {
    const svg = await card.make(theme);
    await writeFile(join(here, 'cards', `${card.name}-${theme}.svg`), svg);
  }
}
console.log(`Rendered ${cards.length * 2} card SVGs into profile/cards/`);

// ------------------------------------------------------------ one box ----

// All sections inside ONE big box: a single outer border/background, with
// only subtle divider lines between sections — no separate card boxes.
// Half-width sections sit side by side within the 1280 width.
async function oneBoxSvg(theme) {
  const t = THEMES[theme];
  const byName = {};
  for (const card of cards) {
    byName[card.name] = await card.make(theme, { bare: true });
  }
  const linkNames = config.links.map((link) => `link-${link.name.toLowerCase()}`);
  // Rows of [section names, dividerBefore]. Project rows stay grouped
  // under their heading with no divider between them.
  const rows = [
    [['header-face'], false],
    [['about'], true],
    [['stack'], true],
    [['stats', 'languages'], true],
    [['streak'], true],
    [['projects-heading'], true],
    [['project-1', 'project-2'], false],
    [['project-3', 'project-4'], false],
    [linkNames, true],
    [['footer'], true],
  ];
  const width = 1280;
  const parts = [];
  const plainText = [];
  let y = 0;
  for (const [names, divider] of rows) {
    if (divider) {
      parts.push(
        `<line x1="44" y1="${y + 1}" x2="1236" y2="${y + 1}" stroke="${t.border}" stroke-width="2"/>`,
      );
      y += 2;
    }
    const rowHeight = Math.max(...names.map((name) => byName[name].height));
    const totalWidth = names.reduce((sum, name) => sum + byName[name].width, 0);
    const gap = names.length > 1 ? (width - totalWidth) / (names.length - 1) : 0;
    let x = names.length > 1 ? 0 : (width - totalWidth) / 2;
    for (const name of names) {
      const section = byName[name];
      parts.push(`<g transform="translate(${x.toFixed(1)} ${y})">\n${section.body}\n</g>`);
      plainText.push(section.title, section.body.replace(/<[^>]+>/g, ' '));
      x += section.width + gap;
    }
    y += rowHeight;
  }
  const height = y;
  const title = `${config.fullName} — ${config.role}, ${config.location}`;
  // One shared animation loop for the whole box (14s build-hold-clear).
  const css = `${await fontCss(`${title} ${plainText.join(' ')}`)}${animationCss(14)}`;
  return {
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>${css}</style>
<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18" fill="${t.card}" stroke="${t.border}" stroke-width="2"/>
${parts.join('\n')}
</svg>
`,
  };
}

for (const theme of ['light', 'dark']) {
  const { svg, height } = await oneBoxSvg(theme);
  await writeFile(join(here, 'cards', `profile-onebox-${theme}.svg`), svg);
  console.log(`Rendered profile-onebox-${theme}.svg (1280x${height})`);
}

// README: the one box as a single picture. Links inside an SVG image are
// not clickable, so one small plain-text link row sits below it.
const linkRow = config.links
  .map((link) => `[${link.name}](${link.url})`)
  .join(' | ');
const readme = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/profile-onebox-dark.svg?v=2"><img alt="${esc(config.fullName)} — ${esc(config.role)}, ${esc(config.location)}" src="profile/cards/profile-onebox-light.svg?v=2" width="100%"></picture>

${linkRow}

**Project:** [LIFE LINE INVOICE](https://lifeline.hbadsha.online) — bill, invoice and quotation website.
`;
await writeFile(join(root, 'README.md'), readme);
console.log('Wrote README.md');

// Local preview: the one box in light and dark at GitHub README width.
function previewSection(theme) {
  const bg = theme === 'dark' ? '#0d1117' : '#ffffff';
  const fg = theme === 'dark' ? '#e6edf3' : '#1f2328';
  const links = config.links
    .map((link) => `<a href="${esc(link.url)}" style="color:${fg}">${esc(link.name)}</a>`)
    .join(' | ');
  return `<section style="background:${bg};color:${fg};padding:32px 16px">
<h2 style="font-family:monospace;text-align:center">${theme} mode</h2>
<div style="max-width:1012px;margin:0 auto;text-align:center">
<img alt="${esc(config.fullName)} — ${esc(config.role)}" src="cards/profile-onebox-${theme}.svg" style="width:100%">
<p style="font-family:monospace">${links}</p>
</div>
</section>`;
}
await writeFile(join(here, 'preview.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(config.fullName)} — GitHub profile preview</title>
<style>body{margin:0}img{vertical-align:top;margin:4px 0}</style></head>
<body>
${previewSection('light')}
${previewSection('dark')}
</body></html>
`);
console.log('Wrote profile/preview.html');
