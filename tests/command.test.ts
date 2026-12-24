import assert from "node:assert/strict"
import { test } from "node:test"
import { h, type Received, type Context, type Middleware } from "../pi-bot/sdk"
import type { CommandEvent } from "../assets/command"
import plugin from "../src/index"
import { parseCommand } from "../src/parse"

function message(text: string): Received {
  return { bot: "test", channel: "group", author: "alice", id: "123", text, async reply() {} }
}
function parse(input: string | Received, prefixes = ["/"]) {
  return parseCommand(typeof input === "string" ? message(input) : input, prefixes)?.event
}

test("只接受开头的字面前缀，空指令和未闭合引号不触发", () => {
  for (const text of ["", "/", "/ \t", " /help", "看 /help", '/"foo"', '/say "a', "/say ‘a"]) {
    assert.equal(parse(text), undefined)
  }
  assert.equal(parse(message("Xhelp"), ["."]), undefined)
  assert.equal(parse(message(".help"), ["."])?.name, "help")
  assert.equal(parse("/   用户.语言 zh")?.name, "用户.语言")
})

test("保留空参数、中英文引号、转义和原始文本", () => {
  const raw = String.raw`"a b" '' “平 安” ‘你好’ don't a\ b "x\"y" C:\path \\`
  const c = parse("/say " + raw)!
  assert.equal(c.rawArgs, raw)
  assert.deepEqual(c.args, ["a b", "", "平 安", "你好", "don't", "a b", 'x"y', "C:\\path", "\\"])
})

test("短选项、否定、空值、重复、负数和选项结束符", () => {
  const c = parse('/foo -av --名称="a b" --no-cache --k=1 --k= --on -3.14 "--ok" \\-v -- -h --')!
  assert.deepEqual(
    { ...c.options },
    { a: true, v: true, 名称: "a b", cache: false, k: "", on: true },
  )
  assert.deepEqual(c.args, ["-3.14", "--ok", "-v", "-h", "--"])
})

test("不同业务插件可独立声明带值选项，不改变默认解释", () => {
  const c = parse('/translate -vt ja --limit -1 --to "--x" --missing --force hello')!
  const { args, options } = c.withValues("t", "to", "limit", "missing")
  assert.deepEqual(
    { ...options },
    { v: true, t: "ja", limit: "-1", to: "--x", missing: true, force: true },
  )
  assert.deepEqual(args, ["hello"])
  assert.deepEqual(c.args, ["ja", "-1", "--x", "hello"])
  assert.equal(c.options.t, true)
  assert.equal(c.withValues("t").options.to, true)
  assert.ok(Object.isFrozen(c) && Object.isFrozen(c.args) && Object.isFrozen(c.options))
})

test("选项使用无原型字典", () => {
  const c = parse("/test --__proto__=a --constructor=b")!
  assert.equal(Object.getPrototypeOf(c.options), null)
  assert.equal(c.options["__proto__"], "a")
  assert.equal(c.options["constructor"], "b")
  assert.equal(c.options["toString"], undefined)
})

test("拼接相邻文本，提及和附件保持顺序，展示名不能注入选项", () => {
  const at = h.at("7", "A --admin")
  const image = h.image("https://example.org/photo")
  const rich = {
    ...message(""),
    ...h.message([h.text("/s"), h.text("ay"), at, h.text(" hi"), image]),
  }
  const c = parse(rich, ["/"])!
  assert.equal(c.message, rich)
  assert.equal(c.name, "say")
  assert.deepEqual(c.args, [rich.segments[2], "hi", rich.segments[4]])
  assert.equal(c.options.admin, undefined)
  assert.equal(c.rawArgs, "@A --admin hi[图片]")
  assert.equal(parse({ ...message("/help"), segments: [at, h.text("/help")] }, ["/"]), undefined)
  assert.equal(
    parse({ ...message("/help"), segments: [h.text("/"), at, h.text("help")] }, ["/"]),
    undefined,
  )
})

test("中间件优先匹配最长前缀，等待广播完成并传递取消信号", async () => {
  let middleware!: Middleware<"bot.message">
  const controller = new AbortController()
  const calls: string[] = []
  const logs: string[] = []
  plugin.setup({
    signal: controller.signal,
    log: {
      info: (s: string) => logs.push("info " + s),
      debug: (s: string) => logs.push("debug " + s),
      error: (s: string) => logs.push("error " + s),
    },
    on() {},
    dispose() {},
    events: {
      register(event: string) {
        return {
          on() {},
          subscribers() {
            return []
          },
          emitTo() {
            throw Error("消息路径不应注册指令")
          },
          async emit(command: CommandEvent, signal: AbortSignal) {
            assert.equal(event, "bot.command")
            assert.equal(signal, controller.signal)
            await Promise.resolve()
            calls.push(command.prefix, command.name)
            if (command.name === "fail") throw Error("listener failed")
          },
        }
      },
    },
    values: { prefix: "!\r\n !! \n\n", consume: false },
    use(event: string, fn: Middleware<"bot.message">, priority: number) {
      assert.equal(event, "bot.message")
      assert.ok(priority > 0)
      middleware = fn
    },
  } as unknown as Context)
  const send = async (text: string) =>
    middleware(
      message(text),
      async () => {
        calls.push("next")
      },
      { origin: "adapter", id: "id", signal: controller.signal },
    )
  await send("hello")
  await send('!!echo "ok"')
  await send('!say "oops')
  await assert.rejects(send("!fail"), /listener failed/)
  assert.deepEqual(calls, ["next", "!!", "echo", "next", "next", "!", "fail"])
  assert.deepEqual(logs.slice(1), ["debug 未注册指令广播完成", "error 未注册指令广播失败"])
  assert.doesNotMatch(logs.join(" "), /echo|ok|fail|alice|!!/)
  controller.abort()
  await assert.rejects(send("!fail"), /listener failed/)
  assert.equal(logs.length, 3)
})
