import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { IMAGE_FOLDER, LOCAL_UPLOAD_ROOT } from "./storage";

/**
 * Serving photos kept on the server's disk (no bucket). A client's profile photo goes only to a
 * signed-in user who can read the Member record that holds it, so this route never grants more
 * than GraphQL would.
 */
const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif" };

/** A single safe file name: no folders, no dot-dot, only the characters Keystone writes. */
export function safeUploadName(name: string) {
  let decoded = "";
  try { decoded = decodeURIComponent(String(name || "")); } catch { return null; }
  if (!/^[A-Za-z0-9._-]{1,200}$/.test(decoded) || decoded.startsWith(".") || decoded.includes("..")) return null;
  return decoded;
}

const notFound = () => new Response("Not found", { status: 404 });

/** getContext: a Keystone context built from the request's session cookie. */
export async function serveUpload(getContext: () => Promise<any>, folder: string, rawName: string) {
  const name = safeUploadName(rawName);
  const type = name ? TYPES[name.split(".").pop()!.toLowerCase()] : undefined;
  if (!name || !type || folder !== IMAGE_FOLDER) return notFound();

  const context = await getContext();
  if (!context?.session?.itemId) return new Response("Sign in to see this file.", { status: 401 });
  // Find the record that holds the file, then read it back through the user's own access: no row means no.
  const holders: { id: string }[] = await context.sudo().prisma.member.findMany({ where: { profilePhoto_id: name.replace(/\.[^.]+$/, "") }, select: { id: true }, take: 5 }).catch(() => []);
  let allowed = false;
  for (const holder of holders) {
    if (await context.query.Member.findOne({ where: { id: holder.id }, query: "id" }).catch(() => null)) { allowed = true; break; }
  }
  if (!allowed) return notFound();

  const full = path.join(LOCAL_UPLOAD_ROOT, folder, name);
  try {
    if (!(await stat(full)).isFile()) return notFound();
    const body = await readFile(full);
    return new Response(new Uint8Array(body), { headers: { "content-type": type, "content-length": String(body.length), "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch {
    return notFound();
  }
}
