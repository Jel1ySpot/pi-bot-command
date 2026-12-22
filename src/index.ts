import type { CommandDefinition } from "../assets/command"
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

    ctx.use(
      "bot.message",
      async (message, next, meta) => {
        const parsed = parseCommand(message, prefixes)
        if (!parsed) return next()
        const definitions: CommandDefinition[] = []
        await ctx.emit(
          "command.collect",
          {
            register(def) {
              definitions.push(def)
            },
          },
          meta.signal,
        )
        meta.signal.throwIfAborted()
        const result = resolveCommand(parsed, definitions)
        if (typeof result === "string") await message.reply(result)
        else await ctx.emit("bot.command", result, meta.signal)
        if (!ctx.values.consume) return next()
      },
      100,
    )
  },
} satisfies Plugin
