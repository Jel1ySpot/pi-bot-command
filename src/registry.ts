import type {
  CommandArgument,
  CommandDefinition,
  CommandEvent,
  OptionValue,
  Parameter,
} from "../assets/command"
import type { Parsed } from "./parse"

const help: CommandDefinition = {
  owner: "pi-bot-command",
  name: "help",
  aliases: ["帮助"],
  description: "查看指令列表或指定指令的帮助",
  parameters: [{ name: "指令", syntax: "[指令]", required: false, rest: false, type: "string" }],
  options: [],
  examples: ["help help"],
}

function usage(prefix: string, definition: CommandDefinition) {
  return [prefix + definition.name, ...definition.parameters.map((p) => p.syntax)].join(" ")
}

function detail(prefix: string, definition: CommandDefinition) {
  const lines = ["用法：" + usage(prefix, definition)]
  if (definition.description) lines.push(definition.description)
  if (definition.aliases.length) lines.push("别名：" + definition.aliases.join("、"))
  lines.push("选项：")
  for (const option of definition.options) {
    const syntax = option.flags.join(", ") + (option.value ? " " + option.value.syntax : "")
    lines.push("  " + syntax + (option.description ? "  " + option.description : ""))
  }
  lines.push("  -h, --help  查看帮助")
  if (definition.examples.length)
    lines.push("示例：", ...definition.examples.map((text) => "  " + prefix + text))
  return lines.join("\n")
}

class InputError extends Error {}

function convert(p: Parameter, value: CommandArgument): CommandArgument {
  if (p.type === "segment") {
    if (typeof value !== "object") throw new InputError(p.name + " 需要非文本消息段")
    return value
  }
  if (typeof value !== "string") throw new InputError(p.name + " 需要文本")
  if (p.type === "string" || p.type === "text") return value
  const number = Number(value)
  if (!value.trim() || !Number.isFinite(number)) throw new InputError(p.name + " 需要有效数字")
  if (p.type === "integer" && !Number.isSafeInteger(number))
    throw new InputError(p.name + " 需要安全整数")
  return number
}

function bind(parameters: readonly Parameter[], values: CommandArgument[]) {
  const args: CommandArgument[] = []
  let i = 0
  for (const p of parameters) {
    if (i >= values.length) {
      if (p.required) throw new InputError("缺少参数 " + p.name)
      break
    }
    if (p.type === "text") {
      args.push(
        values
          .slice(i)
          .map((v) => convert(p, v))
          .join(" "),
      )
      i = values.length
    } else if (p.rest) {
      while (i < values.length) args.push(convert(p, values[i++]!))
    } else args.push(convert(p, values[i++]!))
  }
  if (i < values.length) throw new InputError("位置参数过多")
  return Object.freeze(args)
}

function compile(definition: CommandDefinition) {
  const lookup = new Map(
    definition.options.flatMap((option) => option.flags.map((flag) => [flag, option] as const)),
  )
  const textIndex = definition.parameters.findIndex((p) => p.type === "text")
  return { definition, lookup, textIndex }
}

type Compiled = ReturnType<typeof compile>
function invoke(
  parsed: Parsed,
  { definition, lookup, textIndex }: Compiled,
): CommandEvent | string {
  const { event } = parsed
  const { args, flags } = parsed.read((flag) => !!lookup.get(flag)?.value, textIndex)
  if (flags.some(({ flag, value }) => (flag === "-h" || flag === "--help") && value === true))
    return detail(event.prefix, definition)

  const options: Record<string, OptionValue> = Object.create(null)
  for (const { flag, value } of flags) {
    const option = lookup.get(flag)
    if (!option) throw new InputError("未知选项 " + flag)
    const p = option.value
    if (!p) {
      if (typeof value !== "boolean") throw new InputError(flag + " 是开关，不接受参数")
      options[option.key] = value
    } else if (typeof value === "string") {
      options[option.key] = convert(p, value) as string | number
    } else if (value && !p.required) options[option.key] = true
    else throw new InputError(flag + " 需要参数 " + p.name)
  }
  return Object.freeze({
    ...event,
    name: definition.name,
    definition,
    args: bind(definition.parameters, args),
    options: Object.freeze(options),
  })
}

// 仅在参与注册的插件变更时构建索引。指令调用和帮助共用同一个快照。
export function createResolver(definitions: Iterable<CommandDefinition>) {
  const index = new Map<string, Compiled | null>()
  const names = new Set([help.name])
  for (const def of definitions) {
    const compiled = compile(def)
    names.add(def.name)
    for (const key of [def.name, ...def.aliases]) index.set(key, index.has(key) ? null : compiled)
  }
  const builtIn = compile(help)
  for (const key of [help.name, ...help.aliases]) index.set(key, builtIn)
  const sorted = [...names].sort()
  const conflict = (key: string) => "指令名冲突：" + key

  return (parsed: Parsed): CommandEvent | string => {
    const { event } = parsed
    const { prefix, name } = event
    const entry = index.get(name)
    if (entry === undefined) return event
    if (!entry) return conflict(name)
    const { definition } = entry
    try {
      const result = invoke(parsed, entry)
      if (typeof result === "string" || definition !== help) return result
      const target = result.args[0]
      if (typeof target === "string") {
        const found = index.get(target)
        if (found === null) return conflict(target)
        return found ? detail(prefix, found.definition) : "未找到指令：" + target
      }
      const lines = ["可用指令："]
      for (const key of sorted) {
        const def = index.get(key)?.definition
        lines.push(
          def ? prefix + key + (def.description ? "  " + def.description : "") : conflict(key),
        )
      }
      lines.push("发送 " + prefix + "help 指令名 查看详细用法。")
      return lines.join("\n")
    } catch (error) {
      if (!(error instanceof InputError)) throw error
      return (
        error.message +
        "\n用法：" +
        usage(prefix, definition) +
        "\n查看帮助：" +
        prefix +
        "help " +
        name
      )
    }
  }
}
