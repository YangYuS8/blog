---
title: "1Panel Fail2ban 排查与 SSH 慢速扫描调优"
urlSlug: '1panel-fail2ban-slow-ssh-scan-tuning'
published: 2026-12-24
description: '排查 1Panel 启用 Fail2ban 后出现 33 次 SSH 认证失败却 0 封禁的原因：定位慢速低频爆破绕过默认 5 分钟窗口、缺少 sendmail 导致 sendmail-whois-lines 报错，并在兼容 1Panel 配置结构的前提下完成长窗口与渐进封禁调优。'
image: ''
author: ''
tags: ['Fail2ban', '1Panel', 'SSH', 'Debian', '故障排查', '安全加固']
category: 'DevOps 自动化与工程实践'
draft: false
lang: 'zh_CN'
---

## 现象

在 1Panel 面板启用 Fail2ban 保护 SSH 后，服务状态为 `active`，`fail2ban-client status sshd` 也已经累计记录了 **`33` 次 SSH 认证失败**，但 **`Total banned` 始终为 `0`**；进一步查看日志还发现一条启动阶段的 `sendmail` 报错。

## 环境

| 项目 | 版本 / 配置 |
| :--- | :--- |
| 操作系统 | Debian GNU/Linux 12 (bookworm) |
| 管理面板 | 1Panel v2 |
| 防爆破组件 | `Fail2Ban v1.0.2` |
| 防火墙后端 | `iptables v1.8.9 (nf_tables)` |
| SSH 日志源 | `/var/log/auth.log`（rsyslog 正常运行） |

> 文中出现的主机名 `<HOSTNAME>` 与扫描源 IP（`203.0.113.10`、`198.51.100.20`、`192.0.2.30` 等 RFC 5737 示例地址）均已脱敏替换。

## 一、排查证据

### 1. 确认日志读取是否正常

Debian 12 最小化镜像默认可能没有 `/var/log/auth.log`，常会导致 Fail2ban 看似运行正常却读不到日志。先看 `sshd` jail 状态：

```bash
systemctl is-active fail2ban
fail2ban-client status sshd
```

返回结果确认 `/var/log/auth.log` 已被正常监听并匹配出失败记录（`Total failed: 33`、`Currently failed: 1`、`Currently banned: 0`、`Total banned: 0`），**排除了日志缺失或需要改用 `backend = systemd` 的常见原因**。

### 2. 检查 1Panel 生成的 `jail.local`

查看 `/etc/fail2ban/jail.local`：

```ini
#DEFAULT-START
[DEFAULT]
bantime = 600
findtime = 300
maxretry = 5
banaction = iptables-allports
action = %(action_mwl)s
#DEFAULT-END

[sshd]
ignoreip = 127.0.0.1/8
enabled = true
filter = sshd
port = 22
maxretry = 5
findtime = 300
bantime = 600
banaction = iptables-allports
action = %(action_mwl)s
logpath = /var/log/auth.log
```

### 3. 检查 `/var/log/fail2ban.log` 里的失败频率与报错

筛选匹配记录（IP 已替换为 RFC 5737 示例地址）：

```text
2026-12-23 23:32:42 [sshd] Found 203.0.113.10
2026-12-23 23:32:44 [sshd] Found 203.0.113.10
2026-12-23 23:51:01 [sshd] Found 203.0.113.10
2026-12-24 00:26:57 [sshd] Found 203.0.113.10
2026-12-24 00:26:59 [sshd] Found 203.0.113.10
2026-12-24 00:44:38 [sshd] Found 203.0.113.10
2026-12-24 00:44:40 [sshd] Found 203.0.113.10
2026-12-24 01:02:22 [sshd] Found 203.0.113.10
2026-12-24 01:20:15 [sshd] Found 203.0.113.10
2026-12-24 01:38:13 [sshd] Found 203.0.113.10
2026-12-24 01:38:15 [sshd] Found 203.0.113.10
2026-12-24 01:56:03 [sshd] Found 203.0.113.10
2026-12-24 01:56:05 [sshd] Found 203.0.113.10
```

其它几个扫描源也呈现类似的低频节奏（例如 `198.51.100.20` 在 `20:17`、`21:20`、`22:23` 各试 2 次，`192.0.2.30` 在 `21:38`、`23:04` 各试 2 次）。

同时检查日志中的 `ERROR`：

```text
2026-12-23 19:38:24,488 fail2ban.utils   [19569]: ERROR   ... -- exec: printf %b "Subject: [Fail2Ban] sshd: started on <HOSTNAME>
2026-12-23 19:38:24,488 fail2ban.utils   [19569]: ERROR   ... -- stderr: '/bin/sh: 8: /usr/sbin/sendmail: not found'
2026-12-23 19:38:24,489 fail2ban.utils   [19569]: ERROR   ... -- returned 127
2026-12-23 19:38:24,489 fail2ban.actions [19569]: ERROR   Failed to start jail 'sshd' action 'sendmail-whois-lines': Error starting action Jail('sshd')/sendmail-whois-lines: 'Script error'
```

## 二、根因分析

