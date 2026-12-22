import assert from "node:assert/strict"
import { test } from "node:test"
import { command, type CommandDefinition, type CommandEvent } from "../assets/command"
import { h, type Context, type Handler, type Received } from "../pi-bot/sdk"
import { parseCommand } from "../src/parse"
import { resolveCommand } from "../src/registry"

const meta = { origin: "pi-bot-command", id: "msg", signal: new AbortController().signal }

function scope() {
  let collect!: Handler<"command.collect">
  let run!: Handler<"bot.command">
  const ctx = {
    id: "demo",
    on(event: string, handler: never) {
      if (event === "command.collect") collect = handler
      if (event === "bot.command") run = handler
    },
  } as unknown as Context
  return {
    ctx,
    list() {
      const definitions: CommandDefinition[] = []
      collect(
        Object.assign(
          () => {
            throw Error("unexpected call")
          },
          {
            register(d: CommandDefinition) {
              definitions.push(d)
            },
          },
        ),
        meta,
      )
      return definitions
    },
    run(event: CommandEvent, options = meta) {
      return run(event, options)
    },
  }
}

function resolve(text: string, list: CommandDefinition[], data: Partial<Received> = {}) {
  const message: Received = {
    bot: "test",
    channel: "test",
    id: "id",
    author: "me",
    text,
    async reply() {},
    ...data,
  }
  return resolveCommand(parseCommand(message, ["!"])!, list)
}

test("按声明转换数字、可选参数和长短选项，原始解析保持独立", () => {
  const s = scope()
  command(s.ctx, "calc <x:integer> [y:number] 计算")
    .alias("算")
    .option("scale", "-s, --scale <n:number> 倍数")
    .option("round", "-r 四舍五入")
    .option("note", "-n [label]")
  const c = resolve("!算 -rs 2 --scale=3 -s=4 -1 0.5 --no-round -n", s.list())
  assert.ok(typeof c !== "string")
  assert.equal(c.name, "calc")
  assert.equal(c.invoked, "算")
  assert.equal(c.definition?.description, "计算")
  assert.deepEqual(c.args, [-1, 0.5])
  assert.deepEqual({ ...c.options }, { scale: 4, round: false, note: true })
  assert.deepEqual(c.withValues("s").args, ["-1", "0.5"])
})

test("变长参数、剩余文本、富消息和字面选项", () => {
  const s = scope()
  command(s.ctx, "sum <...items:number>")
  command(s.ctx, "say [message:text]").option("quote", "-q")
  command(s.ctx, "mention <user:segment>")
  const list = s.list()
  const args = (input: string, data?: Partial<Received>) => {
    const c = resolve(input, list, data)
    assert.ok(typeof c !== "string")
    return c.args
  }
  assert.deepEqual(args("!sum 1 -2 0.25"), [1, -2, 0.25])
  assert.deepEqual(args("!say -q hello --help"), ["hello --help"])
  assert.deepEqual(args("!say -- -h"), ["-h"])
  assert.deepEqual(args("!say"), [])
  const data = h.message([h.text("!mention"), h.at("7", "--bad")])
  assert.deepEqual(args("", data), [data.segments[1]])
  assert.match(String(resolve("!mention A", list)), /非文本消息段/)
})

test("拒绝参数和选项错误，帮助优先于必填校验", () => {
  const s = scope()
  command(s.ctx, "run <n:integer>", "运行")
    .alias("r")
    .option("port", "-p <port:integer>")
    .option("debug", "-d")
  const list = s.list()
  for (const [input, expected] of [
    ["!r", "缺少参数"],
    ["!r 2.1", "整数"],
    ["!r Infinity", "有效数字"],
    ["!r 1 2", "过多"],
    ["!r 1 -p", "需要参数"],
    ["!r 1 -p X", "有效数字"],
    ["!r 1 --no-port", "需要参数"],
    ["!r 1 --debug=1", "开关"],
    ["!r 1 --unknown", "未知选项"],
  ] as const) {
    const error = resolve(input, list)
    assert.ok(
      typeof error === "string" && error.includes(expected) && error.includes("!help r"),
      input,
    )
  }
  assert.equal(resolve("!r -h", list), resolve("!帮助 run", list))
  assert.match(String(resolve("!help r", list)), /用法：!run <n:integer>/)
  assert.match(String(resolve("!help missing", list)), /未找到指令/)
})

test("拒绝非法声明、保留名称和重复选项", () => {
  const { ctx } = scope()
  for (const decl of [
    "help",
    "帮助",
    "",
    "cmd <x> [x]",
    "cmd [a] <b>",
    "cmd <a:bad>",
    "cmd <a:text> [b]",
  ])
    assert.throws(() => command(ctx, decl))
  assert.throws(() => command(ctx, "run").alias("help"))
  assert.throws(() => command(ctx, "cmd").option("foo", "-h"))
  assert.throws(() => command(ctx, "cmd").option("x", "-x").option("y", "-x"))
  assert.throws(() => command(ctx, "cmd").option("x", "--no-x"))
})

test("跨插件重名不执行，其他入口可用", () => {
  const a = scope(),
    b = scope()
  command(a.ctx, "first").alias("shared")
  command(b.ctx, "second").alias("shared")
  const list = [...a.list(), ...b.list()]
  assert.match(String(resolve("!shared", list)), /冲突/)
  assert.match(String(resolve("!help shared", list)), /冲突/)
  assert.equal(typeof resolve("!second", list), "object")
})

test("旧声明、伪造来源和取消后的处理结果不会触发回复", async () => {
  const a = scope(),
    b = scope()
  const replies: unknown[] = []
  const stop = new AbortController()
  let calls = 0
  command(a.ctx, "hello").action(() => {
    calls++
    stop.abort()
    return "old"
  })
  command(b.ctx, "hello").action(() => {
    calls++
    return "new"
  })
  const c = resolve("!hello", a.list(), {
    async reply(value) {
      replies.push(value)
    },
  })
  assert.ok(typeof c !== "string")
  await b.run(c)
  await a.run(c, { ...meta, origin: "other" })
  assert.equal(calls, 0)
  await assert.rejects(async () => a.run(c, { ...meta, signal: stop.signal }), {
    name: "AbortError",
  })
  assert.equal(calls, 1)
  assert.deepEqual(replies, [])
})
