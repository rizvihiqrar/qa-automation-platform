'use strict';
// A tiny stand-in for the parts of the Pact Broker API the client uses, so the tests need no Docker.
// It keeps published pacts and tags in memory and answers matrix questions from "verifications" the test sets.
const http = require('node:http');

function startFakeBroker({ verifications = {}, requireAuth = null } = {}) {
  const state = { pacts: [], tags: [], requests: [], verifications };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      state.requests.push({ method: req.method, url: req.url, auth: req.headers.authorization ?? null });
      const send = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(obj ? JSON.stringify(obj) : ''); };
      if (requireAuth && req.headers.authorization !== requireAuth) return send(401, { error: 'unauthorized' });
      const url = new URL(req.url, 'http://x');
      const pact = /^\/pacts\/provider\/([^/]+)\/consumer\/([^/]+)\/version\/([^/]+)$/.exec(url.pathname);
      const tag = /^\/pacticipants\/([^/]+)\/versions\/([^/]+)\/tags\/([^/]+)$/.exec(url.pathname);
      const pactGet = /^\/pacts\/provider\/([^/]+)\/consumer\/([^/]+)\/version\/([^/]+)$/.exec(url.pathname);
      if (req.method === 'GET' && pactGet) {
        const found = state.pacts.find((p) => p.consumer === decodeURIComponent(pactGet[2]) && p.version === decodeURIComponent(pactGet[3]));
        if (!found) return send(404, {});
        return send(200, { _links: { 'pb:publish-verification-results': { href: `http://${req.headers.host}/verification/${encodeURIComponent(found.consumer)}/${encodeURIComponent(found.version)}` } } });
      }
      const ver = /^\/verification\/([^/]+)\/([^/]+)$/.exec(url.pathname);
      if (req.method === 'POST' && ver) {
        const b = JSON.parse(body);
        state.verificationsPosted = [...(state.verificationsPosted ?? []), b];
        state.verifications[`${decodeURIComponent(ver[1])}@${decodeURIComponent(ver[2])}`] = b.success;
        return send(201, {});
      }
      if (req.method === 'PUT' && pact) { state.pacts.push({ provider: decodeURIComponent(pact[1]), consumer: decodeURIComponent(pact[2]), version: decodeURIComponent(pact[3]), body: JSON.parse(body) }); return send(201, {}); }
      if (req.method === 'PUT' && tag) { state.tags.push({ pacticipant: decodeURIComponent(tag[1]), version: decodeURIComponent(tag[2]), tag: decodeURIComponent(tag[3]) }); return send(201, {}); }
      if (req.method === 'GET' && url.pathname === '/matrix') {
        const key = `${url.searchParams.get('q[][pacticipant]')}@${url.searchParams.get('q[][version]')}`;
        const v = state.verifications[key];
        if (v === undefined) return send(200, { summary: { deployable: null, reason: 'There is no verified pact between this version and the providers it needs' } });
        return send(200, { summary: { deployable: v, reason: v ? 'All required verification results are published and successful' : 'The provider verification failed' } });
      }
      return send(404, { error: 'not found' });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, state, close: () => new Promise((r) => server.close(r)) })));
}

module.exports = { startFakeBroker };
