// Synthetic compatibility experiment. No network calls and no upstream code vendored.
// Usage: node --permission --allow-fs-read=. fork-probe.mjs ./sublink-worker
// Supply a clean local checkout of the revision and the files listed in RESEARCH.md.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = resolve(process.argv[2] || './sublink-worker');
for (const [file, digest] of [
  ['src/utils.js', 'dcb959ae1c134a2be122fceef554750eafbb4c72abf878bbcade64def89c51ca'],
  ['src/parsers/protocols/vmessParser.js', '9b455a50329e84fe37f021d91abfc32b290d283f752ca2dc1d75abc786648e4a'],
]) {
  assert.equal(createHash('sha256').update(readFileSync(join(root, file))).digest('hex'), digest, file);
}
const { parseVmess } = await import(pathToFileURL(join(root, 'src/parsers/protocols/vmessParser.js')));
const { tryDecodeSubscriptionLines } = await import(pathToFileURL(join(root, 'src/utils.js')));
const encode = (v) => Buffer.from(v, 'utf8').toString('base64');
const uri = (net, extra = {}) => 'vmess://' + encode(JSON.stringify({
  v: '2', ps: '测试样本', add: 'origin.invalid', port: '443',
  id: '00000000-0000-4000-8000-000000000000', aid:'0', net, ...extra,
}));
const loop = [uri('tcp'), uri('ws', { tls: 'tls', host: 'app.invalid', sni: 'origin.invalid', path: '/demo' })];
assert.deepEqual(tryDecodeSubscriptionLines(encode(loop.join('\n'))), loop);
assert.equal(parseVmess(loop[0]).tag, '测试样本');
assert.equal(parseVmess(loop[0]).server_port, 443);
assert.equal(parseVmess(loop[1]).transport.type, 'ws');
assert.equal(parseVmess(loop[1]).transport.path, '/demo');
assert.equal(parseVmess(loop[1]).transport.headers.host, 'app.invalid');
assert.equal(parseVmess(loop[1]).tls.server_name, 'origin.invalid');
assert.equal(parseVmess(uri('grpc', { path: 'demo' })).transport.service_name, 'demo');
assert.deepEqual(parseVmess(uri('future-transport')), parseVmess(uri('tcp')));
console.log('Observed: UTF-8 TCP, WS/TLS, gRPC and Base64 list preserved; unknown and TCP parse identically.');

