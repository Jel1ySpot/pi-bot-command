// 复制到业务插件的 src/command.ts，即可为 ctx.on("bot.command", ...) 提供类型。
import type { Received, Segment } from "../pi-bot/sdk"

export type CommandArgument = string | Exclude<Segment, { type: "text" }>
export interface CommandArguments {
  readonly args: readonly CommandArgument[]
  readonly options: Readonly<Record<string, string | boolean | undefined>>
}

export interface CommandEvent extends CommandArguments {
  readonly message: Received
  readonly prefix: string
  readonly name: string
  /** 指令名后的文本摘要，保留引号与转义。 */
  readonly rawArgs: string
  /** 声明需要值的选项名（不含短横线），例如 withValues("t", "target")。 */
  withValues(...names: string[]): CommandArguments
}

declare module "../pi-bot/sdk" {
  interface Events {
    "bot.command": [CommandEvent, void]
  }
}
