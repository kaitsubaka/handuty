#!/usr/bin/env node
// Deploys the realtime stack (AppSync Events) of one Amplify environment and stores its hosts as
// that environment's build variables, so the next `aws amplifygen3 deploy` connects the chat.
//
//   node scripts/deploy-realtime.mjs preview
//   node scripts/deploy-realtime.mjs production
//
// Run it again if the environment's backend URL changes (the stack trusts that exact issuer).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { realtimeTemplate } from '../infra/realtime-stack.mjs';

const APP = 'handuty';
const env = process.argv[2];
if (!['preview', 'production'].includes(env)) {
  console.error('usage: node scripts/deploy-realtime.mjs <preview|production>');
  process.exit(2);
}
const region = process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? 'us-east-1';
const stack = `${APP}-realtime-${env}`;

function aws(args, { json = true } = {}) {
  const out = execFileSync(
    'aws',
    [...args, '--region', region, ...(json ? ['--output', 'json'] : [])],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  return json && out.trim() ? JSON.parse(out) : out;
}

const { EnvironmentVariables = [] } = aws([
  'amplifygen3',
  'deployment',
  'get',
  '-e',
  env,
  '--app',
  APP,
]);
const issuer = EnvironmentVariables.find((v) => v.Key === 'AMPLIFY_BACKEND_URL')?.Value;
if (!issuer) {
  throw new Error(`[realtime] ${env} has no deployment with a backend yet: deploy it first`);
}

const dir = mkdtempSync(join(tmpdir(), 'handuty-realtime-'));
try {
  const file = join(dir, 'template.json');
  writeFileSync(file, JSON.stringify(realtimeTemplate({ app: APP, env, issuer }), null, 2));
  console.log(`[realtime] deploying ${stack}`);
  execFileSync(
    'aws',
    [
      'cloudformation',
      'deploy',
      '--stack-name',
      stack,
      '--template-file',
      file,
      '--no-fail-on-empty-changeset',
      '--tags',
      `app=${APP}`,
      `env=${env}`,
      '--region',
      region,
    ],
    { stdio: 'inherit' },
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const { Stacks } = aws(['cloudformation', 'describe-stacks', '--stack-name', stack]);
const outputs = Object.fromEntries(Stacks[0].Outputs.map((o) => [o.OutputKey, o.OutputValue]));
for (const [key, value] of [
  ['HANDUTY_REALTIME_HTTP_HOST', outputs.HttpHost],
  ['HANDUTY_REALTIME_HOST', outputs.RealtimeHost],
]) {
  aws(['amplifygen3', 'var', 'set', key, value, '-e', env, '--app', APP], { json: false });
}
console.log(
  `[realtime] ${env} uses ${outputs.RealtimeHost}; run \`aws amplifygen3 deploy\` to build it in.`,
);
