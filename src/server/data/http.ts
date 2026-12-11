import { z } from "zod";
import { ApiError } from "../../contracts/types";
import { authorize } from "../integration/auth";
import { DataError } from "./errors";

export const data = (value: unknown, status = 200) => Response.json({ data: value }, { status });
type RouteContext = { params: Promise<Record<string, string>> };
type Handler = (request: Request, params: Record<string, string>, query: URLSearchParams) => Response | Promise<Response>;

export function endpoint(handler: Handler, publicAccess = false) {
  return async (request: Request, context: RouteContext) => {
    try {
      if (!publicAccess) {
        const rejection = authorize(request);
        if (rejection) return rejection;
      }
      const params = await context.params;

      return await handler(request, params, new URL(request.url).searchParams);
    } catch (error) {
      let body: z.infer<typeof ApiError>["error"];
      let status: number;
      if (error instanceof z.ZodError) {
        const fields = Object.fromEntries(error.issues.map(issue => [issue.path.join("."), issue.message]));
        body = { code: "invalid_input", message: "Check the highlighted values.", fields };
        status = 400;
      } else if (error instanceof DataError) {
        body = { code: error.code, message: error.message };
        status = { conflict: 409, invalid_input: 400, not_found: 404 }[error.code];
      } else {
        body = { code: "unavailable", message: "The workspace could not complete this request." };
        status = 503;
      }
      return Response.json({ error: body }, { status });
    }
  };
}

export async function parse<T>(schema: z.ZodType<T>, request: Request) {
  let value;
  try { value = await request.json(); }
  catch { throw new DataError("invalid_input", "Enter a valid JSON body."); }
  return schema.parse(value);
}
