import { test, expect, type APIRequestContext } from '@playwright/test';
import { admin, makeProduct, signUp, unusedEmail, PASSWORD, type Account } from '../design/helpers.ts';

// OWASP API Security Top 10 (2023) on this API. The web Top 10 sets in tests/owasp and the access-control
// matrix in tests/design already cover the web-shaped risks; these are the API-shaped ones they leave open.
// Five risks get a set here: API1 object-level authorization, API2 authentication, API4 resource consumption,
// API5 function-level authorization and API8 misconfiguration. README.md says where the other five stand.
// Every case tries the attack and checks the safe outcome. A case marked test.fail() is a real gap that is
// not fixed (fixing it changes the API's contract); it fails the run on the day the gap closes, which is the
// signal to remove the mark.

const placeOrder = (request: APIRequestContext, who: Account, productId: number) =>
  request.post('/orders', { headers: who.auth, data: { items: [{ product_id: productId, quantity: 1 }] } });

test.describe('API1 broken object-level authorization: one customer reaching another one\'s objects', () => {
  test('OW-API1-01 another customer\'s order and an order that does not exist get the same answer, so ids can\'t be probed @regression', async ({ request }) => {
    const [owner, other] = [await signUp(request), await signUp(request)];
    const product = await makeProduct(request);
    const order = await (await placeOrder(request, owner, product.id)).json();
    const real = await request.get(`/orders/${order.id}`, { headers: other.auth });
    const missing = await request.get('/orders/99999999', { headers: other.auth });
    expect(real.status()).toBe(404);
    expect(missing.status()).toBe(404);
    // The same words, apart from the id each one names.
    expect((await real.json()).error.replace(String(order.id), 'N')).toBe((await missing.json()).error.replace('99999999', 'N'));
  });

  test('OW-API1-02 naming another customer in the query string of the order list changes nothing @regression', async ({ request }) => {
    const [owner, other] = [await signUp(request), await signUp(request)];
    const product = await makeProduct(request);
    const order = await (await placeOrder(request, owner, product.id)).json();
    for (const query of [`user_id=${owner.id}`, `userId=${owner.id}`, `user=${owner.id}`, `owner=${owner.id}`, `user_id[]=${owner.id}`]) {
      const res = await request.get(`/orders?${query}`, { headers: other.auth });
      expect(res.status(), query).toBe(200);
      const ids = (await res.json()).map((o: { id: number }) => o.id);
      expect(ids, query).not.toContain(order.id);
    }
  });

  test('OW-API1-03 an account that exists and one that does not get the same 403, for read, change and delete @regression', async ({ request }) => {
    const [me, victim] = [await signUp(request), await signUp(request)];
    for (const [method, body] of [['get', undefined], ['put', { name: 'Taken Over' }], ['delete', undefined]] as const) {
      const real = await request.fetch(`/users/${victim.id}`, { method, headers: me.auth, data: body });
      const missing = await request.fetch('/users/99999999', { method, headers: me.auth, data: body });
      expect(real.status(), method).toBe(403);
      expect(missing.status(), method).toBe(403);
      expect(await real.json(), method).toEqual(await missing.json());
    }
    expect((await request.get(`/users/${victim.id}`, { headers: victim.auth })).status()).toBe(200); // nothing was changed or removed
  });

  test('OW-API1-04 odd spellings of an id never reach someone else\'s object @regression', async ({ request }) => {
    const [owner, other] = [await signUp(request), await signUp(request)];
    const product = await makeProduct(request);
    const order = await (await placeOrder(request, owner, product.id)).json();
    const spellings = [`${order.id}.0`, `0${order.id}`, ` ${order.id}`, `${order.id}%20`, `${order.id}abc`, `${order.id},${order.id}`, `+${order.id}`, `${order.id}e0`, `%00${order.id}`, `${order.id}%00`];
    for (const spelling of spellings) {
      const res = await request.get(`/orders/${spelling}`, { headers: other.auth });
      expect(res.status(), spelling).not.toBe(200);
      const user = await request.get(`/users/${owner.id}${spelling.slice(String(order.id).length)}`, { headers: other.auth });
      expect(user.status(), `user ${spelling}`).not.toBe(200);
    }
  });
});

