#!/usr/bin/env node
// Usage report for a deployed Handuty environment, read from what Amplify Gen 3 already records:
// the access log (one line per request, kept 7 days) and the CloudWatch metrics (kept 15 months).
// It sends nothing to third parties and never wakes the database.
//
//   npm run usage                      # production, last 7 days
//   npm run usage -- preview 3         # another environment, fewer days
//
// Needs AWS credentials (`aws login`) and the AWS CLI with `amplifygen3`.
import { execFileSync } from 'node:child_process';

const APP = 'handuty';
const env = process.argv[2] ?? 'production';
const days = Math.min(Math.max(Number(process.argv[3] ?? 7), 1), 7);
const metricDays = 30;
const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? 'us-east-1';

const BOTS = '/(?i)(bot|crawl|spider|slurp|curl|wget|python|node|go-http|headless|lighthouse)/';
const PAGE = `surface = "web" and content_type like /text\\/html/ and user_agent not like ${BOTS}`;

const ACTIONS = {
  register_profile: 'profiles completed',
  edit_profile: 'profiles edited',
  save_service: 'services saved',
  remove_service: 'services removed',
  book_service: 'bookings made',
  cancel_booking: 'bookings cancelled',
  rate_booking: 'bookings rated',
  open_chat: 'chats opened',
  send_message: 'messages sent',
};

