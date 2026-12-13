import { z } from "zod";
import { ContactInput, Id, MessageTemplateInput } from "../../contracts/types";
import { MAX_CSV_BYTES } from "../../shared/linkedin-csv";
import { boundedBody, failure, SizeLimit } from "../integration/http";
import { addContact, contactsAt, deleteContact, importConnections, removeImported, searchContacts } from "./contacts";
import { DataError } from "./errors";
import { data, endpoint, parse } from "./http";
import { createTemplate, deleteTemplate, listTemplates, MessageTemplatePatch, updateTemplate } from "./templates";

const noContent = () => new Response(null, { status: 204 });
// JSON escaping can roughly double a CSV's size on the wire; the CSV itself is held to MAX_CSV_BYTES.
const MAX_IMPORT_BODY = 2 * MAX_CSV_BYTES + 1024;
const ImportBody = z.strictObject({ csv: z.string() });

/** ?company= lists people you know there with their match; otherwise the address book, searched with ?q=. */
export const contactsGet = endpoint((_, __, query) => {
  const company = query.get("company");
  if (company !== null) return data(contactsAt(z.string().trim().min(1).max(240).parse(company)));
  const limit = z.coerce.number().int().min(1).max(500).parse(query.get("limit") ?? 100);
  const offset = z.coerce.number().int().min(0).max(1_000_000).parse(query.get("offset") ?? 0);
  const { contacts, total, linkedin } = searchContacts(z.string().max(240).parse(query.get("q") ?? ""), limit, offset);
  return Response.json({ data: contacts, nextCursor: null, total, linkedin });
});
export const contactsPost = endpoint(async req => data(addContact(await parse(ContactInput, req)), 201));
/** Only ?source=linkedin, so a stray request can never empty the whole address book. */
export const contactsDelete = endpoint((_, __, query) => {
  if (query.get("source") !== "linkedin") throw new DataError("invalid_input", "Add source=linkedin to remove imported contacts.");
  removeImported();
  return noContent();
});
export const contactDelete = endpoint((_, { id }) => { deleteContact(Id.parse(id)); return noContent(); });
/** Connections.csv as a text/csv body or as JSON {csv}. ?preview=1 counts what would change and writes nothing. */
export const contactsImport = endpoint(async (req, __, query) => {
  let body: Buffer;
  try { body = await boundedBody(req, MAX_IMPORT_BODY); }
  catch (error) { if (error instanceof SizeLimit) return failure("payload_too_large", "The file is larger than 5 MB. Upload LinkedIn's Connections.csv on its own."); throw error; }
  const text = body.toString("utf8");
  let csv = text;
  if ((req.headers.get("content-type") ?? "").toLowerCase().includes("json")) {
    try { csv = ImportBody.parse(JSON.parse(text)).csv; }
    catch { throw new DataError("invalid_input", "Send the file as JSON {\"csv\": \"...\"} or as a text/csv body."); }
  }
  if (!csv.trim()) throw new DataError("invalid_input", "The file is empty.");
  const preview = ["1", "true"].includes(query.get("preview") ?? "");
  return data(importConnections(csv, preview));
});

export const templatesGet = endpoint(() => data(listTemplates()));
export const templatesPost = endpoint(async req => data(createTemplate(await parse(MessageTemplateInput, req)), 201));
export const templatePatch = endpoint(async (req, { id }) => data(updateTemplate(Id.parse(id), await parse(MessageTemplatePatch, req))));
export const templateDelete = endpoint((_, { id }) => { deleteTemplate(Id.parse(id)); return noContent(); });
