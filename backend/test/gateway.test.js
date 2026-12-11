const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

// A stand-in for the Python model service. Its behaviour is switched per test.
let mode = 'ok';
const fakeMl = express();
fakeMl.use(express.json());
fakeMl.get('/api/v1/health', (req, res) =>
  res.json({ status: mode === 'ok' ? 'healthy' : 'degraded', models_loaded: { logistic_regression: true } }));
fakeMl.get('/api/v1/metrics', (req, res) => res.json([{ modelKey: 'lr', accuracy: 89.2 }]));
fakeMl.post('/api/v1/predict', (req, res) => {
  if (mode === 'loading') return res.status(503).json({ detail: 'No models available' });
  if (mode === 'invalid') return res.status(422).json({ detail: [{ msg: 'bad' }] });
  if (mode === 'unknown') return res.status(422).json({ detail: 'no_known_words' });
  return res.json({ overall: { label: 'Positive' }, echo: req.body });
});

let mlServer;
let gateway;
let base;

before(async () => {
  mlServer = await new Promise((resolve) => {
    const s = fakeMl.listen(0, () => resolve(s));
  });
  process.env.NODE_ENV = 'test';
  process.env.ML_SERVICE_URL = `http://127.0.0.1:${mlServer.address().port}`;
  process.env.RATE_LIMIT_MAX = '5';
  process.env.READ_RATE_LIMIT_MAX = '8';
  process.env.TRUST_PROXY = '1';
  process.env.SERVE_FRONTEND = 'false';
  const { createApp } = require('../src/server');
  gateway = await new Promise((resolve) => {
    const s = createApp().listen(0, () => resolve(s));
  });
  base = `http://127.0.0.1:${gateway.address().port}`;
});

after(() => {
  gateway.close();
  mlServer.close();
});

let ipCounter = 0;
const post = (body, { ip, raw } = {}) =>
  fetch(`${base}/api/v1/predict`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip || `10.0.0.${++ipCounter}` },
    body: raw ?? JSON.stringify(body),
  });

test('valid review is forwarded with only the trimmed text and all three models', async () => {
  mode = 'ok';
  const res = await post({ text: '   A genuinely moving film.  ', sessionId: 'x', models: ['lr'] });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.echo, { text: 'A genuinely moving film.', models: ['lr', 'lstm', 'bert'] });
});

test('bad input is rejected before reaching the model service', async () => {
  for (const body of [{}, { text: 'short' }, { text: 42 }, { text: 'x'.repeat(5001) }]) {
    const res = await post(body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 40));
    assert.equal((await res.json()).error, 'Validation failed');
  }
});

test('malformed and oversized bodies get clean 4xx errors', async () => {
  const bad = await post(null, { raw: '{"text": ' });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).message, /not valid JSON/);
  const big = await post({ text: 'y'.repeat(40000) });
  assert.equal(big.status, 413);
});

test('model service errors map to safe messages', async () => {
  mode = 'loading';
  let res = await post({ text: 'Loading state review.' });
  assert.equal(res.status, 503);
  assert.match((await res.json()).message, /still loading/);

  mode = 'invalid';
  res = await post({ text: 'Upstream validation review.' });
  assert.equal(res.status, 400);
  assert.doesNotMatch(JSON.stringify(await res.json()), /object Object|127\.0\.0\.1/);

  mode = 'unknown';
  res = await post({ text: '日本語の映画です。とても' });
  assert.equal(res.status, 400);
  assert.match((await res.json()).message, /English only/);
  mode = 'ok';
});

test('rate limit is per visitor, not shared behind the proxy', async () => {
  const statuses = [];
  for (let i = 0; i < 6; i += 1) statuses.push((await post({ text: 'Rate limit review.' }, { ip: '203.0.113.7' })).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
  const other = await post({ text: 'Another visitor review.' }, { ip: '203.0.113.8' });
  assert.equal(other.status, 200);
});

test('metrics and health are proxied', async () => {
  mode = 'ok';
  assert.deepEqual(await (await fetch(`${base}/api/v1/metrics`)).json(), [{ modelKey: 'lr', accuracy: 89.2 }]);
  const healthy = await fetch(`${base}/api/v1/health`);
  assert.equal(healthy.status, 200);
  mode = 'down';
  assert.equal((await fetch(`${base}/api/v1/health`)).status, 503);
  mode = 'ok';
});

test('unknown routes are 404 JSON and no framework header leaks', async () => {
  const res = await fetch(`${base}/api/v1/does-not-exist`);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal((await res.json()).error, 'Not Found');
});

test('loading state tells the client when to retry', async () => {
  mode = 'loading';
  const res = await post({ text: 'Retry header review.' });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('retry-after'), '10');
  assert.equal((await res.json()).error, 'Service Unavailable');
  mode = 'ok';
});

test('model service not listening yet is reported as loading, not unavailable', () => {
  const { toUpstreamError } = require('../src/services/mlService');
  for (const code of ['ECONNREFUSED', 'ECONNRESET']) {
    const err = toUpstreamError({ code }, 'predict');
    assert.equal(err.status, 503);
    assert.match(err.message, /still loading/);
  }
  assert.equal(toUpstreamError({ code: 'ECONNABORTED' }, 'predict').status, 504);
  assert.equal(toUpstreamError({ code: 'ENOTFOUND' }, 'predict').status, 502);
});

test('proxy hops: nginx only by default, nginx plus the Space proxy on Hugging Face', () => {
  const { parseTrustProxy } = require('../src/config');
  const saved = process.env.SPACE_ID;
  delete process.env.SPACE_ID;
  assert.equal(parseTrustProxy(undefined), 1);
  process.env.SPACE_ID = 'someone/some-space';
  assert.equal(parseTrustProxy(undefined), 2);
  assert.equal(parseTrustProxy('3'), 3);
  if (saved === undefined) delete process.env.SPACE_ID;
  else process.env.SPACE_ID = saved;
});

test('read-only routes have their own, looser rate limit', async () => {
  const statuses = [];
  for (let i = 0; i < 9; i += 1) {
    const res = await fetch(`${base}/api/v1/metrics`, { headers: { 'x-forwarded-for': '203.0.113.20' } });
    statuses.push(res.status);
  }
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200, 200, 200, 429]);
  const predict = await post({ text: 'Reads do not use the analysis limit.' }, { ip: '203.0.113.20' });
  assert.equal(predict.status, 200);
});

test('invalid requests do not use up the rate limit', async () => {
  for (let i = 0; i < 8; i += 1) {
    assert.equal((await post({ text: 'short' }, { ip: '203.0.113.50' })).status, 400);
  }
  assert.equal((await post({ text: 'A valid review after bad ones.' }, { ip: '203.0.113.50' })).status, 200);
});
