---
title: "1Panel Caddy 模块化配置与博客自动部署"
urlSlug: '1panel-caddy-modular-config-blog-ci-deploy'
published: 2026-12-22
description: '记录在 1Panel 托管的 Caddy 容器上搭建模块化配置与自动 HTTPS（含 ARI 续签核对），新建低权限 deploy 用户迁移博客 GitHub Actions 自动部署路径，并按实际监听端口收敛防火墙。'
image: ''
author: ''
tags: ['1Panel', 'Caddy', 'Docker', 'GitHub Actions', 'HTTPS', '实战记录']
category: 'DevOps 自动化与工程实践'
draft: false
lang: 'zh_CN'
---

## 目标

服务器重装 Debian 12 并安装 1Panel 后，在不修改 1Panel 托管 `docker-compose.yml` 的前提下完成四件事：

1. 搭建模块化的 Caddy 配置结构（公共片段 + 单站点文件 + 访问日志轮转）
2. 开启 Let's Encrypt 自动 HTTPS 并核对 ARI 自动续签窗口
3. 新建低权限 `deploy` 用户，重新接入博客仓库的 GitHub Actions 自动部署
4. 按实际监听端口收敛阿里云轻量防火墙

## 环境

| 项目 | 配置 / 版本 |
| :--- | :--- |
| 操作系统 | Debian GNU/Linux 12 (bookworm) |
| 管理面板 | 1Panel v2 |
| 反向代理 | `caddy:2.11.9` 容器（`network_mode: host`） |
| 托管站点 | Astro + Pagefind 静态博客 `https://blog.yangyus8.top/` |
| CI / CD | GitHub Actions（`appleboy/ssh-action` + `appleboy/scp-action`） |

> 文中 `<SERVER_IP>`、`<1PANEL_PORT>` 和 `ops@example.com` 均为脱敏占位符。

## 一、理解 1Panel Caddy 挂载目录（不改 `docker-compose.yml`）

1Panel 应用商店安装的 Caddy 默认已经挂好了 4 个目录，直接沿用即可，避免面板升级应用时覆盖自定义 compose 改动：

| 宿主机目录 | 容器内目录 | 用途 |
| :--- | :--- | :--- |
| `/opt/1panel/apps/caddy/caddy/data/conf` | `/etc/caddy` | `Caddyfile` 与模块化子目录 |
| `/opt/1panel/apps/caddy/caddy/data/srv` | `/srv` | 静态站点文件根目录 |
| `/opt/1panel/apps/caddy/caddy/data/data` | `/data` | ACME 证书（`/data/caddy`）与站点访问日志（`/data/logs`） |
| `/opt/1panel/apps/caddy/caddy/data/config` | `/config` | Caddy 自动保存的运行态配置 |

两点取舍：

- **全局运行日志保持输出到 stderr**：不要把全局日志重定向到文件，否则 1Panel 面板里的容器日志界面会变空。
- **单站点访问日志写入 `/data/logs/`**：复用已有的 `/data` 持久化卷并配置轮转。

## 二、搭建模块化 Caddyfile 与博客站点

先创建子目录并备份原始配置：

```bash
BASE=/opt/1panel/apps/caddy/caddy/data
mkdir -p "$BASE/conf/snippets" "$BASE/conf/sites" "$BASE/data/logs"
cp -a "$BASE/conf/Caddyfile" "$BASE/conf/Caddyfile.bak"
```

### 1. 主入口 `conf/Caddyfile`

```text
{
	email ops@example.com
	admin 127.0.0.1:2019
}

import /etc/caddy/snippets/*.caddy
import /etc/caddy/sites/*.caddy
```

### 2. 公共片段 `conf/snippets/common.caddy`

```text
(compress) {
	encode zstd gzip
}

(security_headers) {
	header {
		-Server
		X-Content-Type-Options "nosniff"
		X-Frame-Options "SAMEORIGIN"
		Referrer-Policy "strict-origin-when-cross-origin"
	}
}

# 宿主机路径：/opt/1panel/apps/caddy/caddy/data/data/logs/<name>.log
(site_log) {
	log {
		output file /data/logs/{args[0]}.log {
			roll_size 20mb
			roll_keep 5
			roll_keep_for 336h
		}
		format json
	}
}
```

### 3. 默认兜底站点 `conf/sites/00-default.caddy`

未知 Host 或直接访问 IP 时返回 `404` 并带上基础安全头：

