'use strict';
// A small client for the Pact Broker HTTP API: publish a pact, ask can-i-deploy, and write the answer
// in the shape the Release Gate reads ({ passed, summary }).
const fs = require('node:fs');

const auth = (user, password) => (user ? { Authorization: `Basic ${Buffer.from(`${user}:${password ?? ''}`).toString('base64')}` } : {});

class BrokerError extends Error {}

async function call(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch (e) {
    throw new BrokerError(`Cannot reach the broker at ${new URL(url).origin}: ${e.cause?.code ?? e.message}`);
  }
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { status: res.status, body };
}

// Publishes the pact file under a version, and tags that version (for example with the branch name).
async function publishPact({ brokerUrl, pactFile, version, tag, user, password }) {
  if (!version) throw new BrokerError('A version is needed to publish a pact');
  const pact = JSON.parse(fs.readFileSync(pactFile, 'utf8'));
  const consumer = pact.consumer?.name;
  const provider = pact.provider?.name;
  if (!consumer || !provider) throw new BrokerError(`${pactFile} has no consumer or provider name`);
  const headers = { 'Content-Type': 'application/json', ...auth(user, password) };
  const put = await call(`${brokerUrl}/pacts/provider/${encodeURIComponent(provider)}/consumer/${encodeURIComponent(consumer)}/version/${encodeURIComponent(version)}`, { method: 'PUT', headers, body: JSON.stringify(pact) });
  if (put.status !== 200 && put.status !== 201) throw new BrokerError(`The broker refused the pact (HTTP ${put.status})`);
  if (tag) {
    const t = await call(`${brokerUrl}/pacticipants/${encodeURIComponent(consumer)}/versions/${encodeURIComponent(version)}/tags/${encodeURIComponent(tag)}`, { method: 'PUT', headers });
    if (t.status !== 200 && t.status !== 201) throw new BrokerError(`The broker refused the tag (HTTP ${t.status})`);
  }
  return { consumer, provider, version, tag: tag ?? null };
}

// Records the result of checking the provider against a published pact. In a full set-up the Pact
// provider check does this itself; this step makes the same call, so a no-broker run can be tried by hand.
async function publishVerification({ brokerUrl, consumer, provider, version, providerVersion, success, user, password }) {
  if (!providerVersion) throw new BrokerError('A provider version is needed to record a verification');
  const headers = { Accept: 'application/hal+json', ...auth(user, password) };
  const pactUrl = `${brokerUrl}/pacts/provider/${encodeURIComponent(provider)}/consumer/${encodeURIComponent(consumer)}/version/${encodeURIComponent(version)}`;
  const pact = await call(pactUrl, { headers });
  const link = pact.body?._links?.['pb:publish-verification-results']?.href;
  if (pact.status !== 200 || !link) throw new BrokerError(`No published pact found for ${consumer} ${version} (HTTP ${pact.status})`);
  if (new URL(link).origin !== new URL(brokerUrl).origin) throw new BrokerError(`The broker sent a link to another host (${new URL(link).origin}); the sign-in was not sent there`);
  const res = await call(link, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ success, providerApplicationVersion: providerVersion }) });
  if (res.status !== 200 && res.status !== 201) throw new BrokerError(`The broker refused the verification result (HTTP ${res.status})`);
  return { consumer, provider, version, providerVersion, success };
}

// Asks whether a version of a service is safe to deploy, from the verification results the broker holds.
// deployable true means every pact it takes part in has a passing verification. null means no result yet.
async function canIDeploy({ brokerUrl, pacticipant, version, user, password }) {
  if (!pacticipant || !version) throw new BrokerError('A pacticipant name and a version are needed');
  const q = `q[][pacticipant]=${encodeURIComponent(pacticipant)}&q[][version]=${encodeURIComponent(version)}&latestby=cvp`;
  const res = await call(`${brokerUrl}/matrix?${q}`, { headers: auth(user, password) });
  if (res.status !== 200 || !res.body) throw new BrokerError(`The broker could not answer (HTTP ${res.status})`);
  const s = res.body.summary ?? {};
  return { pacticipant, version, deployable: s.deployable === true, known: s.deployable === true || s.deployable === false, reason: String(s.reason ?? 'no reason given') };
}

// What the Release Gate reads for a check: { passed, summary }. An unknown answer is not a pass.
function toGateCheck(r) {
  return { passed: r.deployable, summary: `can-i-deploy ${r.pacticipant} ${r.version}: ${r.deployable ? 'yes' : r.known ? 'no' : 'unknown'}. ${r.reason.replace(/\s+/g, ' ').trim()}` };
}

module.exports = { publishPact, publishVerification, canIDeploy, toGateCheck, BrokerError };
