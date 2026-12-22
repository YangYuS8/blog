---
title: "阿里云轻量 Debian 12 初始化与双层 Swap 调优"
urlSlug: 'aliyun-swas-debian12-init-zram-bbr'
published: 2026-12-22
description: '记录将阿里云轻量应用服务器重装为 Debian 12 后的基线初始化过程：RSA 2048 密钥接入、安全内核升级、ZRAM 与磁盘 Swap 双层优先级配置、TCP BBR 以及 /etc/sysctl.conf 覆盖 drop-in 的踩坑排查。'
image: ''
author: ''
tags: ['Debian', 'Linux', '阿里云', 'ZRAM', 'BBR', '实战记录']
category: 'Linux 与开发环境'
draft: false
lang: 'zh_CN'
---

## 目标

将一台阿里云轻量应用服务器从 Ubuntu 重装为 **Debian GNU/Linux 12 (bookworm)** 后，完成以下基线配置：

1. 使用专用 SSH 密钥免密接入
2. 更新系统、安装常用运维工具并升级安全内核
3. 配置 **ZRAM（高优先级）+ 磁盘 `/swapfile`（低优先级）** 双层 Swap，避免小内存机器 OOM
4. 开启 TCP BBR 拥塞控制并确认重启后持久化生效

## 环境

| 项目 | 规格 / 版本 |
| :--- | :--- |
| 云产品 | 阿里云轻量应用服务器 |
| 操作系统 | Debian GNU/Linux 12 (bookworm)，`x86_64` |
| CPU / 内存 / 系统盘 | 2 核 / `1.6Gi` / `40G`（ext4） |
| 初始内核 | `6.1.0-33-amd64`（`6.1.133-1`） |
| 目标安全内核 | `6.1.0-59-amd64`（`6.1.195-1`） |
| 时区与校时 | `Asia/Shanghai (CST, +0800)`，NTP 已同步 |

> 以下示例统一使用 `<SERVER_IP>` 代替真实公网 IP。

## 一、SSH 免密接入（轻量控制台密钥坑）

阿里云轻量应用服务器控制台的密钥管理有两条容易踩的限制：

- **仅支持 RSA 2048 位 OpenSSH 公钥**，直接粘贴 `ssh-ed25519` 或 RSA 4096 公钥会被拒绝。
- **重置系统会自动解绑原先绑定的密钥对**，需要等 Debian 重装完成后重新绑定。

在本地管理机生成专用 RSA 2048 密钥对：

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
ssh-keygen -t rsa -b 2048 -C "aliyun-swas-ops" -f ~/.ssh/aliyun_swas_rsa -N ""
chmod 600 ~/.ssh/aliyun_swas_rsa
chmod 644 ~/.ssh/aliyun_swas_rsa.pub
```

在 `~/.ssh/config`（权限 `600`）中添加别名：

```ssh-config
Host aliyun-swas
    HostName <SERVER_IP>
    Port 22
    User root
    IdentityFile ~/.ssh/aliyun_swas_rsa
    IdentitiesOnly yes
    ServerAliveInterval 60
    ServerAliveCountMax 3
```

把 `aliyun_swas_rsa.pub` 的单行内容导入轻量控制台「密钥管理 → 导入密钥对」，待系统重置完成后再绑定到实例并确认防火墙已放行 `22/TCP`。随后验证登录：

```bash
ssh -o StrictHostKeyChecking=accept-new -o BatchMode=yes -o ConnectTimeout=10 aliyun-swas \
  'uname -a && free -h && df -h /'
```

## 二、系统更新、基础工具与安全内核升级

### 1. 更新现有包并安装常用工具

这台镜像默认配置了阿里云内网源 `mirrors.cloud.aliyuncs.com`，下载速度很快。执行常规更新并补齐常用运维包：

```bash
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get upgrade -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold"
apt-get install -y --no-install-recommends \
  git htop tmux jq unzip tree ncdu rsync dnsutils ca-certificates gnupg
