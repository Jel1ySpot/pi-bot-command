import type { Plugin, Received } from "../pi-bot/sdk"

type AddEvent = { options: { scale?: number; verbose?: boolean }; invoked: string }
export default {
  setup(ctx) {
    let registrations = 0
    ctx.action("registrations", () => registrations)
    ctx.events.register("command.collect").on((command, meta) => {
      if (meta.origin !== "pi-bot-command" || typeof command !== "function") return
      registrations++
      command(ctx, "pending").action(
        ({ signal }: { signal: AbortSignal }) =>
          new Promise<void>((resolve) => {
            signal.addEventListener("abort", () => resolve(), { once: true })
          }),
      )
      command(ctx, "add <a:number> <b:number>", "计算两数之和")
        .alias("加", "sum")
        .option("scale", "-s, --scale <n:integer> 乘数")
        .option("verbose", "-v 详细输出")
        .example("加 2 3 -s 4")
        .action(({ options, invoked }: AddEvent, a: number, b: number) => {
          const result = (a + b) * (options.scale ?? 1)
          return options.verbose ? invoked + " = " + result : String(result)
        })
      command(ctx, "say <message:text>", "复读").action(
        ({ message }: { message: Received }, text: string) => message.reply(text, { quote: true }),
      )
    })
  },
} satisfies Plugin
