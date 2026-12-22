import { execute, type CommandEvent } from "../assets/command"
import type { Plugin } from "../pi-bot/sdk"
import { commandRegistry } from "./lifecycle"
import { parseCommand } from "./parse"

export default {
  setup(ctx) {
    const prefixes = String(ctx.values.prefix)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)

    const registry = commandRegistry(ctx)
    const commands = ctx.events.register<CommandEvent>("bot.command")
    commands.on(async (event, meta) => {
      if (meta.origin !== ctx.id || !event.definition) return
      const handler = registry.binding(event.definition)?.handler
      if (handler) await execute(handler, event, meta.signal)
    })

    ctx.use(
      "bot.message",
      async (message, next, meta) => {
        const parsed = parseCommand(message, prefixes)
        if (!parsed) return next()
        const result = registry.resolve(parsed)
        if (typeof result === "string") await message.reply(result)
        else {
          const binding = result.definition && registry.binding(result.definition)
          const signal = binding ? AbortSignal.any([meta.signal, binding.signal]) : meta.signal
          await commands.emit(result, signal)
        }
        if (!ctx.values.consume) return next()
      },
      100,
    )
  },
} satisfies Plugin
