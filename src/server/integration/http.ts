import type { z } from "zod";
import type { ApiError } from "../../contracts/types";

type Code = z.infer<typeof ApiError>["error"]["code"];
const status = {
  invalid_input: 400, unauthorized: 401, forbidden: 403, not_found: 404, conflict: 409,
  payload_too_large: 413, rate_limited: 429, unavailable: 503,
} satisfies Record<Code, number>;

export function failure(code: Exclude<Code, "rate_limited">, message: string) {
  return Response.json({ error: { code, message } }, { status: status[code] });
}

export function rateLimited(message: string, milliseconds: number) {
  const seconds = Math.max(1, Math.ceil(milliseconds / 1000));
  return Response.json({ error: { code: "rate_limited", retryAfterSeconds: seconds, message } },
    { status: 429, headers: { "Retry-After": String(seconds) } });
}

export class SizeLimit extends Error {}
export async function boundedBody(request: Request, limit: number) {
  if (Number(request.headers.get("content-length")) > limit) throw new SizeLimit();
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      total += result.value.length;
      if (total > limit) {
        await reader.cancel();
        throw new SizeLimit();
      }
      chunks.push(result.value);
    }
    return Buffer.concat(chunks, total);
  } finally {
    reader.releaseLock();
  }
}
