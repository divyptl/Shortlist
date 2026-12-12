import { extractRequirements } from "../../sources/skill-taxonomy";
import { getProfile, setResume } from "../data/profiles";
import { data } from "../data/http";
import { boundedBody, failure, SizeLimit } from "./http";

const maxBytes = 5 * 1024 * 1024;
type Kind = "pdf" | "docx" | "text";

function kindOf(name: string, type: string): Kind | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf") || type === "application/pdf") return "pdf";
  if (lower.endsWith(".docx") || type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  if (/\.(txt|md)$/.test(lower) || type.startsWith("text/")) return "text";
  return null;
}

/** Reads the text of a resume file in memory. Nothing is written to disk. */
export async function resumeText(bytes: Uint8Array, kind: Kind): Promise<string> {
  if (kind === "text") return new TextDecoder().decode(bytes);
  if (kind === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return value;
}

/** Accepts a PDF, Word (.docx) or text resume, keeps the skills found in it and discards the file. */
export async function uploadResume(request: Request, profileId: string) {
  getProfile(profileId);
  let form: FormData;
  try {
    const bytes = await boundedBody(request, maxBytes + 65536);
    form = await new Response(new Uint8Array(bytes), { headers: request.headers }).formData();
  } catch (error) {
    return error instanceof SizeLimit ? failure("payload_too_large", "Resumes can be up to 5 MB.")
      : failure("invalid_input", "Upload the resume as a file.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return failure("invalid_input", "Choose a resume file to upload.");
  if (file.size > maxBytes) return failure("payload_too_large", "Resumes can be up to 5 MB.");
  const kind = kindOf(file.name, file.type);
  if (!kind) return failure("invalid_input", "Upload a PDF, Word (.docx) or plain text file.");
  let text: string;
  try { text = await resumeText(new Uint8Array(await file.arrayBuffer()), kind); }
  catch { return failure("invalid_input", "Couldn’t read that file. If it is a scanned PDF, export it as text or Word and try again."); }
  const skills = extractRequirements(text);
  if (!text.trim()) return failure("invalid_input", "That file has no readable text. If it is a scanned PDF, export it as text or Word and try again.");
  const fileName = file.name.replace(/[\r\n]/g, " ").trim().slice(0, 240) || "resume";
  return data(setResume(profileId, { fileName, uploadedAt: new Date().toISOString(), skills }));
}
