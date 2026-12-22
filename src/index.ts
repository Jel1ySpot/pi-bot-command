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
        const command = parseCommand(message, prefixes)
        if (!command) return next()
        await ctx.emit("bot.command", command, meta.signal)
        if (!ctx.values.consume) return next()
      },
      100,
    )
  },
} satisfies Plugin
