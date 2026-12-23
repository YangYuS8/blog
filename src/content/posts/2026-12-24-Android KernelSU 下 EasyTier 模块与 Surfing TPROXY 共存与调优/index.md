---
title: "Android KernelSU 下 EasyTier 模块与 Surfing TPROXY 共存与调优"
urlSlug: 'android-kernelsu-easytier-surfing-tproxy'
published: 2026-12-24
description: '记录在已 Root 的 Android 设备上同时运行官方 EasyTier Magisk/KernelSU 模块与 Surfing TPROXY 的共存原理与实战调优：剖析 /dev/net/tun 与 ip rule 优先级 98、通过 Surfing gid_list 绕过外层 TPROXY 而不触发 DNS 超时，以及解除模块永久 wake_lock 降低待机耗电。'
image: ''
author: ''
tags: ['EasyTier', 'KernelSU', 'Surfing', 'Android', 'TPROXY', '实战记录']
category: '网络与代理'
draft: false
lang: 'zh_CN'
---

## 目标与结论

在前一篇 [Docker 部署 EasyTier 中继与 Web 控制台实战](/posts/docker-easytier-relay-web-console/) 中，服务端已经跑通；本文补充 Android 平板端的真实落地方案——在 **KernelSU** 下同时运行官方 **`easytier_magisk` 模块** 与 **Surfing 透明代理（TPROXY）**，并解决外层流量绕过、DNS 超时和待机耗电三个实际问题。

结论速览：

- **双模块共存不占 VPN 槽位**：`easytier_magisk` 直接以 Root 创建内核 TUN 网卡，无需经过 Android `VpnService`；虚拟内网（`10.126.126.0/24`）靠 Surfing 默认放行的 `10.0.0.0/8` 和模块插入的 `98: from all lookup main` 路由规则共存。
- **外层流量绕过应走 `gid_list`，不要借用 Clash 的 `0:3005`**：`0:3005` 会同时绕过 `CLASH_DNS_LOCAL`，在无 `/etc/resolv.conf` 的 Android 上触发 `easytier-core` 的 2 秒 DNS 超时；使用 Surfing 的 `gid_list=(65000)` 配合 `busybox setuidgid 0:65000` 可在保留 `redir-host` 快速解析的同时绕过 IPv4/IPv6 `BOX_LOCAL` TPROXY。
- **待机耗电主因是永久唤醒锁**：`easytier-core` 自身 CPU 极低，但官方模块 `service.sh` 开机写入了永不释放的 `PowerManagerService.noSuspend`；面向联机游戏的平板建议注释并立即释放该锁。

## 环境

| 项目 | 配置 / 版本 |
| :--- | :--- |
| Root 与模块框架 | Android + KernelSU |
| EasyTier 模块 | 官方 `easytier_magisk` `v2.6.4`（`/data/adb/modules/easytier_magisk/`） |
| 透明代理模块 | `Surfing` `v7.10.0`（`proxy_method="TPROXY"`，`proxy_mode="blacklist"`） |
| Clash DNS 模式 | `enhanced-mode: redir-host`，监听 `0.0.0.0:1053` |
| Surfing 代理身份 | `box_user_group="root:net_admin"`（`UID 0 / GID 3005`） |
| BusyBox | `/data/adb/ksu/bin/busybox` |

> 文中 `et.example.com`、`<SERVER_IP>`、`<USER>`、`<MACHINE_UUID>`、`android-tablet`、`pc-node`、`my-relay`、`et-hub` 均为脱敏占位符。

## 一、`easytier_magisk` 模块运行机制与接入 Web 控制台

### 1. 启动参数模式与 `command_args`

模块守护脚本 `easytier_core.sh` 支持两种运行模式：

- 存在 `config/command_args` 时，优先走**启动参数模式**（适合接入自建 Web 控制台）；
- 否则读取 `config/config.toml` 走**配置文件模式**。

接自建 Web 控制台时，在 `/data/adb/modules/easytier_magisk/config/command_args` 写入单行参数（固定 `--machine-id` 可避免重启后在控制台里重复生成设备记录）：