```

实际升级了 `206` 个包，完成后生成了 `/var/run/reboot-required`（触发包为 `dbus`）。

### 2. 单独安装被保留的安全内核

执行 `apt list --upgradable` 时可以看到 `linux-image-amd64` 被 `apt-get upgrade` 保留未装：

```text
linux-image-amd64/oldstable-security 6.1.195-1 amd64 [upgradable from: 6.1.133-1]
```

原因是新内核需要新增版本化的 `linux-image-6.1.0-59-amd64` 包，普通 `apt-get upgrade` 默认不安装新包。直接显式安装：

```bash
apt-get install -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" linux-image-amd64
```

重启前先核对新内核镜像、`initrd` 和 GRUB 菜单项都已写入，避免重启后起不来：

```bash
ls -la /boot/vmlinuz-6.1.0-59-amd64 /boot/initrd.img-6.1.0-59-amd64
grep -m 3 "6.1.0-59-amd64" /boot/grub/grub.cfg
```

确认无误后再一次性重启（顺带让 `dbus` 更新也生效，避免重启两次）：

```bash
systemd-run --on-active=2s --unit=ops-reboot systemctl reboot
```

## 三、配置双层 Swap（ZRAM + 磁盘兜底）

阿里云轻量控制台对 `<= 4GiB` 的 Linux 实例提供了“内存优化”开关，原理也是通过云助手创建磁盘 Swap 文件并调整 `swappiness`。手动维护双层 Swap 更干净可控，也无需同时开启官方开关（避免重复占盘或覆盖参数）。

这里采用两层缓冲：

| 层级 | 设备 | 大小 | 算法 / 介质 | 优先级 | 作用 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 第 1 层 | `/dev/zram0` | `1024M` | `zstd`（纯内存压缩） | `100` | 内存吃紧时优先在内存内压缩，无云盘 I/O |
| 第 2 层 | `/swapfile` | `2G` | ext4 磁盘文件 | `10` | ZRAM 满后再溢写到硬盘做兜底防 OOM |

### 1. 创建磁盘 `/swapfile`

```bash
fallocate -l 2G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon -p 10 /swapfile
echo "/swapfile none swap sw,pri=10 0 0" >> /etc/fstab
```

### 2. 安装并配置 `systemd-zram-generator`

先确认内核已支持 `zram` 模块（`modinfo zram`），然后安装 `systemd-zram-generator`（不要同时装 `zram-tools`，两者会争夺 `/dev/zram0`）：

```bash
apt-get install -y --no-install-recommends systemd-zram-generator
```

写入 `/etc/systemd/zram-generator.conf`：

```ini
[zram0]
zram-size = 1024
compression-algorithm = zstd
swap-priority = 100
fs-type = swap
```

如果之前已经启用了不带 `pri=` 的 `/swapfile`，**先启动 ZRAM 再短暂重置 `/swapfile` 优先级**，避免系统出现零 Swap 窗口：

```bash
systemctl daemon-reload
systemctl start dev-zram0.swap
swapoff /swapfile && swapon -p 10 /swapfile
```

## 四、开启 TCP BBR 与内核参数持久化

确认 `modinfo tcp_bbr` 可用后，写入开机自动加载模块配置：

```bash
echo "tcp_bbr" > /etc/modules-load.d/bbr.conf
modprobe tcp_bbr
```

写入 `/etc/sysctl.d/99-z-ops-tuning.conf`：

```ini
# Ops baseline tuning: ZRAM + Disk Swap + TCP BBR
vm.swappiness = 30
vm.page-cluster = 0
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
```

这里将 `vm.page-cluster` 设为 `0`（单页换入换出），比磁盘默认的预读更适合纯内存的 ZRAM；`vm.swappiness = 30` 配合高优先级 ZRAM，比纯磁盘 Swap 场景的 `10` 更愿意提前利用内存压缩。

## 踩坑记录：`/etc/sysctl.conf` 覆盖 drop-in

执行 `sysctl --system` 时，Debian 12 会按顺序读取 `/etc/sysctl.d/*.conf`，**最后再读取一次 `/etc/sysctl.conf`**。

这台阿里云 Debian 12 镜像默认在 `/etc/sysctl.conf` 里写入了：

```ini
vm.swappiness = 0
```

如果只往 `/etc/sysctl.d/99-z-ops-tuning.conf` 里写 `vm.swappiness = 30`，会被 `/etc/sysctl.conf` 最后覆盖回 `0`。只注释掉该冲突行（保留阿里云其余网络参数），再重新应用即可：

```bash
sed -i 's/^vm\.swappiness *= *0$/# vm.swappiness = 0  # overridden by \/etc\/sysctl.d\/99-z-ops-tuning.conf/' /etc/sysctl.conf
sysctl --system
```

## 验证结果

逐项检查重启与调优结果：

```bash
uname -a
test -f /var/run/reboot-required && echo "REBOOT_REQUIRED" || echo "no reboot-required"
zramctl
swapon --show
free -h
sysctl vm.swappiness vm.page-cluster net.core.default_qdisc net.ipv4.tcp_congestion_control
lsmod | grep tcp_bbr
timedatectl | grep -E "Time zone|synchronized|NTP"
```

实际验证输出摘要：

- 内核已切换到 `6.1.0-59-amd64`（`Debian 6.1.195-1`），`/var/run/reboot-required` 已清除，无待升级包。
- `zramctl` 显示 `/dev/zram0` 使用 `zstd` 算法、容量 `1G`、`MOUNTPOINT` 为 `[SWAP]`。
- `swapon --show` 显示 `/dev/zram0`（`1024M`、`PRIO 100`）与 `/swapfile`（`2G`、`PRIO 10`），`free -h` 显示总 Swap `3.0Gi`。
- `sysctl` 返回 `vm.swappiness = 30`、`vm.page-cluster = 0`、`net.core.default_qdisc = fq`、`net.ipv4.tcp_congestion_control = bbr`，`lsmod` 已加载 `tcp_bbr`。
- 时区为 `Asia/Shanghai (CST, +0800)`，NTP 为 `active` 且已同步。

## 总结

1. 阿里云轻量应用服务器控制台只接受 **RSA 2048** 公钥，且重置系统后需要重新绑定密钥。
2. Debian `apt-get upgrade` 会保留跨版本的 `linux-image-amd64`，升级安全内核前记得确认 `initrd` 与 GRUB 条目。
3. 小内存机器用 `systemd-zram-generator`（高优先级 `zstd`）叠加磁盘 `/swapfile`（低优先级兜底），比单一磁盘 Swap 或重复开官方“内存优化”更清晰流畅；改 `sysctl` 时注意别让 `/etc/sysctl.conf` 覆盖 drop-in 文件。
