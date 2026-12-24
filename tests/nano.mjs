import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { once } from "node:events"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { createServer } from "node:net"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { build } from "vite"
import { httpClient } from "../../pi-bot/src/remote.ts"

// 在临时宿主内加载独立的适配器兼指令消费者。所有回复仅存于本次调用。
const fixture = Buffer.from(`export default {
  setup(ctx) {
    const events = []
    const receive = ctx.bot("test", m => { events.push(m) })
    ctx.on("bot.message", m => { events.push("plain:" + m.text) })
    ctx.on("bot.command", async (command, meta) => {
      const { args, options } = command.definition ? command : command.withValues("t")
      events.push([meta.origin, command.prefix, command.name, args, options])
      if (command.name === "echo") await command.message.reply(args[0], {quote:true})
      if (command.name === "wait") {
        await new Promise(resolve => meta.signal.addEventListener("abort", resolve, {once:true}))
        events.push("cancelled")
      }
    })
    ctx.action("events", () => events)
    ctx.action("inbound", async text => {
      events.length = 0
      await receive({id:"msg", channel:"room", thread:"thread", author:"alice", text})
      return events
    })
  }
}`)

const server = createServer().listen(0, "127.0.0.1")
await once(server, "listening")
const { port } = server.address()
await new Promise((resolve) => server.close(resolve))
const key = randomUUID()
const client = httpClient("http://127.0.0.1:" + port + "/api/", key)
const root = await mkdtemp(join(tmpdir(), "pi-command-"))
const child = spawn(
  resolve("../pi-bot/dist-nano/pi-bot"),
  ["--port", String(port), "--data_path", root],
  {
    cwd: root,
    env: { ...process.env, PI_BOT_KEY: key, NANOJS_EXTRACT_DIR: join(root, "cache") },
    stdio: ["ignore", "pipe", "inherit"],
  },
)
const exit = once(child, "close")
const timer = setTimeout(() => child.kill("SIGKILL"), 30000)

async function push(token, manifest, files) {
  const result = await client.plugins.push(token, { manifest, files })
  assert.ok(result.running)
}