```text
--config-server udp://et.example.com:22020/<USER> --machine-id <MACHINE_UUID>
```

如果参数里没写 `--hostname`，`easytier_core.sh` 会自动根据设备品牌和型号补上 `--hostname <BRAND>-<MODEL>`。

### 2. 模块自动完成的两项 Android 适配

直接把 Linux 原生 `easytier-core` 放上 Android 跑不起来，官方 `easytier_core.sh` 脚本里做了两项关键适配：

1. **补齐 `/dev/net/tun` 软链**：Android 默认只有 `/dev/tun`，脚本启动时会创建 `/dev/net/tun -> /dev/tun`。
2. **插入 `lookup main` 策略路由**：检测到缺失时执行 `ip rule add from all lookup main`（本机实际落在优先级 `98`）。没有这条规则，Android 的策略路由不会去查 `main` 表里 `10.126.126.0/24 dev et-hub` 的路由。

### 3. `dev_name` 会真实生效与 `hotspot_iprule.sh` 的小坑

- 因为 `easytier_magisk` 直接使用内核 TUN，而不是 Android 的 `VpnService`，在 Web 控制台里设置的自定义 `dev_name`（如 `et-hub`）**会真实生效**（`ip -brief addr` 显示为 `et-hub`，不是 `tun0`）。
- 需要注意模块自带的 `hotspot_iprule.sh`：`get_et_iface()` 只会从 `config/config.toml` 里解析 `dev_name`，解析不到就回退查找 `tun*`。在 `command_args` 模式下如果使用了非 `tun*` 网卡名，本机通信不受影响，但若需要开启热点/USB 子网转发，记得在 `config.toml` 里同步写一份相同的 `dev_name`。

## 二、与 Surfing TPROXY 共存原理与外层流量隐患

### 1. 为什么虚拟内网 `10.126.126.0/24` 没有被劫持

检查 Surfing 的 `/data/adb/box_bll/scripts/box.config` 可以看到 `ignore_out_list=()` 其实是空的；虚拟内网流量能正常直连 `et-hub`，靠的是两条已有规则：

1. Surfing 的 `intranet` 默认包含 `10.0.0.0/8`，在 `mangle` 表的 `BOX_EXTERNAL` 与 `BOX_LOCAL` 中直接 `-d 10.0.0.0/8 -j RETURN`。
2. EasyTier 模块插入的 `98: from all lookup main` 优先级高于 Surfing 的 `2024` 策略表以及 Android 系统表，`10.126.126.0/24` 直接从 `et-hub` 发出。

### 2. 隐藏问题：`easytier-core` 外层流量仍在进 Clash TPROXY

检查 `iptables -t mangle -S BOX_LOCAL` 可以发现：

- Surfing 在 `BOX_LOCAL` 里只豁免了 `-m owner --uid-owner 0 --gid-owner 3005 -j RETURN`（即 `clash` 自身进程）。
- 而 `easytier-core` 默认以 `uid 0, gid 0` 运行，因此它发往公网中继（`11010/TCP+UDP`）、配置服务器（`22020/UDP`）、STUN 和其他 P2P 节点的外层流量都会被打上 `0x1000000` 标记绕进 Clash TPROXY。
- 在 `log.log` 中也能观察到连向中继 `11010` 和 `22020` 的周期性断连重连记录。

## 三、绕过外层 TPROXY：`0:3005` DNS 踩坑与 `gid_list=(65000)` 正解

### 1. 踩坑：直接用 `0:3005` 会触发 2 秒 DNS 超时

第一反应往往是借用 Surfing 已经豁免的 `0:3005`（`busybox setuidgid 0:3005`）来启动 `easytier-core`。实测虽然能成功创建 `et-hub` 并以 `Uid: 0 / Gid: 3005` 运行，但日志立刻出现持续报错：

```text
connect to peer error dst="udp://et.example.com:11010" ip_version="Both" error=AnyhowError(
    "resolve timeout after 1.999996615s",
)
```

