'use strict';
// node broker/cli.js publish --url <broker> --version <v> [--tag <t>] [--pact <file>]
// (record also reads --pact, so it names the same consumer and provider)
// node broker/cli.js record --url <broker> --version <v> --provider-version <pv> --success true|false
// node broker/cli.js can-i-deploy --url <broker> --pacticipant <name> --version <v> --out <file>
// Exit codes: 0 yes, 1 no or unknown, 2 bad input or the broker cannot be reached.
const fs = require('node:fs');
const path = require('node:path');
const { publishPact, publishVerification, canIDeploy, toGateCheck, BrokerError } = require('./client.js');

const DEFAULT_PACT = path.join(__dirname, '..', 'pacts', 'FrontendApp-UsersAPI.json');
const FLAGS = new Set(['url', 'version', 'tag', 'pact', 'pacticipant', 'out', 'provider-version', 'success']);

function parse(argv) {
  const [command, ...rest] = argv;
  if (command !== 'publish' && command !== 'record' && command !== 'can-i-deploy') throw new BrokerError('Use one of: publish, record, can-i-deploy');
  const o = {};
  for (let i = 0; i < rest.length; i += 2) {
    const name = rest[i]?.replace(/^--/, '');
    if (!rest[i]?.startsWith('--') || !FLAGS.has(name)) throw new BrokerError(`Unknown option: ${rest[i]}`);
    if (rest[i + 1] === undefined) throw new BrokerError(`Missing value for ${rest[i]}`);
    o[name] = rest[i + 1];
  }
  if (!o.url) throw new BrokerError('--url is needed');
  return { command, o };
}

async function main(argv, env = process.env) {
  const { command, o } = parse(argv);
  const creds = { user: env.PACT_BROKER_USERNAME, password: env.PACT_BROKER_PASSWORD };
  if (command === 'publish') {
    const r = await publishPact({ brokerUrl: o.url, pactFile: o.pact ?? DEFAULT_PACT, version: o.version, tag: o.tag, ...creds });
    return { code: 0, out: `Published ${r.consumer} to ${r.provider} as version ${r.version}${r.tag ? ` (tag ${r.tag})` : ''}` };
  }
  if (command === 'record') {
    const pact = JSON.parse(fs.readFileSync(o.pact ?? DEFAULT_PACT, 'utf8'));
    if (o.success !== 'true' && o.success !== 'false') throw new BrokerError('--success must be true or false');
    const r = await publishVerification({ brokerUrl: o.url, consumer: pact.consumer.name, provider: pact.provider.name, version: o.version, providerVersion: o['provider-version'], success: o.success === 'true', ...creds });
    return { code: 0, out: `Recorded ${r.success ? 'a passing' : 'a failing'} check of ${r.provider} ${r.providerVersion} against ${r.consumer} ${r.version}` };
  }
  const r = await canIDeploy({ brokerUrl: o.url, pacticipant: o.pacticipant ?? JSON.parse(fs.readFileSync(DEFAULT_PACT, 'utf8')).consumer.name, version: o.version, ...creds });
  const check = toGateCheck(r);
  if (o.out) fs.writeFileSync(o.out, JSON.stringify(check, null, 2) + '\n');
  return { code: r.deployable ? 0 : 1, out: check.summary };
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (r) => { console.log(r.out); process.exitCode = r.code; },
    (e) => {
      console.error(e instanceof BrokerError ? e.message : `Unexpected problem: ${e.message}`);
      process.exitCode = 2;
    },
  );
}

module.exports = { main };
