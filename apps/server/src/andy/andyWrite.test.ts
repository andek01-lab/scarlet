import { suggest } from "../../../../packages/mcp/src/andy.testkit.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createProject, timelineDuration } from "@scarlet/timeline";
import { ScarletClient } from "@scarlet/shared";
import { createApp } from "../app.js";
import { accessToken, localUser } from "../auth.js";
import { proposeChange } from "../services/changes.js";
import { resolveTimeline } from "../services/timeline.js";
import { plan } from "../../../web/src/components/transcript/andyPlan.js";

// Only the Windows ACL helper is simulated for the disposable test directory.
vi.mock("../privateStorage.js", async original => ({
  ...await original<typeof import("../privateStorage.js")>(), restrictWindowsAccess: vi.fn(),
}));

it("keeps suggestions pending and serializes explicit saves, stale retries and history moves", async () => {
  const directory = mkdtempSync(join(tmpdir(), "andy-write-"));
  const { ctx, app } = createApp({ dataDir: directory, skillsSeedDir: join(directory, "empty"), env: {} });
  try {
    const { id } = ctx.repos.projects.insert(createProject("Test"));
    ctx.repos.projects.putMedia(id, { id: "mic", name: "Mic", path: "mic.wav", kind: "audio", duration: 20, hasAudio: true }, "ready");
    proposeChange(ctx, localUser(ctx), id, { autoApprove: true, description: "Fixture",
      ops: [{ op: "addClip", trackId: "a1", clip: { id: "raw", kind: "media", mediaId: "mic", timelineIn: 0, sourceIn: 0, sourceOut: 20 } }] });
    const project = () => ctx.repos.projects.header(id)!;
    const head = () => project().head!;
    const timeline = () => resolveTimeline(ctx, project(), head());
    const version = head();
    const client = new ScarletClient({ baseUrl: "http://localhost", token: accessToken(ctx),
      fetch: async (url, init) => app.request(new Request(url, init)) });
    const request = plan({ projectId: id, branch: project().branch ?? "main", branchId: project().branchId, version, duration: 20 }, [
      { kind: "repeat", text: "Repeat", start: 2, end: 4 },
      { kind: "highlight", text: "Note", start: 7, end: 8 },
    ]);
    const suggestion = await suggest(client, id, request);
    expect(suggestion.isError, JSON.stringify(suggestion.content)).toBeFalsy();
    expect(head()).toBe(version);
    const pending = await client.proposeChangeSummary(id, request);
    expect(pending.change.state).not.toBe("approved");
    expect(head()).toBe(version);
    const conflicting = await client.proposeChangeSummary(id, { ...request, intent: "suggestion", autoApprove: true });
    expect(conflicting.change.state).not.toBe("approved");
    expect(head()).toBe(version);
    const save = () => client.request<{ change: { state: string; appliedVersion: string } }>("POST", "/projects/" + id + "/changes", { ...request, autoApprove: true });
    const pair = await Promise.allSettled([save(), save()]);
    expect(pair.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(pair.find(r => r.status === "rejected")?.reason).toMatchObject({ status: 409, code: "mix_changed" });
    const success = pair.find(r => r.status === "fulfilled")!;
    expect(success.value.change.state).toBe("approved");
    const after = head();
    expect(success.value.change.appliedVersion).toBe(after);
    expect(timelineDuration(timeline())).toBe(18);
    expect(timeline().markers[0]?.time).toBe(5);
    await expect(save()).rejects.toMatchObject({ status: 409, code: "mix_changed" });
    expect(head()).toBe(after);
    const restore = (to: string, expected: string) => client.historyEdit(id, to, "restore", expected, request.branch!, { branchId: request.branchId });
    const undo = await restore(version, after);
    expect(timelineDuration(timeline())).toBe(20);
    expect(timeline().markers).toHaveLength(0);
    await expect(restore(version, after)).rejects.toMatchObject({ status: 409 });
    await restore(after, undo.project.head!);
    expect(timelineDuration(timeline())).toBe(18);
    expect(timeline().markers).toHaveLength(1);
  } finally {
    await ctx.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
