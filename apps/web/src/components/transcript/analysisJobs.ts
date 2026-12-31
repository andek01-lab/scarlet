import { sha256, type MediaAsset } from "@scarlet/timeline";
import { useEffect, useSyncExternalStore } from "react";
import { activeDevice, localRequest } from "../../lib/client";
import type { MappedWord } from "../../lib/transcriptMap";
import type { Item } from "./andyPlan";

export type Review = { status: string; completed: number; total: number;
  items: (Item & { sourceOnly?: boolean; textEn?: string })[] };
type Snapshot = Review & { id?: string };
export const prefix = "scarlet.review.08b.1/";
export function sourceRevision(media: MediaAsset[]) {
  return sha256(JSON.stringify(media.map(m => [m.id, m.hash ?? m.path, m.fingerprintStamp, m.duration, m.transcriptId,
    m.lastTranscription?.completedAt, m.hasAudio]).sort(([a],[b]) => String(a).localeCompare(String(b)))));
}
export function reviewInput(words: MappedWord[], projectId?: string, query?: string) {
  const entries = words.filter(w => w.placements.length).map(({ word, placements, mediaId }) => ({
    ...(query !== undefined ? { from: word.start, to: word.end } : {}),
    text: word.text, start: placements[0]!.start, end: placements[0]!.end, source: mediaId,
  }));
  return query === undefined ? entries : { projectId, words: entries, query: query.trim() };
}
type Input = ReturnType<typeof reviewInput>;
export function reviewKey(scope: string, version: string, revision: string, input: Input) {
  return prefix + sha256(JSON.stringify([scope, version, revision, input]));
}
const listeners = new Set<() => void>();
const memory = new Map<string, Snapshot>();
const inflight = new Map<string, Promise<void>>();
const stopping = new Set<string>();
const notify = () => listeners.forEach(fn => fn());
function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
// WebView storage may lag a forced exit. Commit the receipt before polling and terminal
// results before advertising completion. Only hashes, job state and suggestions are stored.
let database: Promise<IDBDatabase> | undefined;
function store() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("scarlet-workflow", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("reviews");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  }
  return database;
}
async function journal(key: string, value?: Snapshot): Promise<Snapshot | undefined> {
  const db = await store();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("reviews", value ? "readwrite" : "readonly", { durability: "strict" });
    const records = tx.objectStore("reviews");
    const request = value ? records.put(value, key) : records.get(key);
    tx.oncomplete = () => resolve(value ?? request.result);
    tx.onabort = () => reject(tx.error);
  });
}
const durable = (key: string) => key.startsWith(prefix) && typeof indexedDB !== "undefined" && !!indexedDB.open;
async function restore(key: string) {
  const previous = memory.get(key);
  const saved = await journal(key).catch(() => undefined);
  if (saved && previous === memory.get(key) && saved.status && Array.isArray(saved.items)) {
    memory.set(key, saved);
    notify();
  }
}
function read(key: string): Snapshot | undefined {
  if (!key) return;
  if (memory.has(key)) return memory.get(key);
  if (!key.startsWith(prefix) || durable(key)) return;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (saved && typeof saved.status === "string" && Array.isArray(saved.items)) {
      memory.set(key, saved);
      return saved;
    }
  } catch { /* Storage can be disabled. */ }
}
async function write(key: string, state: Snapshot) {
  if (durable(key)) {
    // Progress is advisory. A completed result is visible only after its transaction.
    const save = journal(key, state).catch(() => { database = undefined; });
    if (!active(state)) await save;
    memory.set(key, state);
    notify();
    await save;
    return;
  }
  memory.set(key, state);
  if (key.startsWith(prefix)) {
    try { localStorage.setItem(key, JSON.stringify(state)); }
    catch { // Keep the live result even if the full response exceeds the profile quota.
      try { localStorage.setItem(key, JSON.stringify({ ...state, status: "unconfirmed", items: [] })); } catch { /* session only */ }
    }
  }
  notify();
}
if (typeof window !== "undefined") window.addEventListener("storage", event => {
  if (event.key?.startsWith(prefix)) { memory.delete(event.key); notify(); }
});
export const active = (r?: Review) => r?.status === "running" || r?.status === "cancelling";
const blank = { completed: 0, total: 0, items: [] };
const path = (id: string) => "/andy-review/" + encodeURIComponent(id);
async function cancel(id: string) { await localRequest("POST", path(id) + "/cancel", {}); }
export async function stopReview(key: string) {
  const state = read(key);
  if (!state || !active(state) || stopping.has(key)) return;
  stopping.add(key);
  write(key, { ...state, status: "cancelling" });
  if (state.id) {
    try { await cancel(state.id); }
    catch {
      stopping.delete(key);
      if (active(read(key))) write(key, { ...state, status: "running" });
    }
  }
}
async function run(key: string, input: Input, retry: boolean) {
  if (activeDevice) return;
  if (durable(key)) await restore(key);
  else if (key.startsWith(prefix)) {
    try {
      const current = localStorage.getItem(key);
      if (current && !memory.has(key)) read(key);
      if (current && memory.get(key)?.status !== "complete") memory.delete(key);
    } catch { /* use the session cache */ }
  }
  const old = read(key);
  if (old && (old.status === "complete" || (!retry && !active(old)))) return;
  let id = old?.id;
  if (old && ["failed", "cancelled", "expired"].includes(old.status)) id = undefined;
  // A lost submission receipt can mean that the worker already accepted the job.
  if (!id && old && (active(old) || (old.status === "unconfirmed" && !retry))) {
    await write(key, { ...blank, status: "unconfirmed" });
    return;
  }
  try {
    if (id && old?.status === "cancelling") await cancel(id);
    if (!id) {
      if (durable(key)) await write(key, { ...blank, status: "running" });
      else void write(key, { ...blank, status: "running" });
      const receipt = await localRequest<{ id: string }>("POST", "/andy-review/start", input);
      if (!receipt.id) throw new Error("Missing receipt");
      id = receipt.id;
      const abort = stopping.has(key) || read(key)?.status === "cancelling";
      if (durable(key)) await write(key, { ...blank, id, status: abort ? "cancelling" : "running" });
      else void write(key, { ...blank, id, status: abort ? "cancelling" : "running" });
      if (abort) await cancel(id);
    }
    for (;;) {
      const result = await localRequest<Review>("GET", path(id));
      const status = stopping.has(key) && result.status === "running" ? "cancelling" : result.status;
      await write(key, { ...blank, ...result, status, id });
      if (!active(result)) return;
      await new Promise(resolve => setTimeout(resolve, 1500));
    }
  } catch (e) {
    const code = (e as { status?: number })?.status;
    const status = id && code === 404 ? "expired" : !id && code && code >= 400 && code < 500 ? "failed" : "unconfirmed";
    await write(key, { ...blank, id, status });
  } finally { stopping.delete(key); }
}
export function startReview(key: string, input: Input, retry = false) {
  if (!key || activeDevice) return;
  const running = inflight.get(key);
  if (running) return running;
  const work = () => run(key, input, retry);
  const operation = key.startsWith(prefix) && navigator.locks
    ? navigator.locks.request(key, work).then(() => undefined) : work();
  inflight.set(key, operation);
  void operation.finally(() => inflight.delete(key));
  return operation;
}
export function useReview(key: string, input: Input) {
  const state = useSyncExternalStore(subscribe, () => read(key));
  useEffect(() => {
    if (durable(key) && !state && !inflight.has(key)) void restore(key);
    if (key && active(state)) void startReview(key, input);
  }, [key, state, input]);
  return state;
}
