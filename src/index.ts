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
    ctx.log?.info(
      `指令前置已启用，共 ${prefixes.length} 个前缀，${ctx.values.consume ? "拦截" : "放行"}指令消息`,
    )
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
        const definition = typeof result === "string" ? undefined : result.definition
        const binding = definition && registry.binding(definition)
        const signal = binding ? AbortSignal.any([meta.signal, binding.signal]) : meta.signal
        // 只使用注册方 ID，不记录消息中的指令名、别名、参数或回复内容。
        const operation =
          typeof result === "string"
            ? "指令提示回复"
            : definition
              ? `插件 ${definition.owner} 的指令分发`
              : "未注册指令广播"
        try {
          if (typeof result === "string") await message.reply(result)
          else await commands.emit(result, signal)
          ctx.log?.debug(operation + "完成")
        } catch (error) {
          if (!signal.aborted && !ctx.signal.aborted) ctx.log?.error(operation + "失败")
          throw error
        }
        if (!ctx.values.consume) return next()
      },
      100,
    )
  },
} satisfies Plugin
