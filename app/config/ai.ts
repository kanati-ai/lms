import * as z from "zod";

/**
 * The AI connection (docs/features/admin-completion.md, section 9): Claude, from Anthropic. Only the choices
 * live here, in the configuration model; the key is stored encrypted in site_secrets and never appears in
 * settings, their history or the audit log.
 */

/** The model used when none is chosen. */
export const RECOMMENDED_MODEL = "claude-opus-5-5";

export const aiSchema = z.object({
  on: z.boolean(),
  /** Blank for the recommended model. */
  model: z
    .string()
    .trim()
    .max(100, "Keep the model name under 100 characters.")
    .regex(/^[A-Za-z0-9._:-]*$/, "Use the model's name exactly as Anthropic gives it."),
});
export type AiSettings = z.infer<typeof aiSchema>;

export const defaultAi = (): AiSettings => ({ on: false, model: "" });

/** The model the site will ask for: the one chosen, or the recommended one. */
export const modelFor = (a: AiSettings) => a.model || RECOMMENDED_MODEL;

export function describeAiChange(before: AiSettings, after: AiSettings): string[] {
  const lines: string[] = [];
  if (before.on !== after.on) lines.push(`AI: ${before.on ? "on" : "off"} → ${after.on ? "on" : "off"}`);
  if ((before.model ?? "") !== (after.model ?? ""))
    lines.push(`Model: ${before.model || "recommended"} → ${after.model || "recommended"}`);
  return lines.length ? lines : ["No visible change"];
}
