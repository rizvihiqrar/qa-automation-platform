const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startFakeBroker } = require('./fake-broker.js');
const { publishPact, canIDeploy, toGateCheck, BrokerError } = require('./client.js');
const { main } = require('./cli.js');

const pactFile = path.join(__dirname, '..', 'pacts', 'FrontendApp-UsersAPI.json');
let broker;
afterEach(async () => { if (broker) await broker.close(); broker = null; });

describe('publish', () => {
  test('puts the pact under its provider, consumer and version', async () => {
    broker = await startFakeBroker();
    const r = await publishPact({ brokerUrl: broker.url, pactFile, version: '1.2.3' });
    expect(r).toEqual({ consumer: 'FrontendApp', provider: 'UsersAPI', version: '1.2.3', tag: null });
    expect(broker.state.pacts).toHaveLength(1);
    expect(broker.state.pacts[0].body.interactions).toHaveLength(3);
  });
  test('tags the version when a tag is given', async () => {
    broker = await startFakeBroker();
    await publishPact({ brokerUrl: broker.url, pactFile, version: '1.2.3', tag: 'main' });
    expect(broker.state.tags).toEqual([{ pacticipant: 'FrontendApp', version: '1.2.3', tag: 'main' }]);
  });
  test('needs a version', async () => {
    await expect(publishPact({ brokerUrl: 'http://127.0.0.1:1', pactFile })).rejects.toThrow(BrokerError);
  });
  test('sends the sign-in when a user is given', async () => {
    broker = await startFakeBroker({ requireAuth: `Basic ${Buffer.from('demo:demo').toString('base64')}` });
    await publishPact({ brokerUrl: broker.url, pactFile, version: '1', user: 'demo', password: 'demo' });
    expect(broker.state.pacts).toHaveLength(1);
  });
  test('a refused sign-in is an error, not a silent pass', async () => {
    broker = await startFakeBroker({ requireAuth: 'Basic x' });
    await expect(publishPact({ brokerUrl: broker.url, pactFile, version: '1' })).rejects.toThrow(/refused the pact \(HTTP 401\)/);
  });
  test('a broker that is not running is named', async () => {
    await expect(publishPact({ brokerUrl: 'http://127.0.0.1:1', pactFile, version: '1' })).rejects.toThrow(/Cannot reach the broker/);
  });
  test('a pact file with no names is rejected', async () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pact-')), 'p.json');
    fs.writeFileSync(f, '{"interactions":[]}');
    await expect(publishPact({ brokerUrl: 'http://127.0.0.1:1', pactFile: f, version: '1' })).rejects.toThrow(/no consumer or provider/);
  });
});

describe('can-i-deploy', () => {
  test('yes when the broker holds a passing verification', async () => {
    broker = await startFakeBroker({ verifications: { 'FrontendApp@1.2.3': true } });
    const r = await canIDeploy({ brokerUrl: broker.url, pacticipant: 'FrontendApp', version: '1.2.3' });
    expect(r.deployable).toBe(true);
  });
  test('no when the verification failed', async () => {
    broker = await startFakeBroker({ verifications: { 'FrontendApp@1.2.3': false } });
    const r = await canIDeploy({ brokerUrl: broker.url, pacticipant: 'FrontendApp', version: '1.2.3' });
    expect(r).toMatchObject({ deployable: false, known: true });
  });
  test('unknown when there is no verification yet, and unknown is not a pass', async () => {
    broker = await startFakeBroker();
    const r = await canIDeploy({ brokerUrl: broker.url, pacticipant: 'FrontendApp', version: '9.9.9' });
    expect(r).toMatchObject({ deployable: false, known: false });
    expect(toGateCheck(r)).toMatchObject({ passed: false });
    expect(toGateCheck(r).summary).toMatch(/unknown/);
  });
  test('needs a name and a version', async () => {
    await expect(canIDeploy({ brokerUrl: 'http://127.0.0.1:1' })).rejects.toThrow(BrokerError);
  });
  test('asks the broker about the right version and a service name with spaces', async () => {
    broker = await startFakeBroker();
    await canIDeploy({ brokerUrl: broker.url, pacticipant: 'Front End', version: '1' });
    expect(broker.state.requests[0].url).toContain('q[][pacticipant]=Front%20End');
  });
});

describe('Release Gate hand-off', () => {
  test('a yes becomes { passed: true, summary }', () => {
    expect(toGateCheck({ pacticipant: 'A', version: '1', deployable: true, known: true, reason: 'ok' })).toEqual({ passed: true, summary: 'can-i-deploy A 1: yes. ok' });
  });
  test('a no becomes { passed: false } with the broker reason', () => {
    expect(toGateCheck({ pacticipant: 'A', version: '1', deployable: false, known: true, reason: 'verification failed' })).toEqual({ passed: false, summary: 'can-i-deploy A 1: no. verification failed' });
  });
});

