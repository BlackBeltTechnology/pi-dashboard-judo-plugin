/** A fake pi ExtensionAPI and context for adapter tests. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Handler = (event: any, ctx: any) => Promise<unknown> | unknown;

export interface FakePi {
  api: ExtensionAPI;
  handlers: Map<string, Handler[]>;
  commands: Map<string, { description?: string; handler: (args: string, ctx: any) => Promise<void> }>;
  messages: { customType: string; content: string }[];
  registerCount: Record<string, number>;
}

export function fakePi(): FakePi {
  const handlers = new Map<string, Handler[]>();
  const commands = new Map();
  const messages: { customType: string; content: string }[] = [];
  const registerCount: Record<string, number> = {};
  const api = {
    on(name: string, h: Handler) {
      handlers.set(name, [...(handlers.get(name) ?? []), h]);
    },
    registerCommand(name: string, opts: any) {
      registerCount[name] = (registerCount[name] ?? 0) + 1;
      commands.set(name, opts);
    },
    sendMessage(m: { customType: string; content: string }) {
      messages.push(m);
    },
  } as unknown as ExtensionAPI;
  return { api, handlers, commands, messages, registerCount };
}

export interface FakeCtxOptions {
  cwd: string;
  hasUI?: boolean;
  confirm?: boolean | ((title: string, message: string) => boolean);
  select?: (title: string, options: string[]) => string | undefined;
}

export function fakeCtx(o: FakeCtxOptions) {
  const asked: { title: string; message: string }[] = [];
  return {
    asked,
    ctx: {
      cwd: o.cwd,
      hasUI: o.hasUI ?? true,
      ui: {
        confirm: async (title: string, message: string) => {
          asked.push({ title, message });
          return typeof o.confirm === "function" ? o.confirm(title, message) : (o.confirm ?? false);
        },
        select: async (title: string, options: string[]) => (o.select ? o.select(title, options) : undefined),
        notify: () => {},
      },
    },
  };
}

export async function toolCall(pi: FakePi, ctx: unknown, toolName: string, input: Record<string, unknown>) {
  let result: unknown;
  for (const h of pi.handlers.get("tool_call") ?? []) result = (await h({ toolName, input, toolCallId: "t1" }, ctx)) ?? result;
  return result as { block: true; reason: string } | undefined;
}
