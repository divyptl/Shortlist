import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { orm } from "../../db/client";
import { messageTemplates } from "../../db/schema";
import { MessageTemplate, MessageTemplateInput } from "../../contracts/types";
import { DataError, required } from "./errors";

type Template = z.infer<typeof MessageTemplate>;
type Input = z.infer<typeof MessageTemplateInput>;
const MAX_TEMPLATES = 1000;

const shape = MessageTemplateInput.shape;
/** Changes to a template; at least one field. Built by hand: .partial() would fill a missing subject with its null default. */
export const MessageTemplatePatch = z.strictObject({
  name: shape.name.optional(), channel: shape.channel.optional(), body: shape.body.optional(),
  subject: z.string().trim().max(240).nullable().optional(),
})
  .refine(patch => Object.values(patch).some(value => value !== undefined), "Change at least one field.");

// A LinkedIn message has no subject line.
const normalize = (input: Input): Input => ({ ...input, subject: input.channel === "linkedin" ? null : input.subject });
const unpack = (row: typeof messageTemplates.$inferSelect): Template => MessageTemplate.parse(row);

export const listTemplates = () => orm().select().from(messageTemplates)
  .orderBy(sql`lower(${messageTemplates.name})`, asc(messageTemplates.createdAt), asc(messageTemplates.id)).all().map(unpack);

export function createTemplate(input: Input): Template {
  const total = orm().select({ n: sql<number>`count(*)` }).from(messageTemplates).get()?.n ?? 0;
  if (total >= MAX_TEMPLATES) throw new DataError("conflict", `You can keep up to ${MAX_TEMPLATES} templates. Delete one first.`);
  const now = new Date().toISOString();
  return unpack(orm().insert(messageTemplates).values({ ...normalize(input), id: randomUUID(), createdAt: now, updatedAt: now }).returning().get());
}

export function updateTemplate(id: string, patch: z.infer<typeof MessageTemplatePatch>): Template {
  const current = unpack(required(orm().select().from(messageTemplates).where(eq(messageTemplates.id, id)).get(), "Template"));
  const { id: _id, createdAt: _created, updatedAt: _updated, ...fields } = current;
  void _id; void _created; void _updated;
  const next = normalize(MessageTemplateInput.parse({ ...fields, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) }));
  return unpack(required(orm().update(messageTemplates).set({ ...next, updatedAt: new Date().toISOString() })
    .where(eq(messageTemplates.id, id)).returning().get(), "Template"));
}

export function deleteTemplate(id: string) {
  required(orm().delete(messageTemplates).where(eq(messageTemplates.id, id)).returning({ id: messageTemplates.id }).get(), "Template");
}
