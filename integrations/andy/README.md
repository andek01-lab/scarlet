# Scarlet Jobs adapter

Use one createAndyAdapter() instance in the Windows Node backend. The module
only talks to the loopback Jobs API and reads scarlet.dpapi with CurrentUser
under the signed-in user. Never send credentials to a renderer.

- generate(prompt) shares identical in-flight generations and returns job_id,
  model and text. A failure during polling carries job_id.
- For restart recovery, await submit(prompt), persist the returned ID in the
  caller, then await recover(id). Recovery never submits a new job.
- cancel(id) returns confirmed only after the server reports CANCELLED.
  A completed job can win the race. If the connection breaks, recover by ID.
- Concurrent identical submissions share a POST. Once accepted, use the ID.
  A transport failure before receiving an ID is ambiguous. Do not retry blindly.
- Execution uses `timeout_seconds=180` and queueing uses `queue_timeout_seconds=210`.
  Each generation or new recovery has a 450-second client deadline.
  Rate limits can extend the poll interval.

Run node --test integrations/andy/adapter.test.mjs without credentials.