describe('command line', () => {
  const out = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cid-')), 'contract.json');
  test('publish exits 0', async () => {
    broker = await startFakeBroker();
    const r = await main(['publish', '--url', broker.url, '--version', '2.0.0', '--tag', 'main']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/version 2.0.0 \(tag main\)/);
  });
  test('can-i-deploy exits 0 on yes and writes the gate file', async () => {
    broker = await startFakeBroker({ verifications: { 'FrontendApp@2.0.0': true } });
    const f = out();
    const r = await main(['can-i-deploy', '--url', broker.url, '--version', '2.0.0', '--out', f]);
    expect(r.code).toBe(0);
    expect(JSON.parse(fs.readFileSync(f, 'utf8')).passed).toBe(true);
  });
  test('can-i-deploy exits 1 on no and the file says passed false', async () => {
    broker = await startFakeBroker({ verifications: { 'FrontendApp@2.0.0': false } });
    const f = out();
    const r = await main(['can-i-deploy', '--url', broker.url, '--version', '2.0.0', '--out', f]);
    expect(r.code).toBe(1);
    expect(JSON.parse(fs.readFileSync(f, 'utf8')).passed).toBe(false);
  });
  test('can-i-deploy exits 1 on unknown', async () => {
    broker = await startFakeBroker();
    expect((await main(['can-i-deploy', '--url', broker.url, '--version', '0.0.1'])).code).toBe(1);
  });
  test('bad input is an error', async () => {
    await expect(main(['nope'])).rejects.toThrow(/Use one of/);
    await expect(main(['publish'])).rejects.toThrow(/--url is needed/);
    await expect(main(['publish', '--url'])).rejects.toThrow(/Missing value/);
    await expect(main(['publish', '--wat', 'x'])).rejects.toThrow(/Unknown option/);
  });
  test('the sign-in comes from the environment', async () => {
    broker = await startFakeBroker({ requireAuth: `Basic ${Buffer.from('u:p').toString('base64')}` });
    const r = await main(['publish', '--url', broker.url, '--version', '3'], { PACT_BROKER_USERNAME: 'u', PACT_BROKER_PASSWORD: 'p' });
    expect(r.code).toBe(0);
  });
});

describe('record a verification', () => {
  test('a passing result turns unknown into yes', async () => {
    broker = await startFakeBroker();
    await main(['publish', '--url', broker.url, '--version', '4.0.0']);
    expect((await main(['can-i-deploy', '--url', broker.url, '--version', '4.0.0'])).code).toBe(1);
    const r = await main(['record', '--url', broker.url, '--version', '4.0.0', '--provider-version', 'p1', '--success', 'true']);
    expect(r.code).toBe(0);
    expect(broker.state.verificationsPosted[0]).toEqual({ success: true, providerApplicationVersion: 'p1' });
    expect((await main(['can-i-deploy', '--url', broker.url, '--version', '4.0.0'])).code).toBe(0);
  });
  test('a failing result turns it into no', async () => {
    broker = await startFakeBroker();
    await main(['publish', '--url', broker.url, '--version', '5.0.0']);
    await main(['record', '--url', broker.url, '--version', '5.0.0', '--provider-version', 'p1', '--success', 'false']);
    const r = await main(['can-i-deploy', '--url', broker.url, '--version', '5.0.0']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/: no\./);
  });
  test('recording against a pact that was never published is an error', async () => {
    broker = await startFakeBroker();
    await expect(main(['record', '--url', broker.url, '--version', '6.0.0', '--provider-version', 'p1', '--success', 'true'])).rejects.toThrow(/No published pact/);
  });
  test('success must be true or false, and a provider version is needed', async () => {
    await expect(main(['record', '--url', 'http://x', '--version', '1', '--provider-version', 'p', '--success', 'maybe'])).rejects.toThrow(/must be true or false/);
    await expect(main(['record', '--url', 'http://x', '--version', '1', '--success', 'true'])).rejects.toThrow(/provider version/);
  });
});

test('a reason with line breaks becomes one line, so the gate table stays intact', () => {
  expect(toGateCheck({ pacticipant: 'A', version: '1', deployable: true, known: true, reason: 'one\ntwo\n\nthree' }).summary).toBe('can-i-deploy A 1: yes. one two three');
});

describe('safety and errors', () => {
  test('a link to another host is refused and the sign-in is not sent', async () => {
    const other = await startFakeBroker();
    broker = await startFakeBroker();
    await main(['publish', '--url', broker.url, '--version', '7.0.0']);
    const realFetch = global.fetch;
    global.fetch = (u, o) => realFetch(u, o).then(async (r) => {
      const text = await r.text();
      return new Response(text.replace(broker.url, other.url), { status: r.status, headers: r.headers });
    });
    try {
      await expect(main(['record', '--url', broker.url, '--version', '7.0.0', '--provider-version', 'p', '--success', 'true'], { PACT_BROKER_USERNAME: 'u', PACT_BROKER_PASSWORD: 'p' })).rejects.toThrow(/another host/);
    } finally {
      global.fetch = realFetch;
    }
    expect(other.state.requests).toHaveLength(0);
    await other.close();
  });
  test('record uses the names in the pact file it is given', async () => {
    broker = await startFakeBroker();
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pact-')), 'other.json');
    fs.writeFileSync(f, JSON.stringify({ consumer: { name: 'Mobile' }, provider: { name: 'Orders' }, interactions: [] }));
    await main(['publish', '--url', broker.url, '--version', '8', '--pact', f]);
    const r = await main(['record', '--url', broker.url, '--version', '8', '--provider-version', 'p', '--success', 'true', '--pact', f]);
    expect(r.out).toMatch(/Orders p against Mobile 8/);
  });
});
