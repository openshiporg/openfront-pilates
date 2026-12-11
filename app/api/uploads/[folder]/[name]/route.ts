import type { IncomingMessage } from "node:http";
import { keystoneContext } from "@/features/keystone/context";
import { serveUpload } from "@/features/keystone/lib/serve-upload";

export const runtime = "nodejs";

/** GET /api/uploads/<folder>/<file>: photos stored on the server's disk when no bucket is configured. */
export async function GET(req: Request, { params }: { params: Promise<{ folder: string; name: string }> }) {
  const { folder, name } = await params;
  const context = () => keystoneContext.withRequest({ headers: { cookie: req.headers.get("cookie") || "" }, method: "GET", url: new URL(req.url).pathname } as IncomingMessage);
  return serveUpload(context, folder, name);
}
