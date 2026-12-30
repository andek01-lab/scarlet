import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReview } from '../../apps/server/src/andy/review.mjs';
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

test('SUCCEEDED still requires a valid result and strict suggestion JSON, with safe diagnostics', async t => {
  const log = t.mock.method(console, 'warn', () => {});
  const job_id = 'job-0123456789abcdef';
  const descriptor = { ...done, job_id };
  const envelope = { job: descriptor, result_available: true };
  const payload = { ...result.result, job_id };
  const response = text => ({ ...envelope, result: { ...payload, output: { text } } });
  for (const [value, code, pair] of [
    [new Error('private transport'), 'result_fetch'],
    [new Response('private response'), 'result_json'],
    [{ ...envelope, result_available: false }, 'result_unavailable'],
    [{ ...response('[]'), result_available: 'false' }, 'result_unavailable'],
    [{ ...envelope, result: { ...payload, success: 'false' } }, 'result_success'],
    [{ ...envelope, result: { ...payload, job_id: 'job-other' } }, 'result_identity'],
    [response(null), 'result_text'],
    [response('private response'), 'suggestions_json'],
    [response('```json\n[]\n```'), 'suggestions_json'],
    [response('{}'), 'not_array'],
    [response(' '.repeat(8193)), 'text_limit'],
    [response(JSON.stringify(Array(13).fill(['aside', 1]))), 'duplicate', 2],
    [response('[["aside",1,2]]'), 'pair_shape', 1],
    [response('[["private",1]]'), 'kind', 1],
    [response('[["aside",1],["chapter",2]]'), 'index', 2],
    [response('[["aside",1],["aside",1]]'), 'duplicate', 2],
    [response('[["chapter",1]]'), null],
  ]) {
    log.mock.resetCalls();
    const { adapter, calls } = fixture({ ...job, job_id }, descriptor, value);
    const review = createReview([{ text: 'private transcript', start: 0, end: 1, source: 'a' }], adapter);
    await review.done;
    assert.deepEqual(calls.map(c => c.path), ['', '/' + job_id, '/' + job_id + '/result']);
    assert.equal(review.state.status, code ? 'failed' : 'complete');
    if (!code) {
      assert.equal(log.mock.callCount(), 0);
      continue;
    }
    assert.deepEqual(review.state.items, []);
    assert.deepEqual(log.mock.calls.map(c => c.arguments), [['[andy-review]', JSON.stringify({
      stage: code.startsWith('result_') ? 'recover' : 'validate', code, job: job_id, batch: 1, total: 1, pair,
    })]]);
  }
});