原因很直接：Surfing 的 `nat` 表 `CLASH_DNS_LOCAL` 链**同样**豁免了 `-m owner --uid-owner 0 --gid-owner 3005 -j RETURN`。Android 没有 `/etc/resolv.conf`，一旦绕开 Clash 的本地 `1053` DNS 劫持，`easytier-core` 对 `et.example.com` 的解析就会变慢（连 `22020` 也花约 `5.1s`），直接撞上 `connect to peer` 的 2 秒解析超时阈值。

### 2. 正解：Surfing `gid_list=(65000)` + `busybox setuidgid 0:65000`

核对 `box.iptables` 后发现，Surfing 的 `gid_list` **只会**往 IPv4 和 IPv6 的 `BOX_LOCAL`（TPROXY 流量）写入 `--gid-owner <gid> -j RETURN`，**不会**影响 `CLASH_DNS_LOCAL`。

先确认 Surfing 的 Clash DNS 模式是 `enhanced-mode: redir-host`（直接返回真实 IP，而不是 `198.18.0.0/16` Fake-IP）：

```sh
grep -nE "enhanced-mode|listen:" /data/adb/box_bll/clash/config.yaml
```

> 如果你的 Clash 使用的是 `fake-ip` 模式，记得把中继域名和常用 STUN 域名加入 `fake-ip-filter`，否则 `easytier-core` 绕过 TPROXY 后拿到 Fake-IP 会连不通。

随后按以下两步修改（先备份，出问题随时回滚）：

#### 第一步：在 Surfing 启用 `gid_list=(65000)` 并重建规则

```sh
BCFG=/data/adb/box_bll/scripts/box.config
cp -a "$BCFG" "$BCFG.before_et_gid.bak"
/data/adb/ksu/bin/busybox sed -i 's|^gid_list=.*|gid_list=(65000)|' "$BCFG"
/data/adb/box_bll/scripts/box.iptables renew
```

#### 第二步：让 `easytier_core.sh` 以 `0:65000` 拉起 `easytier-core`

保留 **UID `0`** 可以继续拥有创建 `et-hub` 与配置路由所需的 `CAP_NET_ADMIN`，切换 **GID `65000`** 即可命中 `BOX_LOCAL` 豁免。先备份 `/data/adb/modules/easytier_magisk/easytier_core.sh` 为 `.bak`，再在 `EASYTIER=...` 后增加 `ET_RUNNER` 并将三处启动命令加上 `${ET_RUNNER}`：

```sh
ET_RUNNER=""
for bb in /data/adb/ksu/bin/busybox /data/adb/ap/bin/busybox /data/adb/magisk/busybox; do
    [ -x "$bb" ] && { ET_RUNNER="$bb setuidgid 0:65000"; break; }
done
```

```sh
# 对应原脚本中的启动参数模式与配置文件模式（共 3 处）
TZ=Asia/Shanghai ${ET_RUNNER} "${EASYTIER}" ${FINAL_ARGS} > "${LOG_FILE}" 2>&1 &
TZ=Asia/Shanghai ${ET_RUNNER} "${EASYTIER}" -c "${CONFIG_FILE}" > "${LOG_FILE}" 2>&1 &
TZ=Asia/Shanghai ${ET_RUNNER} "${EASYTIER}" -c "${CONFIG_FILE}" --hostname "${DEVICE_HOSTNAME}" > "${LOG_FILE}" 2>&1 &
```

用 `sh -n /data/adb/modules/easytier_magisk/easytier_core.sh` 检查语法无误后，**必须同时停掉内存里旧的 `easytier_core.sh` 守护循环和 `easytier-core` 进程**，再通过 `busybox setsid` 重新拉起（如果只杀 `easytier-core`，旧守护循环会把它按原来的 `0:0` 拉起来）。

> 回滚方式：还原 `box.config.before_et_gid.bak` 并执行 `box.iptables renew`；还原 `easytier_core.sh.bak` 并重启 `easytier_core.sh`。

## 四、待机耗电排查：解除模块自带的永久 `wake_lock`

实际查看进程累计 CPU 时间后，`easytier-core` 连续运行约 **9.5 小时** 只消耗了 **`2 分 56 秒`** CPU（平均不到 `0.5%`，不到同时间段 `clash` 的一半），所以亮屏联机本身几乎不耗电。

