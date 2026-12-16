// Fetch public GitHub data for the profile cards.
//
// Reads the contribution calendar, commit / PR / issue counts, stars, repos,
// followers and language sizes from the GitHub GraphQL API and saves them to
// profile/data/github.json, which render.mjs picks up. With no GITHUB_TOKEN
// it prints a message and exits cleanly, so local renders use sample data.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('No GITHUB_TOKEN set — skipping fetch, cards will use sample data.');
  process.exit(0);
}

const query = `
  query ($login: String!) {
    user(login: $login) {
      followers { totalCount }
      pullRequests { totalCount }
      issues { totalCount }
      repositories(ownerAffiliations: OWNER, isFork: false, first: 100) {
        totalCount
        nodes {
          stargazerCount
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
            edges { size node { name color } }
          }
        }
      }
      contributionsCollection {
        totalCommitContributions
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays { date contributionCount contributionLevel }
          }
        }
      }
    }
  }
`;

const response = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': `${config.username}-profile-cards`,
  },
  body: JSON.stringify({ query, variables: { login: config.username } }),
});

if (!response.ok) {
  console.error(`GitHub GraphQL request failed: ${response.status} ${response.statusText}`);
  process.exit(1);
}

const payload = await response.json();
if (payload.errors?.length) {
  console.error('GitHub GraphQL errors:', JSON.stringify(payload.errors, null, 2));
  process.exit(1);
}

const user = payload.data.user;
const calendar = user.contributionsCollection.contributionCalendar;
const days = calendar.weeks.flatMap((week) =>
  week.contributionDays.map((day) => ({
    date: day.date,
    count: day.contributionCount,
    level: ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE']
      .indexOf(day.contributionLevel),
  })),
);

function streaks(allDays) {
  let longest = { length: 0, start: null, end: null };
  let run = 0;
  let runStart = null;
  for (const day of allDays) {
    if (day.count > 0) {
      if (run === 0) runStart = day.date;
      run += 1;
      if (run > longest.length) longest = { length: run, start: runStart, end: day.date };
    } else {
      run = 0;
      runStart = null;
    }
  }
  // Current streak: walk back from the last day (today may still be empty).
  let i = allDays.length - 1;
  if (i >= 0 && allDays[i].count === 0) i -= 1;
  let current = { length: 0, start: null, end: null };
  if (i >= 0 && allDays[i].count > 0) {
    const end = allDays[i].date;
    let length = 0;
    while (i >= 0 && allDays[i].count > 0) {
      length += 1;
      i -= 1;
    }
    current = { length, start: allDays[i + 1].date, end };
  }
  return { longest, current };
}

const languageSizes = new Map();
for (const repo of user.repositories.nodes) {
  for (const edge of repo.languages.edges) {
    const entry = languageSizes.get(edge.node.name) ?? { size: 0, color: edge.node.color };
    entry.size += edge.size;
    languageSizes.set(edge.node.name, entry);
  }
}
const totalSize = [...languageSizes.values()].reduce((sum, entry) => sum + entry.size, 0);
const languages = [...languageSizes.entries()]
  .map(([name, entry]) => ({
    name,
    color: entry.color,
    percent: totalSize ? Math.round((entry.size / totalSize) * 100) : 0,
  }))
  .filter((language) => language.percent > 0)
  .sort((a, b) => b.percent - a.percent)
  .slice(0, 6);
// Make the rounded percents add up to exactly 100 squares.
if (languages.length) {
  const drift = 100 - languages.reduce((sum, language) => sum + language.percent, 0);
  languages[0].percent += drift;
}

const { longest, current } = streaks(days);
const data = {
  generatedAt: new Date().toISOString(),
  totals: {
    commits: user.contributionsCollection.totalCommitContributions,
    pullRequests: user.pullRequests.totalCount,
    issues: user.issues.totalCount,
    stars: user.repositories.nodes.reduce((sum, repo) => sum + repo.stargazerCount, 0),
    repos: user.repositories.totalCount,
    followers: user.followers.totalCount,
  },
  languages,
  calendar: days,
  streak: {
    total: calendar.totalContributions,
    current,
    longest,
  },
};

await mkdir(join(here, 'data'), { recursive: true });
await writeFile(join(here, 'data', 'github.json'), `${JSON.stringify(data, null, 2)}\n`);
console.log(`Saved real GitHub data for ${config.username} to profile/data/github.json`);