function aws(args) {
  const out = execFileSync('aws', [...args, '--region', region, '--output', 'json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out.trim() ? JSON.parse(out) : {};
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function insights(query) {
  const end = Math.floor(Date.now() / 1000);
  const { queryId } = aws([
    'logs',
    'start-query',
    '--log-group-name',
    `/aws/amplifygen3/${APP}/${env}/access-logs`,
    '--start-time',
    String(end - days * 86400),
    '--end-time',
    String(end),
    '--query-string',
    query,
  ]);
  for (;;) {
    const result = aws(['logs', 'get-query-results', '--query-id', queryId]);
    if (['Complete', 'Failed', 'Cancelled', 'Timeout'].includes(result.status)) {
      if (result.status !== 'Complete') throw new Error(`Logs Insights query ${result.status}`);
      return result.results.map((row) =>
        Object.fromEntries(
          row.filter((f) => !f.field.startsWith('@ptr')).map((f) => [f.field, f.value]),
        ),
      );
    }
    await sleep(1000);
  }
}

function metricSeries(name) {
  const { Metrics = [] } = aws([
    'cloudwatch',
    'list-metrics',
    '--namespace',
    'AWS/AmplifyGen3',
    '--metric-name',
    name,
  ]);
  const has = (dims, key, value) => dims.some((d) => d.Name === key && d.Value === value);
  const series = Metrics.map((m) => m.Dimensions).filter(
    (d) =>
      has(d, 'AppName', APP) &&
      has(d, 'EnvironmentName', env) &&
      d.every((x) => ['AppName', 'EnvironmentName', 'Branch'].includes(x.Name)) &&
      (name.startsWith('Web') || d.some((x) => x.Name === 'Branch')),
  );
  if (series.length === 0) return new Map();
  const start = new Date(Date.now() - metricDays * 86400e3);
  start.setUTCHours(0, 0, 0, 0);
  const queries = series.map((Dimensions, i) => ({
    Id: `m${i}`,
    MetricStat: {
      Metric: { Namespace: 'AWS/AmplifyGen3', MetricName: name, Dimensions },
      Period: 86400,
      Stat: 'Sum',
    },
  }));
  const { MetricDataResults = [] } = aws([
    'cloudwatch',
    'get-metric-data',
    '--metric-data-queries',
    JSON.stringify(queries),
    '--start-time',
    start.toISOString(),
    '--end-time',
    new Date().toISOString(),
  ]);
  const byDay = new Map();
  for (const r of MetricDataResults) {
    r.Timestamps.forEach((t, i) => {
      const day = new Date(t).toISOString().slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + r.Values[i]);
    });
  }
  return byDay;
}

const day = (value) => String(value).slice(0, 10);

function table(rows, columns) {
  if (rows.length === 0) return '  (none)';
  const widths = columns.map(([key, title]) =>
    Math.max(title.length, ...rows.map((r) => String(r[key] ?? '').length)),
  );
  const line = (cells) => '  ' + cells.map((c, i) => String(c).padEnd(widths[i])).join('  ');
  return [
    line(columns.map(([, title]) => title)),
    ...rows.map((r) => line(columns.map(([key]) => r[key] ?? ''))),
  ].join('\n');
}

const { Items: users = [] } = aws([
  'amplifygen3',
  'backend',
  'user',
  'list',
  '--env',
  env,
  '--app',
  APP,
]);
const names = new Map(users.map((u) => [u.Id, u.Name || u.Email]));

const [visits, countries, signIns, actions] = await Promise.all([
  insights(
    `filter ${PAGE} | stats count(*) as page_loads, count_distinct(client_ip) as visitors by datefloor(@timestamp, 1d) as day | sort day asc`,
  ),
  insights(
    `filter ${PAGE} | stats count_distinct(client_ip) as visitors by client_country | sort visitors desc | limit 10`,
  ),
  insights(
    'filter surface = "backend" and auth_event = "sign_in" and auth_result = "success" | stats count(*) as sign_ins, max(@timestamp) as last by auth_user_id | sort sign_ins desc',
  ),
  insights(
    'filter surface = "backend" and path like /^\\/rest\\/rpc\\// and status_code < 300 | stats count(*) as calls by path',
  ),
]);

const web = metricSeries('WebRequests');
const backend = metricSeries('BackendRequests');
const metricDaysSeen = [...new Set([...web.keys(), ...backend.keys()])].sort();

console.log(
  `Handuty usage, ${env}, generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC\n`,
);

console.log(`Accounts: ${users.length}`);
console.log(
  table(
    users
      .toSorted((a, b) => b.CreatedAt.localeCompare(a.CreatedAt))
      .map((u) => ({ name: u.Name, created: day(u.CreatedAt) })),
    [
      ['name', 'Name'],
      ['created', 'Created'],
    ],
  ),
);

console.log(`\nVisits, last ${days} days (page loads by browsers, bots left out)`);
console.log(
  table(
    visits.map((v) => ({ ...v, day: day(v.day) })),
    [
      ['day', 'Day'],
      ['visitors', 'Visitors'],
      ['page_loads', 'Page loads'],
    ],
  ),
);

console.log(`\nVisitors by country, last ${days} days`);
console.log(
  table(countries, [
    ['client_country', 'Country'],
    ['visitors', 'Visitors'],
  ]),
);

console.log(`\nSign-ins, last ${days} days`);
console.log(
  table(
    signIns.map((s) => ({
      ...s,
      who: names.get(s.auth_user_id) ?? s.auth_user_id,
      last: day(s.last),
    })),
    [
      ['who', 'Account'],
      ['sign_ins', 'Sign-ins'],
      ['last', 'Last'],
    ],
  ),
);

console.log(`\nActions, last ${days} days`);
console.log(
  table(
    actions
      .map((a) => ({ what: ACTIONS[a.path.split('/').pop()], calls: a.calls }))
      .filter((a) => a.what)
      .toSorted((a, b) => b.calls - a.calls),
    [
      ['what', 'Action'],
      ['calls', 'Count'],
    ],
  ),
);

console.log(
  `\nRequests per day, last ${metricDays} days (metrics count every request, assets and bots included)`,
);
console.log(
  table(
    metricDaysSeen.map((d) => ({ day: d, web: web.get(d) ?? 0, backend: backend.get(d) ?? 0 })),
    [
      ['day', 'Day'],
      ['web', 'Site'],
      ['backend', 'Backend'],
    ],
  ),
);
