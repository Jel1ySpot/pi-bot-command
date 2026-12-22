# Pi Bot 指令前置

`pi-bot-command` 从 `bot.message` 识别带前缀的指令，解析并校验参数，向业务插件广播 `bot.command`。注册语法参考 [Koishi 指令开发](https://koishi.chat/zh-CN/guide/basic/command) 和 [帮助插件](https://koishi.chat/zh-CN/plugins/common/help)。

## 通过事件注册指令

使用带 `ctx.events` 的 Pi Bot SDK 和指令插件 0.3.0 及以上版本。业务插件只需要自己的 SDK，注册函数由 `command.collect` 事件传入，无需引入 `command.ts` 或安装 npm 包。

```ts
import type { Plugin } from "../pi-bot/sdk"

type AddEvent = { options: { scale?: number; verbose?: boolean }; invoked: string }

export default {
  setup(ctx) {
    ctx.events.register("command.collect").on((command, meta) => {
      if (meta.origin !== "pi-bot-command" || typeof command !== "function") return
      command(ctx, "add <a:number> <b:number>", "计算两数之和")
        .alias("加", "sum")
        .option("scale", "-s, --scale <n:integer> 乘数")
        .option("verbose", "-v 详细输出")
        .example("加 2 3 -s 4")
        .action(({ options, invoked }: AddEvent, a: number, b: number) => {
          const result = (a + b) * (options.scale ?? 1)
          return options.verbose ? invoked + " = " + result : String(result)
        })
    })
  },
} satisfies Plugin
```

每次收到带前缀且语法完整的消息，前置插件都会收集一次声明。请在监听器中同步声明指令，将外部请求和其他副作用放进 `.action()`。注册函数只读取传入对象的 `id` 和 `signal`，也可以传 `{ id: ctx.id, signal: ctx.signal }`。请检查事件来源后再传入。旧版宿主可将 `ctx.events.register("command.collect").on((command, meta) => {` 替换为 `ctx.on("command.collect", (command, meta) => {`。

类型由业务插件在代码里声明，可使用 `ctx.events.register<T>("command.collect")` 指定本地函数类型，或像上例一样检查函数并标注处理器参数。已有的 0.2 注册助手继续可用。如果使用 [assets/command.ts](assets/command.ts) 的强类型助手，可在 `setup` 中直接调用导入的 `command(ctx, ...)`，无需再监听收集事件。两种用法选择一种即可。

启用适配器、指令前置和业务插件后，可直接在聊天中验证。

| 输入                                 | 结果                                 |
| ------------------------------------ | ------------------------------------ |
| `/加 2 3 -vs 4`                      | `加 = 20`                            |
| `/add 2 3 --scale=4`                 | `20`                                 |
| `/sum 2`                             | 提示缺少参数 b，并返回用法和帮助入口 |
| `/help` 或 `/帮助`                   | 列出所有已注册指令及简短说明         |
| `/help 加`、`/sum -h`、`/add --help` | 显示 add 的用法、别名、选项和示例    |

指令说明也可写在参数声明末尾。`.alias()` 接受一个或多个别名，`.example()` 可重复添加不含前缀的用例，帮助会自动使用本次消息的前缀。

## 参数与选项

| 声明                              | 行为                                                           |
| --------------------------------- | -------------------------------------------------------------- |
| `<name>`、`[name]`                | 必填和可选字符串。必填参数排在可选参数前面。                   |
| `<x:number>`、`[n:integer]`       | 转换为有限数或安全整数。                                       |
| `<user:segment>`                  | 接收一个非文本消息段，按 `type` 判断提及、图片等。             |
| `<body:text>` 或 `<body...>`      | 用空格拼接剩余文本，开始取值后把后续选项当作正文。             |
| `<...items:number>`、`[...items]` | 将一个以上或零个以上参数逐个传入处理器，使用 `...items` 接收。 |

`text` 和变长参数只能放在最后。支持中英文单双引号、反斜杠转义及空引号。相邻文本段合并，非文本段独立传递，展示名不参与语法解析。

- `.option("quote", "-q 引用回复")` 同时接受 `-q` 和自动补充的 `--quote`。`--no-quote` 设为 `false`。
- `.option("target", "-t, --to <lang>", "目标语言")` 接受 `-t ja`、`--to ja` 或 `--to=ja`，统一写入 `options.target`。选项本身可省略，出现时必须提供值。
- `.option("tag", "-t [name]")` 允许无值开关。未传时为 `undefined`，仅传 `-t` 时为 `true`，带值时为字符串。选项值支持 `string`、`number` 和 `integer`。
- 组合短选项只有最后一项可带值。重复选项按输入顺序以最后一个为准。`--` 后全部视为位置参数，负数和被引号包裹的选项也按位置参数处理。
- 名称区分大小写，点号保留。`help`、`帮助`、`-h` 和 `--help` 由前置插件保留。跨插件重名或别名冲突时拒绝执行冲突入口，其他入口仍可用。

## 处理器与消息流

`.action((event, ...args) => ...)` 支持异步处理。返回非空字符串或消息段数组可自动回复。要引用原消息，可自行 `await event.message.reply(text, { quote: true })` 并返回 `void`。使用 `event.signal` 取消外部操作。业务插件负责按 Bot、频道和作者校验权限。

1. 优先级 100 的中间件匹配前缀。未匹配、缺少名称、引号未闭合等消息原样放行。前缀前的空白、提及和附件不会被跳过。
2. 对语法完整的指令，通过 `command.collect` 向当前就绪的业务插件收集声明。指令与注册者作用域绑定，任意启动顺序均可，重载、停用后自动更新。处理器的取消信号同时绑定触发消息和业务插件作用域。
3. 帮助和已注册指令的参数错误由前置插件直接回复，不广播业务事件。通过校验的指令广播一次 `bot.command`。`event.name` 为正式名称，`invoked` 为实际输入，`definition` 为声明，`args` 和 `options` 已按声明转换。`message` 保留原始 `Received`，`prefix` 为命中的前缀，`rawArgs` 为名称后的文本摘要。
4. 可以只注册声明，再用 `ctx.on("bot.command", ...)` 处理。未注册指令沿用 0.1 的原始事件，`definition` 为 `undefined`，不会自动出现在帮助里。`event.withValues("t", "target")` 可按原始选项名重新解析。监听器并行执行，不要用两种方式重复回复同一指令。

## 设置

| 设置      | 默认值 | 行为                                                                                 |
| --------- | ------ | ------------------------------------------------------------------------------------ |
| `prefix`  | `/`    | 每行一个前缀，去除两侧空白并忽略空行。按字面匹配，重叠时最长优先。                   |
| `consume` | `true` | 默认拦截指令，包括帮助、校验失败和未知指令。关闭后等待处理成功再传给普通消息监听器。 |

**开启拦截时，消息中心不会记录入站指令。** 关闭后注意其他自动回复插件可能重复响应。

## 开发与验证

在 WSL 中使用 Node.js 24.12+ 和 npm。首次运行执行 `npm ci`。在 Pi Bot 的「插件 → 安装插件 → 开发调试」创建 `pi-bot-command`，将宿主提供的两行配置写入本地 `.env.local`，运行 `npm run dev` 同步开发包。不要提交令牌。

```bash
npm test
npm run build
npm run test:nano
```

`npm run build` 包含类型检查，生成可发布的 `dist/manifest.json`、`dist/plugin.js` 和 `dist/assets/command.ts`。GitHub 安装使用发布后的 `dist/manifest.json` 的 Raw HTTPS 地址。

`npm run test:nano` 依赖相邻的 `../pi-bot` 源码与已构建的 `dist-nano/pi-bot`。测试重新构建插件，在临时目录和随机回环端口启动独立宿主，验证生产包、Vite 开发包、模拟 Bot、跨插件回复、取消和热重载。
