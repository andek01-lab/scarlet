import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAndyAdapter } from './adapter.mjs';

const id = 'job-example';
const job = { job_id: id, client_id: 'scarlet', capability_id: 'text.generate', status: 'QUEUED' };
const done = { ...job, status: 'SUCCEEDED' };
const result = { job: done, result_available: true, result: {
  ...done, success: true, model_id: 'sample-model', output: { text: '42' },
} };

function fixture(...responses) {
  let time = 0;
  const calls = [];
  const delays = [];
  const adapter = createAndyAdapter({
    now: () => time,
    wait: async ms => { delays.push(ms); time += ms; },
    transport: async (path, method, body) => {
      calls.push({ path, method, body });
      assert.ok(responses.length, 'unexpected request');
      const value = responses.shift();
      if (value instanceof Error) throw value;
      return value instanceof Response ? value : Response.json(value);
    },
  });
  return { adapter, calls, delays };
}

test('standalone submit keeps execution and queue budgets distinct', async () => {
  const { adapter, calls } = fixture(job);
  await adapter.submit('check timeouts');
  assert.equal(calls[0].body.timeout_seconds, 180);
  assert.equal(calls[0].body.queue_timeout_seconds, 210);
});

test('one submission, fixed scope, bounded adaptive polling with reset on transition', async () => {
  const { adapter, calls, delays } = fixture(job, ...Array(7).fill(job),
    { ...job, status: 'RUNNING' }, done, result);
  const a = adapter.generate('question');
  assert.equal(a, adapter.generate('question'));
  assert.equal((await a).text, '42');
  assert.deepEqual(calls.filter(c => c.method === 'POST'), [{ path: '', method: 'POST', body: {
    client_app: 'scarlet', capability_id: 'text.generate', priority: 'INTERACTIVE',
    timeout_seconds: 180, queue_timeout_seconds: 210, payload: { prompt: 'question' },
  } }]);
  assert.deepEqual(delays, [1500, 2250, 3000, 3750, 4500, 5000, 5000, 1500]);
});

test('recover after disconnect without resubmitting', async () => {
  const { adapter, calls } = fixture(job, new Error('offline'), done, result);
  await assert.rejects(adapter.generate('test'), { job_id: id });
  const a = adapter.recover(id);
  assert.equal(a, adapter.recover(id));
  assert.equal((await a).job_id, id);
  assert.deepEqual(calls.map(c => c.path), ['', '/' + id, '/' + id, '/' + id + '/result']);
});

test('do not replay ambiguous POST or follow foreign jobs', async () => {
  const { adapter, calls } = fixture(new Error('offline'), { ...job, client_id: 'other' },
    new Response(null, { status: 403 }), done, { ...result, job: { ...done, job_id: 'job-other' } });
  await assert.rejects(adapter.submit('test'), /offline/);
  await assert.rejects(adapter.cancel(id), /identity/);
  await assert.rejects(adapter.recover(id), { status: 403 });
  await assert.rejects(adapter.recover(id), /identity/);
  assert.throws(() => adapter.recover('../config'));
  assert.equal(calls.filter(c => c.method === 'POST').length, 1);
});

test('honor Retry-After even above polling cap and enforce overall budget', async () => {
  const limit = seconds => new Response(null, { status: 429, headers: { 'Retry-After': seconds } });
  const { adapter, delays } = fixture(limit('8'), job, limit('442'));
  await assert.rejects(adapter.generate('test'), /deadline/);
  assert.equal(delays[0], 8000);
});

test('confirm cancellation by GET, distinguish completion race', async () => {
  for (const status of ['CANCELLED', 'SUCCEEDED']) {
    const { adapter, calls } = fixture(job, job, job, { ...job, status });
    const cancel = adapter.cancel(id);
    assert.equal(cancel, adapter.cancel(id));
    assert.equal((await cancel).confirmed, status === 'CANCELLED');
    assert.deepEqual(calls.map(c => c.method), ['GET', 'POST', 'GET', 'GET']);
    assert.equal(calls[1].path, '/' + id + '/cancel');
  }
});
