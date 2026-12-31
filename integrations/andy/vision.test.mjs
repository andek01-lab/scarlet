import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rank, unit, visualReview } from '../../apps/server/src/andy/vision.mjs';

const vector = i => Array.from({ length: 768 }, (_, j) => Number(i === j));
test('cosine order, duplicate frames, source exclusion and invalid embeddings', () => {
  const a = { id: 'a', key: 'first', vector: vector(1) };
  const b = { id: 'b', key: 'second', vector: vector(0) };
  assert.deepEqual(rank([a,b,b], vector(0)).map(s => s.id), ['b','a']);
  assert.deepEqual(rank([a,b], vector(0), 'b').map(s => s.id), ['a']);
  for (const bad of [[], vector(-1), [...vector(0), 0], vector(0).fill(NaN)]) assert.throws(() => unit(bad));
});

async function fixture(t) {
  const cache = await mkdtemp(join(tmpdir(), 'scarlet-vision-'));
  t.after(() => rm(cache, { force: true, recursive: true }));
  const calls = [];
  let active = false;
  return { calls, cache, query: '', media: [{ id: 'b', name: 'clip', resolve: async () => 'clip' }],
    words: [{ source: 'a', text: 'most', start: 5, end: 6, from: 0, to: 1 }],
    extract: async () => Array(2).fill({ time: 12, image: 'data', key: 'frame' }),
    adapter: ({ capability }) => ({
      async submit(payload) {
        assert.equal(active, false);
        active = true;
        calls.push([capability, payload]);
        return 'job-a';
      },
      async recover() {
        active = false;
        return { model: capability === 'vision.describe' ? 'qwen3.5-9b-heretic' : 'siglip2-base-patch16-224',
          output: { description: '{"pl":"Most","en":"Bridge"}', embeddings: [vector(0)] } };
      },
    }),
  };
}

test('B-roll is a proposal only, reuses local cache and maps Polish search to the transcript', async t => {
  const input = await fixture(t);
  for (const query of ['', '', 'żółty most']) {
    const run = visualReview({ ...input, query });
    await run.done;
    assert.equal(run.state.status, 'complete');
    assert.equal(run.state.items.length, 1);
    const [item] = run.state.items;
    assert.equal(item.kind, 'broll');
    assert.match(item.textEn, /Bridge/);
    assert.doesNotMatch(item.textEn, /Most/);
    assert.doesNotMatch(item.text, /Bridge/);
    assert.equal(item.start, query ? undefined : 5);
    assert.equal(item.sourceOnly, !!query);
    assert.equal(item.sourceTime, 12);
    assert.match(item.text, query ? /Most/ : /Most.*most/);
  }
  assert.deepEqual(input.calls.map(c => c[0]), ['vision.embed_image','vision.embed_text','vision.describe','vision.embed_text']);
  const prompt = input.calls.find(([name]) => name === 'vision.describe')[1].prompt;
  assert.match(prompt, /directly visible/);
  assert.match(prompt, /Do not identify people, institutions, brands, locations/);
  assert.match(prompt, /Omit uncertain details/);
  assert.deepEqual(input.calls.at(-1)[1].texts, ['żółty most']);
});

test('cancel during submit waits for job identity and never starts another model', async t => {
  const input = await fixture(t);
  let cancelled;
  const run = visualReview({ ...input, adapter: () => ({
    async submit() { run.cancel(); return 'job-a'; },
    async cancel(id) { cancelled = id; return { confirmed: true }; },
  }) });
  await run.done;
  assert.equal(cancelled, 'job-a');
  assert.equal(run.state.status, 'cancelled');
  assert.deepEqual(run.state.items, []);
});
