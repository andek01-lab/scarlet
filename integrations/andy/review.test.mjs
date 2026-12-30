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

test('keeps 711 words including 28 point timestamps in order across batches', async () => {
  const points = new Set([11, 12, 13, 134, 135, 136, 137, 171, 243, 244, 245, 246, 281, 282,
    283, 284, 477, 478, 479, 505, 569, 570, 571, 602, 603, 617, 618, 660]);
  const list = Array.from({ length: 711 }, (_, i) => {
    const w = word('w' + i + (i % 16 === 10 ? '.' : ''), i * 0.6);
    if (points.has(i)) w.end = w.start;
    return Object.freeze(w);
  });
  assert.equal(list.filter(w => w.start === w.end).length, 28);
  const rows = passages(list);
  let offset = 0;
  for (const row of rows) {
    const group = list.slice(offset, offset + row.text.split(' ').length);
    assert.equal(row.text, group.map(w => w.text).join(' '));
    assert.equal(row.start, group[0].start);
    assert.equal(row.end, Math.max(...group.map(w => w.end)));
    assert.ok(row.start < row.end);
    offset += group.length;
  }
  assert.equal(offset, list.length);
  const review = createReview(list, adapter('[["highlight",2],["chapter",1]]'));
  await review.done;
  assert.equal(review.state.status, 'complete');
  assert.equal(review.state.completed, 2);
  const starts = review.state.items.map(item => item.start);
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
});

test('attaches point words at both ends without crossing sources or inventing time', () => {
  const point = (text, start) => ({ ...word(text, start), end: start });
  const next = { ...word('Next.', 5), source: 'b' };
  assert.deepEqual(passages([point('First.', 0), word('second.', 1), point('last', 3), next]),
    [{ text: 'First. second. last', start: 0, end: 3, source: 'a' }, next]);
  assert.throws(() => passages([point('alone', 0), next]));
  assert.throws(() => passages([word('ok', 0), { ...word('bad', 2), end: 1 }]));
});
