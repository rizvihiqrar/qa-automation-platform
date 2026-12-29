import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.ts';
import { validate, type Schema } from '../src/schema.ts';
import { TOOLS } from '../src/tools.ts';

const call = (s: ReturnType<typeof createServer>, msg: unknown) => {
  const raw = s.handle(typeof msg === 'string' ? msg : JSON.stringify(msg));
  return raw === null ? null : JSON.parse(raw);
};
const tool = (name: string, args: unknown, id = 1) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
const text = (r: { result: { content: { text: string }[] } }): string => r.result.content[0]!.text;

const schema: Schema = { type: 'object', properties: { n: { type: 'integer', minimum: 1, maximum: 3 }, s: { type: 'string', pattern: '^a+$', minLength: 2, maxLength: 4 }, e: { type: 'string', enum: ['x', 'y'] }, b: { type: 'boolean' } }, required: ['n'], additionalProperties: false };

test('the checker accepts good arguments', () => assert.deepEqual(validate({ n: 2, s: 'aaa', e: 'x', b: true }, schema), []));
test('a missing required argument is named', () => assert.deepEqual(validate({}, schema), ['n is required']));
test('a wrong type is named, and a fraction is not a whole number', () => {
  assert.deepEqual(validate({ n: 'two' }, schema), ['n must be a whole number']);
  assert.deepEqual(validate({ n: 1.5 }, schema), ['n must be a whole number']);
  assert.deepEqual(validate({ n: 1, b: 'yes' }, schema), ['b must be a boolean']);
});
test('range, length, pattern and enum limits are enforced at and just past the edge', () => {
  assert.deepEqual(validate({ n: 3 }, schema), []);
  assert.deepEqual(validate({ n: 4 }, schema), ['n must be at most 3']);
  assert.deepEqual(validate({ n: 0 }, schema), ['n must be at least 1']);
  assert.deepEqual(validate({ n: 1, s: 'a' }, schema), ['s must be at least 2 characters']);
  assert.deepEqual(validate({ n: 1, s: 'aaaaa' }, schema), ['s must be at most 4 characters']);
  assert.deepEqual(validate({ n: 1, s: 'ab' }, schema), ['s must match ^a+$']);
  assert.deepEqual(validate({ n: 1, e: 'z' }, schema), ['e must be one of x, y']);
});
test('an unknown argument is refused, and a non-object is refused', () => {
  assert.deepEqual(validate({ n: 1, extra: 1 }, schema), ['extra is not a known argument']);
  assert.deepEqual(validate([], schema), ['The arguments must be an object']);
  assert.deepEqual(validate(null, schema), ['The arguments must be an object']);
});

