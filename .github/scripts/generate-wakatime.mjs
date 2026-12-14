import fs from 'node:fs';
import path from 'node:path';

const USERNAME = process.env.WAKATIME_USERNAME || 'afragXD';
const API_KEY = (process.env.WAKATIME_API_KEY || '').trim();
const PRIMARY_RANGE = process.env.WAKATIME_RANGE || 'all_time';
const OUTPUT_DIR = path.resolve(process.cwd(), 'assets', 'generated');
const IS_PLACEHOLDER = process.argv.includes('--placeholder');

const THEMES = {
  dark: {
    bg: '#0d1117',
    panel: '#161b22',
    border: '#30363d',
    divider: '#21262d',
    text: '#e6edf3',
    muted: '#8b949e',
    subtle: '#6e7681',
    accent: '#38bdf8',
    barTrack: '#21262d',
    barFills: ['#38bdf8', '#22d3ee', '#60a5fa', '#818cf8', '#34d399', '#94a3b8', '#64748b', '#475569'],
  },
  light: {
    bg: '#ffffff',
    panel: '#f6f8fa',
    border: '#d0d7de',
    divider: '#e2e8f0',
    text: '#0f172a',
    muted: '#475569',
    subtle: '#64748b',
    accent: '#0284c7',
    barTrack: '#e2e8f0',
    barFills: ['#0284c7', '#0891b2', '#2563eb', '#4f46e5', '#059669', '#475569', '#64748b', '#94a3b8'],
  },
};