test.describe('API2 broken authentication', () => {
  test('OW-API2-01 sign-in guesses from one client against many emails are slowed down @regression', async ({ request }) => {
    // The limiter counts attempts per client AND email (src/routes/auth.ts), so one client can try a
    // different email each time and is never slowed: credential stuffing. A known gap, not fixed here:
    // limiting a client across emails also changes what a shared office address can do.
    test.fail(true, 'known gap: the limiter keys on client and email, so many emails from one client are never limited');
    let limited = false;
    for (let i = 0; i < 25 && !limited; i++) {
      const res = await request.post('/auth/login', { data: { email: unusedEmail(), password: 'not-the-password' } });
      limited = res.status() === 429;
    }
    expect(limited).toBe(true);
  });

  test('OW-API2-02 a token is read from the Authorization header and nowhere else @regression', async ({ request }) => {
    const me = await signUp(request);
    const token = me.auth.Authorization.slice(7);
    const bare = { 'Content-Type': 'application/json' };
    for (const [where, res] of [
      ['query token', await request.get(`/auth/me?token=${token}`, { headers: bare })],
      ['query access_token', await request.get(`/auth/me?access_token=${token}`, { headers: bare })],
      ['cookie', await request.get('/auth/me', { headers: { ...bare, Cookie: `token=${token}; jwt=${token}` } })],
      ['X-Access-Token', await request.get('/auth/me', { headers: { ...bare, 'X-Access-Token': token } })],
      ['X-Auth-Token', await request.get('/auth/me', { headers: { ...bare, 'X-Auth-Token': token } })],
      ['body', await request.fetch('/auth/me', { method: 'GET', headers: bare, data: { token } })],
    ] as const) expect(res.status(), where).toBe(401);
  });

  test('OW-API2-03 a header that names a user or a role does not replace the token @regression', async ({ request }) => {
    const customer = await signUp(request);
    const spoofed = { ...customer.auth, 'X-User-Id': String(admin().id), 'X-Role': 'admin', 'X-Forwarded-User': 'admin', 'X-Original-User': String(admin().id), 'X-Admin': 'true' };
    expect((await request.get('/users', { headers: spoofed })).status()).toBe(403);
    const me = await request.get('/auth/me', { headers: spoofed });
    expect((await me.json()).id ?? (await request.get('/auth/me', { headers: customer.auth }).then((r) => r.json())).id).toBe(customer.id);
  });

  test('OW-API2-04 the sign-in and sign-up answers carry no secret that could be reused: the token expires, and there is no refresh route @regression', async ({ request }) => {
    const email = unusedEmail();
    const res = await request.post('/auth/register', { data: { name: 'Token Reader', email, password: PASSWORD } });
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(['token', 'user']);
    const exp = JSON.parse(Buffer.from(body.token.split('.')[1], 'base64url').toString()).exp as number;
    const hour = exp - Math.floor(Date.now() / 1000);
    expect(hour).toBeGreaterThan(3500);
    expect(hour).toBeLessThanOrEqual(3600);
    for (const path of ['/auth/refresh', '/auth/token', '/auth/logout', '/auth/password', '/auth/reset']) {
      expect((await request.post(path, { headers: { Authorization: `Bearer ${body.token}` } })).status(), path).toBe(404);
    }
  });
});

