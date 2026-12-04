import Anthropic from "@anthropic-ai/sdk";

let client: Anthropic | null = null;

export function anthropic(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 25_000 });
  return client;
}

/**
 * Structured output: force a single tool call whose input must match the JSON schema,
 * and return that input.
 */
export async function structured<T>(opts: {
  model: string;
  system: string;
  user: string;
  name: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
}): Promise<T> {
  const res = await anthropic().messages.create({
    model: opts.model,
    max_tokens: opts.maxTokens ?? 1500,
    system: opts.system,
    messages: [{ role: "user", content: opts.user }],
    tools: [{ name: opts.name, description: "Return the result.", input_schema: opts.schema as never }],
    tool_choice: { type: "tool", name: opts.name },
  });
  const block = res.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") throw new Error("AI returned no structured result");
  return block.input as T;
}
