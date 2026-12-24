import { describe, expect, it } from "vitest";
import { structured } from "@/lib/ai/client";

const answer = (input: unknown) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", name: "t", id: "1", input }] }) as never;
const base = { system: "s", user: "u", name: "t", schema: { type: "object" } };

describe("structured()", () => {
  it("falls back to an unforced call when the model refuses a forced one, and remembers it", async () => {
    const seen: string[] = [];
    const create = async (b: { tool_choice?: { type: string } }) => {
      seen.push(b.tool_choice!.type);
      if (b.tool_choice!.type === "tool") throw Object.assign(new Error("tool_choice: type 'tool' is not supported for this model"), { status: 400 });
      return answer({ ok: 1 });
    };
    expect(await structured({ ...base, model: "m-auto" }, create as never)).toEqual({ ok: 1 });
    expect(await structured({ ...base, model: "m-auto" }, create as never)).toEqual({ ok: 1 });
    expect(seen).toEqual(["tool", "auto", "auto"]);
  });
  it("other errors, plain-text answers and cut-off answers are failures", async () => {
    await expect(structured({ ...base, model: "m1" }, (async () => { throw Object.assign(new Error("bad"), { status: 400 }); }) as never)).rejects.toThrow("bad");
    await expect(structured({ ...base, model: "m1" }, (async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "hi" }] })) as never)).rejects.toThrow("no structured result");
    await expect(structured({ ...base, model: "m1" }, (async () => ({ stop_reason: "max_tokens", content: [{ type: "tool_use", input: {} }] })) as never)).rejects.toThrow("cut off");
  });
});
