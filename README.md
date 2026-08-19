# everything-search-turbo — 本地文件搜索极速版

> Everything 索引驱动的本地文件极速搜索插件，毫秒级全盘文件名定位，无需遍历磁盘。

本插件是 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai) 的 agent preset，通过 Everything 官方命令行工具 `es.exe` 查询其后台进程已建好的 **USN 索引**，在本地全盘毫秒级搜索文件名，配合文件读写、glob/grep 与 Shell 深入处理搜索结果。

## ✨ 特性

- ⚡ **毫秒级全盘搜索** — 走 Everything 预建 USN 索引，不遍历磁盘、不产生 IO 风暴
- 🧩 **零 npm 依赖** — 只用 Node 内置能力（`child_process`/`Buffer`/`TextDecoder`），可在预设目录直接加载
- 🌐 **双编码兜底** — stdout 先按 UTF-8 严格解码、失败回退 GBK，中文文件名不乱码
- 🔌 **es.exe 自动定位** — `config.esPath` → 常见安装目录（`Program Files`）→ PATH，三级兜底
- 🛡️ **健壮性** — 输出字节上限（4 MB）、stderr 截断、非零退出码转可读错误、3s 宽限终止
- 🧰 **两个工具** — `everything_search`（搜索）+ `everything_status`（诊断可用性）

## 📂 目录结构

```
everything-search/
├── agent.cordis.yml            # 预设装配清单（persona、文件工具、shell、计划模式等）
├── preset.yml                  # 预设元数据（名称 / 描述）
└── tool-everything-search.mjs  # 核心工具插件（everything_search + everything_status）
```

## 🔧 前置依赖

1. **Everything**（免费）— https://www.voidtools.com ，安装并保持后台常驻运行
2. **es.exe**（官方命令行工具）— 不在 Everything 安装包内，需从 voidtools 官网单独下载，放到 Everything 安装目录或任意 PATH 目录

## 📦 安装

将本目录复制到 DSH 用户预设目录：

```powershell
# Windows
Copy-Item -Path .\everything-search -Destination "$env:USERPROFILE\.dsh\.agent-presets\" -Recurse
```

在 `agent.cordis.yml` 中把 `esPath` 改成你本机 es.exe 的实际路径（或省略 `config.esPath`，让插件自动探测）：

```yaml
- id: tool-everything-search
  name: ./tool-everything-search.mjs
  config:
    esPath: 'E:\software2\everything\es.exe'
    maxResults: 100
```

## 🚀 使用示例

```text
# 通配符
*.pdf                        # 全盘所有 PDF
report*                      # report 开头的文件
*2024*.xlsx                  # 文件名含 2024 的表格

# 关键词组合
foo bar                      # AND：同时包含
foo|bar                      # OR：任一包含
!tmp                         # 排除 tmp

# 精确短语
"project proposal"           # 完全匹配短语

# 路径 / 扩展名限定
path:C:\Projects\ demo       # 限定目录
ext:png                      # 限定扩展名

# 高级语法
regex:^test\d+\.py$          # 正则
size:>100mb                  # 按大小过滤
dm:today                     # 按修改日期过滤
```

> 完整语法见 [Everything 搜索语法](https://www.voidtools.com/support/everything/searching/)。

## 🩺 诊断

调用 `everything_status` 工具即可检查 es.exe 是否找到、Everything 是否在运行、索引是否正常（一次 1 条结果的探测查询 + 耗时报告）。

## 📜 许可证

[MIT](./LICENSE) © 2026 StaminaMyGo
