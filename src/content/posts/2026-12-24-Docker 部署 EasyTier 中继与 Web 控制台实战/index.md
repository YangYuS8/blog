---
title: "Docker 部署 EasyTier 中继与 Web 控制台实战"
urlSlug: 'docker-easytier-relay-web-console'
published: 2026-12-24
updated: 2026-12-24
description: '记录在阿里云轻量 Debian 12 上用 Docker Compose 部署 EasyTier 私有中继与 Web 控制台（含 1Panel Caddy 自动 HTTPS 反代、禁用公开注册与白名单防蹭网），并整理联机参数、Android Root Surfing 共存及真实踩坑。'
image: ''
author: ''
tags: ['EasyTier', 'Docker', 'Caddy', '1Panel', '异地组网', '实战记录']
category: '网络与代理'
draft: false
lang: 'zh_CN'
---

## 目标与选型结论

在已完成基线初始化和 1Panel Caddy 配置的阿里云轻量 Debian 12 服务器上，部署一套自建 **EasyTier 私有中继 + Web 控制台**，用于跨网络联机游戏和少量设备组网，同时避免中继带宽被蹭用或管理端口暴露在公网。

### 为什么选 EasyTier

在两端都处于 Symmetric NAT 的最坏网络环境下，P2P 打洞并不能保证成功，最终往往要走公网服务器中继。相比 WireGuard 和 Tailscale / Headscale：

- **打洞与兜底一体化**：默认优先尝试 P2P 直连，失败时自动无缝回退到自建中继，支持 TCP/UDP 双通道并按低延迟优先选路。
- **客户端门槛低**：配合 `easytier-web` 控制台可以在网页端集中下发配置，联机朋友无需折腾自建控制面的客户端参数。

## 环境与端口规划

| 项目 | 配置 / 版本 |
| :--- | :--- |
| 操作系统 | Debian GNU/Linux 12 (bookworm)，`x86_64`（2 核 / `1.6Gi`） |
| 容器环境 | Docker Compose `v5.8.1` |
| EasyTier 镜像 | `easytier/easytier:v2.6.4`（`easytier-core 2.6.4-8428a89d` / `easytier-web 2.6.4-8428a89d`） |
| 反向代理 | 1Panel v2 托管 `caddy:2.11.9`（模块化配置） |

> 文中 `<SERVER_IP>`、`et.example.com`、`my-game-net`、`my-relay`、`<NETWORK_SECRET>`、`tablet-node`、`pc-node`、`et-hub` 均为脱敏占位符；DNS 需提前将 `et.example.com` 的 A 记录指向 `<SERVER_IP>`。

### 端口暴露边界

| 端口 / 协议 | 监听地址 | 放行范围 | 用途 |
| :--- | :--- | :--- | :--- |
| `11010/TCP+UDP` | `0.0.0.0` / `[::]` | 公网防火墙放行 | EasyTier 节点互联与中继转发 |
| `22020/UDP` | `0.0.0.0` | 公网防火墙放行 | Web 控制台配置下发（config-server） |
| `443/TCP` | `0.0.0.0` / `[::]` | 公网防火墙放行 | Caddy 自动 HTTPS 反代控制台 |
| `15888/TCP` | `127.0.0.1` | 仅本机回环 | `easytier-cli` 本地 RPC 管理端口 |
| `11211/TCP` | `127.0.0.1` | 仅本机回环 | Web 控制台 API 与前端静态资源 |

## 一、目录准备与中继配置 `config.toml`

先建立独立目录，把持久化数据库目录权限收紧为 `700`：

```bash
mkdir -p /opt/easytier/web-data
chmod 700 /opt/easytier/web-data
```

创建 `/opt/easytier/config.toml` 并设置权限 `600`：

```toml
hostname = "my-relay"
instance_name = "game-relay"
listeners = [
  "tcp://0.0.0.0:11010",
  "udp://0.0.0.0:11010",
]
mapped_listeners = [
  "tcp://et.example.com:11010",
  "udp://et.example.com:11010",
]

[network_identity]
network_name = "my-game-net"
network_secret = "<NETWORK_SECRET>"

[flags]
no_tun = true
private_mode = true
relay_network_whitelist = "my-game-net"
multi_thread = true

[console_logger]
level = "info"
```

```bash
chmod 600 /opt/easytier/config.toml
```

几个关键字段的作用：

