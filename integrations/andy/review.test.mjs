import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReview, passages, validateSuggestions } from '../../apps/server/src/andy/review.mjs';

const word = (text, start) => ({ text, start, end: start + 0.8, source: 'a' });
const words = ['Teraz –', 'Teraz zaczynamy film.', 'Teraz zaczynamy film.', 'Długi opis.', 'Inny wątek.'].map(word);
const adapter = text => ({ submit: async () => 'job-test', recover: async () => ({ text }) });

test('rejects invalid times, reversed order, missing source and empty text', () => {
  for (const bad of [{ start: -1 }, { end: 0 }, { start: NaN }, { end: Infinity }, { text: '' }, { source: '' }])
    assert.throws(() => passages([{ ...words[0], ...bad }]));
  assert.throws(() => passages([...words].reverse()));
  assert.throws(() => passages([]));
});

test('rejects invented quotes, times, indices, unknown types, duplicate pairs and non-JSON', () => {
  for (const text of ['{}', 'bad', '[["chapter",0]]', '[["restart",6]]', '[["repeat",1.2]]',
    '[["edit",1]]', '[["aside",1,9]]', '[["aside",1,"other"]]', '[["aside",1],["aside",1]]'])
    assert.throws(() => validateSuggestions(text, passages(words)));
});

test('preview has exact transcript times and quotes, without editing the input', async () => {
  const snapshot = structuredClone(words);
  const review = createReview(words, adapter('[["highlight",1],["highlight",2],["aside",5],["shorten",4]]'));
  await review.done;
  assert.equal(review.state.status, 'complete');
  assert.deepEqual(review.state.items.map(i => i.kind), ['restart', 'chapter', 'highlight', 'repeat', 'shorten', 'aside']);
  for (const item of review.state.items) {
    assert.equal(item.text, words[item.start].text);
    assert.equal(item.end, words[item.start].end);
  }
  assert.deepEqual(words, snapshot);
});

test('keeps source boundaries and reports real batch progress', async () => {
  const list = Array.from({ length: 41 }, (_, i) => word('Fragment.', i));
  assert.equal(passages([word('a', 0), { ...word('b', 1), source: 'b' }]).length, 2);
  const review = createReview(list, adapter('[["highlight",1]]'));
  await review.done;
  assert.equal(review.state.completed, 2);
  assert.equal(review.state.items.at(-1).start, 40);
});

test('cancel before submission completes waits for confirmation and prevents the next batch', async () => {
  for (const confirmed of [false, true]) {
    let calls = 0;
    const review = createReview(Array.from({ length: 41 }, (_, i) => word('Fragment.', i)), {
      submit: async () => { calls++; return 'job-test'; },
      cancel: async id => { assert.equal(id, 'job-test'); return { confirmed }; },
      recover: async () => { throw new Error('cancelled'); },
    });
    review.cancel();
    assert.equal(review.state.status, 'cancelling');
    await review.done;
    assert.equal(review.state.status, confirmed ? 'cancelled' : 'unconfirmed');
    assert.equal(calls, 1);
  }
});
