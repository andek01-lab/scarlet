import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createAndyAdapter } from './adapter.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const model = 'siglip2-base-patch16-224';
const captioner = 'qwen3.5-9b-heretic';

export async function frames(bin, file, signal) {
  // Select scene changes at least a second apart, with a fallback for long takes.
  const filter = "setpts=PTS-STARTPTS,scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2," +
    "signalstats,metadata=mode=select:key=lavfi.signalstats.YAVG:value=24:function=greater," +
    "select='isnan(prev_selected_t)+gte(t-prev_selected_t,12)+gt(scene,0.28)*gte(t-prev_selected_t,1)',showinfo";
  const { stdout, stderr } = await promisify(execFile)(bin, [
    '-nostdin', '-hide_banner', '-nostats', '-protocol_whitelist', 'file,pipe',
    '-i', file, '-an', '-vf', filter, '-fps_mode', 'vfr', '-frames:v', '24',
    '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2pipe', 'pipe:1',
  ], { signal, windowsHide: true, encoding: 'buffer', maxBuffer: 16_000_000 });
  const times = [...stderr.toString().matchAll(/Parsed_showinfo[^\n]*?pts_time:([\d.e+-]+)/g)];
  const result = [];
  let pos = 0;
  while (pos < stdout.length) {
    const end = stdout.indexOf(Buffer.from([255, 217]), pos);
    const time = Number(times[result.length]?.[1]);
    if (end < 0 || !Number.isFinite(time)) throw new Error('Invalid frame');
    const data = stdout.subarray(pos, end + 2);
    result.push({ time, key: hash(data), image: data.toString('base64') });
    pos = end + 2;
  }

  return result;
}

export function unit(v) {
  if (!Array.isArray(v) || v.length !== 768 || !v.every(Number.isFinite)) throw new Error('Invalid vector');
  const norm = Math.hypot(...v);
  if (!Number.isFinite(norm) || !norm) throw new Error('Empty vector');
  return v.map(x => x / norm);
}

export function rank(shots, query, source) {
  const seen = new Set();
  return shots.filter(s => s.id !== source).map(s => ({
    ...s, score: s.vector.reduce((sum, v, i) => sum + v * query[i], 0),
  })).sort((a,b) => b.score - a.score).filter(s => {
    if (seen.has(s.key)) return false;
    seen.add(s.key);
    return true;
  });
}

export function visualReview({ media, words, query, cache, bin, adapter = createAndyAdapter, extract = frames }) {
  const state = { status: 'running', total: media.length, completed: 0, items: [] };
  const controller = new AbortController();
  const { signal } = controller;
  let active, cancellation;
  function cancelJob() {
    if (active && !cancellation)
      cancellation = active.api.cancel(active.id).then(r => r.confirmed || ['SUCCEEDED','COMPLETED'].includes(r.status), () => false);
  }
  async function infer(capability, payload) {
    signal.throwIfAborted();
    const api = adapter({ capability });
    const id = await api.submit(payload);
    active = { api, id };
    if (signal.aborted) cancelJob();
    signal.throwIfAborted();
    const result = await api.recover(id);
    active = undefined;
    signal.throwIfAborted();
    if (result.model !== (capability === 'vision.describe' ? captioner : model)) throw new Error('Unexpected model');
    return result.output;
  }
  async function cached(key, compute, check) {
    signal.throwIfAborted();
    const file = join(cache, hash(JSON.stringify([1, model, captioner, key])) + '.json');
    try { return check(JSON.parse(await readFile(file, 'utf8'))); }
    catch (e) { if (e.code && e.code !== 'ENOENT') throw e; }
    const value = check(await compute());
    const tmp = file + '.' + randomUUID();
    await writeFile(tmp, JSON.stringify(value), { mode: 0o600 });
    await rename(tmp, file);
    return value;
  }
  async function run() {
    await mkdir(cache, { recursive: true, mode: 0o700 });
    const shots = [];
    for (const asset of media) {
      signal.throwIfAborted();
      const file = await asset.resolve();
      if (file) for (const frame of await extract(bin, file, signal)) {
        const vector = await cached(['image', frame.key], async () =>
          (await infer('vision.embed_image', { images_base64: [frame.image] })).embeddings[0], unit);
        shots.push({ ...frame, vector, name: asset.name, id: asset.id });
      }
      state.completed++;
    }
    const passages = [];
    for (const w of words) {
      const last = passages.at(-1);
      if (!last || last.source !== w.source || w.end - last.start > 8 || w.start - last.end > 1.5)
        passages.push({ ...w });
      else { last.text += ' ' + w.text; last.end = Math.max(last.end, w.end); }
    }
    const targets = query ? [{ text: query }] : passages.filter(p => p.end > p.start);
    const picks = [];
    state.total += targets.length;
    for (const p of targets) {
      const text = query || p.text;
      const vector = await cached(['text', text], async () =>
        (await infer('vision.embed_text', { texts: [text] })).embeddings[0], unit);
      const ranked = rank(shots, vector, query ? undefined : p.source);
      for (const shot of ranked) {
        if (picks.some(x => x.shot.key === shot.key)) continue;
        const linked = query && words.find(w => w.end > w.start && w.source === shot.id && w.from <= shot.time && w.to >= shot.time);
        picks.push({ shot, passage: query ? linked : p });
        if (!query || picks.length >= 8) break;
      }
      state.completed++;
    }
    state.total += picks.length;
    for (const { shot, passage } of picks) {
      const description = await cached(['description-visible-v3', shot.key], async () =>
        (await infer('vision.describe', { image_base64: shot.image,
          prompt: 'Describe only what is directly visible in this single frame. Give one short, literal sentence about the scene, objects, layout or action. For screenshots describe the page and clearly readable subject matter. Do not identify people, institutions, brands, locations or authors, infer intent or expand a logo. Omit uncertain details. Return only JSON with two equivalent descriptions: {"pl":"Polish caption","en":"English caption"}. No language labels.' })).description,
      value => {
        const captions = typeof value !== 'string' ? value : JSON.parse(value.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ''));
        for (const lang of ['pl', 'en']) {
          if (typeof captions?.[lang] !== 'string' || !captions[lang].trim()) throw new Error('Missing caption');
        }
        return captions;
      });
      const caption = lang => (shot.name + ' @ ' + shot.time.toFixed(3) + ' s · ' + description[lang].trim().slice(0, 400) +
        (passage ? ' — ' + passage.text : '')).replace(/[\p{Cc}\u2028-\u202e\u2066-\u2069]+/gu, ' ');
      state.items.push({ kind: 'broll', mediaId: shot.id, sourceTime: shot.time, start: passage?.start, end: passage?.end,
        sourceOnly: !passage, text: caption('pl'), textEn: caption('en') });
      state.completed++;
    }
    signal.throwIfAborted();
    state.status = 'complete';
  }
  return { state, done: run().catch(async () => {
    cancelJob();
    state.status = cancellation && !await cancellation ? 'unconfirmed' : signal.aborted ? 'cancelled' : 'failed';
  }), cancel() {
    if (state.status !== 'running') return;
    state.status = 'cancelling';
    controller.abort();
    cancelJob();
  } };
}
