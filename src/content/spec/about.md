# About

你好，我是杨与S8。

这个博客用来记录能脱敏、能复现的技术实战和排障过程，从遇到的现象写到最后怎么验证。[个人主站](https://yangyus8.top/)上有我的简介、近期进展和完整开源项目索引，平时的零散想法发在 [X @YangYuS8](https://x.com/YangYuS8)。

## 我在做什么

平时在一个很小的研发团队里做从基础设施到业务应用的全链路交付，哪一环卡住了就补哪一环。

现在投入最多的是内部 AI Agent 共享平台和内容生产工具链，包括图文与视频生成工作台、配套浏览器扩展，以及实时音视频流监控、校验和归档。与此同时，也一直在维护底层的自建基础设施和工程流程：Proxmox / K3s 集群、Terraform 与 Ansible、自建 CI 和基于 Gitea + Argo CD 的 GitOps 发布、Prometheus / Alertmanager / Grafana 监控告警、统一认证（OIDC / Casdoor）、内网访问控制（WireGuard / NetBird）以及数据库异机备份。业务侧还陆续做过私有化交付服务、数据中台和面向企业内网的跨端桌面工具。

语言和栈本身没有执念，基本按问题在 TypeScript（Next.js / React / Svelte）、Go、Python、Rust 和 Shell 之间切换，数据库以 PostgreSQL 为主，桌面端用过 Wails 和 Tauri。

下班后主要写一些自己真的用得上的桌面和命令行工具，偶尔也跨界做点桌面硬件和视觉实验。

## 多 Agent 工程协作

日常工作和个人折腾都已经深度接入多 Agent 协作，从代码实现、PR 评审、线上只读排查到发版验证，甚至把自己的 Android 平板也通过本地 Agent 和 MCP 接进了常用工作流。

协作跑顺的关键在于把边界立住：架构决策（ADR）、仓库约定、自动化门禁和回滚路径都落进文档与脚本，验收时看真实环境的实测结果，不轻信口头汇报。具体实现和并行排查可以交给 Agent，但生产变更授权、数据核验和最终质量判断必须自己把关。

## 个人爱好依旧是 Linux

虽然工作电脑主力是 macOS，但个人长期偏好依旧是 Linux。

Arch / CachyOS 工作站、dotfiles、命令行工具链、systemd、DNS 和路由规则，都是平时最常折腾的东西。我习惯把手里能碰到的设备都摸透：个人电脑、云主机初始化与安全加固、EasyTier / WireGuard 自建组网，以及 Android Root 环境下的模块调优。

所以这个博客里，除了一部分开发和 AI 工作流笔记，占比很高的还是系统维护、网络排障和自托管部署记录。

## 一些公开项目

这里只放几个近期有代表性的公开仓库，完整列表和近期进展放在[主站项目页](https://yangyus8.top/projects/)。

### LWE

投入最久的开源项目，一个用于在 Linux 上浏览、管理和应用 Wallpaper Engine 内容的桌面应用。从应用本身、不同桌面环境兼容性，到 AUR 打包、文档和用户反馈，每一块都能遇到真问题，也都需要长期维护。

::github{repo="YangYuS8/lwe"}

### Monolith CRT

基于 ESP32-S3 的开源桌面示波器与 AI 状态控制台，用参数化建模（build123d）、Blender 渲染和 MicroPython 固件拼出来的一个硬件加视觉实验项目。

::github{repo="YangYuS8/monolith-crt"}

### SteamWrapper

写给自己用的 Windows 桌面小工具，解决汉化版或带自定义启动器的游戏在 Steam 里无法正常统计游玩时长的问题。

::github{repo="YangYuS8/SteamWrapper"}

### RazeRS

用 Rust 写的跨平台用户态 Razer 外设控制实验，尝试绕开厚重的官方驱动，把常用控制做轻。

::github{repo="YangYuS8/razers"}

## 关于这个博客

这个站点基于 Fuwari 定制，目前运行在 Astro 7 + Tailwind CSS v4 + Svelte 5，托管在自建的 1Panel + Caddy 环境，通过 GitHub Actions 自动构建部署。

这里的文章大多来自真实踩坑：某个服务起不来、某条路由回程不对、某个代理规则冲突、或者某个 Agent 工具链突然坏掉。写下来是为了让这些排查过程以后可以被搜索、复现和修正。

如果这些记录能让未来的我少踩一次坑，或者让遇到类似问题的人更快定位方向，那就够了。
