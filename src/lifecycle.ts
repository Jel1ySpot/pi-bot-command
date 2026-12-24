import {
  defineCommand,
  seal,
  type Binding,
  type CommandCollector,
  type CommandDefinition,
} from "../assets/command"
import type { Context } from "../pi-bot/sdk"
import { createResolver } from "./registry"
import type { Parsed } from "./parse"

export function commandRegistry(ctx: Context) {
  const channel = ctx.events?.register<CommandCollector>("command.collect")
  if (!channel?.emitTo || !channel.subscribers) throw Error("请更新 Pi Bot 宿主以支持事件定向发送")
  const owners = new Map<string, () => void>()
  const bindings = new Map<CommandDefinition, Binding>()
  let resolve = createResolver(bindings.keys())

  async function start(id: string, lifecycle: AbortSignal) {
    if (owners.has(id)) return
    const stop = new AbortController()
    const entries = new Map<CommandDefinition, Binding>()
    let open = true
    let installed = false
    let ownerSignal: AbortSignal | undefined

    function remove() {
      if (owners.get(id) !== remove) return
      owners.delete(id)
      ownerSignal?.removeEventListener("abort", remove)
      stop.abort()
      if (!installed || ctx.signal.aborted) return
      for (const def of entries.keys()) bindings.delete(def)
      resolve = createResolver(bindings.keys())
      ctx.log?.info(`已移除插件 ${id} 的 ${entries.size} 条指令`)
    }
    owners.set(id, remove)

    function check(owner: string, signal?: AbortSignal) {
      if (!open || owner !== id || stop.signal.aborted) throw Error("指令注册作用域无效")
      if (!signal) return
      signal.throwIfAborted()
      if (ownerSignal && ownerSignal !== signal) throw Error("指令作用域不一致")
      if (!ownerSignal) {
        ownerSignal = signal
        signal.addEventListener("abort", remove, { once: true })
      }
    }
    const collect: CommandCollector = Object.assign(
      <S extends string>(
        owner: Pick<Context, "id" | "signal">,
        declaration: S,
        description?: string,
      ) => {
        check(owner.id, owner.signal)
        return defineCommand(entries, { id, signal: stop.signal }, declaration, description)
      },
      // 兼容由旧版辅助文件在业务插件内定义的处理器。
      {
        register(def: CommandDefinition, signal?: AbortSignal) {
          check(def.owner, signal)
          entries.set(def, { signal: stop.signal })
        },
      },
    )
    const signal = AbortSignal.any([lifecycle, stop.signal])
    try {
      await channel.emitTo(id, collect, signal)
      signal.throwIfAborted()
      if (!entries.size) return
      for (const [def, binding] of entries) {
        seal(def)
        Object.freeze(binding)
      }
      // 整个插件的声明校验成功后再发布，避免错误声明影响已有指令。
      const next = createResolver([...bindings.keys(), ...entries.keys()])
      for (const [def, binding] of entries) bindings.set(def, binding)
      resolve = next
      installed = true
      ctx.log?.info(`已注册插件 ${id} 的 ${entries.size} 条指令`)
    } catch {
      if (!signal.aborted && !ctx.signal.aborted) {
        if (ctx.log) ctx.log.warn(`插件 ${id} 的指令注册失败，本批声明未生效`)
        else console.warn("指令注册失败", id)
      }
    } finally {
      open = false
      if (!installed) remove()
    }
  }

  ctx.on("plugin.started", async ({ id }, meta) => {
    if (meta.origin !== "$runtime") return
    const subscribers = channel.subscribers()
    if (id === ctx.id) await Promise.all(subscribers.map((owner) => start(owner, meta.signal)))
    else if (subscribers.includes(id)) await start(id, meta.signal)
  })
  ctx.on("plugin.stopping", ({ id }, meta) => {
    if (meta.origin === "$runtime") owners.get(id)?.()
  })
  ctx.dispose(() => {
    for (const remove of owners.values()) remove()
    bindings.clear()
    resolve = createResolver(bindings.keys())
  })
  return {
    resolve: (parsed: Parsed) => resolve(parsed),
    binding: (def: CommandDefinition) => bindings.get(def),
  }
}