- `no_tun = true`：服务端只做中继转发，不创建虚拟网卡，也不分配虚拟 IP。
- `private_mode = true`：拒绝不同网络密钥或未授权的节点接入。
- `relay_network_whitelist = "my-game-net"`：仅允许转发指定名称的网络流量，防止中继被第三方蹭带宽（注意不要留空，见下文踩坑记录）。
- `mapped_listeners`：显式通告外部域名监听地址，便于节点稳定连接。

## 二、Docker Compose 部署中继与 Web 控制台

使用同一个 `easytier/easytier:v2.6.4` 镜像拉起两个容器：中继节点 `easytier` 和内嵌前端的控制台 `easytier-web`。编写 `/opt/easytier/docker-compose.yml`：

```yaml
services:
  easytier:
    image: easytier/easytier:v2.6.4
    container_name: easytier
    restart: unless-stopped
    network_mode: host
    environment:
      - TZ=Asia/Shanghai
    volumes:
      - ./config.toml:/etc/easytier/config.toml:ro
    command:
      - -c
      - /etc/easytier/config.toml
      - --rpc-portal
      - 127.0.0.1:15888
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"

  easytier-web:
    image: easytier/easytier:v2.6.4
    container_name: easytier-web
    restart: unless-stopped
    network_mode: host
    environment:
      - TZ=Asia/Shanghai
    volumes:
      - ./web-data:/data
    entrypoint: ["/sbin/tini", "--", "easytier-web-embed"]
    command:
      - --db
      - /data/et.db
      - --console-log-level
      - info
      - --config-server-port
      - "22020"
      - --config-server-protocol
      - udp
      - --api-server-addr
      - 127.0.0.1
      - --web-server-addr
      - 127.0.0.1
      - --api-server-port
      - "11211"
      - --api-host
      - https://et.example.com
      - --disable-registration
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
```

> 首次部署时先**不要**加 `--disable-registration`；启动并完成反代后，打开 `https://et.example.com/` 注册完自己的管理员账号，再补回 `--disable-registration` 并重建 `easytier-web` 容器。

启动（或修改后应用）服务：

```bash
cd /opt/easytier
docker compose up -d
```

若仅补加了 `--disable-registration` 锁定注册：

```bash
cd /opt/easytier
docker compose up -d easytier-web
```

`network_mode: host` 避免容器 NAT 多一层端口映射影响打洞与 UDP 性能；同时给 `json-file` 日志加上 `max-size: "10m"` / `max-file: "3"` 轮转，防止小盘机器被日志撑满。

## 三、复用 1Panel 模块化 Caddy 配置 HTTPS 反代

沿用 1Panel Caddy 的模块化站点目录，新建 `/opt/1panel/apps/caddy/caddy/data/conf/sites/et.example.com.caddy`：

```text
et.example.com {
	import compress
	import security_headers
	import site_log et.example.com

	reverse_proxy 127.0.0.1:11211
}
```

校验并热重载配置（Caddy 会自动申请并续签 Let's Encrypt 证书）：

```bash
docker exec caddy caddy validate --config /etc/caddy/Caddyfile
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```

## 四、客户端联机参数与 Android Root（Surfing）共存

客户端配置服务器地址填入 `udp://et.example.com:22020`，设备注册上线后即可在 `https://et.example.com/` 网页端统一维护组网参数。

### 联机游戏推荐参数

| 配置项 | 建议值 | 说明 |
| :--- | :--- | :--- |
| 静态 IP（关闭 DHCP） | `10.126.126.1/24`、`10.126.126.2/24` | 联机直连填固定 IP，避免重启漂移 |
| 对端地址 `peer_urls` | `udp://et.example.com:11010` + `tcp://et.example.com:11010` | 通道会显示 `tcp,udp`，自动优先低延迟并由 TCP 兜底 |
| `latency_first` | 开启（`true`） | 优先选择低延迟路径，适合实时联机 |
| `enable_private_mode` | 开启（`true`） | 与服务端一致，仅允许同密钥节点加入 |
| `multi_thread` | 开启（`true`） | 提升多线程转发效率 |
| `no_tun` | 关闭（`false`） | 客户端需要创建虚拟网卡供游戏通信 |
| `enable_magic_dns` | 关闭（`false`） | 走固定 IP 联机时无需接管系统 DNS |
| `enable_udp_broadcast_relay` | 按需开启 | 直连 IP 联机可保持关闭；依赖局域网自动搜房间的游戏再打开 |
| `dev_name` | 如 `et-hub` | 在 Windows 及 Android Root 模块下均会生效；普通安卓 App（`VpnService`）会忽略该项 |
| `mtu` | 留空 | 加密模式下由内核自动选用默认 `1360` |

