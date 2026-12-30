import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { ScarletClient, ProposeChangeRequest } from "@scarlet/shared";
import { createScarletMcpServer } from "./server.js";

export async function suggest(api: ScarletClient, projectId: string, request: ProposeChangeRequest) {
  const server = createScarletMcpServer(api, { projectId, author: { type: "agent", name: "Test" } });
  const client = new Client({ name: "review", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(b);
    await client.connect(a);
    const { fromVersion, ops, description } = request;
    return await client.callTool({ name: "timeline_propose",
      arguments: { fromVersion, ops, description, intent: "suggestion" } });
  } finally {
    await client.close();
    await server.close();
  }
}
