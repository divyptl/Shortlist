export class ApiFailure extends Error {
  constructor(readonly status: number, message: string, readonly fields?: Record<string,string>) { super(message); }
}
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (typeof init.body === "string" && !headers.has("content-type")) headers.set("content-type","application/json");
  const response = await fetch(path, { ...init, headers, cache: "no-store" });
  if (response.status === 204) return {} as T;
  const body = await response.json();
  if (!response.ok) throw new ApiFailure(response.status, body.error?.message ?? "Request failed.", body.error?.fields);
  return body;
}
export async function api<T>(path: string, init?: RequestInit) {
  return (await request<{data:T}>(path, init)).data;
}
export function apiPage<T>(path:string, init?:RequestInit) {
  return request<{data:T;nextCursor:string|null;total?:number}>(path,init);
}
