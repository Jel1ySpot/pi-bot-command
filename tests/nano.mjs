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
      const { args, options } = command.withValues("t")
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
  const files = {}
  for (const name of Object.keys(manifest.files)) files[name] = await readFile("dist/" + name)
  const { token } = await client.plugins.develop(id)
  await push(token, manifest, files)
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
  assert.deepEqual(await send("hello"), ["plain:hello"])
  assert.deepEqual(await send("/echo -t zh “你好 世界” --详细"), [
    [id, "/", "echo", ["你好 世界"], { t: "zh", 详细: true }],
    { bot: "test", channel: "room", thread: "thread", quote: "msg", text: "你好 世界" },
  ])
  assert.deepEqual(await send("/unknown"), [[id, "/", "unknown", [], {}]])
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
  assert.deepEqual(await send("/help"), [[id, "/", "help", [], {}]])
  const { revision } = await client.settings.get(id)
  await client.settings.update(id, { prefix: "!\n!!", consume: false }, revision)
  await client.plugins.reload(id)
  assert.deepEqual(await send("/help"), ["plain:/help"])
  assert.deepEqual(await send("!!help"), [[id, "!!", "help", [], {}], "plain:!!help"])

  const pending = assert.rejects(send("!wait"))
  const events = () => client.call("fixture", "events")
  for (let i = 0; i < 100 && (await events())[0]?.[2] !== "wait"; i++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal((await events())[0]?.[2], "wait")
  await client.plugins.disable(id)
  await pending
  assert.ok((await events()).includes("cancelled"))
  assert.deepEqual(await send("!!help"), ["plain:!!help"])
  console.log("NanoJS 已通过开发包校验、事件广播、引用回复、配置更新、重载、停用与取消测试")
} finally {
  child.kill()
  await exit
  clearTimeout(timer)
  await rm(root, { recursive: true, force: true })
}