```text
:80 {
	import security_headers
	respond "Not Found" 404
}
```

### 4. 博客站点 `conf/sites/blog.yangyus8.top.caddy`

Astro 构建产出的 `/_astro/*` 资源带内容哈希，适合加 1 年 `immutable` 缓存；另外仓库已通过 `src/pages/posts/[legacy].astro` 生成历史 slug 的静态 301 跳转页面，Caddy 侧无需额外维护旧 URL 重定向表。

```text
blog.yangyus8.top {
	import compress
	import security_headers
	import site_log blog.yangyus8.top

	root * /srv/blog.yangyus8.top

	@immutable path /_astro/*
	header @immutable Cache-Control "public, max-age=31536000, immutable"

	file_server
}
```

### 5. 格式化、校验并热重载

```bash
docker exec caddy caddy fmt --overwrite /etc/caddy/Caddyfile
docker exec caddy caddy fmt --overwrite /etc/caddy/snippets/common.caddy
docker exec caddy caddy fmt --overwrite /etc/caddy/sites/00-default.caddy
docker exec caddy caddy fmt --overwrite /etc/caddy/sites/blog.yangyus8.top.caddy
docker exec caddy caddy validate --config /etc/caddy/Caddyfile
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```

## 三、证书自动签发与 ARI 自动续签核对

一个容易误判的细节：当配置里只有 `:80` 兜底站点时，执行 `caddy adapt` 不会生成 `apps.tls.automation` 段，容易以为全局 `email` 没生效。可以在加入真实域名之前，通过 stdin 做一次干跑验证：

```bash
docker exec -i caddy caddy adapt --adapter caddyfile --config - <<'EOF'
{
	email ops@example.com
	admin 127.0.0.1:2019
}
import /etc/caddy/snippets/*.caddy
app.example.com {
	import compress
	import security_headers
	import site_log app.example.com
	reverse_proxy 127.0.0.1:8080
}
EOF
```

确认输出中包含 `tls.automation.policies` 且 `issuers` 带有配置的邮箱即可。

真实域名 `blog.yangyus8.top.caddy` 热重载后（前提是 A 记录已指向 `<SERVER_IP>` 且放行 `80/TCP`），Caddy 自动完成了：

- 注册 ACME 账户并经 `http-01` 签发 Let's Encrypt 证书（`YE1`，90 天有效期）
- 将证书与私钥持久化到 `/opt/1panel/apps/caddy/caddy/data/data/caddy/certificates/`（权限 `600`）
- 从 Let's Encrypt 拉取 ARI（ACME Renewal Information）续签窗口并排定后台静默续签时间，**不需要额外部署 `certbot`、`acme.sh` 或 cron**

## 四、低权限 `deploy` 用户与 GitHub Actions 迁移

重装前工作流部署在旧 OpenResty 目录 `/opt/1panel/www/sites/blog.yangyus8.top/index`，重装后需要做两件事：改用低权限账号，并把目标路径切换到 Caddy 的 `/srv` 挂载目录。

### 1. 创建专用 `deploy` 用户并授权站点目录

```bash
adduser --disabled-password --gecos "GitHub Actions Deploy" deploy
mkdir -p /home/deploy/.ssh /opt/1panel/apps/caddy/caddy/data/srv/blog.yangyus8.top
chmod 700 /home/deploy/.ssh
chmod 755 /opt/1panel/apps/caddy/caddy/data/srv/blog.yangyus8.top
chown -R deploy:deploy /home/deploy/.ssh /opt/1panel/apps/caddy/caddy/data/srv/blog.yangyus8.top
```

`deploy` 没有密码也没有 `sudo` 权限，仅对博客静态目录有写权限。

### 2. 轮换专用 Ed25519 部署密钥与 Secrets

在本地临时目录生成密钥对，把公钥写入 `/home/deploy/.ssh/authorized_keys`（权限 `600`）并验证免密登录和目录写权限，然后用 `gh secret set` 更新仓库 Secrets，脚本退出时自动删除临时目录：

