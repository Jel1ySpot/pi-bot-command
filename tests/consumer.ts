import type { Plugin } from "../pi-bot/sdk"
import { command } from "../assets/command"

export default {
  setup(ctx) {
    command(ctx, "add <a:number> <b:number>", "计算两数之和")
      .alias("加", "sum")
      .option("scale", "-s, --scale <n:integer> 乘数")
      .option("verbose", "-v 详细输出")
      .example("加 2 3 -s 4")
      .action(({ options, invoked }, a, b) => {
        const result = (a + b) * (options.scale ?? 1)
        return options.verbose ? invoked + " = " + result : String(result)
      })
    command(ctx, "say <message:text>", "复读").action(({ message }, text) =>
      message.reply(text, { quote: true }),
    )
  },
} satisfies Plugin
