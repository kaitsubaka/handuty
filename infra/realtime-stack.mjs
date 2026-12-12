// CloudFormation template of the realtime stack: one AppSync Events API per Amplify environment,
// trusting that environment's Gen 3 backend as its OpenID Connect issuer, with the `inbox`
// namespace. Built in code (no CDK) because it is two resources; `scripts/deploy-realtime.mjs`
// deploys it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HANDLERS = join(dirname(fileURLToPath(import.meta.url)), 'inbox-handlers.js');

/** Escapes a URL for the `ClientId` regular expression, which AppSync matches against `aud`. */
function exactly(text) {
  return '^' + text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '$';
}

/**
 * @param {{ app: string, env: string, issuer: string, handlerCode?: string }} options
 *   `issuer` is the backend URL (`AMPLIFY_BACKEND_URL`): the `iss` and `aud` of its JWTs.
 */
export function realtimeTemplate({ app, env, issuer, handlerCode }) {
  if (!/^https:\/\/[^/]+$/.test(issuer)) {
    throw new Error(`[realtime] the issuer must be an https origin, got "${issuer}"`);
  }
  const oidc = [{ AuthType: 'OPENID_CONNECT' }];
  return {
    AWSTemplateFormatVersion: '2010-09-09',
    Description: `${app} ${env}: realtime chat notifications (AppSync Events)`,
    Resources: {
      Api: {
        Type: 'AWS::AppSync::Api',
        Properties: {
          Name: `${app}-${env}-realtime`,
          EventConfig: {
            AuthProviders: [
              {
                AuthType: 'OPENID_CONNECT',
                OpenIDConnectConfig: { Issuer: issuer, ClientId: exactly(issuer) },
              },
            ],
            ConnectionAuthModes: oidc,
            DefaultPublishAuthModes: oidc,
            DefaultSubscribeAuthModes: oidc,
          },
        },
      },
      Inbox: {
        Type: 'AWS::AppSync::ChannelNamespace',
        Properties: {
          ApiId: { 'Fn::GetAtt': ['Api', 'ApiId'] },
          Name: 'inbox',
          CodeHandlers: handlerCode ?? readFileSync(HANDLERS, 'utf8'),
        },
      },
    },
    Outputs: {
      HttpHost: { Value: { 'Fn::GetAtt': ['Api', 'Dns.Http'] } },
      RealtimeHost: { Value: { 'Fn::GetAtt': ['Api', 'Dns.Realtime'] } },
    },
  };
}