test.describe('API4 unrestricted resource consumption: asking for more than the API should give', () => {
  test('OW-API4-01 a huge page size is cut to the largest page, and a page far past the end is empty, not an error @regression', async ({ request }) => {
    // The catalogue must hold more than the cap, or a missing cap changes nothing (it did not, when this was first written).
    const have = (await (await request.get('/products?limit=50')).json());
    const count = (Array.isArray(have) ? have : have.data).length;
    for (let i = count; i < 55; i++) await makeProduct(request);
    for (const limit of ['1000000', '1e9', '99999999999999999999', '51']) {
      const res = await request.get(`/products?limit=${limit}`);
      expect(res.status(), limit).toBe(200);
      const body = await res.json();
      const rows = Array.isArray(body) ? body : body.data;
      // 1e9 is read as 1 (parseInt stops at the e): smaller than asked, which is safe.
      if (limit === '1e9') expect(rows.length, limit).toBeLessThanOrEqual(50);
      else expect(rows.length, limit).toBe(50);
    }
    for (const page of ['999999999999', '99999999999999999999', '-5', '0']) {
      expect((await request.get(`/products?page=${page}&limit=5`)).status(), page).toBe(200);
    }
  });

  test('OW-API4-02 an order with thousands of lines is refused by a rule about lines, not left to the body-size limit @regression', async ({ request }) => {
    // Unfixed: orders.ts has no cap on the number of lines. A body over 100 kb is refused (413) by the
    // app-wide limit, but one just under it (about 3,000 lines) is accepted and takes 17 ms here, so the
    // impact is low. A cap changes the API's contract and the OpenAPI spec, so it is a known gap.
    test.fail(true, 'known gap: no cap on lines per order; only the 100 kb body limit bounds it');
    const me = await signUp(request);
    const product = await makeProduct(request, { stock: 100000 });
    const items = Array.from({ length: 3000 }, () => ({ product_id: product.id, quantity: 1 }));
    const res = await request.post('/orders', { headers: me.auth, data: { items } });
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toMatch(/at most|too many|limit/i);
  });

  test('OW-API4-02b the body-size limit itself holds for an order: 4,000 lines are refused with 413 and nothing is saved @regression', async ({ request }) => {
    const me = await signUp(request);
    const product = await makeProduct(request, { stock: 100000 });
    const items = Array.from({ length: 4000 }, () => ({ product_id: product.id, quantity: 1 }));
    const res = await request.post('/orders', { headers: me.auth, data: { items } });
    expect(res.status()).toBe(413);
    expect((await (await request.get('/orders', { headers: me.auth })).json()).length).toBe(0);
  });

  test('OW-API4-03 a body nested ten thousand levels deep is a client error, not a crash and not a 500 @regression', async ({ request }) => {
    const depth = 10000;
    const body = '['.repeat(depth) + ']'.repeat(depth);
    expect(body.length).toBeLessThan(100 * 1024);
    for (const path of ['/auth/login', '/orders']) {
      const res = await request.post(path, { headers: { 'Content-Type': 'application/json' }, data: body });
      expect(res.status(), path).toBeLessThan(500);
    }
    expect((await request.get('/health')).status()).toBe(200); // still up
  });

  test('OW-API4-04 a very long password is refused or answered fast, so one request can\'t keep the server hashing @regression', async ({ request }) => {
    const started = Date.now();
    const res = await request.post('/auth/register', { data: { name: 'Long Password', email: unusedEmail(), password: 'x'.repeat(90 * 1024) } });
    expect([201, 400, 413]).toContain(res.status());
    expect(Date.now() - started).toBeLessThan(3000);
    expect((await request.get('/health')).status()).toBe(200);
  });
});

