/**
 * tool-everything-search — Everything 索引驱动的本地文件极速搜索工具。
 *
 * 引擎：Everything 官方命令行 es.exe。它与 Everything SDK 走同一条 IPC，
 * 查询 Everything 后台常驻进程已建好的 USN 索引，毫秒级返回，不遍历磁盘。
 *
 * 零 npm 依赖：预设目录解析不到 @deepseek-ai/*，只能使用 Node 内置能力。
 * es.exe 定位顺序：config.esPath → 常见安装目录（PROGRAMFILES[(X86)]\
 * Everything\es.exe）→ PATH（es / es.exe）。es.exe 不在 Everything 安装包
 * 内，需从 voidtools 官网单独下载后放进 Everything 目录。
 *
 * 输出编码：stdout 走 subprocess 的原始 pipe（raw bytes），先按 UTF-8 严格
 * 解码，失败则按 GBK 兜底——两种编码下的中文文件名都不会乱码。
 *
 * 前提：Everything 正在后台运行且已完成索引构建。
 */

/** Cordis 插件名（loader 诊断用）。 */
export const name = 'tool-everything-search'

/** subprocess 负责 spawn，tools 注册表接收模型工具。 */
export const inject = ['subprocess', 'tools']

const DEFAULT_MAX_RESULTS = 100
const DEFAULT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024
const MAX_STDERR_BYTES = 65536
const GRACE_MS = 3000

/** config.esPath + 常见 Everything 安装目录候选。 */
function candidateEsPaths(config) {
  const out = []
  if (typeof config?.esPath === 'string' && config.esPath.length > 0) out.push(config.esPath)
  if (typeof process !== 'undefined') {
    const pf = process.env.PROGRAMFILES
    const pf86 = process.env['PROGRAMFILES(X86)']
    if (pf) out.push(`${pf}\\Everything\\es.exe`)
    if (pf86 && pf86 !== pf) out.push(`${pf86}\\Everything\\es.exe`)
  }
  return out
}

/** 解析 es.exe 的绝对路径；找不到返回 null。 */
async function resolveEs(ctx, config) {
  for (const candidate of candidateEsPaths(config)) {
    try {
      return await ctx.subprocess.resolveExecutable(candidate)
    } catch {
      // 候选不存在，继续下一个。
    }
  }
  for (const bare of ['es', 'es.exe']) {
    try {
      return await ctx.subprocess.resolveExecutable(bare)
    } catch {
      // PATH 上没有，继续。
    }
  }
  return null
}

/** 原始 pipe 收集 + UTF-8/GBK 双编码解码。 */
function decodeText(chunks) {
  const buffer = Buffer.concat(chunks)
  if (buffer.length === 0) return ''
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('gbk').decode(buffer)
  }
}

/** 执行一次 es.exe 调用；stdout 为原始字节解码结果，非零退出不抛错。 */
async function runEs(ctx, esPath, args, exec) {
  const signal = exec?.signal
  const handle = ctx.subprocess.spawn({
    argv: [esPath, ...args],
    stdio: {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: { maxBytes: MAX_STDERR_BYTES },
    },
    ...(signal !== undefined ? { signal } : {}),
    graceMs: GRACE_MS,
  })
  const chunks = []
  let bytes = 0
  let capped = false
  handle.stdout.on('data', (chunk) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    if (capped) return
    const take = Math.min(buf.length, DEFAULT_MAX_OUTPUT_BYTES - bytes)
    if (take > 0) {
      chunks.push(buf.subarray(0, take))
      bytes += take
    }
    if (bytes >= DEFAULT_MAX_OUTPUT_BYTES) capped = true
  })
  let outcome
  try {
    outcome = await handle.done
  } catch (error) {
    throw new Error(`everything_search: es.exe 启动失败: ${String(error)}`)
  }
  let stderr = ''
  try {
    stderr = handle.collected.stderr.readFrom(0).text
  } catch {
    // 部分后端不提供 collected 读取；忽略。
  }
  return { stdout: decodeText(chunks), stderr, exitCode: outcome.exitCode }
}

export function apply(ctx, config) {
  const maxResultsDefault = Number.isSafeInteger(config?.maxResults) && config.maxResults > 0
    ? config.maxResults
    : DEFAULT_MAX_RESULTS

  ctx.effect(() => ctx.tools.register({
    name: 'everything_search',
    description: [
      '通过 Everything 预建索引在本地全盘毫秒级搜索文件名（USN 索引，无需遍历磁盘）。',
      'query 支持 Everything 搜索语法：',
      '  - 通配符：*.pdf、report*、*2024*.xlsx',
      '  - 多关键词：foo bar（AND）；foo|bar（OR）；!foo（排除）',
      '  - 双引号精确短语："project proposal"',
      '  - path: 限定目录：path:C:\\Projects\\ demo；ext: 限定扩展名：ext:png',
      '  - regex: 正则：regex:^test\\d+\\.py$；size:/dm:/dc: 等元数据过滤',
      '返回匹配项的完整路径列表与查询耗时。Everything 未运行或 es.exe 缺失时返回可操作的错误信息。',
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Everything 搜索语法查询串（支持通配符、path:/ext:/regex: 前缀与 ! 排除）。',
        },
        maxResults: {
          type: 'number',
          description: `最多返回条数（默认 ${maxResultsDefault}）。`,
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const esPath = await resolveEs(ctx, config)
      if (esPath === null) {
        throw new Error('everything_search: 找不到 es.exe。请从 https://www.voidtools.com 下载官方命令行工具 es.exe 并放到 Everything 安装目录（或在 preset 配置 esPath 指定路径），然后重试。')
      }
      const maxResults = Number.isSafeInteger(args.maxResults) && args.maxResults > 0
        ? args.maxResults
        : maxResultsDefault
      const started = Date.now()
      const { stdout, stderr, exitCode } = await runEs(
        ctx, esPath, ['-n', String(maxResults), String(args.query)], exec,
      )
      const durationMs = Date.now() - started
      if (exitCode !== 0) {
        const detail = [stdout, stderr].filter((part) => part.length > 0).join('\n')
        throw new Error(`everything_search: es.exe 退出码 ${exitCode}：${(detail || '无输出').slice(0, 2000)}`)
      }
      const paths = stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0)
      return JSON.stringify({
        engine: 'es.exe',
        esPath,
        query: String(args.query),
        count: paths.length,
        durationMs,
        capped: paths.length >= maxResults,
        paths,
      }, null, 2)
    },
  }))

  ctx.effect(() => ctx.tools.register({
    name: 'everything_status',
    description: '诊断本地文件极速搜索的可用性：es.exe 是否找到、Everything 是否在运行（用一次 1 条结果的探测查询验证）、查询耗时。',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      const esPath = await resolveEs(ctx, config)
      if (esPath === null) {
        return 'es.exe: NOT FOUND（请下载后放到 Everything 目录或配置 esPath）'
      }
      const started = Date.now()
      const { stdout, stderr, exitCode } = await runEs(ctx, esPath, ['-n', '1', '*'], exec)
      const durationMs = Date.now() - started
      if (exitCode !== 0) {
        return [
          `es.exe: ${esPath}`,
          `Everything: NOT RESPONDING（退出码 ${exitCode}）`,
          (stderr || stdout).slice(0, 500),
        ].join('\n')
      }
      return [
        `es.exe: ${esPath}`,
        `Everything: RUNNING（探测查询 ${durationMs}ms，索引正常）`,
      ].join('\n')
    },
  }))
}
