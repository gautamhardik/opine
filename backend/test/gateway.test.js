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
