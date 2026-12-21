# RealIDE

## macOS 桌面版

Apple Silicon，macOS 14 或更高版本。打开 DMG，将 RealIDE 拖入「应用程序」，或将 ZIP 解压后把应用移入 `~/Applications`。运行时使用内置 Node.js 24 和系统 WebKit，无需安装开发工具。当前本地构建使用临时签名，未经 Apple 公证。

通过 Finder 的“打开方式”或拖到应用图标打开文件和目录。通过「文件 → 新建项目…」或 ⇧⌘N 输入项目名称、选择存放目录和工作区，创建后直接打开空目录。同名目录不会被覆盖。窗口右上角「…」和工作区菜单也提供「新建项目」。⌘O 调出系统选择器，⇧⌘O 打开工作区选择框。⌘S 保存，⌘P 查找文件，⌘Q 退出。窗口关闭会退出进程，有未保存更改时提示确认。

首次启动复制网页版工作区记录至 ~/.realide/desktop，后续独立保存。MCP 新连接优先使用运行中的桌面版，桌面版关闭后可重新连接网页版。打开已知项目内的文件会切换到该项目。单独打开未知项目中的文件，内置文件工具仅能访问这个文件。要开放整个目录，请直接打开文件夹。

首次启动没有工作区记录时，应用会打开独立的空项目。建议用 ⇧⌘N 在自己选择的文件夹里新建项目。通过「RealIDE → 复制 MCP 配置」取得当前应用的启动配置。移动应用后请重新复制配置。通过「帮助」查看应用许可和第三方声明。

### 从源码构建

桌面端由 Swift、AppKit、系统 WebKit 和 Cordis 组成。先显示原生预览，编辑器加载完成后可输入。退出时本地服务同步关闭。构建会打包插件和 Skill，修改它们后需重新构建。

使用 Xcode Command Line Tools、官方 Node.js 24 macOS arm64 发行包（带原始签名及 LICENSE 文件）和 npm。制作 DMG 还需要 Python 3、uv 和支持 diskutil image 的 macOS 构建环境。

```sh
npm ci
npm test
npm run desktop:release
```

`out/` 包含应用、DMG、ZIP 和 SHA-256 清单。仅需构建应用时运行 `npm run desktop`。用 `npm run desktop:bench` 检查原生预览和编辑器，用 `npm run desktop:check` 检查独立启动和 MCP。发行脚本另会挂载磁盘映像、解压 ZIP 并验证其中的签名和应用功能。

默认使用本地签名并保留 Node 官方签名。设置 `DEVELOPER_ID_APPLICATION` 可使用钥匙串里的 Developer ID Application 证书进行签名。脚本不向 Apple 提交公证，也不上传发行包。对外发布前需单独完成签名、公证、装订和分发验证，并在最后重新计算校验和。

## 网页版

轻量本地 IDE。Node.js 24、DeepSeek Cordis 4.2、原生 DOM、按需加载 CodeMirror 6。

```sh
npm ci
npm start
```

打开 http://127.0.0.1:4317 。首次启动显示 RealIDE 项目。⌘O 打开项目，可输入已有或新工作区名称，⌘P 搜索文件，⌘S 保存，⌘B 切换侧栏。Windows/Linux 用 Ctrl 代替 ⌘，手动输入目录路径。多个项目可以归到同一工作区，同一路径也能放在不同工作区。每个工作区和项目组合保存独立的布局、打开的标签和当前文件。草稿仅保存在页面内，切换项目前必须保存或明确放弃。

## Agent

先启动服务，再启动 Agent。项目级 `.codex/config.toml` 和 `.mcp.json` 由各自机器配置，已加入 Git 忽略列表。桌面版的 Codex 配置示例如下。请根据实际安装位置修改路径。网页版开发模式可改用本机 Node 和 mcp.js 的绝对路径。

```toml
[mcp_servers.realide]
command = "/Applications/RealIDE.app/Contents/MacOS/RealIDE"
args = ["--mcp"]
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
