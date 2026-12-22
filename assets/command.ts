// 可选的强类型注册助手。使用 command.collect 事件的插件无需引入此文件。
import type { Context, Maybe, Received, Segment } from "../pi-bot/sdk"

type RichArgument = Exclude<Segment, { type: "text" }>
export type CommandArgument = string | number | RichArgument
export type OptionValue = string | number | boolean
export interface CommandArguments {
  readonly args: readonly CommandArgument[]
  readonly options: Readonly<Record<string, OptionValue | undefined>>
}
export interface CommandEvent extends CommandArguments {
  readonly message: Received
  readonly prefix: string
  /** 规范名称。invoked 保存输入的名称或别名。 */
  readonly name: string
  readonly invoked: string
  readonly definition?: CommandDefinition
  readonly rawArgs: string
  withValues(...names: string[]): CommandArguments
}

export interface Parameter {
  name: string
  type: "string" | "number" | "integer" | "text" | "segment"
  required: boolean
  rest: boolean
  syntax: string
}
export interface CommandOption {
  key: string
  flags: readonly string[]
  value?: Parameter
  description: string
}
export interface CommandDefinition {
  readonly owner: string
  readonly name: string
  readonly description: string
  readonly parameters: readonly Parameter[]
  readonly aliases: readonly string[]
  readonly options: readonly CommandOption[]
  readonly examples: readonly string[]
}

declare module "../pi-bot/sdk" {
  interface Events {
    "command.collect": [CommandCollector, void]
    "bot.command": [CommandEvent, void]
  }
}

// 由字面量声明推导 action 的参数与选项。
type Value<S extends string> = S extends `${string}:${"number" | "integer"}`
  ? number
  : S extends `${string}:segment`
    ? RichArgument
    : string
type ArgumentsOf<S extends string> = string extends S
  ? CommandArgument[]
  : S extends `${infer Part} ${infer Tail}`
    ? [...ArgumentsOf<Part>, ...ArgumentsOf<Tail>]
    : S extends `<...${infer P}>` | `[...${infer P}]`
      ? Value<P>[]
      : S extends `<${infer P}>`
        ? [Value<P>]
        : S extends `[${infer P}]`
          ? [Value<P>?]
          : []
type OptionOf<S extends string> = string extends S
  ? OptionValue
  : S extends `${string}<${infer P}>${string}`
    ? Value<P>
    : S extends `${string}[${infer P}]${string}`
      ? Value<P> | true
      : boolean

type Result = Maybe<void | string | readonly Segment[]>
interface Builder<S extends string, O> {
  alias(...aliases: string[]): this
  option<K extends string, F extends string>(
    key: K,
    flags: F,
    description?: string,
  ): Builder<S, O & Partial<Record<K, OptionOf<F>>>>
  example(text: string): this
  action(
    handler: (
      event: CommandEvent & { signal: AbortSignal; options: Readonly<O> },
      ...args: ArgumentsOf<S>
    ) => Result,
  ): void
}

function parameter(syntax: string): Parameter {
  const required = syntax.startsWith("<")
  if (!(required ? syntax.endsWith(">") : syntax.startsWith("[") && syntax.endsWith("]")))
    throw Error("无效参数 " + syntax)
  const match =
    /^(\.\.\.)?([\p{L}_][\p{L}\p{N}_-]*)(?::(string|integer|number|text|segment)|(\.\.\.))?$/u.exec(
      syntax.slice(1, -1),
    )
  if (!match) throw Error("无效参数 " + syntax)
  const type = (match[4] ? "text" : (match[3] ?? "string")) as Parameter["type"]
  if (match[1] && type === "text") throw Error("变长参数不能同时使用 text")
  return Object.freeze({ name: match[2]!, type, required, rest: !!match[1], syntax })
}

