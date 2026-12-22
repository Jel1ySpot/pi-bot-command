import type { Received } from "../pi-bot/sdk"
import type { CommandArgument, CommandArguments, CommandEvent } from "../assets/command"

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

function parseArguments(tokens: Token[], takesValue: Set<string>): CommandArguments {
  const args: CommandArgument[] = []
  const options: Record<string, string | boolean> = Object.create(null)
  let positional = false
  for (let i = 0; i < tokens.length; i++) {
    const { value, literal } = tokens[i]!
    if (positional || literal || typeof value !== "string") {
      args.push(value)
      continue
    }
    if (value === "--") {
      positional = true
      continue
    }
    const match = /^(?:--([\p{L}_][\p{L}\p{N}_.-]*)|-([a-zA-Z]+))(?:=([\s\S]*))?$/u.exec(value)
    if (!match) {
      args.push(value)
      continue
    }
    const [, long, short, inline] = match
    if (long?.startsWith("no-") && long.length > 3 && inline === undefined) {
      options[long.slice(3)] = false
      continue
    }
    const key = long ?? short!.at(-1)!
    if (short) for (const flag of short.slice(0, -1)) options[flag] = true
    const next = tokens[i + 1]
    if (inline !== undefined) options[key] = inline
    else if (
      takesValue.has(key) &&
      next &&
      typeof next.value === "string" &&
      (next.literal || !/^--|^-[a-zA-Z]/.test(next.value))
    ) {
      options[key] = next.value
      i++
    } else options[key] = true
  }
  return { args: Object.freeze(args), options: Object.freeze(options) }
}

export function parseCommand(
  message: Received,
  prefixes: readonly string[],
): CommandEvent | undefined {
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

  const withValues = (...names: string[]) => parseArguments(tokens, new Set(names))
  return Object.freeze({
    message,
    prefix,
    name,
    rawArgs: message.text.slice(first.length - tail.length).trim(),
    ...withValues(),
    withValues,
  })
}
