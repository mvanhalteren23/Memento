import Anthropic from "@anthropic-ai/sdk";

let client: Anthropic | null = null;

export function anthropic(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 25_000 });
  return client;
}

type Create = (body: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;

/** Models that refuse a forced tool call (claude-sonnet-5-5 does). Learned at run time, per server instance. */
const noForcedTool = new Set<string>();

function refusedToolChoice(e: unknown): boolean {
  return (e as { status?: number })?.status === 400 && /tool_choice/i.test(String((e as Error)?.message));
}

/**
 * Structured output: one tool call whose input matches the JSON schema, returned as an object.
 *
 * The call is forced where the model allows it. Some models answer 400 to a forced tool call;
 * for those we ask in the prompt instead ("auto"), and remember it. (Forcing it blindly broke
 * every morning draft: the error was caught and the plain list was used without anyone noticing.)
 */
export async function structured<T>(
  opts: {
    model: string;
    system: string;
    user: string;
    name: string;
    schema: Record<string, unknown>;
    maxTokens?: number;
  },
  create: Create = (body) => anthropic().messages.create(body),
): Promise<T> {
  const ask = (forced: boolean) =>
    create({
      model: opts.model,
      // Un-forced models may think before answering, which counts towards the limit.
      max_tokens: (opts.maxTokens ?? 1500) + (forced ? 0 : 2000),
      system: forced ? opts.system : `${opts.system}\n\nAnswer only by calling the ${opts.name} tool, exactly once. Write no other text.`,
      messages: [{ role: "user", content: opts.user }],
      tools: [{ name: opts.name, description: "Return the result.", input_schema: opts.schema as never }],
      tool_choice: forced ? { type: "tool", name: opts.name } : { type: "auto" },
    });

  let res: Anthropic.Message;
  if (noForcedTool.has(opts.model)) {
    res = await ask(false);
  } else {
    try {
      res = await ask(true);
    } catch (e) {
      if (!refusedToolChoice(e)) throw e;
      noForcedTool.add(opts.model);
      res = await ask(false);
    }
  }
  const block = res.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") throw new Error(`AI returned no structured result (${res.stop_reason ?? "unknown"})`);
  if (res.stop_reason === "max_tokens") throw new Error("AI answer was cut off");
  return block.input as T;
}
