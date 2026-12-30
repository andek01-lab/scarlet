import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../auth.js";
import { createReview } from "./review.mjs";

import { join } from "node:path";
import { z } from "zod/v3";
import { resolveFfmpeg, resolveMediaFileAsync } from "@scarlet/render";
import { requireProjectHeader } from "../routes/util.js";
import type { Ctx } from "../context.js";
import { visualReview } from "./vision.mjs";

const visual = z.object({
  projectId: z.string().min(1), query: z.string().trim().max(512),
  words: z.array(z.object({
    source: z.string(), text: z.string().max(1000),
    start: z.number().finite().nonnegative(), end: z.number().finite().nonnegative(),
    from: z.number().finite().nonnegative(), to: z.number().finite().nonnegative(),
  })).nonempty(),
});

function startVisual(ctx: Ctx, input: unknown) {
  const { projectId, words, query } = visual.parse(input);
  const { id } = requireProjectHeader(ctx, projectId);
  const root = ctx.paths.media(id);
  const media = ctx.repos.projects.listMedia(id).filter(m => m.kind === "video").map(m => ({
    id: m.id, name: m.name, resolve: () => resolveMediaFileAsync(root, m),
  }));
  return visualReview({ media, words, query, bin: resolveFfmpeg(), cache: join(ctx.paths.root, "andy-vision", encodeURIComponent(id)) });
}

export function reviewRoutes(ctx: Ctx) {
  const routes = new Hono<AppEnv>();
  const entries = new Map<string, ReturnType<typeof createReview> | ReturnType<typeof visualReview>>();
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
      const review = Array.isArray(words) ? createReview(words) : startVisual(ctx, words);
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