### Android Root + Surfing 透明代理共存

在已 Root 的 Android 设备上，可以直接刷入官方 **`easytier_magisk` 模块**（支持 Magisk / KernelSU / APatch）与 **Surfing 透明代理（TPROXY）** 并行运行：两边都不占用 Android 的 `VpnService` 槽位，虚拟内网（`10.126.126.0/24`）依赖 Surfing 默认放行的 `10.0.0.0/8` 与模块插入的 `lookup main` 策略路由共存，自定义 `dev_name` 也会直接生效在内核 TUN 网卡上。

关于 `easytier_magisk` 的外层流量绕过（`gid_list` 避免撞上 `0:3005` 的 DNS 超时）、`command_args` 模式及解除永久 `wake_lock` 省电调优，见后续专文：[Android KernelSU 下 EasyTier 模块与 Surfing TPROXY 共存与调优](/posts/android-kernelsu-easytier-surfing-tproxy/)。

## 五、验证

依次核对监听边界、HTTPS 反代响应、节点连通性和资源占用：

```bash
# 1. 确认 15888 与 11211 仅监听 127.0.0.1
ss -tulnp | grep -E '11010|22020|15888|11211'

# 2. 确认 HTTPS 控制台与 API 元数据正常返回
curl -fsSI https://et.example.com/
curl -fsS https://et.example.com/api_meta.js

# 3. 查看已连接节点、路由与容器内存占用
docker exec easytier easytier-cli peer
docker exec easytier easytier-cli route
docker stats --no-stream easytier easytier-web
```

实际验证结果：

- `11010/TCP+UDP` 与 `22020/UDP` 正常对外监听，`15888/TCP` 与 `11211/TCP` 严格限定在 `127.0.0.1`。
- `https://et.example.com/` 返回 `HTTP/2 200`，`api_meta.js` 返回 `{"api_host":"https://et.example.com/"}`。
- 两台测试节点（`tablet-node` 分配 `10.126.126.1/24`、`pc-node` 分配 `10.126.126.2/24`）均在线且 `0.0%` 丢包，通道显示 `tcp,udp`。
- 轻量服务器下资源占用很低：`easytier` 约 `57 MiB`，`easytier-web` 约 `78 MiB`。

## 六、实操踩坑记录

1. **`relay_network_whitelist = ""` 会拒绝中继本地网络**：把白名单写成空字符串并不会“只放行自己”，而是直接拒绝转发，包括 `config.toml` 里配置的同一个网络。必须显式填成与 `network_name` 一致的值（如 `"my-game-net"`）。
2. **`easytier-web-embed` 只传 `--api-server-addr 127.0.0.1` 不够**：内嵌前端静态服务的监听地址是独立参数，不加 `--web-server-addr 127.0.0.1` 时仍会绑定到 `0.0.0.0:11211`。两个参数需要同时设为 `127.0.0.1`。
3. **注册完忘记关闭公开注册**：部署完控制台后如果不立即补加 `--disable-registration` 并重建容器，任何拿到域名的人都可以注册账号并接入你的配置服务。
4. **中文输入法全角符号混入配置**：填写 `network_secret` 或 `hostname` 时，全角 `＠`、`－` 肉眼不易察觉，但会导致认证失败或节点名异常，务必核对为半角 ASCII 字符。
5. **MTU 界面默认值与内核默认值不一致**：查看 `easytier-core --help` 可见原文：`default is 1380 for non-encryption, 1360 for encryption`。部分 Web 界面输入框会显示或预填 `1380`，而默认开启加密时留空才会让内核自动采用 `1360`，减少不必要的 UDP 分片。
6. **客户端混用开发版与正式版**：本次实测 `pc-node` 运行 `2.7.2` 开发版（nightly）与 `2.6.4` 正式版服务端/平板互通正常（`0.0%` 丢包），但后续若遇到协议兼容类怪问题，优先把所有节点对齐到同一正式版本排查。

## 总结

这套方案在小内存（`1.6Gi`）轻量服务器上常驻内存约 `135 MiB`，公网仅暴露 `11010/TCP+UDP`、`22020/UDP` 和既有 Caddy 的 `443/TCP`，同时靠 `private_mode`、`relay_network_whitelist` 和 `--disable-registration` 挡掉了蹭网与未授权注册。后续如果有依赖局域网广播搜房间的游戏，直接在控制台按设备开启 `enable_udp_broadcast_relay` 即可。
