# Markdown 扩展语法参考

本文汇总本仓库 `astro.config.mjs` 与 `src/plugins/` 实际启用的自定义 Markdown 语法，供写作与 AI Agent 参考（原 Fuwari 模板示例目录 `docs/posts/` 已归并至本文件）。

## 图片与封面路径

| 写法 | 解析位置 |
| :--- | :--- |
| `./cover.png` | 当前文章目录（`src/content/posts/<文章目录>/cover.png`） |
| `/cover.png` | `public/` 目录（`public/cover.png`） |
| `https://example.com/a.png` | 外部 URL |

Frontmatter 中的 `image` 字段遵循相同规则。新增或移动本地图片后需核对文件名大小写与实际渲染。

## 提示块（Admonitions）

支持 5 种类型：`note`、`tip`、`important`、`warning`、`caution`。两种写法等效：

### Directive 语法

```markdown
:::note
需要注意的补充信息。
:::

:::tip[自定义标题]
支持自定义标题。
:::
```

### GitHub Alert 语法

```markdown
> [!NOTE]
> 说明信息。

> [!TIP]
> 实用建议。

> [!IMPORTANT]
> 关键前提。

> [!WARNING]
> 潜在风险。

> [!CAUTION]
> 危险操作警示。
```

## GitHub 仓库卡片

页面加载时通过 GitHub API 动态拉取仓库信息：

```markdown
::github{repo="YangYuS8/blog"}
```

## 隐藏文本（Spoiler）

行内隐藏内容，内部支持基础 Markdown 语法：

```markdown
这里有一段 :spoiler[隐藏内容，支持 **加粗**] 文字。
```

## Expressive Code 代码块增强

已启用插件：`collapsible-sections`、`line-numbers`、`language-badge`、`custom-copy-button`。

全局默认行为（见 `astro.config.mjs`）：
- 默认开启自动换行（`wrap: true`）。
- `shellsession` 语言默认关闭行号（`showLineNumbers: false`）。
- 主题固定为深色（`github-dark`），部分颜色由站点样式覆盖。

### 标题与框架类型

````markdown
```ts title="src/config.ts"
console.log("带文件标题的编辑器框")
```

```bash
echo "无标题的终端框"
```

```powershell title="PowerShell"
Write-Output "带标题的终端框"
```

```sh frame="none"
echo "无外框"
```

```ps frame="code" title="profile.ps1"
# 强制使用代码框而非终端框
```
````

### 行高亮、标记与 Diff

````markdown
```js {1,4,7-8} del={2} ins={3-4}
// 行号高亮、删除线、新增线
```

```diff lang="js"
  function demo() {
-   console.log("old")
+   console.log("new")
  }
```

```js "高亮文本" ins="新增文本" del="删除文本"
// 支持行内文本、正则（如 /ye[sp]/）与转义斜杠（如 /\/ho.*\//）
```
````

### 折叠区块、行号与换行

````markdown
```js collapse={1-5,12-14}
// 折叠指定行区间
```

```js showLineNumbers startLineNumber=5
// 开启行号并指定起始行号
```

```js showLineNumbers=false wrap=false
// 单块关闭行号与自动换行
```
````

### 终端 ANSI 彩色输出

````markdown
```ansi
\u001b[32mOK\u001b[0m
```
````

## 数学公式（KaTeX）

已启用 `remark-math` + `rehype-katex`：

```markdown
行内公式：$E = mc^2$

块级公式：
$$
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
$$
```

## 视频嵌入

直接使用标准 `<iframe>` 标签：

```html
<iframe width="100%" height="468" src="//player.bilibili.com/player.html?bvid=BVxxxxxxxxx&p=1" scrolling="no" frameborder="0" allowfullscreen="true"></iframe>
```

## RSS 渲染降级说明

`src/pages/rss.xml.ts` 使用独立的 `markdown-it` + `sanitize-html`（仅放行基础标签与 `img`）生成 RSS 内容，**不会**渲染：
- Astro 自定义指令（`:::note`、`::github{...}`、`:spoiler[...]`）
- KaTeX 公式排版
- `<iframe>` 视频嵌入
- Expressive Code 行高亮 / 折叠 / 标题属性

因此**关键命令、结论和链接不要只放在自定义组件或 `<iframe>` 里**，确保退化为纯文本或基础 Markdown 时仍可读。