真正容易让平板锁屏后异常掉电的是 `/data/adb/modules/easytier_magisk/service.sh` 里的这行：

```sh
# 防止系统挂起
echo "PowerManagerService.noSuspend" > /sys/power/wake_lock
```

这把内核唤醒锁在开机时加上后**永远不会释放**，会强制阻止系统息屏后进入深度休眠；而且即便后来在 KernelSU 管理器里关掉模块开关，也**不会**主动释放已经锁上的 `noSuspend`。

对于只在亮屏时联机游戏的平板，建议直接注释并即时释放：

```sh
F=/data/adb/modules/easytier_magisk/service.sh
cp -a "$F" "$F.bak"
/data/adb/ksu/bin/busybox sed 's|^[[:space:]]*echo "PowerManagerService.noSuspend" > /sys/power/wake_lock|# &|' "$F.bak" > "$F.tmp" \
  && mv "$F.tmp" "$F" && chmod 755 "$F"
sh -n "$F"
echo "PowerManagerService.noSuspend" > /sys/power/wake_unlock
cat /sys/power/wake_lock
```

另外，因为 `easytier_core.sh` 每 10 秒会检查一次模块目录下的 `disable` 文件，平时不联机时直接在 **KernelSU 管理器 → 模块** 里切换开关即可在 10 秒内**免重启**启停 `easytier-core`。

## 五、验证与升级备忘

### 核对项与实测结果

```sh
# 1. IPv4 与 IPv6 BOX_LOCAL 均应出现 --gid-owner 65000 -j RETURN
iptables -t mangle -S BOX_LOCAL | grep 65000
ip6tables -t mangle -S BOX_LOCAL | grep 65000

# 2. 查看 easytier-core 实际 UID/GID 与网卡状态
for p in /proc/[0-9]*; do
  [ "$(cat "$p/comm" 2>/dev/null)" = "easytier-core" ] || continue
  grep -E '^(Name|Uid|Gid):' "$p/status"
done
ip -brief addr show dev et-hub

# 3. 检查节点连通与唤醒锁状态
/data/adb/modules/easytier_magisk/easytier-cli peer
cat /sys/power/wake_lock
```

实测结果：

- IPv4 和 IPv6 `BOX_LOCAL` 均已生效 `-A BOX_LOCAL -m owner --gid-owner 65000 -j RETURN`。
- `/proc/<pid>/status` 显示 `easytier-core` 为 `Uid: 0`、`Gid: 65000`，`et-hub` 正常持有 `10.126.126.1/24`。
- 启动日志零 DNS 超时，约 `242 ms` 即同时建立 TCP 与 UDP 中继通道，`0.0%` 丢包。
- `/sys/power/wake_lock` 已清空，且 `easytier-core` 全程未中断。
- **关于延迟的实话**：绕过 TPROXY 后，平板到中继的 RTT 约 `68 ms`（对比有线/桌面端 `pc-node` 约 `37 ms`）；同局域网内平板到 `pc-node` 本身也在 `8.6–18.35 ms` 波动。可见剩余差距主要来自平板 Wi-Fi 无线链路和省电抖动，但绕过 TPROXY 确实消除了外层流量经过 Clash 带来的规则干扰与无谓转发。

### 模块升级备忘

以后在 KernelSU 里更新 `easytier_magisk` 模块时，安装包会覆盖 `easytier_core.sh` 和 `service.sh`：

- `Surfing` 侧的 `/data/adb/box_bll/scripts/box.config`（`gid_list=(65000)`）不受影响；
- 升级完成后需要重新补回 **`setuidgid 0:65000`** 和 **注释 `PowerManagerService.noSuspend`** 这两处修改。

## 总结

在 KernelSU 下让 `easytier_magisk` 和 `Surfing` TPROXY 真正稳定共存，需要同时照顾三层：靠 `intranet` + `lookup main` 保护虚拟内网、靠 `gid_list` + `setuidgid`（保留 Clash `redir-host` DNS）让外层流量绕过 TPROXY，以及按设备用途摘掉 `service.sh` 里的永久唤醒锁。
