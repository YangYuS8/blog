---
title: "DSH Go 原理剖析：Android 本地 Agent 与 Phone MCP 架构"
urlSlug: 'dsh-go-android-local-agent-phone-mcp-architecture'
published: 2026-12-31
description: '结合 ccch1mneyyy/dsh-Go 的公开文档与 Android 宿主源码，以及 Android 16 平板的实机诊断记录，梳理 DSH Go 在本地运行 Ubuntu/Node Agent、动态注入 Phone MCP，以及无障碍操控与 android_shell 的权限边界。'
image: ''
author: ''
tags: ['DSH Go', 'AI Agent', 'MCP', 'Android', 'tawcroot', '架构解析']
category: 'AI Agent 工作流'
draft: false
lang: 'zh_CN'
---

在已 Root 的 Android 平板上接入本地 AI Agent 时，整条链路往往混着两部分能力：一部分是 [DSH Go](https://github.com/ccch1mneyyy/dsh-Go)（AGPL-3.0）原生提供的运行环境和系统桥接，另一部分是系统侧用 KernelSU、Shizuku 额外接出来的 Root 通道。

本文只梳理 DSH Go 原生负责的这一段，依据是项目公开文档、Android 宿主源码，以及一台 Android 16（`arm64-v8a`）平板上 `v2.3.3` 版本的实机诊断记录。它在 Android 上分成四段：本地 Linux 运行环境、进程间 `phone` MCP 桥接、无障碍界面操控，以及独立的 `android_shell` 命令通道。

```text
Flutter 界面 (app/lib)
  └── Android 原生宿主 (DshFlutterEngine)
        ├── 本地容器：tawcroot (PRoot 回退) -> Ubuntu 24.04.5 + Node 24.22.3 + dsh web (127.0.0.1:3080)
        └── 本机抽象 Socket (@dsh-app.phone.<nonce>) <- relay.cjs <- phone.patch.yml
              ├── PhoneA11yService / SafetyGate（无障碍读屏与操控）
              ├── 后台虚拟屏（Android 14+ 可选）
              └── PhoneAndroidShell（独立开关，Shizuku / ADB / 可选 Root）
```

文中 `<nonce>` 是脱敏占位符，源码与文档路径均对应 `ccch1mneyyy/dsh-Go` 的 `main` 分支。

## 本地 Linux 环境：tawcroot 与 PRoot

Android 应用默认不能调用 `chroot`，也没法直接安装和运行标准 Linux 发行版里的 Node.js 工具链。DSH Go 的做法是在安装包里内置一份 `Ubuntu 24.04.5` 根文件系统（压缩约 201 MB，解压约 943 MB），包含 `Node 24.22.3`、`pnpm 11.28.5` 和 `dsh 0.3.0-rc.2`，解压在应用私有目录中运行。应用升级引擎时只替换自己管理的运行时目录，容器内自行安装的 `apt`、`npm`、`pip` 工具和 `/root/workspace` 会保留。

在未 Root 的设备上运行这套根文件系统，DSH Go 默认使用打包为 `libtawcroot.so` 的 `tawcroot`，其源码来自 [wmww/tawc](https://github.com/wmww/tawc)。它在用户态拦截路径访问和系统调用，让容器里的程序按标准 Linux 路径工作，开销低于传统 PRoot。如果设备遇到启动器故障，应用会回退到内置的 `PRoot`（`5.1.107.105`），诊断页里也可以手动关闭 `tawcroot` 做对照。

启动容器时，Android 宿主会把 `/storage/emulated/0` 绑定挂载到容器内的 `/sdcard`，并挂入 `/storage`、`/system`、`/apex`、`/proc`、`/sys` 和 `/dev/shm`（同时用空目录覆盖 `/sys/fs/selinux`）。宿主还会监听平板网络变化，把当前 DNS 写入容器的 `/etc/resolv.conf`，也支持在诊断页手动指定最多 3 个 DNS。环境就绪后，容器在本地 `127.0.0.1:3080` 启动 `dsh web`。

使用中有一处容易忽略的细节：`tawcroot` 和 `PRoot` 都在用户态模拟 Linux 硬链接，实际文件存放在 `/root/.l2s`。清理磁盘时不能删除或重命名这个目录；容器内用 `pnpm` 安装依赖遇到硬链接报错时，可以加上 `--config.package-import-method=copy`。

## 进程间桥接：动态注入 Phone MCP

容器里的 Agent 运行在 Ubuntu 用户态，无法直接调用 Android 的无障碍服务或系统接口。DSH Go 没有把手机操控写死在静态镜像里，而是由 [`PhoneGuest.kt`](https://github.com/ccch1mneyyy/dsh-Go/blob/main/app/android/app/src/main/kotlin/io/github/ccch1mneyyy/dsh_app/phone/PhoneGuest.kt) 在每次正常启动引擎时，往容器里写入三个运行时文件：

| 容器内路径 | 权限 / 类型 | 作用 |
| --- | --- | --- |
| `/opt/dsh-app/phone/relay.cjs` | Node 转发脚本 | 负责 stdio 与本机桥接 Socket 之间的透传，不包含工具定义 |
| `/opt/dsh-app/phone/phone.patch.yml` | `--patch` 配置补丁 | 启动 `dsh web` 时叠加加载，将 `phone` 注册为根级 MCP 服务 |
| `/var/lib/dsh-app/phone/bridge.json` | `0600` | 保存本次启动的抽象 Unix Socket 名称与鉴权令牌 |

加载 `phone.patch.yml` 后，对话里的 Agent 预设会自动继承 `mcp__phone__*` 这组工具。Android 宿主侧只监听带随机后缀的本机抽象 Unix Socket（`@dsh-app.phone.<nonce>`），不额外暴露 TCP 端口。

进入安全模式时，宿主不传入 `phone.patch.yml`，并删除 `bridge.json`。正常模式下即使关闭「手机操控」总开关，桥接仍会保留只读的 `diagnostics` 诊断工具，其他操控和命令请求都在原生层直接拒绝。

## 无障碍操控与 SafetyGate 边界

在系统设置中开启 `PhoneA11yService` 后，DSH Go 可以读取当前界面的控件树（`screen`），执行点击、输入、滚动、按键和应用启动。对于目标明确的多步操作，[phone-runtime.md](https://github.com/ccch1mneyyy/dsh-Go/blob/main/docs/design/phone-runtime.md) 定义了有界的 `run` 计划，支持后置条件校验（`expect`）、跳过不存在的可选弹窗（`optional`）以及列表翻页收集（`collect`），不提供通用脚本语言或任意循环。任务运行时屏幕顶部会显示悬浮控制条，可以随时暂停或停止，熄屏也会中止当前任务。

安全限制由 `SafetyGate` 模块统一执行。屏幕文字、截图和应用列表只被当作数据，不能构成授权。银行与支付类应用默认列入「不碰」名单，微信等通讯软件默认每步确认，密码、验证码、付款和系统设置页面默认暂停并交还用户手动操作（`handoff`）。即便放宽了普通确认策略，只要目标页面读不到控件树、只能依据截图坐标发起点按或滑动，依然需要逐次确认。

Android 14（API 34）及以上还可选「不打扰模式」（后台虚拟屏），在设置中显式选择 `shizuku`、`sui`、`root` 或自配对 `adb` 通道后，可在后台虚拟屏里打开应用而不抢占主屏，具体约定见 [phone-control.md](https://github.com/ccch1mneyyy/dsh-Go/blob/main/docs/design/phone-control.md)。

## 独立的 android_shell 通道

除了界面操作，DSH Go 在 [`PhoneAndroidShell.kt`](https://github.com/ccch1mneyyy/dsh-Go/blob/main/app/android/app/src/main/kotlin/io/github/ccch1mneyyy/dsh_app/phone/PhoneAndroidShell.kt) 中单独实现了一条 `android_shell` 通道，用于在原生 Android 的 `sh` 里执行非交互命令。它和容器中的 Ubuntu `bash` 完全隔离，不继承容器的工作目录、环境变量或 `PATH`。

这条通道默认关闭，必须在应用设置里单独开启并选定后端（`Shizuku`、自连 ADB，或启用 Root 插件后的 Root 通道）；模型调用工具时只能传命令文本和超时时间，不能自行指定后端。参数校验会拒绝隐藏控制符和双向覆盖字符，命令上限为 2048 个 UTF-8 字节，默认超时 30 秒（上限 60 秒），合并文本输出超过 64 KiB 会截断，不支持交互终端或持久后台任务。

它的授权与界面操作互相独立：屏幕操作的「本任务免确认」和「始终允许」对 `android_shell` 不生效。确认弹窗会完整列出当前通道、实际 `UID` 和待执行命令；即便选择「本轮允许」，内部授权键也绑定在 `android-shell:<backend>:<uid>` 上，更换通道、变化 UID 或进入下一轮对话后都会失效。

在未 Root 的设备上，通过无线调试自连 ADB 或无线模式启动的 Shizuku 接入时，`android_shell` 的身份上限是 `uid=2000`（`shell`）。它可以执行 `settings`、`pm`、`dumpsys` 等常规系统查询，但无法读写 `/data/adb/`、管理内核模块或调整 `iptables`。

## 能力边界

| 能力 | 归属 | 默认权限 / 边界 |
| --- | --- | --- |
| 本地 Ubuntu + Node + `dsh web`（`tawcroot` / PRoot） | DSH Go 原生实现 | 应用私有目录运行，挂载 `/sdcard` |
| `@dsh-app.phone.<nonce>` MCP 桥接与 `diagnostics` | DSH Go 原生实现 | 本机抽象 Socket + 一次性令牌 |
| 读屏、点按、输入与 `SafetyGate` 限制 | DSH Go 原生实现 + 开启无障碍 | 受应用名单、硬规则与确认卡约束 |
| `android_shell` 框架与 Shizuku / ADB 适配 | DSH Go 原生实现 + 单独开启 | 默认关闭；未 Root 上限 `uid=2000` |
| 免无线调试常驻与 `uid=0` 底层运维 | 外部 Root 环境（KernelSU + Root 模式 Shizuku） | 系统侧额外配置，同样经原生确认卡放行 |

拆到这一层，DSH Go 在平板方案里的分工就比较明确：本地 Ubuntu 环境、`phone` MCP 桥接、无障碍与 `SafetyGate` 限制，以及 `android_shell` 的审批框架都由应用本身提供，默认权限止步在 `uid=2000`。如何在已 Root 的平板上用 KernelSU 和 Root 模式 Shizuku 把同一条通道接到 `uid=0`，同时避开无线调试配对，属于系统侧的额外配置，另写一篇记录。
