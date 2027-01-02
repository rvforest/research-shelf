import { createMcpHandler } from "@modelcontextprotocol/server";
import { createServer } from "../mcp/server.ts";
import { resolver } from "../metadata/resolver.ts";
import { client } from "../zotero/client.ts";
import { fixture } from "../fixtures/library.ts";

export default {
  async fetch(
    req: Request,
    env: { ZOTERO_API_KEY?: string; ZOTERO_GROUP_ID?: string },
  ): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === "/" && req.method === "GET")
      return new Response(
        "Research Shelf · Private Zotero search and paper imports via ChatGPT.",
      );
    if (path !== "/mcp" || req.method !== "POST")
      return new Response(null, { status: 404 });

    const token = env.ZOTERO_API_KEY;
    return createMcpHandler(() =>
      createServer({
        source: token ? "zotero" : "synthetic_fixture",
        openLibrary: () =>
          token
            ? client(token, fetch, env.ZOTERO_GROUP_ID)
            : Promise.resolve(fixture),
        resolve: resolver(fetch),
      }),
    ).fetch(req);
  },
};
