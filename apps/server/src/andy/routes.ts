import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../auth.js";
import { createReview } from "./review.mjs";

export function reviewRoutes() {
  const routes = new Hono<AppEnv>();
  const entries = new Map<string, ReturnType<typeof createReview>>();
  routes.use("*", async (c, next) => {
    if (!c.get("editor")) return c.json({ error: "Editor only" }, 403);
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.post("/start", bodyLimit({ maxSize: 12_000_000 }), async c => {
    try {
      const words: unknown = await c.req.json();
      if ([...entries.values()].some(entry => ["running", "cancelling"].includes(entry.state.status)))
        return c.json({ error: "Review already running" }, 409);
      const review = createReview(words);
      const id = randomUUID();
      entries.set(id, review);
      void review.done.then(() => {
        setTimeout(() => entries.delete(id), 300_000).unref();
      });
      return c.json({ id });
    } catch {
      return c.json({ error: "Invalid transcript" }, 400);
    }
  });
  routes.get("/:id", c => {
    const state = entries.get(c.req.param("id"))?.state;
    if (!state) return c.json({ error: "Review expired" }, 404);
    return c.json({ ...state, items: state.status === "complete" ? state.items : [] });
  });
  routes.post("/:id/cancel", c => {
    const entry = entries.get(c.req.param("id"));
    if (!entry) return c.json({ error: "Review expired" }, 404);
    entry.cancel();
    return c.json({ status: entry.state.status });
  });
  return routes;
}
