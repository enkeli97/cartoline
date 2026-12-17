import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { createMcpServer, type McpServerOptions } from "../../../src/server/mcp/server.js";
import { revisions } from "../../../src/server/db/schema.js";
import { runImport } from "../../../scripts/import-dublino/main.js";

export type Ctx = { db: Db; client: Client; close: () => Promise<void> };

/** Temp DB with the Dublin import (and users antonio, francesca), plus a connected MCP client. */
export async function setup(userId = "antonio", opts?: McpServerOptions): Promise<Ctx> {
  const dir = mkdtempSync(join(tmpdir(), "cartoline-mcp-"));
  const dbPath = join(dir, "t.db");
  runImport({ dbPath, htmlPath: "legacy/dublino_26_antonio_francesca.html" });
  const db = openDb(dbPath);
  const server = createMcpServer(db, { userId }, opts);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return {
    db,
    client,
    close: async () => {
      await client.close();
      await server.close();
      closeDb(db);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export type CallResult = { isError: boolean; text: string; json: any };

export async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<CallResult> {
  const res = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content: Array<{ type: string; text: string }>;
  };
  const text = res.content[0]!.text;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { isError: res.isError === true, text, json };
}

/** Calls a tool and fails the test if it returned an error. */
export async function ok(client: Client, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const r = await call(client, name, args);
  if (r.isError) throw new Error(`${name} failed: ${r.text}`);
  return r.json;
}

export function revisionCount(db: Db): number {
  return db.select().from(revisions).all().length;
}

export const LISBON_THEME = { primary: "#1d3557", accent: "#e9c46a", eyebrow: "Lisbona · 2027" };

/** A two-day Lisbon skeleton for create_trip. */
export const LISBON = {
  summary: "Creato lo scheletro di Lisbona",
  title: "Lisbona 2027",
  destination: "Lisbona",
  startDate: "2027-04-10",
  endDate: "2027-04-11",
  timezone: "Europe/Lisbon",
  theme: LISBON_THEME,
  homeBase: { name: "Hotel Baixa", lat: 38.711, lng: -9.139 },
  days: [
    {
      date: "2027-04-10",
      title: "Alfama e Baixa",
      stops: [
        { title: "Castelo de São Jorge", startTime: "10:00", endTime: "11:30", lat: 38.7139, lng: -9.1335 },
        { title: "Sé de Lisboa", startTime: "12:00", endTime: "12:45", lat: 38.7097, lng: -9.1326, badgeType: "walkin" },
      ],
    },
    {
      date: "2027-04-11",
      title: "Belém",
      stops: [{ title: "Torre de Belém", timeLabel: "mattina", lat: 38.6916, lng: -9.216 }],
    },
  ],
};