function checkName(name: string) {
  const valid = /^[^\s"'“”‘’\\<>\[\]]+$/.test(name)
  if (!valid || name === "help" || name === "帮助") throw Error("无效或保留的指令名 " + name)
}

const longName = /^[\p{L}_][\p{L}\p{N}_.-]*$/u
function option(key: string, syntax: string, description?: string): CommandOption {
  if (!longName.test(key) || key.startsWith("no-") || key === "help")
    throw Error("无效选项名 " + key)
  const words = syntax
    .trim()
    .replace(/,\s*(?=-)/g, " ")
    .split(/\s+/)
  const flags: string[] = []
  while (words[0]?.startsWith("-")) {
    const flag = words.shift()!
    if (!/^-[a-zA-Z]$/.test(flag) && !(flag.startsWith("--") && longName.test(flag.slice(2))))
      throw Error("无效选项 " + flag)
    flags.push(flag)
  }
  if (!flags.some((flag) => flag.startsWith("--"))) flags.push("--" + key)
  const value = /^[<\[]/.test(words[0] ?? "") ? parameter(words.shift()!) : undefined
  if (value && (value.rest || value.type === "text" || value.type === "segment"))
    throw Error("选项仅支持单个字符串或数值 " + key)
  if (description && words.join(" ")) throw Error("请只填写一次选项说明 " + key)
  return Object.freeze({
    key,
    flags: Object.freeze(flags),
    value,
    description: description ?? words.join(" "),
  })
}

export interface CommandCollector {
  <S extends string>(
    owner: Pick<Context, "id" | "signal">,
    declaration: S,
    description?: string,
  ): Builder<S, {}>
  register(definition: CommandDefinition, ownerSignal?: AbortSignal): void
}

export type Handler = (
  event: CommandEvent & { signal: AbortSignal },
  ...args: CommandArgument[]
) => Result

// 同一业务插件只注册一对监听器。作用域释放后，宿主自动移除它们。
export interface Binding {
  signal: AbortSignal
  handler?: Handler
}
const scopes = new WeakMap<Context, Map<CommandDefinition, Binding>>()
function registrations(ctx: Context) {
  const existing = scopes.get(ctx)
  if (existing) return existing
  const entries = new Map<CommandDefinition, Binding>()
  scopes.set(ctx, entries)
  ctx.on("command.collect", ({ register }, meta) => {
    if (meta.origin !== "pi-bot-command") return
    for (const definition of entries.keys()) {
      register(seal(definition), ctx.signal)
    }
  })
  ctx.on("bot.command", async (event, meta) => {
    if (meta.origin !== "pi-bot-command" || !event.definition) return
    // 按声明对象身份查找，重载后的新实例不会接手旧调用。
    const handler = entries.get(event.definition)?.handler
    if (!handler) return
    await execute(handler, event, meta.signal)
  })
  return entries
}

export function seal(definition: CommandDefinition) {
  Object.freeze(definition.aliases)
  Object.freeze(definition.options)
  Object.freeze(definition.examples)
  return definition
}

export async function execute(handler: Handler, event: CommandEvent, signal: AbortSignal) {
  signal.throwIfAborted()
  const reply = await handler({ ...event, signal }, ...event.args)
  signal.throwIfAborted()
  if (reply?.length) await event.message.reply(reply)
}

export function command<S extends string>(ctx: Context, declaration: S, description = "") {
  return defineCommand(registrations(ctx), ctx, declaration, description)
}

export function defineCommand<S extends string>(
  entries: Map<CommandDefinition, Binding>,
  { id: owner, signal }: Pick<Context, "id" | "signal">,
  declaration: S,
  description = "",
): Builder<S, {}> {
  const [name = "", ...params] = declaration.trim().split(/\s+/)
  checkName(name)
  const descIndex = params.findIndex((word) => !word.startsWith("<") && !word.startsWith("["))
  if (descIndex >= 0) {
    if (description) throw Error("请只填写一次指令说明 " + name)
    description = params.splice(descIndex).join(" ")
  }
  const parameters = params.map(parameter)
  const names = new Set<string>()
  for (const [i, p] of parameters.entries()) {
    if (
      names.has(p.name) ||
      (p.required && i > 0 && !parameters[i - 1]!.required) ||
      ((p.rest || p.type === "text") && i !== parameters.length - 1)
    )
      throw Error("参数名重复或位置错误 " + p.syntax)
    names.add(p.name)
  }

  const aliases: string[] = []
  const options: CommandOption[] = []
  const examples: string[] = []
  const flags = new Set(["-h", "--help"])
  const definition = Object.freeze({
    owner,
    name,
    description,
    parameters: Object.freeze(parameters),
    aliases,
    options,
    examples,
  })
  const binding: Binding = { signal }
  entries.set(definition, binding)
  const builder = {
    alias(...values: string[]) {
      for (const alias of values) {
        checkName(alias)
        if (alias === name || aliases.includes(alias)) throw Error("重复别名 " + alias)
        aliases.push(alias)
      }
      return this
    },
    option(key: string, syntax: string, description?: string) {
      const spec = option(key, syntax, description)
      if (options.some((o) => o.key === key)) throw Error("重复选项 " + key)
      for (const flag of spec.flags) {
        if (flags.has(flag) || flag.startsWith("--no-")) throw Error("重复或保留的选项 " + flag)
        flags.add(flag)
      }
      options.push(spec)
      return this
    },
    example(text: string) {
      examples.push(text)
      return this
    },
    action(handler: Handler) {
      if (binding.handler) throw Error("指令已绑定处理器 " + name)
      binding.handler = handler
    },
  }
  return builder as Builder<S, {}>
}
