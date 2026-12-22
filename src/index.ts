import {
  defineCommand,
  execute,
  seal,
  type CommandDefinition,
  type CommandCollector,
  type Handler,
  type Binding,
  type CommandEvent,
} from "../assets/command"
import { resolveCommand } from "./registry"
import type { Plugin } from "../pi-bot/sdk"
import { parseCommand } from "./parse"

export default {
  setup(ctx) {
    const prefixes = String(ctx.values.prefix)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)

    // 与旧宿主的按名称分发互通，新宿主还可通过 events.list() 发现这两个事件。
    ctx.events?.register<CommandCollector>("command.collect")
    ctx.events?.register<CommandEvent>("bot.command")

    // 只在本次 bot.command 广播期间持有对应处理器，不跨消息复用。
    const active = new Map<CommandDefinition, Handler>()
    ctx.on("bot.command", async (event, meta) => {
      if (meta.origin !== ctx.id || !event.definition) return
      const handler = active.get(event.definition)
      if (handler) await execute(handler, event, meta.signal)
    })

    ctx.use(
      "bot.message",
      async (message, next, meta) => {
        const parsed = parseCommand(message, prefixes)
        if (!parsed) return next()
        const definitions: CommandDefinition[] = []
        const entries = new Map<CommandDefinition, Binding>()
        // 函数形式由前置插件解析声明，register 属性兼容旧版独立打包的助手。
        const collect: CommandCollector = Object.assign(
          <S extends string>(
            owner: { id: string; signal: AbortSignal },
            declaration: S,
            description?: string,
          ) => defineCommand(entries, owner, declaration, description),
          {
            register(definition: CommandDefinition) {
              definitions.push(definition)
            },
          },
        )
        await ctx.emit("command.collect", collect, meta.signal)
        meta.signal.throwIfAborted()
        for (const [def, binding] of entries) {
          if (!binding.signal.aborted) definitions.push(seal(def))
        }
        const result = resolveCommand(parsed, definitions)
        if (typeof result === "string") await message.reply(result)
        else {
          const def = result.definition
          const binding = def && entries.get(def)
          const signal = binding ? AbortSignal.any([meta.signal, binding.signal]) : meta.signal
          if (def && binding?.handler) active.set(def, binding.handler)
          try {
            await ctx.emit("bot.command", result, signal)
          } finally {
            if (def) active.delete(def)
          }
        }
        if (!ctx.values.consume) return next()
      },
      100,
    )
  },
} satisfies Plugin
