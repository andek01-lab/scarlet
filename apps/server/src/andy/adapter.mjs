// Node backend only. Keep the bearer out of renderer state, argv and logs.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';

const jobs = 'http://127.0.0.1:8765/api/v1/jobs';
const textCapability = 'text.generate';
const terminal = new Set(['SUCCEEDED', 'COMPLETED', 'FAILED', 'TIMEOUT', 'TIMED_OUT', 'CANCELLED']);

async function send(path, method, body, signal) {
  if (process.platform !== 'win32') throw new Error('Windows CurrentUser DPAPI required');
  let token;
  try {
    const script = String.raw`$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$blob = [IO.File]::ReadAllBytes('D:\AndyAI\Config\scarlet.dpapi')
$bytes = [Security.Cryptography.ProtectedData]::Unprotect($blob,$null,'CurrentUser')
[Console]::Write([Text.Encoding]::UTF8.GetString($bytes))`;
    const shell = process.env.SystemRoot + String.raw`\System32\WindowsPowerShell\v1.0\powershell.exe`;
    const { stdout } = await promisify(execFile)(shell,
      ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, signal });
    token = stdout.trim();
    if (!token || /\s/.test(token)) throw new Error();
  } catch {
    throw new Error('Scarlet credentials unavailable');
  }
  return fetch(jobs + path, {
    method, signal, redirect: 'error',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function checkId(id) {
  if (typeof id !== 'string' || !/^job-[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid job_id');
}

// Only locally assigned codes may reach the diagnostic log.
const failures = new WeakMap();
function failure(code, message) {
  const error = new Error(message);
  failures.set(error, code);
  return error;
}

export function adapterFailure(error) {
  return failures.get(error);
}

function validate(job, id, capability) {
  checkId(id);
  if (job?.job_id !== id || job.client_id !== 'scarlet' || job.capability_id !== capability)
    throw failure('job_identity', 'Unexpected job identity');
  return job;
}

function retryDelay(value, fallback) {
  if (!value) return fallback;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isNaN(ms) ? fallback : Math.max(1500, ms);
}

// The test transport receives no credentials. Share one adapter per backend.
export function createAndyAdapter({ capability = textCapability, transport = send, wait = sleep, now = () => performance.now() } = {}) {
  if (![textCapability, 'vision.describe', 'vision.embed_image', 'vision.embed_text'].includes(capability))
    throw new Error('Unsupported capability');
  const active = new Map();
  let cooldown = 0;

  function once(key, operation) {
    if (!active.has(key)) {
      active.set(key, Promise.resolve().then(operation).finally(() => active.delete(key)));
    }
    return active.get(key);
  }

  function session() {
    const deadline = now() + 450_000;
    function remaining() {
      const ms = Math.ceil(deadline - now());
      if (ms <= 0) throw new Error('Andy deadline exceeded');
      return ms;
    }
    async function pause(ms) {
      if (ms >= remaining()) throw new Error('Andy deadline exceeded');
      await wait(ms);
    }
    async function request(path, method = 'GET', body) {
      let delay = 1500;
      for (;;) {
        while (cooldown > now()) await pause(Math.ceil(cooldown - now()));
        const response = await transport(path, method, body, AbortSignal.timeout(remaining()));
        if (response.status === 429) {
          const retry = retryDelay(response.headers.get('retry-after'), delay);
          cooldown = Math.max(cooldown, now() + retry);
          await response.body?.cancel();
          delay = Math.min(5000, delay * 2);
          continue;
        }
        if (!response.ok) {
          await response.body?.cancel();
          throw Object.assign(new Error('Andy HTTP ' + response.status), { status: response.status });
        }
        try {
          return await response.json();
        } catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
          throw failure('response_json', 'Invalid Andy response');
        }
      }
    }
    async function poll(id, cancelling = false) {
      checkId(id);
      const path = '/' + id;
      let delay = 1500;
      let previous;
      for (;;) {
        const job = validate(await request(path), id, capability);
        if (terminal.has(job.status)) {
          if (cancelling) return { job_id: id, status: job.status, confirmed: job.status === 'CANCELLED' };
          if (!['SUCCEEDED', 'COMPLETED'].includes(job.status)) throw new Error('Andy ' + job.status);
          let data;
          try {
            data = await request(path + '/result');
          } catch (error) {
            if (adapterFailure(error) === 'response_json')
              throw failure('result_json', 'Invalid Andy result JSON');
            if (error instanceof Error) failures.set(error, 'result_fetch');
            throw error;
          }
          validate(data?.job, id, capability);
          const result = data.result;
          if (data.result_available !== true) throw failure('result_unavailable', 'Invalid Andy result');
          if (result?.success !== true) throw failure('result_success', 'Invalid Andy result');
          if (result.job_id !== id || result.capability_id !== capability)
            throw failure('result_identity', 'Invalid Andy result');
          if (capability !== textCapability) return { job_id: id, model: result.model_id, output: result.output };
          if (typeof result.output?.text !== 'string') throw failure('result_text', 'Invalid Andy result');
          return { job_id: id, model: result.model_id, text: result.output.text };
        }
        if (!['PENDING', 'QUEUED', 'RUNNING'].includes(job.status)) throw new Error('Invalid Andy status');
        if (previous !== job.status) delay = 1500;
        previous = job.status;
        await pause(delay);
        delay = Math.min(5000, delay + 750);
      }
    }
    return { request, poll };
  }

  async function submit(prompt, flow) {
    if (capability === textCapability && (typeof prompt !== 'string' || !prompt.trim())) throw new Error('Empty prompt');
    const job = await flow.request('', 'POST', {
      client_app: 'scarlet', capability_id: capability, priority: 'INTERACTIVE',
      timeout_seconds: 180, queue_timeout_seconds: 210, payload: capability === textCapability ? { prompt } : prompt,
    });
    return validate(job, job.job_id, capability).job_id;
  }

  function recover(id, flow = session()) {
    checkId(id);
    return once('read:' + id, () => flow.poll(id));
  }

  return {
    submit: prompt => once('post:' + JSON.stringify(prompt), () => submit(prompt, session())),
    generate: prompt => once('generate:' + prompt, async () => {
      const flow = session();
      const id = await once('post:' + JSON.stringify(prompt), () => submit(prompt, flow));
      try {
        return await recover(id, flow);
      } catch (error) {
        throw Object.assign(error, { job_id: id });
      }
    }),
    recover: id => recover(id),
    cancel(id) {
      checkId(id);
      return once('cancel:' + id, async () => {
        const flow = session();
        const job = validate(await flow.request('/' + id), id, capability);
        if (!terminal.has(job.status)) await flow.request('/' + id + '/cancel', 'POST');
        return flow.poll(id, true);
      });
    },
  };
}
