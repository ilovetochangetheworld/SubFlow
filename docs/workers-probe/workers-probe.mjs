import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
const require = createRequire(import.meta.url);
const scratch = await mkdtemp(join(tmpdir(), 'subflow-workers-poc-'));
const date = '2026-07-01';
const flags = ['nodejs_compat'];
const worker = `
import * as sqlite from 'node:sqlite';
import { DurableObject } from 'cloudflare:workers';
const schema = 'CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), rev INTEGER NOT NULL, body BLOB NOT NULL)';
const seed = "INSERT OR IGNORE INTO workspace VALUES (1,0,X'01')";
const put = 'UPDATE workspace SET body=?, rev=rev+1 WHERE id=1 AND rev=?';
const read = 'SELECT rev,length(body) AS bytes,hex(substr(body,1,3)) AS prefix FROM workspace WHERE id=1';
function value(size, marker) {
  const data = new Uint8Array(size);
  data.fill(marker);
  return data.buffer;
}
export class ProbeObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(schema);
    ctx.storage.sql.exec(seed);
  }
  async fetch(req) {
    const sql = this.ctx.storage.sql;
    if (req.method === 'POST') {
      const { rev, size, marker } = await req.json();
      const changed = sql.exec(put + ' RETURNING rev', value(size, marker), rev).toArray().length;
      return Response.json({ changed });
    }
    const { body } = sql.exec('SELECT body FROM workspace WHERE id=1').one();
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', body)), byte => byte.toString(16).padStart(2, '0')).join('');
    return Response.json({ ...sql.exec(read).one(), hash });
  }
}
export default { async fetch(req, env) {
  const { pathname } = new URL(req.url);
  if (pathname === '/stub') {
    try {
      const db = new sqlite.DatabaseSync(':memory:');
      const row = db.prepare('SELECT 1 AS example').get();
      return Response.json({ type: typeof sqlite.DatabaseSync, usable: row.example === 1 });
    } catch (err) {
      return Response.json({ type: typeof sqlite.DatabaseSync, usable: false, error: err.message });
    }
  }
  if (pathname === '/do') return env.PO.get(env.PO.idFromName('single-workspace')).fetch(req);
  if (pathname !== '/d1') return new Response(null, { status: 404 });
  const db = env.DB;
  try {
    if (req.method === 'PUT') await db.batch([db.prepare(schema),db.prepare(seed)]);
    if (req.method === 'POST') {
      const { rev, size, marker } = await req.json();
      const result = await db.prepare(put).bind(value(size, marker), rev).run();
      return Response.json({ changed: result.meta.changes });
    }
    return Response.json(await db.prepare(read).first());
  } catch (err) {
    return Response.json({ error: err.message }, { status: 422 });
  }
}};
`;
function start() {
  return new Miniflare({...convertV4MiniflareOptions({
    cf: false, modules: true, script: worker, compatibilityDate: date, compatibilityFlags: flags,
    host: '127.0.0.1', port: 0,
    outboundService: () => { throw new Error('This probe prohibits outbound traffic'); },
    durableObjects: { PO: { className: 'ProbeObject', useSQLite: true } },
    d1Databases: { DB: 'worker-probe-d1' },
    resourcePersistencePath: join(scratch, 'persist'),
  }), telemetry: { enabled: false }, enableDevRegistry: false });
}
async function get(mf, path, method = 'GET', data) {
  const res = await mf.dispatchFetch('http://127.0.0.1/' + path,
    { method, ...(data === undefined ? {} : { body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } }) });
  return { status: res.status, data: await res.json() };
}
let mf;
try {
  console.log(JSON.stringify({ node: process.version, miniflare: require('miniflare/package.json').version, workerd: require('workerd/package.json').version, date, flags }));
  mf = start();
  const stub = await get(mf, 'stub');
  console.log('node:sqlite:', JSON.stringify(stub));
  assert.equal(stub.status, 200);
  assert.equal(stub.data.usable, false);
  const large = 4 * 1024 * 1024;
  for (const [port, size] of [['do', large], ['d1', 32]]) {
    if (port === 'd1') assert.equal((await get(mf, port, 'PUT')).status, 200);
    assert.deepEqual(await get(mf, port, 'POST', { rev: 0, size, marker: 42 }), { status: 200, data: { changed: 1 } });
    assert.deepEqual(await get(mf, port, 'POST', { rev: 0, size: 3, marker: 13 }), { status: 200, data: { changed: 0 } });
    const hashProp = marker => port === 'do' ? { hash: createHash('sha256').update(Buffer.alloc(size, marker)).digest('hex') } : {};
    const expected = { rev: 1, bytes: size, prefix: '2A2A2A', ...hashProp(42) };
    assert.deepEqual((await get(mf, port)).data, expected);
    const concurrent = await Promise.all([40, 41].map(marker => get(mf, port, 'POST', { rev: 1, size, marker })));
    assert.deepEqual(concurrent.map(r => r.data.changed).sort(), [0, 1]);
    const wrote = concurrent.findIndex(r => r.data.changed === 1);
    const expectedRev2 = { rev: 2, bytes: size, prefix: wrote === 0 ? '282828' : '292929', ...hashProp(40 + wrote) };
    assert.deepEqual((await get(mf, port)).data, expectedRev2);
    console.log(port + ' persistence/revision:', JSON.stringify({ state: expectedRev2, rejectedStale: true, concurrentWinners: 1 }));
  }
  const doBefore = (await get(mf, 'do')).data;
  const d1Before = (await get(mf, 'd1')).data;
  await mf.dispose();
  mf = start();
  assert.deepEqual((await get(mf, 'do')).data, doBefore);
  assert.deepEqual((await get(mf, 'd1')).data, d1Before);
  console.log('restart:', JSON.stringify({ do: doBefore, d1: d1Before }));
  const d1Large = await get(mf, 'd1', 'POST', { rev: 2, size: large, marker: 43 });
  console.log('d1 4 MiB (local observation only; production limit is binding):', JSON.stringify(d1Large));
  if (d1Large.status !== 200) assert.deepEqual((await get(mf, 'd1')).data, d1Before);
  console.log('PASS: isolated Workers storage parity probe');
} finally {
  try { if (mf) await mf.dispose(); } finally { await rm(scratch, { recursive: true, force: true }); }
}
