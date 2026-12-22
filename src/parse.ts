import type { Received } from "../pi-bot/sdk"
import type { CommandArgument, CommandEvent } from "../assets/command"

type Token = { value: CommandArgument; literal: boolean }
const quotes = new Map([
  ['"', '"'],
  ["'", "'"],
  ["“", "”"],
  ["‘", "’"],
])

// 只拼接相邻的文本段。提及、卡片和媒体始终是独立参数，展示名不参与语法解析。
function partsOf(message: Received): CommandArgument[] {
  if (!message.segments) return [message.text]
  const parts: CommandArgument[] = []
  for (const segment of message.segments) {
    const last = parts.at(-1)
    if (segment.type !== "text") parts.push(segment)
    else if (typeof last === "string") parts[parts.length - 1] = last + segment.text
    else parts.push(segment.text)
  }
  return parts
}

function tokenize(text: string, tokens: Token[]) {
  let value = "",
    started = false,
    literal = false
  let closing: string | undefined
  function flush() {
    if (started) tokens.push({ value, literal })
    value = ""
    started = literal = false
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === "\\") {
      const next = text[i + 1]
      if (!started) literal = true
      if (next && (/[\s\\'"“”‘’]/.test(next) || (!started && next === "-"))) {
        value += next
        i++
      } else value += c
    } else if (closing) {
      if (c === closing) closing = undefined
      else value += c
    } else if (/\s/.test(c)) {
      flush()
      continue
    } else if (quotes.has(c) && (!started || value.endsWith("="))) {
      if (!started) literal = true
      closing = quotes.get(c)
    } else value += c
    started = true
  }
  flush()
  return !closing
}

type Flag = { flag: string; value: string | boolean }
const optionPattern = /^(?:--([\p{L}_][\p{L}\p{N}_.-]*)|-([a-zA-Z]+))(?:=([\s\S]*))?$/u

// 保留原始顺序，短选项和长选项映射到同一个键后仍然是最后一次生效。
function scan(tokens: Token[], takesValue: (flag: string) => boolean, textIndex = -1) {
  const args: CommandArgument[] = []
  const flags: Flag[] = []
  let positional = false
  for (let i = 0; i < tokens.length; i++) {
    const { value, literal } = tokens[i]!
    // text 参数开始后，连同后续看起来像选项的词一起作为文本处理。
    if (args.length > textIndex && textIndex >= 0) positional = true
    if (positional || literal || typeof value !== "string") {
      args.push(value)
      continue
    }
    if (value === "--") {
      positional = true
      continue
    }
    const match = optionPattern.exec(value)
    if (!match) {
      args.push(value)
      continue
    }
    const [, long, short, inline] = match
    if (long?.startsWith("no-") && long.length > 3 && inline === undefined) {
      flags.push({ flag: "--" + long.slice(3), value: false })
      continue
    }
    const flag = long ? "--" + long : "-" + short!.at(-1)
    if (short)
      for (const letter of short.slice(0, -1)) flags.push({ flag: "-" + letter, value: true })
    const next = tokens[i + 1]
    if (inline !== undefined) flags.push({ flag, value: inline })
    else if (
      takesValue(flag) &&
      next &&
      typeof next.value === "string" &&
      (next.literal || (next.value !== "--" && !optionPattern.test(next.value)))
    ) {
      flags.push({ flag, value: next.value })
      i++
    } else flags.push({ flag, value: true })
  }
  return { args, flags }
}

function bare(flag: string) {
  return flag.replace(/^--?/, "")
}

export function parseCommand(message: Received, prefixes: readonly string[]) {
  const parts = partsOf(message)
  const first = parts[0]
  if (typeof first !== "string") return
  const prefix = prefixes.find((p) => first.startsWith(p))
  if (!prefix) return
  const body = first.slice(prefix.length).trimStart()
  const name = /^[^\s"'“”‘’\\]+(?=\s|$)/.exec(body)?.[0]
  if (!name) return

  const tail = body.slice(name.length)
  const tokens: Token[] = []
  parts[0] = tail
  for (const part of parts) {
    if (typeof part !== "string") tokens.push({ value: part, literal: true })
    else if (!tokenize(part, tokens)) return
  }

  const read = (takesValue: (flag: string) => boolean, textIndex?: number) =>
    scan(tokens, takesValue, textIndex)
  const withValues = (...names: string[]) => {
    const keys = new Set(names)
    const { args, flags } = read((flag) => keys.has(bare(flag)))
    const options: Record<string, string | boolean> = Object.create(null)
    for (const { flag, value } of flags) options[bare(flag)] = value
    return { args: Object.freeze(args), options: Object.freeze(options) }
  }
  const event: CommandEvent = Object.freeze({
    message,
    prefix,
    name,
    invoked: name,
    rawArgs: message.text.slice(first.length - tail.length).trim(),
    ...withValues(),
    withValues,
  })
  return { event, read }
}

export type Parsed = NonNullable<ReturnType<typeof parseCommand>>
