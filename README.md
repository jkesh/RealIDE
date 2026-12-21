# RealIDE

## macOS 桌面版

构建后可将 `out/RealIDE.app` 拖入 `~/Applications`。通过 Finder 的“打开方式”或拖到应用图标打开文件和目录。通过「文件 → 新建项目…」或 ⇧⌘N 输入项目名称、选择存放目录和工作区，创建后直接打开空目录。同名目录不会被覆盖。窗口右上角「…」和工作区菜单也提供「新建项目」。⌘O 调出系统选择器，⇧⌘O 打开工作区选择框。⌘S 保存，⌘P 查找文件，⌘Q 退出。窗口关闭会退出进程，有未保存更改时提示确认。

首次启动复制网页版工作区记录至 ~/.realide/desktop，后续独立保存。MCP 新连接优先使用运行中的桌面版，桌面版关闭后可重新连接网页版。打开已知项目内的文件会切换到该项目。单独打开未知项目中的文件，内置文件工具仅能访问这个文件。要开放整个目录，请直接打开文件夹。

桌面端使用 Swift、AppKit 与系统 WebKit。打开时先绘制最多 8 KiB 的只读文本或有限目录条目，随后由 CodeMirror 接管，编辑器就绪前请勿输入。Cordis 在子进程中运行，退出时随窗口结束。包中不带 Node 或 WebKit，构建时记录本机 Node 和源码目录。当前构建为 Apple Silicon、macOS 14 以上使用本地签名的版本。更换 Node 路径、插件、Skill 或前端文件后需要重新打包。

```sh
npm ci
npm run desktop
npm run desktop:bench
open out/RealIDE.app
```

构建需要 Xcode Command Line Tools 和 Node.js 24。构建命令只更新 out/RealIDE.app。桌面基准在独立目录打开两份约 30 KiB 文本，外层计时从创建进程开始，内层计时从 Swift 入口开始。原生绘制回调、编辑器就绪回调均不等于显示器实际出光时间。

## 网页版

轻量本地 IDE。Node.js 24、DeepSeek Cordis 4.2、原生 DOM、按需加载 CodeMirror 6。

```sh
npm ci
npm start
```

打开 http://127.0.0.1:4317 。首次启动显示 RealIDE 项目。⌘O 打开项目，可输入已有或新工作区名称，⌘P 搜索文件，⌘S 保存，⌘B 切换侧栏。Windows/Linux 用 Ctrl 代替 ⌘，手动输入目录路径。多个项目可以归到同一工作区，同一路径也能放在不同工作区。每个工作区和项目组合保存独立的布局、打开的标签和当前文件。草稿仅保存在页面内，切换项目前必须保存或明确放弃。

## Agent

先启动服务，再启动 Agent。项目级 `.codex/config.toml` 和 `.mcp.json` 由各自机器配置，已加入 Git 忽略列表。下面是 Codex 的项目级配置示例，将命令和参数替换为本机 Node 和 mcp.js 的绝对路径。

```toml
[mcp_servers.realide]
command = "/path/to/node"
args = ["/path/to/RealIDE/mcp.js"]
```

MCP 通过 stdio 连接，绑定连接时的活动项目，切换后请重新连接。服务重启后也需要重新连接。默认桥接信息和项目状态放在 ~/.realide，测试通过 REALIDE_HOME 隔离。

| 能力 | 工具 |
| --- | --- |
| 发现 | tools_find、project_info |
| 目录与文件 | files_list、files_find、file_preview、file_read、file_create、file_save |
| 编辑器 | editor_state、editor_open、editor_close |
| 布局 | layout_get、layout_set、layout_preset |
| 技能 | skill_list、skill_apply |

例如让 Agent 调用 tools_find({"query":"layout"})，然后 layout_preset({"preset":"mirrored"})，或 skill_apply({"name":"focus"})。布局变更实时同步到当前页面。文件路径为相对项目根路径，列出根目录用 "."。保存时传入 file_read 返回的版本，检测到磁盘变化或浏览器报告未保存更改时拒绝 MCP 覆盖。读取的是磁盘版本。文件保存使用临时文件替换，不保证保留扩展属性或 ACL；不支持多人协作锁。

## 扩展

- 在 plugins/ 注册受信任的 Cordis 插件。参考 plugins/layouts.js，通过 ctx.ide.tool 注册 JSON Schema 和处理器。插件卸载时 Cordis effect 移除工具。新增插件后重启。插件与宿主同权，不加载打开项目中的任意插件。
- 在 skills/ 新增目录和 SKILL.md，参照 skills/focus。第一个 json 代码块定义布局，服务端校验后合并；Markdown 中的自然语言由 Agent 阅读，IDE 不执行任意脚本。
- 工作区选择和系统文件夹选择只通过界面进行。MCP 具有当前项目的读写权限，包括隐藏文件。只连接受信任的 Agent。路径检查不构成 OS 沙箱，勿打开不可信目录或把本地服务代理到公网。

## 性能与验证

```sh
npm run build
npm test
npm run bench
```

测试使用本机 Chrome、Playwright、临时项目和真实 stdio MCP 客户端。bench 在已启动的服务上，用页面内 click 和 requestAnimationFrame 记录首次观察到文本以及编辑器 DOM 的时间。预热后重复关闭和打开同一文件 20 次，报告 p50/p95。另测 9 MiB 文件预览和 1001 项目录。结果包含浏览器调度波动，未测原生应用或屏幕实际出光时间。

打开时并发请求预览和激活标签。先读取最多 64 KiB，较大的文件让出首屏渲染机会，再初始化编辑器。超过 8 MiB 的文件仅预览开头，非 UTF-8 和二进制不支持。超出 750000 字符不启动语法高亮。目录按需读取，每批展示 120 项。按文件名搜索最多遍历 1500 个目录，最多返回 100 项，跳过部分常见构建和依赖目录。

当前提供编辑、查找、标签、布局和项目管理。未集成终端、调试器、Git GUI 或 LSP。单个服务共享一个当前项目，建议使用单个工作台窗口。

## 许可

RealIDE 原创代码和文档采用 [MIT + NO CLAUDE License（MITNC-1.0）](LICENSE)。这是一份基于 MIT 的源码可用许可。第 2 条排除 Anthropic、其关联方及条款规定的其他主体。独立用户为自身非 Anthropic 目的选用工具的情形见第 2(c) 条。再分发时须保留许可要求的声明和排除条款。

许可文本来自 [the-shop/mitnc](https://github.com/the-shop/mitnc/blob/c60939f0d38bcd3368c16680de33d2cf96adb87a/LICENSE)。第三方依赖沿用各自的许可证。