try {
  await Promise.race([
    once(child.stdout, "data"),
    exit.then(() => {
      throw Error("宿主已退出")
    }),
  ])
  const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"))
  const { id } = manifest
  const app = await client.settings.get("$app")
  await client.settings.update(
    "$app",
    { logging: { ...app.values.logging, level: "debug" } },
    app.revision,
  )
  const files = {}
  for (const name of Object.keys(manifest.files)) files[name] = await readFile("dist/" + name)
  const { token } = await client.plugins.develop(id)
  // 先加载实际使用注册 API 的业务插件，验证启动顺序与压缩后的跨包调用。
  const consumer = await build({
    configFile: false,
    logLevel: "warn",
    build: {
      write: false,
      lib: { entry: "tests/consumer.ts", formats: ["cjs"] },
    },
  })
  const js = Buffer.from((Array.isArray(consumer) ? consumer[0] : consumer).output[0].code)
  const business = await client.plugins.develop("business")
  await push(
    business.token,
    {
      api: 1,
      id: "business",
      name: "business",
      version: "0.1.0",
      description: "",
      files: { "plugin.cjs": createHash("sha256").update(js).digest("hex") },
    },
    { "plugin.cjs": js },
  )
  const count = () => client.call("business", "registrations")
  assert.equal(await count(), 0)
  await push(token, manifest, files)
  assert.equal(await count(), 1)
  const fixtureKey = await client.plugins.develop("fixture")
  await push(
    fixtureKey.token,
    {
      api: 1,
      id: "fixture",
      name: "fixture",
      version: "0.1.0",
      description: "",
      files: { "plugin.js": createHash("sha256").update(fixture).digest("hex") },
    },
    { "plugin.js": fixture },
  )
  const send = (text) => client.call("fixture", "inbound", text)
  assert.equal(await count(), 1)
  assert.deepEqual(await send("hello"), ["plain:hello"])
  assert.deepEqual(await send("/echo -t zh “你好 世界” --详细"), [
    [id, "/", "echo", ["你好 世界"], { t: "zh", 详细: true }],
    { bot: "test", channel: "room", thread: "thread", quote: "msg", text: "你好 世界" },
  ])
  assert.deepEqual(await send("/unknown"), [[id, "/", "unknown", [], {}]])
  async function reply(text) {
    const events = await send(text)
    assert.equal(events.length, 1)
    return events[0].text
  }
  assert.match(await reply("/help"), /\/add  计算两数之和/)
  const detail = await reply("/help 加")
  assert.match(detail, /-s, --scale <n:integer>  乘数/)
  assert.match(detail, /\/加 2 3 -s 4/)
  assert.equal(await reply("/sum -h"), detail)
  assert.equal(await reply("/帮助 add"), detail)
  assert.match(await reply("/add 2"), /缺少参数 b/)
  assert.match(await reply("/add 2 X"), /需要有效数字/)
  const add = async () => {
    const events = await send("/加 2 3 -vs 4")
    assert.equal(events.length, 2)
    assert.deepEqual(events.find(Array.isArray), [
      id,
      "/",
      "add",
      [2, 3],
      { verbose: true, scale: 4 },
    ])
    assert.equal(events.find((e) => e.text)?.text, "加 = 20")
  }
  await add()
  assert.equal(await count(), 1)
  await client.plugins.reload("fixture")
  assert.equal(await count(), 1)
  // 第二个插件只占用别名，不应触发已有业务插件重新注册。
  const other = await client.plugins.develop("other")
  const extra = Buffer.from(`export default {setup(ctx){
    ctx.on("command.collect", (command, meta) => {
      if(meta.origin === "pi-bot-command") command(ctx,"another", "另一个指令").alias("加")
    })
  }}`)
  await push(
    other.token,
    {
      api: 1,
      id: "other",
      name: "other",
      version: "0.1.0",
      description: "",
      files: { "plugin.js": createHash("sha256").update(extra).digest("hex") },
    },
    { "plugin.js": extra },
  )
  assert.equal(await count(), 1)
  assert.match(await reply("/加 2 3"), /指令名冲突/)
  assert.match(await reply("/help"), /另一个指令/)
  await client.plugins.uninstall("other")
  assert.doesNotMatch(await reply("/help"), /另一个指令/)
  await add()
  assert.equal(await count(), 1)
  await client.plugins.reload("business")
  assert.equal(await count(), 1)
  await add()
  assert.equal(await count(), 1)
  const businessPending = assert.rejects(send("/pending"))
  for (let i = 0; i < 100 && (await client.call("fixture", "events"))[0]?.[2] !== "pending"; i++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal((await client.call("fixture", "events"))[0]?.[2], "pending")
  await client.plugins.disable("business")
  await businessPending
  assert.doesNotMatch(await reply("/help"), /\/add/)
  assert.match(await reply("/help sum"), /未找到指令/)
  await client.plugins.enable("business")
  assert.equal(await count(), 1)
  await add()
  assert.equal(await count(), 1)
  // 与 dev.mjs 相同的内存构建。开发模式包含内联 source map，需重新计算摘要。
  const dev = await build({ mode: "development", logLevel: "warn", build: { write: false } })
  const devFiles = {}
  for (const item of (Array.isArray(dev) ? dev[0] : dev).output) {
    if (item.fileName === "manifest.json") continue
    const bytes = Buffer.from(item.type === "chunk" ? item.code : item.source)
    devFiles[item.fileName] = bytes
    manifest.files[item.fileName] = createHash("sha256").update(bytes).digest("hex")
  }
  await push(token, manifest, devFiles)
  assert.equal(await count(), 2)
  await add()
  assert.equal(await count(), 2)
  assert.equal(await reply("/add --help"), detail)
  const { revision } = await client.settings.get(id)
  await client.settings.update(id, { prefix: "!\n!!", consume: false }, revision)
  await client.plugins.reload(id)
  assert.deepEqual(await send("/help"), ["plain:/help"])
  const list = await send("!!help")
  assert.match(list[0].text, /!!add/)
  assert.equal(list[1], "plain:!!help")
  assert.equal((await send("!add 1 2")).find((e) => e.text)?.text, "3")

  assert.equal(await count(), 4)
  await client.plugins.uninstall("business")
  assert.doesNotMatch((await send("!help"))[0].text, /!add/)
  assert.match((await send("!help 加"))[0].text, /未找到指令/)
  const pending = assert.rejects(send("!wait"))
  const events = () => client.call("fixture", "events")
  for (let i = 0; i < 100 && (await events())[0]?.[2] !== "wait"; i++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal((await events())[0]?.[2], "wait")
  await client.plugins.disable(id)
  await pending
  const { entries } = await client.call("webui", "logs", { limit: 500 })
  const logs = entries.filter((entry) => entry.source === id)
  assert.ok(logs.some((entry) => entry.message.includes("已注册插件 business")))
  assert.ok(logs.some((entry) => entry.message.includes("已移除插件 business")))
  assert.ok(
    logs.some(
      (entry) => entry.level === "debug" && entry.message.includes("business 的指令分发完成"),
    ),
  )
  assert.ok(!logs.some((entry) => entry.level === "error"))
  assert.doesNotMatch(JSON.stringify(logs), /你好 世界|--scale|计算两数之和|加 = 20/)
  assert.ok((await events()).includes("cancelled"))
  assert.deepEqual(await send("!!help"), ["plain:!!help"])
  console.log("NanoJS 已通过开发包校验、事件广播、引用回复、配置更新、重载、停用与取消测试")
} finally {
  child.kill()
  await exit
  clearTimeout(timer)
  await rm(root, { recursive: true, force: true })
}
