# Pi Bot 指令前置

`pi-bot-command` 在服务端通过优先级 100 的 `bot.message` 中间件识别指令，向就绪的插件广播一次 `bot.command`。指令语法参考 [Koishi 的指令系统](https://koishi.chat/zh-CN/manual/usage/command)。业务插件自行匹配名称、校验权限和参数并决定是否回复。前置插件不执行命令、不调用模型，也不保存消息。

## 接入业务插件

将 [assets/command.ts](assets/command.ts) 复制到另一个 Pi Bot 插件的 `src/command.ts`，与 `src/index.ts` 同级。该文件通过 TypeScript 模块扩充为本地 SDK 的 `Events` 增加类型，无需运行时导入。启用两个插件及 Bot 适配器后，在聊天中发送 `/hello “小 明” --quote`，下面的插件会引用原消息回复「你好，小 明」。

```ts
import type { Plugin } from "../pi-bot/sdk"

export default {
  setup(ctx) {
    ctx.on("bot.command", async (cmd, meta) => {
      if (meta.origin !== "pi-bot-command" || cmd.name !== "hello") return
      const who = cmd.args[0]
      const name = typeof who === "string" ? who : (cmd.message.authorName ?? cmd.message.author)
      await cmd.message.reply("你好，" + name, { quote: cmd.options.quote === true })
    })
  },
} satisfies Plugin
```

监听器并行运行，多个插件匹配同一名称时可以分别回复。按需检查 `message.bot`、`channel` 和 `author`。外部请求使用 `meta.signal`，原消息取消或插件停用时会传递取消。监听器失败由宿主汇总，错误向上传播。

## 设置与消息流

| 设置      | 默认值 | 行为                                                                                 |
| --------- | ------ | ------------------------------------------------------------------------------------ |
| `prefix`  | `/`    | 每行一个前缀，去除两侧空白并忽略空行。匹配消息开头的字面文本，重叠时优先最长匹配。   |
| `consume` | `true` | 成功解析后拦截原消息。关闭后等待指令广播成功，再把原消息传给后续中间件和普通监听器。 |

**开启拦截时，即使没有业务插件响应，消息中心也不会记录该条入站指令。** 如需记录，关闭「拦截指令消息」，并检查自动回复插件是否会重复响应。

群聊和私聊使用同一规则。前缀和名称之间允许留白。名称区分大小写，保留点号，例如 `/user.locale zh`。普通消息、只有前缀、名称含引号或反斜杠、参数引号未闭合时均原样放行。开头的 @、附件和空白不会被自动跳过。

## 事件数据与语法

输入 `/translate -vt ja "hello world" --style=short` 时，`cmd.prefix` 为 `/`，`cmd.name` 为 `translate`，`cmd.rawArgs` 保存名称后去掉首尾空白的文本摘要。原始 `Received` 和回复方法在 `cmd.message` 上，回复保留 Bot、频道和话题。

默认将无等号的选项视为开关，避免猜测它会不会占用下一个参数。消费者可以声明需要值的选项，重新解释同一组词元。

```ts
// cmd.args 为 ["ja", "hello world"]
// cmd.options 为 { v: true, t: true, style: "short" }
const { args, options } = cmd.withValues("t", "target")
// args 为 ["hello world"]
// options 为 { v: true, t: "ja", style: "short" }
```

- 空白分隔参数。支持中英文单双引号、空引号和反斜杠转义。词中的英文撇号按文本保留。
- `-av` 拆成两个开关，`--no-cache` 设置 `cache: false`。支持 `-t=ja` 和 `--title="a b"`。重复选项以最后一次为准，值不做数值转换。
- 组合短选项只有最后一项可带值。声明带值后，缺值时仍为 `true`，请检查值类型。短名和长名分别保留。
- `--` 后均为位置参数。负数和被引号包裹的选项也是位置参数。
- 富消息按有序消息段解析，相邻文本会拼接。非文本段作为独立对象出现在 `args` 中，展示名不参与解析。引号不能跨越非文本段。不要将 `rawArgs` 作为富消息重新解析。
- 事件、参数数组和无原型选项字典均为浅冻结。原始消息与其中的段对象由各监听器共享，请按只读方式使用。

## 开发与验证

在 WSL 中使用 Node.js 24.12+ 和 npm。首次运行执行 `npm ci`。在 Pi Bot 的「插件 → 安装插件 → 开发调试」创建 `pi-bot-command`，将宿主提供的两行配置写入本地 `.env.local`，运行 `npm run dev` 同步开发包。不要提交令牌。

```bash
npm test
npm run build
npm run test:nano
```

`npm run build` 包含类型检查，生成可发布的 `dist/manifest.json`、`dist/plugin.js` 和 `dist/assets/command.ts`。GitHub 安装使用发布后的 `dist/manifest.json` 的 Raw HTTPS 地址。

`npm run test:nano` 依赖相邻的 `../pi-bot` 源码与已构建的 `dist-nano/pi-bot`。测试重新构建插件，在临时目录和随机回环端口启动独立宿主，验证生产包、Vite 开发包、模拟 Bot、跨插件回复、取消和热重载。