test.describe('API5 broken function-level authorization: a customer calling what only the admin may', () => {
  // Every route an admin only may call. Without a token the answer is 401, with a customer's token it is 403.
  const adminOnly: [string, string, unknown?][] = [
    ['post', '/products', { name: 'x', category: 'x', price: 1, stock: 1 }], ['put', '/products/1', { price: 1 }], ['delete', '/products/1'],
    ['get', '/users'],
    ['get', '/discounts'], ['get', '/discounts/ANY'], ['post', '/discounts', { code: 'HACK10', type: 'percent', value: 10 }], ['patch', '/discounts/ANY', { active: false }],
  ];

  test('OW-API5-01 every admin-only route says 401 with no token and 403 to a customer @regression', async ({ request }) => {
    const me = await signUp(request);
    for (const [method, path, data] of adminOnly) {
      const none = await request.fetch(path, { method, data, headers: { 'Content-Type': 'application/json' } });
      expect(none.status(), `${method} ${path} without a token`).toBe(401);
      const customer = await request.fetch(path, { method, data, headers: me.auth });
      expect(customer.status(), `${method} ${path} as a customer`).toBe(403);
    }
  });

  test('OW-API5-02 a different spelling of an admin path is still guarded: other case, a trailing slash, a double slash, a dot segment @regression', async ({ request }) => {
    const me = await signUp(request);
    // The product read is public, so the guarded call on a product path is the delete.
    for (const path of ['/Users', '/USERS', '/users/', '/users//', '/users/./', '/discounts/', '/Discounts', '/products/./1', '/%75sers']) {
      const method = path.includes('products') ? 'delete' : 'get';
      const res = await request.fetch(path, { method, headers: me.auth });
      expect([403, 404], `${method} ${path}`).toContain(res.status());
    }
  });

  test('OW-API5-03 a method override does not turn a harmless request into an admin one @regression', async ({ request }) => {
    const me = await signUp(request);
    const product = await makeProduct(request);
    const overrides: Record<string, string>[] = [{ 'X-HTTP-Method-Override': 'DELETE' }, { 'X-HTTP-Method': 'DELETE' }, { 'X-Method-Override': 'DELETE' }];
    for (const override of overrides) {
      const res = await request.post(`/products/${product.id}`, { headers: { ...me.auth, ...override } });
      expect(res.status(), JSON.stringify(override)).toBe(404);
    }
    const viaQuery = await request.get(`/products/${product.id}?_method=DELETE`, { headers: me.auth });
    expect(viaQuery.status()).toBe(200);
    expect((await request.get(`/products/${product.id}`)).status()).toBe(200); // still there
  });

  test('OW-API5-04 HEAD and OPTIONS on an admin route do not skip the check @regression', async ({ request }) => {
    for (const method of ['HEAD']) {
      for (const path of ['/users', '/discounts']) {
        expect((await request.fetch(path, { method })).status(), `${method} ${path}`).toBe(401);
      }
    }
    const options = await request.fetch('/discounts', { method: 'OPTIONS' });
    expect([204, 401, 404]).toContain(options.status());
    expect(options.headers()['access-control-allow-origin']).toBeUndefined();
  });
});

test.describe('API8 security misconfiguration, API-shaped', () => {
  test('OW-API8-01 a state-changing request in a form or plain-text body does nothing: no order, no account @regression', async ({ request }) => {
    const me = await signUp(request);
    const product = await makeProduct(request);
    const before = (await (await request.get('/orders', { headers: me.auth })).json()).length;
    const json = JSON.stringify({ items: [{ product_id: product.id, quantity: 1 }] });
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      const res = await request.post('/orders', { headers: { ...me.auth, 'Content-Type': type }, data: json });
      expect([400, 415], type).toContain(res.status());
    }
    expect((await (await request.get('/orders', { headers: me.auth })).json()).length).toBe(before);
    const email = unusedEmail();
    const form = await request.post('/auth/register', { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, data: `name=A&email=${email}&password=${PASSWORD}` });
    expect([400, 415]).toContain(form.status());
    expect((await request.post('/auth/login', { data: { email, password: PASSWORD } })).status()).toBe(401); // no account was made
  });

  test('OW-API8-02 TRACE and unknown verbs say nothing about the request: no echo of headers or the token @regression', async ({ request }) => {
    const me = await signUp(request);
    for (const method of ['TRACE', 'PURGE', 'PROPFIND']) {
      const res = await request.fetch('/products', { method, headers: { ...me.auth, 'X-Marker': 'echo-me-1234' } });
      expect(res.status(), method).toBeLessThan(500);
      const text = await res.text();
      expect(text, method).not.toContain('echo-me-1234');
      expect(text, method).not.toContain(me.auth.Authorization.slice(7, 40));
    }
  });

  test('OW-API8-03 /health tells a stranger nothing about the build: no version, host, environment or dependency list @regression', async ({ request }) => {
    for (const path of ['/health', '/health/ready']) {
      const res = await request.get(path);
      expect(Object.keys(await res.json()).sort(), path).toEqual(path === '/health' ? ['status', 'timestamp'] : ['status']);
    }
  });

  test('OW-API8-04 every error answer is JSON, including for a path built to look like markup @regression', async ({ request }) => {
    for (const path of ['/<script>alert(1)</script>', '/products/<img src=x onerror=alert(1)>', '/%3Csvg%20onload=alert(1)%3E']) {
      const res = await request.get(path);
      expect(res.headers()['content-type'], path).toMatch(/application\/json/);
      expect(res.headers()['x-content-type-options'], path).toBe('nosniff');
    }
  });
});
