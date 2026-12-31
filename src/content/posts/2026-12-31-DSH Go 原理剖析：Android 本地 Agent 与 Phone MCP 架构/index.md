---
title: "DSH Go 原理剖析：Android 本地 Agent 与 Phone MCP 架构"
urlSlug: 'dsh-go-android-local-agent-phone-mcp-architecture'
published: 2026-12-31
description: '结合 ccch1mneyyy/dsh-Go 的公开架构文档与源码，以及一台 Android 16 平板的实机诊断记录，用通俗方式拆解 DSH Go 如何在手机本地跑起 Ubuntu/Node Agent、把系统能力接成 Phone MCP，以及无障碍操控与 android_shell 的权限边界。'
image: ''
author: ''
tags: ['DSH Go', 'AI Agent', 'MCP', 'Android', 'tawcroot', '架构解析']
category: 'AI Agent 工作流'
draft: false
lang: 'zh_CN'
---

在 Android 平板上把 AI Agent 和系统底层完全打通之后，我回头核对了一下整条链路，发现其实很容易把两件事混在一起：哪些是 **[DSH Go](https://github.com/ccch1mneyyy/dsh-Go)**（`ccch1mneyyy/dsh-Go`，AGPL-3.0）自己已经做好了，哪些是我后来用 KernelSU 和 Shizuku 接上去的。

这篇先单独拆解 `DSH Go` 本身的设计。依据来自它的公开文档、Android 宿主源码，以及一台 Android 16（SDK 36，`arm64-v8a`）平板的实机诊断日志。先放整体结论，它主要解决了三件事：

1. **在 Android 里跑起完整 Linux 环境**：靠 `tawcroot`（失败时退回 PRoot），在 App 私有目录里启动 Ubuntu 24.04 + Node.js 24，再拉起本地 `dsh web` 服务。
2. **让容器里的 AI 能安全调用手机能力**：每次启动动态写入三个小文件，经本机抽象 Unix Socket 把 Android 原生能力接成 `phone` MCP，不用重打包整个系统镜像。
3. **把“点界面”和“跑系统命令”彻底拆开**：无障碍操作走 `SafetyGate` 规则门控，`android_shell` 则是单独开关、单独确认、权限互不继承的独立通道。

## 一张图看懂分层

```text
聊天界面 (Flutter)
        │
        ▼  应用内通道 (dsh/*)
Android 原生宿主 (Kotlin: DshFlutterEngine)
   ├── 1. 拉起本地 Linux 环境 (tawcroot / PRoot 回退)
   │        └── Ubuntu 24.04.5 + Node 24.22.3 + dsh web (127.0.0.1:3080)
   │             ├── 挂入 /sdcard 等目录，随 Wi-Fi 自动同步 DNS
   │             └── 启动时挂载 phone.patch.yml
   │
   └── 2. 监听本机抽象 Socket: @dsh-app.phone.<nonce>
            ▲
            │  relay.cjs (stdio ⇄ Socket 转发)
            ▼
       PhoneCore / SafetyGate
         ├── 无障碍操控  PhoneA11yService（读屏、点击、输入、悬浮条）
         ├── 后台虚拟屏  Android 14+ 不打扰模式（可选）
         └── 系统命令    PhoneAndroidShell（独立开关，走 Shizuku / ADB）
```

> 文中 `<nonce>` 是脱敏占位符；架构与类路径均对应 `ccch1mneyyy/dsh-Go` 公开仓库。

## 一、怎么在没 Root 的 Android 上跑起 Ubuntu 和 Node？

### 1. 应用自带分层运行时，升级不覆盖工具

按常理，Android 并不是标准 Linux 发行版，直接装 Node.js 和各种命令行工具很麻烦。`DSH Go`（`v2.3.3`）的做法是内置一份 `Ubuntu 24.04.5` 基础镜像（压缩约 `201 MB`，解压约 `943 MB`），里面打包好了 `Node 24.22.3`、`pnpm 11.28.5` 和 `dsh 0.3.0-rc.2`。

升级 App 时，它只替换自己托管的运行时层（引擎、Node、pnpm 和桥接脚本），平时在容器里装的 `apt`、`npm`、`pip` 工具以及 `/root/workspace` 都会保留。

### 2. 为什么默认用 `tawcroot` 而不是 PRoot？

在没 Root 的手机上不能直接 `chroot`，传统方案一般用 PRoot 拦系统调用来“骗过” Linux 程序，让它以为自己跑在标准 Ubuntu 里；但 Node.js 启动和读写大量小文件时，PRoot 的性能损耗会比较明显。

实机诊断里，`DSH Go` 默认启用的是 **`tawcroot`**（打包为 `libtawcroot.so`）。它基于开源项目 [wmww/tawc](https://github.com/wmww/tawc) 的 C 代码编译（针对 Android API 29 并叠加了少量绑定挂载与共享内存适配），思路和 PRoot 一样是在用户态做路径和系统调用虚拟化，但整体更轻量、启动更快。如果某台机型上 `tawcroot` 遇到启动故障，它会自动保留兼容路径回退到内置 `PRoot`（`5.1.107.105`），诊断页里也可以手动关掉做对照排查。

### 3. 目录挂载、DNS 同步和 `.l2s` 硬链接目录

为了让容器内的工具用起来更像一台正常的开发机，宿主在启动时会顺手做好三件事：

- **目录互通**：把平板的 `/storage/emulated/0` 挂到容器内 `/sdcard`，同时挂入 `/system`、`/apex`、`/proc`、`/sys` 和 `/dev/shm`（并给 `/sys/fs/selinux` 挂一个空目录，避免 Linux 程序误判）。
- **DNS 自动跟随**：监听平板的网络切换，自动把当前 Wi-Fi 的 DNS 写进容器 `/etc/resolv.conf`（也能在诊断页手动指定最多 3 个 DNS）。随后在本地 `127.0.0.1:3080` 启动 `dsh web`。
- **注意 `/root/.l2s` 目录**：PRoot 和 `tawcroot` 在 Android 文件系统上都靠 `/root/.l2s` 来模拟 Linux 硬链接，清理空间时不能删或改名它；另外在容器里用 `pnpm` 装依赖如果遇到硬链接报错，加上 `--config.package-import-method=copy` 改用复制模式即可。

## 二、容器里的 AI 怎么“摸到” Android 系统？

本地容器和 Android 原生世界其实是隔开的——Ubuntu 里的 Node 进程本身既不能读 Android 屏幕，也不能调系统服务。如果每次改个手机工具都要重新打包 900 MB 多的 rootfs，维护起来太笨重了。

`DSH Go`（`PhoneGuest.kt`）的做法非常巧：**每次正常启动引擎时，现场往容器里写三个小文件**：

| 容器内路径 | 权限 / 形式 | 通俗作用 |
| :--- | :--- | :--- |
| `/opt/dsh-app/phone/relay.cjs` | 轻量 Node 脚本 | 纯“传话筒”，只负责把标准输入输出和本机 Socket 对接起来，不写死工具列表 |
| `/opt/dsh-app/phone/phone.patch.yml` | `--patch` 配置补丁 | 启动 `dsh web` 时叠加加载，把 `phone` 注册为根级 MCP 服务，让所有对话预设直接拿到 `mcp__phone__*` 工具 |
| `/var/lib/dsh-app/phone/bridge.json` | `0600` | 记录这一次启动的随机抽象 Socket 名（`@dsh-app.phone.<nonce>`）和令牌 |

可以这么理解：`relay.cjs` 像一根临时网线，`phone.patch.yml` 负责给 AI 插上网线，`bridge.json` 就是这次通话的门牌号和暗号。

这样做带来的好处很直接：

- **不暴露网络端口**：走的是带随机后缀和令牌的本机抽象 Unix Socket，不开额外 TCP 端口。
- **改工具不用重做镜像**：App 升级后重启一次引擎，新工具契约就跟着生效。
- **安全模式能干净摘除**：安全模式直接不加载 `phone.patch.yml` 并删掉 `bridge.json`；正常模式下即便关掉「手机操控」总开关，桥接也只留一个只读的 `diagnostics` 诊断入口，操控和命令调用都会被原生层拦下来。

## 三、AI 怎么安全地看屏幕、点按钮？

### 1. 无障碍服务（`PhoneA11yService`）

打开系统无障碍后，`DSH Go` 就能拿到当前页面的控件树（`screen`），执行点击、输入、滚动、按键和打开应用。

对于一连串确定性动作，它还提供了一个有界的 `run` 批量执行接口：可以写简单的后置检查（`expect`）、跳过不存在的弹窗（`optional`）和列表翻页收集（`collect`），但它刻意没做成任意脚本语言或死循环，降低失控风险。任务运行时顶部会有悬浮控制条（胶囊 / 卡片 / 小球），随时能暂停、插话或停止，熄屏也会自动中止。

### 2. `SafetyGate`：把“AI 可能犯错”当成前提

让模型直接操作手机，最怕被网页或聊天记录里的文字误导，或者手滑误点付款。`SafetyGate` 里有几条硬规则：

- **屏幕内容只当数据，不当授权**：界面文字、截图和应用列表不能用来绕过确认。
- **敏感场景默认交还本人**：银行和支付类 App 默认「不碰」，微信等通讯软件默认每步确认，密码、验证码、付款和系统设置默认停下来等本人操作（`handoff`）。
- **看不清控件就必须逐次问**：哪怕手动开了「始终免确认」，只要当前页面读不到控件树、只能靠截图坐标去点按或滑动，依然要人工点一次确认。

此外，在 Android 14（API 34+）上还可选「不打扰模式」（后台虚拟屏），支持由用户显式选择 `shizuku`、`sui`、`root` 或自配对 `adb` 通道来建屏，避免抢占主屏。

## 四、`android_shell`：和“点屏幕”彻底隔离的命令行通道

除了点界面，`DSH Go`（`PhoneAndroidShell.kt`）还留了一条 `android_shell` 通道，用来跑**非交互式的原生 Android `sh` 命令**。它和容器里的 Ubuntu `bash` 没有任何继承关系（工作目录、环境变量、`PATH` 都是分开的）。

为了防止一条命令把系统改坏，它加了四道硬约束：

1. **默认关闭，通道不由模型选**：必须在 App 设置里手动打开并指定通道（`Shizuku`、`自连 ADB` 或可选的 `Root` 插件），模型传参数时没法自己切通道。
2. **命令与资源有边界**：自动拒绝隐藏控制符和双向覆盖字符（防止确认框里看到的命令和实际执行的文本视觉不一致）；单条命令上限 `2048` 字节，超时 `30s`（最长 `60s`），输出最多返回 `64 KiB`，不支持交互终端或持久后台任务。
3. **免确认规则互不继承**：屏幕操作的「始终允许」和「本任务免确认」对 `android_shell` 完全无效。确认弹窗会明明白白列出**通道名、实际 `UID` 和完整命令**；即使选了「本轮允许」，底层也是按 `android-shell:<backend>:<uid>` 记录的——换个通道、换个 UID 或者开新一轮对话，之前的授权立刻作废。
4. **未 Root 设备的权限上限**：普通设备上靠无线调试自连 ADB 或无线模式 Shizuku 接入，拿到的都是 `uid=2000 (shell)`——能查 `settings`、`pm`、`dumpsys`，但碰不到 `/data/adb/`、KernelSU 模块或 `iptables`。

## 五、能力归属速查

把上面四层放在一张表里，哪些功能是 `DSH Go` 自带的、哪些要靠系统开关或外部 Root 就一目了然了：

| 能力 | 归属 | 默认权限 / 边界 |
| :--- | :--- | :--- |
| 本地 Ubuntu + Node + `dsh web`（`tawcroot` / PRoot） | `DSH Go` 原生实现 | 仅在 App 私有目录运行，挂载 `/sdcard` |
| `@dsh-app.phone.<nonce>` MCP 桥接与 `diagnostics` | `DSH Go` 原生实现 | 仅本机抽象 Socket + 一次性令牌 |
| 读屏、点击、输入与 `SafetyGate` 门控 | `DSH Go` 原生实现 + 手动开启无障碍 | 受应用名单、硬规则与确认卡约束 |
| `android_shell` 框架与 Shizuku / ADB 适配 | `DSH Go` 原生实现 + 手动显式开启 | 默认关闭；普通设备上限 `uid=2000 (shell)` |
| 免无线调试常驻 + `uid=0` 管底层模块 | 外部 Root 环境（如 KernelSU + Root 启动 Shizuku） | 需自行搭建，同样受确认卡逐次约束 |

把整条链路拆到这一层，边界就很清楚了：`DSH Go` 负责的是“在手机本地跑起 Agent 环境 + 用可审计的方式把系统能力接进来”，默认权限安全克制，上限停在 `uid=2000`。要想再往前一步，让平板在不开无线调试的前提下常驻并能排查 `/data/adb/`、网络模块和 `iptables`，才轮到 KernelSU 和 Root 模式的 Shizuku 出场——具体的配置过程和踩坑记录放在配套的实战篇里单独写。