```bash
TMPDIR=$(mktemp -d)
trap 'rm -rf "$TMPDIR"' EXIT
chmod 700 "$TMPDIR"
ssh-keygen -t ed25519 -C "gh-actions-blog-deploy" -f "$TMPDIR/deploy_ed25519" -N "" >/dev/null
ssh aliyun-swas 'cat > /home/deploy/.ssh/authorized_keys && chmod 600 /home/deploy/.ssh/authorized_keys && chown deploy:deploy /home/deploy/.ssh/authorized_keys' < "$TMPDIR/deploy_ed25519.pub"
ssh -i "$TMPDIR/deploy_ed25519" -o BatchMode=yes -o IdentitiesOnly=yes deploy@<SERVER_IP> \
  'whoami && test -w /opt/1panel/apps/caddy/caddy/data/srv/blog.yangyus8.top && echo DEPLOY_SSH_OK'
gh secret set DEPLOY_USER -R YangYuS8/blog --body "deploy"
gh secret set DEPLOY_SSH_KEY -R YangYuS8/blog < "$TMPDIR/deploy_ed25519"
```

### 3. 更新 `.github/workflows/deploy.yml`

将 `DEPLOY_PATH` 切换为 Caddy 挂载路径：

```diff lang="yaml"
 env:
   DEPLOY_HOST: <SERVER_IP>
-  DEPLOY_PATH: /opt/1panel/www/sites/blog.yangyus8.top/index
+  DEPLOY_PATH: /opt/1panel/apps/caddy/caddy/data/srv/blog.yangyus8.top
```

后续整理仓库时也顺带把工作流中的 `actions/checkout@v4`、`pnpm/action-setup@v4`、`actions/setup-node@v4` 分别升级到了 `@v7`、`@v6`、`@v7`，消除 GitHub Actions 的 Node.js 20 弃用提示。

## 五、阿里云防火墙端口收敛

服务器默认没有启用本地 `ufw`（`INPUT ACCEPT`），外网访问面由阿里云轻量防火墙控制。用 `ss -tulnp` 核对当前监听端口后，防火墙只保留必要项：

| 端口 / 协议 | 对应服务 | 策略 |
| :--- | :--- | :--- |
| `22/TCP` | `sshd` | 保留（GitHub Actions Runner IP 动态，不要锁死单个来源 IP） |
| `80/TCP` | `caddy` | 保留（HTTP 跳 HTTPS 与 ACME `http-01` 验证） |
| `443/TCP` | `caddy` | 保留（HTTPS 访问） |
| `443/UDP` | `caddy` | 可选保留（HTTP/3 QUIC） |
| `<1PANEL_PORT>/TCP` | `1panel-core` | 建议收紧：平时关闭，按需通过 SSH 端口转发或内网组网访问 |
| `5355/TCP & UDP` | `systemd-resolved`（LLMNR） | 禁止对公网放行 |

仅监听在 `127.0.0.1` 的业务容器端口和 Caddy Admin（`2019`）公网本身不可达，无需在防火墙放行。

## 验证结果

- **GitHub Actions 部署**：推送到 `main` 后 `Build And Deploy` 完整跑通，服务器 `/opt/1panel/apps/caddy/caddy/data/srv/blog.yangyus8.top` 已写入 `index.html`、`_astro/`、`pagefind/`、`posts/`、`rss.xml`、`sitemap-index.xml`，属主为 `deploy:deploy`。
- **HTTP → HTTPS 跳转**：`curl -I http://blog.yangyus8.top/` 返回 `308 Permanent Redirect` → `https://blog.yangyus8.top/`。
- **HTTPS 与缓存头**：`curl -I https://blog.yangyus8.top/` 返回 `HTTP/2 200`（TLSv1.3、含 `alt-svc: h3=":443"` 及安全响应头）；`/_astro/` 静态资源返回 `cache-control: public, max-age=31536000, immutable`。
- **证书链校验**：`openssl s_client -connect 127.0.0.1:443 -servername blog.yangyus8.top` 返回 `Verify return code: 0 (ok)`，外网 `curl -vI` 同样显示 `SSL certificate verify ok.`。
  - 注：刚签发证书后的第一次外部请求曾出现一次瞬时校验提示，紧接着复测及后续请求均稳定通过。

## 总结

1. 1Panel 安装的 Caddy 直接在其挂载目录里拆 `snippets/` 和 `sites/`，既整洁又能无缝兼容面板升级与容器日志查看。
2. Caddy 内置 ARI 续签与证书持久化，不需要叠加 `certbot` 或 cron；未配域名时可用 `caddy adapt` 干跑确认 ACME 策略。
3. 给 GitHub Actions 单独建无密码无 `sudo` 的 `deploy` 用户并限定单个站点目录，比直接塞 `root` 密钥安全得多。