1. **慢速扫描绕过默认 5 分钟窗口**：默认 `findtime = 300`（5 分钟）、`maxretry = 5`。`203.0.113.10` 每隔约 18–36 分钟只试 1–2 次，在任何 5 分钟窗口内最多只有 2 次失败，永远凑不够封禁阈值。
2. **默认告警动作依赖未安装的 MTA**：`action = %(action_mwl)s` 会触发 `sendmail-whois-lines` 发送邮件通知，最小化 Debian 系统未安装 `/usr/sbin/sendmail`，导致动作启动报错（退出码 `127`）。
3. **1Panel `jail.local` 的两处兼容约束**：
   - `[sshd]` 段显式重复了 `findtime`、`bantime`、`maxretry`、`banaction`、`action`，**只修改 `[DEFAULT]` 会被 `[sshd]` 覆盖**。
   - 1Panel 会解析 `#DEFAULT-START` / `#DEFAULT-END` 标记和整数秒配置；应保留标记，并使用纯秒数（如 `3600`、`604800`）而非 `1h` / `7d`。

## 三、修复与调优（含备份与回滚）

先备份原始配置：

```bash
cp -a /etc/fail2ban/jail.local /etc/fail2ban/jail.local.bak
```

> 若新配置异常需要回滚，执行 `cp -a /etc/fail2ban/jail.local.bak /etc/fail2ban/jail.local && systemctl restart fail2ban`。

更新 `/etc/fail2ban/jail.local`（同时修改 `[DEFAULT]` 与 `[sshd]`）：

```ini
#DEFAULT-START
[DEFAULT]
bantime = 3600
findtime = 3600
maxretry = 5
banaction = iptables-allports
action = %(action_)s
bantime.increment = true
bantime.maxtime = 604800
#DEFAULT-END

[sshd]
ignoreip = 127.0.0.1/8
enabled = true
filter = sshd
port = 22
maxretry = 5
findtime = 3600
bantime = 3600
banaction = iptables-allports
action = %(action_)s
logpath = /var/log/auth.log
```

关键调整说明：

- **`findtime = 3600`（1 小时窗口）**：按上述慢速扫描节奏，`23:32`（2 次）+ `23:51`（1 次）+ `00:26`（2 次）在 54 分钟内即可累计 5 次并触发封禁；`00:26`–`01:02` 和 `01:02`–`01:56` 同样都会命中。
- **`bantime = 3600` + 渐进封禁**：首次封禁从 10 分钟提高到 1 小时，同时开启 `bantime.increment = true` 与 `bantime.maxtime = 604800`，对重复出现的攻击源逐步加封至最高 7 天。
- **`action = %(action_)s`**：改为纯防火墙封禁，消除缺少 `/usr/sbin/sendmail` 引起的报错。
- **保留 `banaction = iptables-allports`**：按个人偏好保留直接封禁该 IP 全部端口的策略。代价是如果自己常用出口误触发 5 次 SSH 失败，会同时被挡住面板、HTTPS 等所有端口 1 小时；因此需要提前确保 SSH 公钥登录正常，并保留云厂商网页 VNC 控制台作为救急入口。若想只封 SSH 端口，可改为 `iptables-multiport`。

## 四、验证

重启前先做语法校验，确认无误再重启：

```bash
fail2ban-client -t
systemctl restart fail2ban
```

重启后逐项核对生效参数、动作列表与日志：

```bash
systemctl is-active fail2ban
fail2ban-client status sshd
fail2ban-client get sshd findtime
fail2ban-client get sshd bantime
fail2ban-client get sshd maxretry
fail2ban-client get sshd actions
fail2ban-client -d | grep -E "sshd.*(bantime|findtime|maxretry|action|increment)"
tail -n 25 /var/log/fail2ban.log
```

实际验证输出：

- `fail2ban-client -t` 返回 `OK: configuration test is successful`。
- `systemctl is-active fail2ban` 返回 `active`。
- `sshd` 实际参数为 `findtime = 3600`、`bantime = 3600`、`maxretry = 5`、`bantime.increment = True`、`bantime.maxtime = '604800'`（确认已从 `[DEFAULT]` 正常继承到 `sshd`）。
- `fail2ban-client get sshd actions` 仅保留 `iptables-allports`，不再挂载 `sendmail-whois-lines`。
- 重启后的日志零 `ERROR`。需要注意的是，Fail2ban 重启后会从 `/var/log/auth.log` 当前偏移位置继续读取（不会回溯封禁重启前的旧记录），因此计数会从 `0` 重新累计。

## 五、总结与加固边界

这次排查解决的是两个典型默认配置问题：把检测窗口从 5 分钟拉长到 1 小时并开启渐进封禁，以覆盖低频慢速扫描；把告警动作从 `%(action_mwl)s` 改为 `%(action_)s`，消掉无 MTA 环境下的动作报错，同时保留了 1Panel 面板所需的标记与纯秒数格式。

需要记住 Fail2ban 的定位是**降噪与限制爆破速率**：即便把窗口拉长，只要 SSH 仍开放密码登录，分布式低频扫描依然会持续消耗日志和连接资源。确认日常设备都已通过 SSH 公钥稳定登录后，将 `sshd_config` 中的 `PasswordAuthentication` 设为 `no` 才是最彻底的防线。