const RANGE_LABELS = {
  all_time: 'ALL TIME',
  last_year: 'LAST YEAR',
  last_6_months: 'LAST 6 MONTHS',
  last_30_days: 'LAST 30 DAYS',
  last_7_days: 'LAST 7 DAYS',
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncate(str, maxLen) {
  if (str.length <= maxLen) return str;
  return `${str.slice(0, maxLen - 1)}…`;
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchStatsForRange(range) {
  const endpoint = API_KEY
    ? `https://wakatime.com/api/v1/users/current/stats/${range}`
    : `https://wakatime.com/api/v1/users/${encodeURIComponent(USERNAME)}/stats/${range}`;

  const headers = {
    Accept: 'application/json',
    'User-Agent': 'afragXD-profile-stats-generator',
  };

  if (API_KEY) {
    headers.Authorization = `Basic ${Buffer.from(API_KEY).toString('base64')}`;
  }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const res = await fetch(endpoint, { headers });
    if (res.status === 202 && attempt < 3) {
      console.log(`WakaTime stats for "${range}" are computing (HTTP 202). Retrying (${attempt}/3)...`);
      await sleep(5000);
      continue;
    }

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} for ${range}: ${body.slice(0, 200)}`);
    }

    const json = await res.json();
    const data = json?.data;
    if (data && Array.isArray(data.languages) && data.languages.length > 0) {
      return { range, data };
    }

    if (attempt < 3 && data?.status === 'pending_update') {
      console.log(`WakaTime stats for "${range}" pending update. Retrying (${attempt}/3)...`);
      await sleep(5000);
      continue;
    }

    throw new Error(`Empty languages payload for ${range}`);
  }

  throw new Error(`Timed out waiting for WakaTime stats (${range})`);
}

async function fetchWakaTimeStats() {
  const rangesToTry = PRIMARY_RANGE === 'all_time'
    ? ['all_time', 'last_year', 'last_30_days']
    : [PRIMARY_RANGE, 'last_year'];

  let lastErr;
  for (const range of rangesToTry) {
    try {
      return await fetchStatsForRange(range);
    } catch (err) {
      lastErr = err;
      console.warn(`Failed range "${range}": ${err.message}`);
    }
  }
  throw lastErr;
}

function renderCard({ themeName, stats, range, isPlaceholder = false }) {
  const t = THEMES[themeName];
  const width = 900;
  const height = 228;
  const syncedDate = new Date().toISOString().slice(0, 10);
  const rangeLabel = RANGE_LABELS[range] || range.toUpperCase();

  const totalText = stats?.human_readable_total_including_other_language
    || stats?.human_readable_total
    || 'Awaiting sync';
  const dailyAvgText = stats?.human_readable_daily_average_including_other_language
    || stats?.human_readable_daily_average
    || '';

  const headerRight = dailyAvgText
    ? `TOTAL: ${totalText.toUpperCase()}  ·  AVG: ${dailyAvgText.toUpperCase()}/DAY`
    : `TOTAL: ${totalText.toUpperCase()}`;

  const languages = (stats?.languages || [])
    .filter((l) => l.name && l.name.toLowerCase() !== 'other')
    .slice(0, 8);
  const maxPercent = Math.max(...languages.map((l) => Number(l.percent) || 0), 1);

  const colWidth = 398;
  const leftX = 32;
  const rightX = 470;
  const startY = 69;
  const rowGap = 31;

  let bodySvg = '';

  if (isPlaceholder || languages.length === 0) {
    bodySvg = `
    <text x="450" y="120" text-anchor="middle" class="mono" font-size="13" fill="${t.muted}">
      WakaTime telemetry will populate automatically on the first GitHub Actions run.
    </text>
    <text x="450" y="144" text-anchor="middle" class="mono" font-size="11" fill="${t.subtle}">
      Ensure WakaTime profile is public or configure WAKATIME_API_KEY in repository secrets.
    </text>`;
  } else {
    bodySvg = languages
      .map((lang, idx) => {
        const col = idx < 4 ? 0 : 1;
        const row = idx % 4;
        const x = col === 0 ? leftX : rightX;
        const y = startY + row * rowGap;
        const name = escapeXml(truncate(lang.name || 'Unknown', 18));
        const timeText = escapeXml(lang.text || '');
        const pct = Number(lang.percent) || 0;
        const pctText = `${pct.toFixed(1)}%`;
        const barWidth = Math.max(4, Math.round((pct / maxPercent) * colWidth));
        const fill = t.barFills[idx % t.barFills.length];

        return `
    <g transform="translate(${x}, ${y})">
      <circle cx="4" cy="-4" r="3" fill="${fill}" />
      <text x="15" y="0" class="mono" font-size="12" font-weight="600" fill="${t.text}">${name}</text>
      <text x="${colWidth - 52}" y="0" text-anchor="end" class="mono" font-size="11" fill="${t.subtle}">${timeText}</text>
      <text x="${colWidth}" y="0" text-anchor="end" class="mono" font-size="11.5" font-weight="600" fill="${t.muted}">${pctText}</text>
      <rect x="0" y="9" width="${colWidth}" height="5" rx="2.5" fill="${t.barTrack}" />
      <rect x="0" y="9" width="${barWidth}" height="5" rx="2.5" fill="${fill}" />
    </g>`;
      })
      .join('');
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" role="img" aria-labelledby="title desc">
  <title id="title">WakaTime Coding Telemetry — ${escapeXml(USERNAME)}</title>
  <desc id="desc">Top programming languages and coding time tracked via WakaTime (${escapeXml(rangeLabel)}).</desc>
  <defs>
    <clipPath id="waka-clip-${themeName}">
      <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="10" />
    </clipPath>
    <style>
      .mono { font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    </style>
  </defs>

  <g clip-path="url(#waka-clip-${themeName})">
    <rect x="0" y="0" width="${width}" height="${height}" fill="${t.bg}" />

    <!-- Top telemetry strip -->
    <line x1="0" y1="40" x2="${width}" y2="40" stroke="${t.divider}" stroke-width="1" />
    <circle cx="32" cy="20" r="3" fill="${t.accent}" />
    <text x="44" y="24" class="mono" font-size="11" fill="${t.muted}" letter-spacing="1.3">WAKATIME // CODING TELEMETRY</text>
    <text x="868" y="24" text-anchor="end" class="mono" font-size="10.5" fill="${t.subtle}" letter-spacing="0.8">${escapeXml(headerRight)}</text>

    <!-- Language breakdown -->
    ${bodySvg}

    <!-- Bottom metadata bar -->
    <line x1="0" y1="192" x2="${width}" y2="192" stroke="${t.divider}" stroke-width="1" />
    <text x="32" y="213" class="mono" font-size="10" fill="${t.subtle}" letter-spacing="1">RANGE: ${escapeXml(rangeLabel)}  ·  USER: @${escapeXml(USERNAME)}</text>
    <text x="868" y="213" text-anchor="end" class="mono" font-size="10" fill="${t.subtle}" letter-spacing="0.8">${isPlaceholder ? 'STATUS: PENDING INITIAL SYNC' : `SYNCED: ${syncedDate} UTC`}</text>
  </g>

  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="10" stroke="${t.border}" stroke-width="1" />
  <path d="M 1 16 L 1 10 Q 1 1 10 1 L 16 1" stroke="${t.accent}" stroke-opacity="0.7" stroke-width="1.5" fill="none" />
  <path d="M ${width - 16} ${height - 1} L ${width - 10} ${height - 1} Q ${width - 1} ${height - 1} ${width - 1} ${height - 10} L ${width - 1} ${height - 16}" stroke="${t.accent}" stroke-opacity="0.7" stroke-width="1.5" fill="none" />
</svg>
`;
}

function writeCards({ stats, range, isPlaceholder = false }) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  for (const themeName of ['dark', 'light']) {
    const svg = renderCard({ themeName, stats, range, isPlaceholder });
    const outPath = path.join(OUTPUT_DIR, `wakatime-${themeName}.svg`);
    fs.writeFileSync(outPath, svg, 'utf8');
    console.log(`Wrote ${outPath}`);
  }
}

async function main() {
  if (IS_PLACEHOLDER) {
    writeCards({ stats: null, range: PRIMARY_RANGE, isPlaceholder: true });
    return;
  }

  try {
    const { range, data } = await fetchWakaTimeStats();
    writeCards({ stats: data, range, isPlaceholder: false });
  } catch (err) {
    console.error(`WakaTime sync warning: ${err.message}`);
    const darkExists = fs.existsSync(path.join(OUTPUT_DIR, 'wakatime-dark.svg'));
    const lightExists = fs.existsSync(path.join(OUTPUT_DIR, 'wakatime-light.svg'));
    if (darkExists && lightExists) {
      console.log('Keeping previously generated WakaTime SVGs.');
      process.exit(0);
    }
    console.log('Generating placeholder WakaTime SVGs so README renders cleanly.');
    writeCards({ stats: null, range: PRIMARY_RANGE, isPlaceholder: true });
  }
}

main();
