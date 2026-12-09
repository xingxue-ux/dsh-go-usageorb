/**
 * dsh-go-usage-orb — host half.
 *
 * Serves one snapshot to the floating orb: the provider budget (Mistral
 * `/v1/billing/budget`) and local token totals folded from session logs.
 * Credentials are resolved through the `credentials` service, never read from
 * a file on disk. Everything stays on this machine.
 */
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

export const name = 'dsh-go-usage-orb'
export const inject = ['webServer']

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const SESSIONS_DIR = path.join(DSH_HOME, 'sessions')
const SESSION_FILE = /^session\..*\.jsonl(\.zstd)?$/
const ROUTE = '/usage-orb/snapshot'
const TTL = 60_000
const KEY_REF = process.env.USAGE_ORB_KEY_REF || 'MISTRAL_API_KEY'
const BASES = (process.env.USAGE_ORB_BASES || 'https://api.mistral.ai,http://127.0.0.1:8788')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

let cache = { at: 0, data: null }
const fileCache = new Map()

function dayKey(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function fmt(n) {
  const v = Number(n) || 0
  if (v < 10000) return String(v)
  if (v < 100000000) return `${(v / 10000).toFixed(v < 100000 ? 1 : 0)}万`
  return `${(v / 100000000).toFixed(1)}亿`
}

async function readKey(ctx) {
  const credentials = ctx.get('credentials')
  if (credentials && typeof credentials.resolve === 'function') {
    try {
      const resolved = await credentials.resolve(KEY_REF)
      if (resolved && typeof resolved.value === 'string' && resolved.value !== '') return resolved.value
    } catch {
      /* 凭据服务不可用时退回环境变量 */
    }
  }
  return process.env[KEY_REF] || ''
}

function pickBudget(raw) {
  const one = (b) => {
    if (!b || typeof b !== 'object') return null
    const pct = Number(b.usage_percentage)
    const initial = Number(b.initial_budget)
    return {
      pct: Number.isFinite(pct) ? Math.round(pct * 10) / 10 : 0,
      budget: Number.isFinite(initial) ? initial : 0,
      currency: typeof b.currency === 'string' ? b.currency : 'USD',
      resetAt: typeof b.reset_at === 'string' ? b.reset_at : '',
      payg: b.payg_enabled === true,
    }
  }
  return { api: one(raw.api_budget), vibe: one(raw.vibe_budget) }
}

async function readBudget(ctx) {
  const key = await readKey(ctx)
  if (!key) return null
  for (const base of BASES) {
    try {
      const res = await fetch(`${base.replace(/\/+$/, '')}/v1/billing/budget`, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) continue
      return pickBudget(await res.json())
    } catch {
      /* 换下一个 base */
    }
  }
  return null
}

async function listSessionFiles() {
  const out = []
  let roots
  try {
    roots = await fsp.readdir(SESSIONS_DIR)
  } catch {
    return out
  }
  for (const name of roots) {
    if (name === '.dsh-go-lifecycle') continue
    const dir = path.join(SESSIONS_DIR, name)
    let entries
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isFile() && SESSION_FILE.test(e.name)) {
        out.push(full)
      } else if (e.isDirectory()) {
        let inner
        try {
          inner = await fsp.readdir(full, { withFileTypes: true })
        } catch {
          continue
        }
        for (const f of inner) {
          if (f.isFile() && SESSION_FILE.test(f.name)) out.push(path.join(full, f.name))
        }
      }
    }
  }
  return out
}

async function parseSession(file) {
  let buf
  try {
    buf = await fsp.readFile(file)
  } catch {
    return null
  }
  let text
  try {
    text = file.endsWith('.zstd') ? zlib.zstdDecompressSync(buf).toString('utf8') : buf.toString('utf8')
  } catch {
    // 正在写入的日志尾部可能还没落好，下次再算。
    return null
  }
  const recs = []
  for (const line of text.split('\n')) {
    if (line === '' || line.charCodeAt(0) !== 123) continue
    let rec
    try {
      rec = JSON.parse(line)
    } catch {
      continue
    }
    if (!rec || rec.type !== 'assistant/message' || !rec.data || !rec.data.usage) continue
    const u = rec.data.usage
    const input = Number(u.inputTokens) || 0
    const output = Number(u.outputTokens) || 0
    const cacheRead = Number(u.cacheReadTokens) || 0
    const total = Number(u.totalTokens) || input + output + cacheRead
    const id = (rec.data.message && rec.data.message.id) || `${file}#${rec.seq}`
    recs.push([String(id), dayKey(Number(rec.time) || Date.now()), total])
  }
  return recs
}

async function readTokens() {
  const files = await listSessionFiles()
  const next = new Map()
  const queue = []
  for (const file of files) {
    let st
    try {
      st = await fsp.stat(file)
    } catch {
      continue
    }
    const sig = `${st.size}:${Math.round(st.mtimeMs)}`
    const hit = fileCache.get(file)
    if (hit && hit.sig === sig) {
      next.set(file, hit)
      continue
    }
    queue.push({ file, sig, prev: hit })
  }
  const worker = async () => {
    for (;;) {
      const job = queue.shift()
      if (!job) return
      const recs = await parseSession(job.file)
      if (recs) next.set(job.file, { sig: job.sig, recs })
      else if (job.prev) next.set(job.file, job.prev)
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  fileCache.clear()
  for (const [k, v] of next) fileCache.set(k, v)

  const seen = new Set()
  const byDay = {}
  for (const rec of next.values()) {
    for (const [id, day, total] of rec.recs) {
      if (seen.has(id)) continue
      seen.add(id)
      byDay[day] = (byDay[day] || 0) + total
    }
  }
  const now = new Date()
  const todayKey = dayKey(now.getTime())
  const monthPrefix = todayKey.slice(0, 7)
  const sum = (pred) => {
    let acc = 0
    for (const [day, total] of Object.entries(byDay)) if (pred(day)) acc += total
    return acc
  }
  const today = sum((d) => d === todayKey)
  const month = sum((d) => d.startsWith(monthPrefix))
  const all = sum(() => true)
  return {
    today,
    month,
    all,
    messages: seen.size,
    todayText: fmt(today),
    monthText: fmt(month),
    allText: fmt(all),
  }
}

async function snapshot(ctx) {
  if (cache.data && Date.now() - cache.at < TTL) return cache.data
  const fresh = await readBudget(ctx)
  const tokens = await readTokens()
  const data = {
    budget: fresh ?? (cache.data ? cache.data.budget : null),
    tokens,
    at: Date.now(),
  }
  cache = { at: Date.now(), data }
  return data
}

export function apply(ctx) {
  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: ROUTE,
      handler: async (req, res) => {
        try {
          const data = await snapshot(ctx)
          res.writeHead(200, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          })
          res.end(JSON.stringify(data))
        } catch {
          res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ budget: null, tokens: null }))
        }
      },
    }),
  )
}
