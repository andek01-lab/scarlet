import { expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ScarletClient } from "@scarlet/shared";
import { timelineDuration, timelineFromKeepRanges } from "@scarlet/timeline";
import { plan } from "../../../apps/web/src/components/transcript/andyPlan.js";
import { makeState, startMockServer } from "./mock-server.js";
import { createScarletMcpServer } from "./server.js";

it("passes the selected Andy operations through timeline_propose", async () => {
  const state = makeState();
  const projectId = state.project.id;
  const before = timelineFromKeepRanges(projectId, "m1", [{ start: 0, end: 10 }]);
  state.timeline = before;
  state.project.head = before.version;
  const mock = await startMockServer(state);
  const api = new ScarletClient({ baseUrl: mock.url, token: "test" });
  const server = createScarletMcpServer(api, { projectId, author: { type: "agent", name: "Test" } });
  const client = new Client({ name: "review", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(b);
    await client.connect(a);
    const { ops, description, fromVersion } = plan({ projectId, branch: "main", version: before.version, duration: 10 }, [
      { kind: "repeat", text: "Repeat", start: 1, end: 2 },
      { kind: "chapter", text: "Topic", start: 6, end: 7 },
    ]);
    expect(state.changes).toHaveLength(0);
    const response = await client.callTool({ name: "timeline_propose",
      arguments: { fromVersion, ops, description, intent: "suggestion" } });
    expect(response.isError, JSON.stringify(response.content).slice(0, 400)).toBeFalsy();
    expect(state.changes).toHaveLength(1);
    expect(timelineDuration(state.timeline)).toBe(9);
    expect(state.timeline.markers).toMatchObject([{ time: 5, kind: "chapter" }]);
  } finally {
    await client.close();
    await server.close();
    await mock.close();
  }
});