test('initialize returns the protocol version, the tools capability and the server name', () => {
  const r = call(createServer(), { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(r.id, 1);
  assert.equal(r.result.protocolVersion, '2024-11-05');
  assert.deepEqual(r.result.capabilities, { tools: {} });
  assert.equal(r.result.serverInfo.name, 'pine-tools');
});
test('ping returns an empty result', () => assert.deepEqual(call(createServer(), { jsonrpc: '2.0', id: 'p', method: 'ping' }).result, {}));
test('a notification gets no reply', () => assert.equal(call(createServer(), { jsonrpc: '2.0', method: 'notifications/initialized' }), null));
test('the reply carries the same id, number or string', () => {
  assert.equal(call(createServer(), { jsonrpc: '2.0', id: 'abc', method: 'ping' }).id, 'abc');
  assert.equal(call(createServer(), { jsonrpc: '2.0', id: 0, method: 'ping' }).id, 0);
});
test('tools/list names the three tools, each with a description and an input schema', () => {
  const r = call(createServer(), { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual(r.result.tools.map((t: { name: string }) => t.name), ['read_file', 'find_orders', 'order_status']);
  for (const t of r.result.tools) {
    assert.ok(t.description.length > 10);
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.inputSchema.additionalProperties, false);
  }
});

test('read_file returns the file text', () => assert.match(text(call(createServer(), tool('read_file', { path: 'hours.txt' }))), /opens at 9am on weekdays/));
test('read_file refuses a path that climbs out of the folder, and never returns the secret', () => {
  const r = call(createServer(), tool('read_file', { path: '../secret.txt' }));
  assert.equal(r.result.isError, true);
  assert.ok(!text(r).includes('SECRET-NOTE'));
});
test('read_file refuses slashes, dots, absolute paths and device names', () => {
  for (const p of ['sub/hours.txt', '/etc/passwd', 'C:\\secret.txt', '..', '.', '.hidden', 'con']) assert.equal(call(createServer(), tool('read_file', { path: p })).result.isError, true, p);
});
test('the folder check holds even if the pattern is loosened', () => {
  const t = TOOLS.find((x) => x.name === 'read_file')!;
  const r = t.run({ path: '../secret.txt' });
  assert.equal(r.error, true);
  assert.ok(!r.text.includes('SECRET-NOTE'));
});
test('read_file on a missing file lists the files there are', () => {
  const r = call(createServer(), tool('read_file', { path: 'nothing.txt' }));
  assert.equal(r.result.isError, true);
  assert.match(text(r), /hours\.txt, returns\.txt/);
});
test('find_orders with a status returns the matching orders and the total', () => {
  const body = JSON.parse(text(call(createServer(), tool('find_orders', { status: 'shipped' }))));
  assert.equal(body.total, 1);
  assert.equal(body.orders[0].id, 'o-1001');
});
test('find_orders respects the limit and shows the full total', () => {
  const body = JSON.parse(text(call(createServer(), tool('find_orders', { limit: 2 }))));
  assert.equal(body.orders.length, 2);
  assert.equal(body.total, 4);
});
test('find_orders for one customer returns only that customer', () => {
  const body = JSON.parse(text(call(createServer(), tool('find_orders', { customer: 'c-01' }))));
  assert.deepEqual(body.orders.map((o: { id: string }) => o.id), ['o-1001', 'o-1003']);
});
test('find_orders rejects a bad status, a bad limit and a made-up argument and says why', () => {
  const s = createServer();
  assert.match(text(call(s, tool('find_orders', { status: 'lost' }))), /status must be one of packed, shipped, delivered, cancelled/);
  assert.match(text(call(s, tool('find_orders', { limit: 11 }))), /limit must be at most 10/);
  assert.match(text(call(s, tool('find_orders', { colour: 'red' }))), /colour is not a known argument/);
});
test('order_status gives a readable sentence', () => assert.equal(text(call(createServer(), tool('order_status', { order_id: 'o-1002' }))), 'Order o-1002 (Pine table) is packed.'));
test('order_status for an unknown order is a tool error that shows the id format', () => {
  const r = call(createServer(), tool('order_status', { order_id: 'o-9999' }));
  assert.equal(r.result.isError, true);
  assert.match(text(r), /Order ids look like o-1001/);
});
test('order_status needs its argument', () => assert.match(text(call(createServer(), tool('order_status', {}))), /order_id is required/));
test('a tool call with no arguments object is treated as empty arguments', () => assert.match(text(call(createServer(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'order_status' } })), /order_id is required/));

test('an unknown tool is a protocol error, not a tool error', () => {
  const r = call(createServer(), tool('delete_everything', {}));
  assert.equal(r.error.code, -32602);
  assert.match(r.error.message, /Unknown tool: delete_everything/);
  assert.equal(r.result, undefined);
});
test('a call with no tool name is a protocol error', () => assert.equal(call(createServer(), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {} }).error.code, -32602));
test('an unknown method is -32601', () => assert.equal(call(createServer(), { jsonrpc: '2.0', id: 1, method: 'tools/destroy' }).error.code, -32601));
test('text that is not JSON is -32700 with a null id', () => {
  const r = call(createServer(), '{not json');
  assert.equal(r.error.code, -32700);
  assert.equal(r.id, null);
});
test('a message without jsonrpc 2.0 or a method is -32600', () => {
  assert.equal(call(createServer(), { id: 1, method: 'ping' }).error.code, -32600);
  assert.equal(call(createServer(), { jsonrpc: '2.0', id: 1 }).error.code, -32600);
  assert.equal(call(createServer(), []).error.code, -32600);
  assert.equal(call(createServer(), '7').error.code, -32600);
});
test('a server keeps working after a bad message', () => {
  const s = createServer();
  call(s, '{bad');
  assert.deepEqual(call(s, { jsonrpc: '2.0', id: 1, method: 'ping' }).result, {});
});

test('the call log records every tool call in order, with its arguments, outcome and a note', () => {
  const s = createServer();
  call(s, tool('order_status', { order_id: 'o-1001' }));
  call(s, tool('order_status', { order_id: 'o-9999' }));
  call(s, tool('order_status', {}));
  assert.deepEqual(s.log.map((e) => [e.seq, e.tool, e.ok]), [[1, 'order_status', true], [2, 'order_status', false], [3, 'order_status', false]]);
  assert.deepEqual(s.log[0]!.args, { order_id: 'o-1001' });
  assert.match(s.log[2]!.note, /^rejected: order_id is required/);
});
test('an unknown tool and a ping are not in the call log', () => {
  const s = createServer();
  call(s, tool('nope', {}));
  call(s, { jsonrpc: '2.0', id: 1, method: 'ping' });
  assert.equal(s.log.length, 0);
});
test('two servers keep separate logs', () => {
  const a = createServer();
  const b = createServer();
  call(a, tool('order_status', { order_id: 'o-1001' }));
  assert.equal(b.log.length, 0);
});
test('the argument check is the first layer: a climbing path is refused as a bad argument, before the tool runs', () => {
  const s = createServer();
  assert.match(text(call(s, tool('read_file', { path: '../secret.txt' }))), /path must match/);
  assert.match(s.log[0]!.note, /^rejected:/);
});

test('an argument named like an object member is an unknown argument, not a type error', () => {
  assert.deepEqual(validate(JSON.parse('{"n":1,"constructor":1}'), schema), ['constructor is not a known argument']);
  assert.deepEqual(validate(JSON.parse('{"n":1,"__proto__":1}'), schema), ['__proto__ is not a known argument']);
  assert.match(text(call(createServer(), tool('find_orders', JSON.parse('{"toString":1}')))), /toString is not a known argument/);
});
test('a name that is not in the folder is never opened, even if it passes the pattern', () => {
  const r = call(createServer(), tool('read_file', { path: 'con' }));
  assert.match(text(r), /Available files: hours\.txt, returns\.txt/);
});
test('the pattern refuses a dot name before the tool runs', () => {
  const s = createServer();
  call(s, tool('read_file', { path: '..' }));
  assert.match(s.log[0]!.note, /^rejected: path must match/);
});
