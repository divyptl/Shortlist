import { Backup } from "../../contracts/types";
import { getDb } from "../../db/client";
import { emptyPreview, issue, mergeBackup, snapshot } from "./backup";
import { exportCsv, readCsv } from "./csv";
import { boundedBody, failure, SizeLimit } from "./http";

const maxBytes = 32 * 1024 * 1024;
export async function handleExport(request: Request) {
  const format = new URL(request.url).searchParams.get("format") ?? "json";
  if (!["csv", "json"].includes(format)) return failure("invalid_input", "Choose CSV or JSON.");
  const data = getDb().transaction(snapshot)();
  const body = format === "csv" ? exportCsv(data) : JSON.stringify(data);
  return new Response(body, { headers: {
    "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json",
    "Content-Disposition": 'attachment; filename="shortlist.' + format + '"', "Cache-Control": "no-store",
  } });
}

export async function handleImport(request: Request) {
  let form: FormData;
  try {
    const bytes = await boundedBody(request, maxBytes + 65536);
    form = await new Response(new Uint8Array(bytes), { headers: request.headers }).formData();
  } catch (error) {
    return error instanceof SizeLimit ? failure("payload_too_large", "Import exceeds 32 MiB.")
      : failure("invalid_input", "Upload a CSV or JSON file as multipart form data.");
  }
  const format = form.get("format"), mode = form.get("mode"), file = form.get("file");
  if ((format !== "csv" && format !== "json") || (mode !== "apply" && mode !== "preview") || !(file instanceof Blob)) {
    return failure("invalid_input", "Supply a file, format and import mode.");
  }
  if (file.size > maxBytes) return failure("payload_too_large", "Import exceeds 32 MiB.");
  const input = await file.text();
  const report = emptyPreview(format);
  let parsed;
  try { parsed = format === "csv" ? readCsv(input, snapshot(), report) : JSON.parse(input); }
  catch { issue(report, "file", null, "Could not read the file. Check its format, header and size limits."); }
  if (!report.issueCount) {
    const result = Backup.safeParse(parsed);
    if (result.success) mergeBackup(result.data, report, mode === "apply");
    else for (const error of result.error.issues) issue(report, String(error.path[0] ?? "file"),
      typeof error.path[1] === "number" ? error.path[1] + 1 : null, error.message);
  }
  if (mode === "apply" && report.issueCount) return failure("conflict", report.issues[0]!.message);
  return Response.json({ data: report });
}
