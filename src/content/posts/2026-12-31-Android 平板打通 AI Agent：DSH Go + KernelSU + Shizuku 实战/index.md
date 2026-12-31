---
title: "Android 平板打通 AI Agent：DSH Go + KernelSU + Shizuku 实战"
urlSlug: 'android-dsh-go-kernelsu-shizuku-root-agent'
published: 2026-12-31
description: '记录在已 Root 的 Android 16 平板上将 DSH Go 原生能力与 KernelSU、Root 模式 Shizuku 串联的完整配置过程，划清 App 原生能力与手动提权边界，分析 Shizuku 现状与 Sui 取舍，并用实测结果验证全链路控制与安全门控。'
image: ''
author: ''
tags: ['DSH Go', 'AI Agent', 'KernelSU', 'Shizuku', 'Android', '实战记录']
category: 'AI Agent 工作流'
draft: false
lang: 'zh_CN'
---

## 目标与结论

在一台已刷入 KernelSU 的 Android 16（SDK 36，`arm64-v8a`）平板上，通过 **[DSH Go](https://github.com/ccch1mneyyy/dsh-Go) + KernelSU + Root 模式 Shizuku** 打通三条链路：本地 Ubuntu/Node 研发与运维环境、无障碍 UI 操控，以及经原生确认门控的 **`uid=0` Android 原生 Shell**——让平板自己既能维护云服务器与博客，也能直接排查和调优本机的 KernelSU 模块。

本文是配套实战篇：关于 `DSH Go` 自身的容器、MCP 桥接与安全门控原理见 [DSH Go 原理剖析：Android 本地 Agent 与 Phone MCP 架构](/posts/dsh-go-android-local-agent-phone-mcp-architecture/)；打通后实际完成的网络模块排障案例见 [Android KernelSU 下 EasyTier 模块与 Surfing TPROXY 共存与调优](/posts/android-kernelsu-easytier-surfing-tproxy/)。

## 先划清边界：哪些是 `DSH Go` 自带，哪些是自己接上去的

| 层级 | 具体内容 | 归属 |
| :--- | :--- | :--- |
| 本地容器与 MCP 桥接 | `tawcroot` 运行 Ubuntu 24.04 + Node 24 + `dsh web`（`:3080`）、挂载 `/sdcard`、同步 DNS、`@dsh-app.phone.<nonce>` 桥接、`PhoneA11yService`、`SafetyGate`、`android_shell` 的 Shizuku/ADB 适配 | **`DSH Go` 原生实现** |
| 系统与 App 常规开关 | 电池优化白名单、通知权限、在系统无障碍开启 `PhoneA11yService`、在 `DSH Go` 内开启 `android_shell` 并绑定 Shizuku | **手动开启的常规权限** |
| **Root 提权常驻链路** | **KernelSU 超级用户授权 + Root 模式启动 Shizuku**（开机自动常驻，无需无线调试，让 `android_shell` 从 `uid=2000` 提升至 `uid=0`） | **平板侧额外搭建** |

## 环境

| 项目 | 版本 / 说明 |
| :--- | :--- |
| 设备系统 | Android 16（SDK 36，`arm64-v8a`）平板 |
| Agent 客户端 | `DSH Go` `v2.3.3`（内置 `Ubuntu 24.04.5`、`Node 24.22.3`、`tawcroot`） |
| Root 框架 | KernelSU（日常另有 `Surfing`、`easytier_magisk` 等模块，非连接必需） |
| 权限桥接 | `Shizuku`（`moe.shizuku.privileged.api`，官方 `v13.6.0`） |

> 文中敏感路径、随机数、机型、服务器 IP 与无关个人应用信息均已脱敏省略。

## 一、配置 `DSH Go` 基础运行与 UI 操控层

1. **后台保活与通知**：将 `DSH Go` 加入系统电池优化白名单，关闭流量节省并开启通知权限（否则后台确认卡和任务完成提醒会被系统拦住）。
2. **启用手机操控与无障碍**：打开 `DSH Go` 的 `设置 › 手机操控`，阅读说明后开启总开关，再到系统无障碍设置中启用 `PhoneA11yService`（「DSH 手机操控」）。如果是侧载安装的 APK，系统若置灰开关，需要先在应用信息右上角允许「受限制的设置」。

## 二、配置 KernelSU 与 Root 模式 Shizuku（打通 `uid=0`）

1. **核对 KernelSU 设置**：
   - 保持开启「传统 SU 命令支持」；
   - 保持关闭「限制 Shell 仅可通过 ADB 获取 Root」（无需开启 `ADB Root`）；
   - 在 **超级用户** 列表中给 **`Shizuku`（`moe.shizuku.privileged.api`）** 和 **`Shell`（`com.android.shell`）** 授予 Root 权限。
2. **安装并以 Root 模式启动 Shizuku**：
   - 安装官方 GitHub Release 的 `Shizuku`（`v13.6.0`），打开后点击 **「启动（已 Root 设备）」**。
   - 这种方式由 KernelSU 直接拉起 `shizuku_server`（`root` 身份），开机后自动常驻，不需要每次重启或换 Wi-Fi 后重新配对无线调试。

## 三、在 `DSH Go` 中开启并绑定 `android_shell`

这里是配置时最容易误以为“已经好了”的一步：

> **给 KernelSU 里的 `Shell` 开了 Root ≠ `DSH Go` 的 `android_shell` 已开启。** 在 App 设置里没有单独打开总开关之前，调用 `android_shell` 只会返回 `errorCode: "disabled"`。

完整步骤：

1. 进入 `DSH Go` 的 **`设置 › 手机操控 › 更多设置 › Android Shell`**；
2. 阅读风险说明后开启开关；
3. 执行通道选择 **Shizuku**，在系统弹出的 Shizuku 授权框中点击允许。

### 每次弹窗确认的核对习惯

- `android_shell` 在 `UID 0` 下拥有完整系统读写权限，而且屏幕操作的免确认规则对它无效。每次放行前核对三件事：**通道为 `shizuku`、身份为 `UID 0`、完整命令无副作用**。
- 修改 `/data/adb/` 等模块脚本前，先备份 `.bak` 并做 `sh -n` 语法校验。
- 命令的标准输出会直接返回给当前模型，因此不要执行会打印私钥、Token 或 Cookie 的命令。

## 四、全链路验证与实际收益

通过只读诊断与 `android_shell` 逐项验证：

```sh
id
settings get secure enabled_accessibility_services
printf "adb_wifi_enabled="; settings get global adb_wifi_enabled
ps -ef | grep -iE "shizuku|adbd" | grep -v grep
dumpsys deviceidle whitelist | grep -i "dsh_app"
```

实测结果：

- `android_shell`（`backend: shizuku`）返回 `uid=0(root) gid=0(root) groups=0(root) context=u:r:ksu:s0`；
- `enabled_accessibility_services` 确认 `io.github.ccch1mneyyy.dsh_app/...PhoneA11yService` 已连接；
- `adb_wifi_enabled=0`，证明整条链路**完全不依赖无线调试**；
- `shizuku_server` 以 `root` 身份常驻后台（开机后紧随 `adbd` 启动）；
- `deviceidle whitelist` 确认 `dsh_app` 已加入电池优化白名单；
- `diagnostics` 摘要确认 `tawcroot` 引擎运行中、`phone.bridgeListening: true`、`a11y.serviceConnected: true`（平板上也没有额外开启 `sshd`）。

这套打通后的闭环已经直接派上了用场：之前正是通过它定位出 `easytier_magisk` 外层流量经过 Surfing TPROXY 与 `0:3005` DNS 超时问题，最终用 `gid_list=(65000)` + `busybox setuidgid 0:65000` 解决，并注释释放了模块 `service.sh` 里的永久 `PowerManagerService.noSuspend` 唤醒锁。

## 五、为什么选 Root 模式 Shizuku，而不是无线调试或 Sui？

1. **Shizuku 与 KernelSU 不是二选一**：KernelSU 负责内核级 Root 与模块管理；Shizuku 是给 App 提供的标准权限代理接口。现代 App 为了兼容非 Root 设备，往往只对接 Shizuku 或自连 ADB，而不是直接裸调各家 `su`。
2. **关于 Shizuku 维护放缓的实际情况**：`RikkaApps/Shizuku` 并未归档（archived），但更新节奏确实明显放慢（正式版停在 2025 年 5 月的 `v13.6.0`），因此在 Android 15/16 上无线调试配对更容易遇到断连，社区也衍生出了 `Shizuku-Next`、`thedjchi` 版等 Fork。不过**走 KernelSU Root 模式启动时，完全绕开了无线调试配对和断连问题**，官方 `v13.6.0` 依然足够稳定。
3. **为什么不直接上 Sui**：同门模块 `Sui` 能免装 Shizuku App 提供同样 API，但官方 `Sui` 更新同样偏慢，且强依赖 Zygisk 注入框架；如果你本身只想稳妥地给 `DSH Go` 提供一条 `uid=0` 通道，独立装一个 Root 模式 Shizuku 更简单直观、故障面更小。
4. **备选退路**：若不想安装 Shizuku，也可以使用 `DSH Go` 内置的「自连 ADB」（上限 `uid=2000`）或可选的原生 Root 通道。

## 六、安全边界与随时撤销方式

这套三层结构的好处是每一层都可以独立关闭，互不拖累：

| 想收回的能力 | 操作位置 | 生效范围 |
| :--- | :--- | :--- |
| 停掉原生命令执行 | `DSH Go › 设置 › 手机操控 › 更多设置 › Android Shell` 关闭开关 | 立即拒绝所有 `android_shell` 调用 |
| 收回 Root 权限 | `KernelSU › 超级用户` 取消 `Shizuku` / `Shell` 授权 | 立即切断 `uid=0` 通道 |
| 停掉 UI 读屏与操控 | 系统无障碍设置关闭 `PhoneA11yService`（或关闭 `DSH Go` 手机操控总开关） | 仅保留本地 Linux 容器与只读诊断 |

## 总结

整套方案把职责分得很干净：`DSH Go` 负责移动端本地 Linux 容器、MCP 桥接与 `SafetyGate` 审批门控；`KernelSU + Root 模式 Shizuku` 负责提供免无线调试、可开机常驻、且随时可一键撤销的 `uid=0` 通道。两层叠加之后，平板既能像开发机一样运行容器与 SSH 运维云端，也能在安全确认的前提下直接排查和调优 Android 底层模块。
