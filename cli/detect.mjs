#!/usr/bin/env node
// ship detect — deterministic launch-readiness rules. No LLM, no API key, no dependencies.
// Works out of the box: `npx ship-without-me detect` figures out what to check on its own.

import { readFileSync, existsSync, readdirSync, lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, extname, relative } from 'node:path'
import { execFileSync } from 'node:child_process'
import { checkSecretsInFile, checkTenantFromRequest, checkSecurityHeaders, isEnvTemplateFile } from './rules/security.mjs'
import { checkAccessibility } from './rules/accessibility.mjs'
import { formatSarif, formatGithub } from './formatters/output.mjs'
import { loadConfig } from './core/config.mjs'

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const argv = process.argv.slice(2)
const flag = (n, d = null) => {
  const i = argv.indexOf(`--${n}`)
  if (i === -1) return d
  const v = argv[i + 1]
  return !v || v.startsWith('--') ? true : v
}
const allowedFlags = new Set(['--dir', '--json', '--strict', '--rules', '--url', '--plain', '--changed', '--base', '--profile', '--max-depth', '--format', '--sarif', '--approve', '--version', '--help', '-h'])
const unknownFlag = argv.find(a => a.startsWith('-') && !allowedFlags.has(a))
if (unknownFlag) { console.error(`ship: unknown option ${unknownFlag}`); process.exit(2) }
const outputFormat = flag('format', 'text')
if (!['text', 'json', 'sarif', 'github'].includes(outputFormat)) { console.error('ship: invalid output format'); process.exit(2) }
const JSON_OUT = !!flag('json') || outputFormat === 'json'
const ONLY = flag('rules')
const ROOT = String(flag('dir', process.cwd()))
const { config, error: configError } = loadConfig(ROOT)
if (configError) { console.error(`ship: ${configError}`); process.exit(2) }
const profile = flag('profile', config.profile)
if (!['spike', 'standard', 'strict'].includes(profile)) { console.error('ship: invalid profile'); process.exit(2) }
const STRICT = !!flag('strict') || profile === 'strict'
const depthFlag = flag('max-depth', config.maxDepth)
const MAX_DEPTH = depthFlag === true ? NaN : Number(depthFlag)
if (!Number.isInteger(MAX_DEPTH) || MAX_DEPTH < 1) { console.error('ship: --max-depth must be a positive integer'); process.exit(2) }
const isIgnored = p => config.ignore.some(prefix => p === prefix || p.startsWith(prefix.replace(/\/+$/, '') + '/'))

const findings = []
const add = (rule, level, msg, where = '', line) =>
  findings.push({ rule, level, msg, where, line })

// ── waivers ────────────────────────────────────────────────────────────────
// Syntax, written broken so this file does not waive its own checks:
//   <!-- ship + "-disable" + " <rule-id>: reason" -->     in HTML
//   //   ship + "-disable" + " <rule-id>: reason"         in JS/TS/Go
//   #    ship + "-disable" + " <rule-id>: reason"         in Python/Ruby
// A waiver is an ANNOTATION, so it must sit in a comment of that file's language.
// Fetched HTML and `.html` honour only `<!-- -->` — `#`, `//`, `/*`, and a JSDoc `*`
// in page prose are data, never a waiver. In JS, `//` and `/*` must start a line
// (optional whitespace); `#` is not a JS comment. The id is validated against the
// real rule set before it is honoured.
const WAIVER_HTML  = /<!--[^\n]*?ship-disable\s+([a-z][a-z0-9-]*)\s*:\s*([^\n>*]+)/gi
const WAIVER_SLASH = /(?:^|\n)\s*(?:\/\/|\/\*)[^\n]*?ship-disable\s+([a-z][a-z0-9-]*)\s*:\s*([^\n>*]+)/gi
const WAIVER_STAR  = /(?:^|\n)\s*\*\s*ship-disable\s+([a-z][a-z0-9-]*)\s*:\s*([^\n>*]+)/gi
const WAIVER_HASH  = /(?:^|\n)\s*#[^\n]*?ship-disable\s+([a-z][a-z0-9-]*)\s*:\s*([^\n>*]+)/gi
const WAIVERS_FOR = {
  html:   [WAIVER_HTML],
  slash:  [WAIVER_SLASH, WAIVER_STAR],
  hash:   [WAIVER_HASH],
  markup: [WAIVER_HTML, WAIVER_SLASH, WAIVER_STAR],
}
const waiverKind = ext => {
  if (ext === '.html') return 'html'
  if (ext === '.py' || ext === '.rb') return 'hash'
  if (ext === '.vue' || ext === '.svelte') return 'markup'
  if (CODE_EXT.has(ext)) return 'slash'
  return null
}
const waivedRaw = new Map()
// Mask quoted code before looking for comment markers. In particular, a `//` at the
// beginning of a line inside a multiline template string is data, not a waiver.
// This deliberately errs toward not honoring a waiver when lexical context is unclear.
const maskCodeStrings = text => {
  let state = 'code', escaped = false, out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1]
    if (state === 'line') {
      out += c
      if (c === '\n') state = 'code'
    } else if (state === 'block') {
      out += c
      if (c === '*' && n === '/') { out += n; i++; state = 'code' }
    } else if (state !== 'code') {
      out += c === '\n' ? '\n' : ' '
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === state) state = 'code'
      else if (c === '\n' && state !== '`') state = 'code'
    } else if (c === '/' && n === '/') {
      out += '//'; i++; state = 'line'
    } else if (c === '/' && n === '*') {
      out += '/*'; i++; state = 'block'
    } else if (c === '"' || c === "'" || c === '`') {
      state = c; out += ' '
    } else out += c
  }
  return out
}
const collectWaivers = (text, where, kind) => {
  if (kind === 'slash') text = maskCodeStrings(text)
  for (const re of (WAIVERS_FOR[kind] || [])) {
    re.lastIndex = 0
    for (const m of text.matchAll(re)) {
      const list = waivedRaw.get(m[1]) || []
      list.push({ reason: m[2].trim(), where })
      waivedRaw.set(m[1], list)
    }
  }
}

// ── repo discovery ─────────────────────────────────────────────────────────
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.venv', '__pycache__', '.ship', '.agents'])
const walk = (dir, out = [], depth = 0) => {
  if (depth > MAX_DEPTH) return out
  let entries
  try { entries = readdirSync(dir) } catch { return out }
  for (const e of entries) {
    if (SKIP.has(e) || e.startsWith('.DS')) continue
    const p = join(dir, e)
    if (isIgnored(relative(ROOT, p).replace(/\\/g, '/'))) continue
    let st
    try { st = lstatSync(p) } catch { continue }
    // Never follow symlinks outside the project or into a cycle.
    if (st.isSymbolicLink()) continue
    if (st.isDirectory()) walk(p, out, depth + 1)
    else if (st.size < 2_000_000) out.push(p)
  }
  return out
}

// Git's own ignore engine handles nested patterns, negation and tracked files correctly.
// Outside a Git worktree, scan the directory instead of guessing at ignore semantics.
const projectFiles = () => {
  const files = walk(ROOT)
  try {
    const result = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '.'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    const eligible = new Set(result.split('\0').filter(Boolean))
    return files.filter(f => eligible.has(relative(ROOT, f).replace(/\\/g, '/')))
  } catch { return files }
}

const read = p => { try { return readFileSync(p, 'utf8') } catch { return '' } }
const has = p => existsSync(join(ROOT, p))

// ═══════════════════════════════════════════════════════════════════════════
// REPO RULES
// ═══════════════════════════════════════════════════════════════════════════
const CODE_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.py', '.go', '.rb'])
const SECRET_PATTERNS = [
  [/\bsk-[A-Za-z0-9]{20,}/, 'API secret key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key id'],
  [/\bghp_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/, 'private key'],
  [/\b(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][A-Za-z0-9_\-]{16,}["']/i, 'hardcoded credential'],
]
const SECRET_EXT = new Set([...CODE_EXT, '.env', '.json', '.yml', '.yaml', '.pem', '.key', ''])
const secretFile = (f, relPath) => {
  const base = relPath.split(/[/\\]/).pop() || ''
  return SECRET_EXT.has(extname(f)) || /^\.env($|\.)/.test(base)
}
const PLACEHOLDER = /^(changeme|xxx+|your[-_]?\w+[-_]?here|todo|replace[-_]?me|<.*>)$/i

// Which surfaces this repo actually has. Drives the coverage report, so a group with no
// surface is reported as unexamined rather than counted as a pass.
const SURFACES = new Set()
let cliBinPaths = []

function detectSurfaces(files, rel) {
  const has = re => files.some(f => re.test(rel(f)))
  const bodyHas = (exts, re) => files.some(f =>
    exts.includes(extname(f)) && re.test(read(f) || ''))

  SURFACES.add('repo')
  if (has(/\.html$/)) SURFACES.add('html-file')
  if (has(/\.(?:html?|jsx|tsx|svelte|vue)$/i)) SURFACES.add('markup')
  if (has(/\.(?:css|scss|less)$/i)) SURFACES.add('css-file')
  // "It is JavaScript" is not a UI. A library's .js has no components, so component rules
  // firing on it are noise that teaches the reader to ignore the tool. Require a real
  // component signal — JSX/SFC extensions, or a UI framework import.
  if (has(/\.(jsx|tsx|vue|svelte)$/) ||
      bodyHas(['.js', '.ts', '.mjs'], /from\s+['"](react|preact|vue|svelte|solid-js|lit)['"]/))
    SURFACES.add('client-code')
  if (has(/\.(css|scss|sass|less)$/) || bodyHas(['.js', '.jsx', '.ts', '.tsx'], /className=|styled\.|tailwind/))
    SURFACES.add('stylesheet')
  if (has(/migrations?\//i) || has(/\.(sql|prisma)$/) || bodyHas(['.js', '.ts', '.mjs'], /CREATE TABLE|defineTable|new Schema\(/i))
    SURFACES.add('persistence')
  if (bodyHas(['.jsx', '.tsx', '.vue', '.svelte', '.html'], /<form|<input|<textarea|<select/i))
    SURFACES.add('form-markup')
  if (bodyHas(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.py', '.go', '.rb'], /\b(login|signup|sign-in|signIn|authenticate)\b/i))
    SURFACES.add('auth-surface')
  if (bodyHas(['.js', '.ts', '.mjs', '.py', '.go', '.rb'], /\b(app|router)\.(get|post|put|patch|delete)\s*\(|@(app|router)\.(route|get|post)|http\.HandleFunc/))
    SURFACES.add('http-handlers')

  // A CLI and a library are both reached through package.json fields, not through anything
  // rendered — the same reason `client-code` requires a real component signal, these two
  // require a real entry-point signal, or every Node project would trivially claim both.
  const pkgFile = files.find(f => rel(f) === 'package.json')
  if (pkgFile) {
    try {
      const pkg = JSON.parse(read(pkgFile) || '{}')
      if (pkg.bin) {
        SURFACES.add('cli-entry')
        cliBinPaths = typeof pkg.bin === 'string' ? [pkg.bin] : Object.values(pkg.bin)
      }
      if (!pkg.bin && (pkg.main || pkg.module || pkg.exports) && !SURFACES.has('html-file'))
        SURFACES.add('library-entry')
    } catch {}
  }
}

function repoRules() {
  if (!existsSync(ROOT)) return
  const files = projectFiles()
  if (!files.length) return
  const rel = p => relative(ROOT, p)
  detectSurfaces(files, rel)

  // CLI: --help/-h is the tool's own discovery surface. Absence is a plain, low-noise
  // check — the same shape as no-favicon — not a heuristic about what the tool actually does.
  if (SURFACES.has('cli-entry')) {
    const entryFiles = cliBinPaths
      .map(p => files.find(f => rel(f).replace(/^\.\//, '') === p.replace(/^\.\//, '')))
      .filter(Boolean)
    const hasHelp = entryFiles.some(f => /--help|-h\b|\.help\(|showHelp/.test(read(f) || ''))
    if (entryFiles.length && !hasHelp)
      add('cli-no-help', 'warn', 'bin entry has no --help/-h handling found', rel(entryFiles[0]))
  }

  // Library: a shipped .d.ts is what gives a consumer real types instead of `any`. Checked
  // only when there is TypeScript source to type — a plain-JS library is not missing
  // anything by having no types field.
  if (SURFACES.has('library-entry')) {
    const pkgFile = files.find(f => rel(f) === 'package.json')
    const pkg = pkgFile ? JSON.parse(read(pkgFile) || '{}') : {}
    const hasTsSource = files.some(f => /\.ts$/.test(extname(f)) && !rel(f).includes('.d.ts'))
    const hasTypesField = pkg.types || pkg.typings ||
      (pkg.exports && JSON.stringify(pkg.exports).includes('"types"'))
    if (hasTsSource && !hasTypesField)
      add('library-no-types', 'warn', 'TypeScript source present but no "types"/"typings" field or exports.types', 'package.json')
  }

  for (const f of files) {
    const ext = extname(f)
    // Markdown is excluded by design. Docs legitimately show the directive inside code
    // fences, and a fenced example is indistinguishable from a real annotation — so a
    // project that documents this feature would silently disable the rules it documents.
    // Waivers belong in the code or markup they apply to.
    if (ext === '.html' || CODE_EXT.has(ext)) collectWaivers(read(f), rel(f), waiverKind(ext))
  }

  // secrets committed
  for (const f of files) {
    const path = rel(f)
    if (!secretFile(f, path)) continue
    const t = read(f)
    if (!t) continue
    const modern = checkSecretsInFile(t, path)
    for (const issue of modern) add(issue.ruleId, issue.severity, issue.message, path, issue.line)
    if (!modern.length && !isEnvTemplateFile(path))
      for (const [re, label] of SECRET_PATTERNS) {
        if (re.test(t)) { add('secret-in-repo', 'fail', `${label} appears committed`, path); break }
      }
  }

  for (const f of files) {
    for (const issue of checkAccessibility(read(f), rel(f)))
      add(issue.ruleId, issue.severity, `${issue.message} (line ${issue.line})`, rel(f), issue.line)
  }

  // .env.example drift — every process.env key the code reads should be documented
  const envExample = has('.env.example') ? read(join(ROOT, '.env.example')) : null
  if (envExample !== null) {
    const documented = new Set([...envExample.matchAll(/^([A-Z][A-Z0-9_]+)\s*=(.*)$/gm)].map(m => m[1]))
    for (const m of envExample.matchAll(/^([A-Z][A-Z0-9_]+)\s*=\s*(.+)$/gm)) {
      const v = m[2].trim().replace(/^["']|["']$/g, '')
      if (v && !PLACEHOLDER.test(v) && v.length > 12 && /[A-Za-z0-9]{12,}/.test(v))
        add('env-example-real-value', 'fail', `${m[1]} looks like a real value, not a placeholder`, '.env.example')
    }
    const used = new Set()
    for (const f of files) {
      if (!CODE_EXT.has(extname(f))) continue
      for (const m of read(f).matchAll(/process\.env\.([A-Z][A-Z0-9_]+)|import\.meta\.env\.([A-Z][A-Z0-9_]+)/g))
        used.add(m[1] || m[2])
    }
    const missing = [...used].filter(k => !documented.has(k) && !k.startsWith('NODE_'))
    if (missing.length)
      add('env-example-drift', 'fail', `read by code but absent from .env.example: ${missing.slice(0, 6).join(', ')}`, '.env.example')
  } else if (files.some(f => read(f).includes('process.env.'))) {
    const envFile = files.filter(f => CODE_EXT.has(extname(f)) && read(f).includes('process.env.'))
      .map(rel).sort()[0]
    if (envFile) add('env-example-missing', 'warn', 'code reads env vars but there is no .env.example', envFile)
  }

  // fetch() outside the api client
  const apiClient = files.find(f => /api-?client|apiClient|lib\/api/i.test(rel(f)))
  if (apiClient) {
    const strays = files.filter(f =>
      CODE_EXT.has(extname(f)) && f !== apiClient &&
      /\bfetch\(\s*[`'"]https?:\/\//.test(read(f)))
    if (strays.length)
      add('fetch-outside-client', 'warn',
        `${strays.length} file(s) call fetch() with an absolute URL instead of the API client`,
        rel(strays[0]))
  }

  // float money columns in SQL
  for (const f of files.filter(f => ['.sql'].includes(extname(f)))) {
    const t = read(f)
    if (/\b(?:amount|price|total|balance|cost|fee|salary)\w*\s+(?:FLOAT|DOUBLE|REAL)\b/i.test(t))
      add('float-money', 'fail', 'money column declared FLOAT/DOUBLE/REAL — use integer minor units', rel(f))
    const tables = [...t.matchAll(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?(\w+)["`]?\s*\(([\s\S]*?)\n\s*\)\s*;/gi)]
    for (const [, name, body] of tables) {
      if (/^(migrations|schema_|tenants?|users?)$/i.test(name)) continue
      if (!/tenant_id/i.test(body))
        add('no-tenant-id', 'warn', `table "${name}" has no tenant_id column`, rel(f))
    }
  }

  // raw hex outside a token block
  const cssFiles = files.filter(f => ['.css', '.scss'].includes(extname(f)))
  for (const f of cssFiles) {
    const t = read(f)
    const inTokens = /:root\s*\{[^}]*--/.test(t)
    const hexes = [...t.matchAll(/#[0-9a-fA-F]{3,8}\b/g)]
    if (inTokens && hexes.length > 24)
      add('raw-hex-sprawl', 'warn', `${hexes.length} raw hex values — move them into the token block`, rel(f))
    // spacing off the 4px scale
    const odd = [...t.matchAll(/(?:padding|margin|gap)[^:]*:\s*([^;}]+)[;}]/g)]
      .flatMap(m => [...m[1].matchAll(/(\d+)px/g)].map(x => +x[1]))
      .filter(n => n > 0 && n % 4 !== 0)
    if (odd.length > 6)
      add('spacing-off-scale', 'warn', `${odd.length} spacing values off the 4px scale (e.g. ${[...new Set(odd)].slice(0, 4).join('px, ')}px)`, rel(f))
  }

  const ui = files.filter(f => CODE_EXT.has(extname(f)))
  const src = ui.map(f => ({ f: rel(f), t: read(f) }))
  const anyMatch = re => src.filter(s => re.test(s.t))
  // A waiver line names the rule it disables. That name must not count as the
  // missing path existing — `ship-disable no-password-reset` is not a reset route.
  const withoutWaivers = t => t.replace(/^[^\n]*ship-disable[^\n]*$/gmi, '')
  const routeish = re => src.some(s => re.test(withoutWaivers(s.t)))
  const surfaceFile = re => [...src].filter(s => re.test(withoutWaivers(s.t))).map(s => s.f).sort()[0]

  // ── forms ────────────────────────────────────────────────────────────────
  for (const { f, t } of src) {
    // password input with no autocomplete hint
    for (const m of t.matchAll(/<input\b[^>]*type=["']password["'][^>]*>/gi))
      if (!/autocomplete=/i.test(m[0]))
        { add('password-no-autocomplete', 'warn', 'password input without autocomplete (new-password / current-password)', f); break }
    // email/tel typed as text
    for (const m of t.matchAll(/<input\b[^>]*>/gi)) {
      const tag = m[0]
      if (/type=["']text["']/i.test(tag) && /(?:name|id)=["'][^"']*(?:email|e-mail)["']/i.test(tag))
        { add('wrong-input-type', 'warn', 'email field declared type="text" — use type="email"', f); break }
    }
    // inputs with neither label nor aria-label
    const inputs = [...t.matchAll(/<input\b[^>]*>/gi)].filter(m => !/type=["'](?:hidden|submit|button|checkbox|radio)["']/i.test(m[0]))
    const labels = (t.match(/<label\b/gi) || []).length + (t.match(/aria-label=/gi) || []).length
    if (inputs.length >= 3 && labels === 0)
      add('inputs-without-labels', 'fail', `${inputs.length} inputs and no <label> or aria-label`, f)
    // validation on every keystroke
    if (/onChange=\{[^}]{0,80}(?:validate|setError|checkValid)/i.test(t))
      add('validate-on-keystroke', 'warn', 'validation appears to run on change — validate on blur instead', f)
  }
  const formWhere = surfaceFile(/<form\b/i)
  if (formWhere && !src.some(s => /\b(?:zod|yup|valibot|joi|superstruct)\b/i.test(s.t)))
    add('no-validation-schema', 'warn', 'forms present but no schema-validation library found', formWhere)
  if (formWhere && !src.some(s => /disabled=\{[^}]*(?:isSubmitting|submitting|loading|pending)/i.test(s.t)))
    add('submit-not-disabled', 'warn', 'no submit button disabled while submitting — double submission is likely', formWhere)

  // ── states ───────────────────────────────────────────────────────────────
  const fetchNoTimeout = anyMatch(/\bfetch\((?![^)]*(?:signal|AbortSignal|timeout))/)
  if (fetchNoTimeout.length)
    add('fetch-no-timeout', 'warn', `${fetchNoTimeout.length} file(s) call fetch() with no timeout or abort signal`, fetchNoTimeout[0].f)
  // a component that maps a collection into elements is a list view
  const listViews = src.filter(s =>
    /\.map\(\s*\(?\w+\)?\s*=>[\s\S]{0,120}<[A-Za-z]/.test(s.t) ||
    (/\.map\(/.test(s.t) && /(?:useQuery|useEffect|fetch\()/.test(s.t)))
  const hasEmptyCopy = /(?:length\s*===?\s*0|isEmpty|\.length\s*\?)|(?:no[-_ ]?(?:results|data|items|records|rows)|nothing (?:here|yet)|empty[-_ ]?state)/i
  const bare = listViews.filter(s => !hasEmptyCopy.test(s.t))
  if (bare.length)
    add('no-empty-state', 'fail',
      `${bare.length} list view(s) render a collection with no empty state`, bare[0].f)
  if (!src.some(s => /ErrorBoundary|componentDidCatch|errorElement/i.test(s.t))) {
    const uiWhere = [...src].map(s => s.f).sort()[0]
    if (uiWhere) add('no-error-boundary', 'warn', 'no error boundary — one broken component will white-screen the app', uiWhere)
  }

  // ── account lifecycle ────────────────────────────────────────────────────
  const authWhere = surfaceFile(/(?:sign[- ]?in|log[- ]?in|\/login|useAuth|authProvider)/i)
  if (authWhere) {
    const need = [
      [/forgot[- ]?password|reset[- ]?password|password[- ]?reset/i, 'no-password-reset', 'fail', 'no forgot/reset-password path'],
      [/change[- ]?password|current[Pp]assword/i, 'no-change-password', 'warn', 'no change-password path'],
      [/verify[- ]?email|email[- ]?verification|confirm[- ]?email/i, 'no-email-verification', 'warn', 'no email-verification path'],
      [/delete[- ]?account|close[- ]?account|account[- ]?deletion/i, 'no-account-deletion', 'fail', 'no account-deletion path (legally required in several jurisdictions)'],
      [/export[- ]?(?:my[- ]?)?data|data[- ]?export|download[- ]?(?:my[- ]?)?data/i, 'no-data-export', 'warn', 'no data-export path'],
    ]
    for (const [re, rule, lvl, msg] of need)
      if (!routeish(re)) add(rule, lvl, msg, authWhere)
  }

  // ── auth screen defects ──────────────────────────────────────────────────
  for (const { f, t } of src) {
    if (!/type=["']password["']/i.test(t)) continue
    const constrained = /max-w-|maxWidth|max-width|w-\[?\d|container|mx-auto/i.test(t)
    if (!constrained)
      add('unconstrained-form', 'warn',
        'auth form has no max-width or centring — inputs will stretch across the viewport', f)
    if (/<input[^>]+(?:value|defaultValue)=["'][^"']*(?:demo|test)@/i.test(t))
      add('demo-creds-prefilled', 'warn',
        'demo credentials pre-filled into the field value — use labelled hint text instead', f)
  }

  // ── legal ────────────────────────────────────────────────────────────────
  for (const { f, t } of src) {
    for (const m of t.matchAll(/<input\b[^>]*type=["']checkbox["'][^>]*>/gi))
      if (/\b(?:checked|defaultChecked)\b(?!=\{?false)/.test(m[0]) &&
          /(?:terms|privacy|consent|agree)/i.test(t.slice(Math.max(0, m.index - 200), m.index + 300)))
        { add('consent-prechecked', 'fail', 'terms/consent checkbox appears pre-checked — that is not consent', f); break }
  }

  // ── api ──────────────────────────────────────────────────────────────────
  const server = src.filter(s => /\b(?:router|app)\.(?:get|post|put|patch|delete)\(|@(?:Get|Post|Put|Patch|Delete)\(|def\s+\w+\(.*request/i.test(s.t))
  for (const { f, t } of src) {
    const candidates = checkTenantFromRequest(t, f)
    if (candidates.length && !/\b(?:router|app)\.(?:get|post|put|patch|delete)\(/.test(t))
      add('tenant-from-request', 'fail', candidates[0].message, f, candidates[0].line)
  }
  for (const { f, t } of server) {
    if (/\b(?:router|app)\.(?:get|post|put|patch|delete)\(\s*["'`]\/(?!api\/v\d)/.test(t))
      add('unversioned-api', 'warn', 'routes registered without an /api/vN prefix', f)
    if (checkTenantFromRequest(t, f).length || /req(?:uest)?\.(?:body|query|params)\.tenant_?[Ii]d|request\.(?:json|args)\[?["']tenant_id|req(?:uest)?\.headers(?:\[[^\]]*tenant|\.tenant)|req(?:uest)?\.(?:header|get)\(\s*['"][^'"]*tenant/i.test(t))
      add('tenant-from-request', 'fail', 'tenant id read from the request — it must come from the session', f)
    if (/access_?token=|[?&]token=\$\{|[?&]api_?key=/.test(t))
      add('token-in-query', 'fail', 'auth token appears in a query string — it lands in logs and referrers', f)
    if ((/Access-Control-Allow-Origin["']?\s*[,:]\s*["']\*/.test(t) && /credentials/i.test(t)) ||
        /cors\(\s*\{[^}]*origin\s*:\s*['"]\*['"][^}]*credentials\s*:\s*true/is.test(t) ||
        /cors\(\s*\{[^}]*credentials\s*:\s*true[^}]*origin\s*:\s*['"]\*['"]/is.test(t))
      add('cors-wildcard-credentials', 'fail', 'CORS wildcard origin combined with credentials', f)
    if (/\b(?:router|app)\.get\(\s*["'`][^"'`]*\/(?:users|orders|items|invoices|products|customers|jobs)["'`]/.test(t) &&
        !/\b(?:limit|per_?page|take|pageSize)\b/.test(t))
      add('unpaginated-list', 'fail', 'collection endpoint with no pagination parameter', f)
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// URL RULES
// ═══════════════════════════════════════════════════════════════════════════
const FRAMEWORK_TITLES = [
  'react app', 'vite app', 'vite + react', 'vite + react + ts', 'create react app',
  'next.js', 'nuxt', 'svelte app', 'vue app', 'app', 'frontend', 'my app',
  'welcome to nginx!', 'document', 'untitled', 'loading...', 'home',
]
const tag = (h, re) => { const m = h.match(re); return m ? m[1].trim() : '' }

const FETCH_MS = 8_000
const FETCH_MAX = 2_000_000
const fetchOpts = (redirect = 'follow') => ({
  redirect,
  headers: { 'User-Agent': 'ship-detect/1.0' },
  signal: AbortSignal.timeout(FETCH_MS),
})

async function readLimited(res, max = FETCH_MAX) {
  const declared = Number(res.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) throw new Error('response too large')
  if (!res.body || typeof res.body.getReader !== 'function') {
    const t = await res.text()
    if (t.length > max) throw new Error('response too large')
    return t
  }
  const reader = res.body.getReader()
  const chunks = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.byteLength
    if (n > max) {
      try { await reader.cancel() } catch { /* ignore */ }
      throw new Error('response too large')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map(c => Buffer.from(c))).toString('utf8')
}

async function urlRules(url) {
  let res, html
  try {
    res = await fetch(url, fetchOpts())
    html = await readLimited(res)
  } catch (e) {
    add('unreachable', 'fail', `could not fetch: ${e.message}`, url)
    return
  }
  SURFACES.add('live-response')
  if (!res.ok) add('bad-status', 'fail', `returned HTTP ${res.status}`, url)
  collectWaivers(html, url, 'html')
  const H = Object.fromEntries([...res.headers].map(([k, v]) => [k.toLowerCase(), v]))

  // — identity —
  const title = tag(html, /<title[^>]*>([^<]*)<\/title>/i)
  if (!title) add('default-title', 'fail', 'no <title> tag', url)
  else if (FRAMEWORK_TITLES.includes(title.toLowerCase()))
    add('default-title', 'fail', `<title> is the framework default: "${title}"`, url)
  else if (title.length > 60)
    add('long-title', 'warn', `<title> is ${title.length} chars (aim for <=60)`, url)

  const desc = tag(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)
  if (!desc) add('no-description', 'fail', 'no meta description', url)
  else if (desc.length < 60 || desc.length > 170)
    add('description-length', 'warn', `meta description is ${desc.length} chars (aim 120-160)`, url)

  if (!/<link[^>]+rel=["']canonical["']/i.test(html))
    add('no-canonical', 'fail', 'no canonical URL', url)
  if (!/<link[^>]+rel=["'][^"']*icon/i.test(html))
    add('no-favicon', 'warn', 'no favicon link', url)
  if (!/<html[^>]+lang=/i.test(html))
    add('no-lang', 'warn', 'no lang attribute on <html>', url)

  // — share card —
  const ogImage = tag(html, /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']/i)
  if (!ogImage) add('no-og-image', 'fail', 'no og:image — every shared link renders blank', url)
  else if (!/^https?:\/\//i.test(ogImage))
    add('og-image-relative', 'fail', 'og:image is a relative URL — crawlers will not resolve it', url)
  if (!/property=["']og:title["']/i.test(html)) add('no-og-title', 'fail', 'no og:title', url)
  if (!/name=["']twitter:card["']/i.test(html)) add('no-twitter-card', 'warn', 'no twitter:card', url)

  // — crawlability —
  if (!/<h1[\s>]/i.test(html))
    add('no-h1', 'fail', 'zero <h1> in served HTML — invisible to crawlers before JS runs', url)
  const bodyText = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  if (bodyText.length < 200)
    add('shell-html', 'fail', `only ${bodyText.length} chars of static body text — the page is an empty shell`, url)

  // — security headers —
  for (const issue of checkSecurityHeaders(H, url)) add(issue.ruleId, issue.severity, issue.message, url)

  // — transport —
  if (!H['content-encoding'])
    add('no-compression', 'fail', 'response is not compressed (no content-encoding)', url)

  // — sibling routes —
  const origin = new URL(url).origin
  const probe = async path => {
    try { return await fetch(origin + path, fetchOpts()) }
    catch { return null }
  }
  const [robots, priv, terms, notfound] = await Promise.all(
    ['/robots.txt', '/privacy', '/terms', '/__ship_detect_404_probe'].map(probe))

  if (!robots || !robots.ok) add('no-robots', 'warn', 'no robots.txt', url)
  else {
    const t = await readLimited(robots)
    if (/^\s*Disallow:\s*\/\s*$/mi.test(t) && !/^\s*Allow:/mi.test(t))
      add('robots-blocks-all', 'fail', 'robots.txt contains "Disallow: /" — the whole site is delisted', url)
  }
  if (!priv?.ok) add('missing-legal', 'fail', 'no /privacy route — payment gateways and app stores require it', url)
  if (!terms?.ok) add('missing-legal-terms', 'fail', 'no /terms route', url)
  if (notfound && notfound.status === 200)
    add('soft-404', 'warn', 'unknown paths return HTTP 200 — should be a real 404', url)

  // — bundle budget —
  const assets = [...html.matchAll(/<(?:script[^>]+src|link[^>]+href)=["']([^"']+\.(?:js|css)[^"']*)["']/gi)]
    .map(m => m[1]).slice(0, 6)
  let js = 0, css = 0
  await Promise.all(assets.map(async a => {
    try {
      const abs = new URL(a, url)
      if (abs.origin !== new URL(url).origin) return
      const r = await fetch(abs.href, fetchOpts('manual'))
      if (new URL(r.url).origin !== new URL(url).origin) return
      if (!r.ok) return
      const buf = Buffer.from(await readLimited(r), 'utf8')
      const kb = buf.byteLength / 1024
      if (/\.css/.test(a)) css += kb; else js += kb
      if (/-[A-Za-z0-9_]{8,}\.(js|css)/.test(a)) {
        const cc = (r.headers.get('cache-control') || '').toLowerCase()
        if (/no-store|no-cache/.test(cc))
          add('hashed-asset-not-cached', 'warn',
            'content-hashed asset sent with no-store/no-cache — repeat visits redownload everything', a)
      }
    } catch { /* ignore */ }
  }))
  if (js > 400) add('js-oversize', js > 1024 ? 'fail' : 'warn', `${js.toFixed(0)} KB of JS on first load (budget 400 KB raw)`, url)
  if (css > 100) add('css-bloat', 'warn', `${css.toFixed(0)} KB of CSS — utility-framework purge is likely misconfigured`, url)
}

// ═══════════════════════════════════════════════════════════════════════════
// autodetect + run
// ═══════════════════════════════════════════════════════════════════════════
const RULE_GROUPS = {
  launch: ['default-title', 'long-title', 'no-description', 'description-length', 'no-canonical', 'no-favicon',
    'no-lang', 'no-og-image', 'og-image-relative', 'no-og-title', 'no-twitter-card', 'no-h1', 'shell-html',
    'no-robots', 'robots-blocks-all', 'soft-404', 'bad-status', 'unreachable'],
  deploy: ['hsts', 'no-nosniff', 'no-csp', 'no-referrer-policy', 'no-frame-protection', 'no-compression',
    'hashed-asset-not-cached', 'js-oversize', 'css-bloat', 'secret-in-repo', 'env-example-drift',
    'env-example-missing', 'env-example-real-value'],
  schema: ['float-money', 'no-tenant-id'],
  spine: ['no-tenant-id', 'float-money'],
  frontend: ['fetch-outside-client', 'raw-hex-sprawl', 'no-error-boundary', 'fetch-no-timeout', 'img-missing-alt', 'clickable-non-interactive', 'outline-none-no-focus'],
  design: ['raw-hex-sprawl', 'spacing-off-scale'],
  forms: ['inputs-without-labels', 'password-no-autocomplete', 'wrong-input-type', 'validate-on-keystroke',
    'no-validation-schema', 'submit-not-disabled', 'unconstrained-form', 'demo-creds-prefilled'],
  states: ['no-empty-state', 'no-error-boundary', 'fetch-no-timeout'],
  account: ['no-password-reset', 'no-change-password', 'no-email-verification', 'no-account-deletion',
    'no-data-export'],
  legal: ['missing-legal', 'missing-legal-terms', 'consent-prechecked', 'no-account-deletion', 'no-data-export'],
  api: ['unversioned-api', 'tenant-from-request', 'token-in-query', 'cors-wildcard-credentials',
    'unpaginated-list'],
  list: ['unpaginated-list', 'no-empty-state'],
  cli: ['cli-no-help'],
  library: ['library-no-types'],
}
RULE_GROUPS.all = [...new Set(Object.values(RULE_GROUPS).flat())]

// Every group above needs a surface to inspect. Without that surface the group is not
// passing — it is unexamined, and those are different things. Reporting "all checks passed"
// for a project with no rendered surface tells a library author their library is fine when
// nothing about a library was looked at. That is a check that fails open, dressed as a
// clean run, which is the most expensive kind of wrong this tool can be.
//
// So: name what each group needs, detect which surfaces are actually present, and report
// coverage alongside the result. Never claim a pass over territory never entered.
// Keyed by RULE, not by group. Groups are a filtering convenience for `--rules launch` and
// they deliberately overlap, so they mix rules with different needs: `deploy` holds both
// response-header rules that require a live URL and `.env.example` rules that apply to any
// repo at all. Gating by group therefore silenced correct findings on a CLI — the tests
// caught it.
//
// A rule absent from this map is inspectable anywhere. Defaulting to "inspectable" keeps
// the safe direction: an over-eager rule is visible and arguable, whereas a wrongly
// suppressed one is silence that reads as a pass.
const RULE_NEEDS = {}
const needs = (surface, rules) => rules.forEach(r => { RULE_NEEDS[r] = surface })

needs('live-response', ['default-title', 'long-title', 'no-description', 'description-length',
  'no-canonical', 'no-favicon', 'no-lang', 'no-og-image', 'og-image-relative', 'no-og-title',
  'no-twitter-card', 'no-h1', 'shell-html', 'no-robots', 'robots-blocks-all', 'soft-404',
  'bad-status', 'hsts', 'no-nosniff', 'no-csp', 'no-referrer-policy',
  'no-frame-protection', 'no-compression', 'hashed-asset-not-cached', 'js-oversize',
  'css-bloat', 'missing-legal', 'missing-legal-terms'])
needs('url-attempt', ['unreachable'])
needs('markup', ['img-missing-alt', 'clickable-non-interactive'])
needs('css-file', ['outline-none-no-focus'])
needs('persistence',   ['float-money', 'no-tenant-id'])
needs('client-code',   ['fetch-outside-client', 'no-error-boundary', 'fetch-no-timeout', 'no-empty-state'])
needs('stylesheet',    ['raw-hex-sprawl', 'spacing-off-scale'])
needs('form-markup',   ['inputs-without-labels', 'password-no-autocomplete', 'wrong-input-type',
  'validate-on-keystroke', 'no-validation-schema', 'submit-not-disabled', 'unconstrained-form',
  'demo-creds-prefilled', 'consent-prechecked'])
needs('auth-surface',  ['no-password-reset', 'no-change-password', 'no-email-verification',
  'no-account-deletion', 'no-data-export'])
needs('http-handlers', ['unversioned-api', 'token-in-query',
  'cors-wildcard-credentials', 'unpaginated-list'])
needs('cli-entry',     ['cli-no-help'])
needs('library-entry', ['library-no-types'])

const SURFACE_LABEL = {
  'live-response': 'no live response available (supply a reachable --url)',
  'url-attempt': 'no URL requested',
  'repo': 'no repository files scanned',
  'markup': 'no markup files',
  'css-file': 'no CSS, SCSS or Less files',
  'persistence':   'no schema or migrations found',
  'client-code':   'no client component code found',
  'stylesheet':    'no stylesheet found',
  'form-markup':   'no form markup found',
  'auth-surface':  'no login or account surface found',
  'http-handlers': 'no HTTP route handlers found',
  'cli-entry':     'no package.json "bin" field — this has no CLI surface',
  'library-entry': 'no package.json "main"/"module"/"exports" with no "bin" — no library surface',
}

function autoUrl() {
  const explicit = flag('url')
  if (typeof explicit === 'string') return explicit
  const cfg = join(ROOT, '.ship', 'config.json')
  if (existsSync(cfg)) {
    try { const c = JSON.parse(read(cfg)); if (c.url) return c.url } catch {}
  }
  const pkgPath = join(ROOT, 'package.json')
  if (existsSync(pkgPath)) {
    try {
      const p = JSON.parse(read(pkgPath))
      for (const k of ['homepage', 'url']) if (typeof p[k] === 'string' && /^https?:/.test(p[k])) return p[k]
    } catch {}
  }
  return null
}

const C = process.stdout.isTTY && !JSON_OUT && !process.env.NO_COLOR && !flag('plain')
  ? { r: '\x1b[31m', y: '\x1b[33m', g: '\x1b[32m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' }
  : { r: '', y: '', g: '', d: '', b: '', x: '' }

const run = async () => {
  const url = argv[0] === 'baseline-waivers' ? null : autoUrl()
  const scanned = []
  let changed = null
  const unknownDisabled = config.disabledRules.filter(id => !RULE_GROUPS.all.includes(id))
  if (unknownDisabled.length) {
    console.error(`ship detect: unknown disabled rule(s): ${unknownDisabled.join(', ')}`)
    process.exit(2)
  }
  if (ONLY === true) {
    console.log(RULE_GROUPS.all.join('\n'))
    process.exit(0)
  }
  if (typeof ONLY === 'string') {
    const invalid = ONLY.split(',').map(s => s.trim()).filter(s => !RULE_GROUPS[s] && !RULE_GROUPS.all.includes(s))
    if (invalid.length) { console.error(`Unknown rule or group: ${invalid.join(', ')}`); process.exit(2) }
  }

  if (flag('changed')) {
    try {
      const runGit = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).split('\0').filter(Boolean)
      const base = flag('base')
      if (base === true) throw new Error('--base needs a Git revision')
      const committed = typeof base === 'string' ? runGit(['diff', '--relative', '--name-only', '-z', `${base}...HEAD`, '--', '.']) : []
      changed = new Set([...committed, ...runGit(['diff', '--relative', '--name-only', '-z', 'HEAD', '--', '.']), ...runGit(['ls-files', '--others', '--exclude-standard', '-z', '--', '.'])])
      if (!changed.size) throw new Error('no changed files; supply --base for committed changes')
    } catch (err) {
      console.error(`ship detect: cannot determine changed files: ${err.message}`)
      process.exit(2)
    }
  }

  if (changed) {
    const inspectable = projectFiles().filter(f => changed.has(relative(ROOT, f).replace(/\\/g, '/')))
    if (!inspectable.length && !url) { console.error('ship detect: changed paths contain no inspectable files'); process.exit(2) }
  }
  if (existsSync(ROOT) && projectFiles().length) {
    repoRules(); scanned.push('repo')
  }
  if (url) { await urlRules(url); scanned.push(url) }

  if (!scanned.length) {
    console.error(`${C.y}ship detect${C.x}: nothing to check here.\n` +
      `  Run inside a project, or pass ${C.b}--url https://your-app.com${C.x}`)
    process.exit(2)
  }

  // apply waivers + rule-group filter
  const allow = ONLY && typeof ONLY === 'string'
    ? new Set(ONLY.split(',').flatMap(g => RULE_GROUPS[g.trim()] || [g.trim()]))
    : null
  // Only honour a waiver whose id is an actual rule. A placeholder like <rule-id> or a
  // stray word must never disable anything.
  const real = new Set(RULE_GROUPS.all)
  let waived = new Map([...waivedRaw].filter(([r]) => real.has(r)))
  const bogus = [...waivedRaw.keys()].filter(r => !real.has(r))
  const baselinePath = join(ROOT, '.ship', 'waivers-baseline.json')
  if (argv[0] === 'baseline-waivers') {
    if (!argv.includes('--approve')) {
      console.error('Review each waiver, then run ship baseline-waivers --approve to record the current local waivers.')
      for (const [rule, places] of waived) for (const w of places) console.error(`  ${w.where}: ${rule}: ${w.reason}`)
      process.exit(2)
    }
    mkdirSync(join(ROOT, '.ship'), { recursive: true })
    const list = [...waived].flatMap(([rule, places]) => places.map(w => ({ rule, where: w.where, reason: w.reason })))
    writeFileSync(baselinePath, JSON.stringify(list, null, 2) + '\n')
    console.log(`[OK] Recorded ${list.length} local waivers. This is a record, not proof of human approval.`)
    process.exit(0)
  }
  let policyFailures = 0
  if (STRICT) {
    let baseline = []
    try {
      if (existsSync(baselinePath)) baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
      if (!Array.isArray(baseline)) throw new Error('expected an array')
    } catch (err) {
      console.error(`ship detect: invalid waiver baseline: ${err.message}`)
      process.exit(2)
    }
    const approved = new Set(baseline.map(w => JSON.stringify([w.rule, w.where, w.reason])))
    waived = new Map([...waived].map(([rule, places]) => [rule, places.filter(w => {
      const ok = !/^https?:\/\//.test(w.where) && w.reason.length >= 8 && approved.has(JSON.stringify([rule, w.where, w.reason]))
      if (!ok) {
        policyFailures++
        add('unapproved-waiver', 'fail', `unapproved or invalid waiver for ${rule}`, w.where)
      }
      return ok
    })]).filter(([, places]) => places.length))
  }

  if (url) SURFACES.add('url-attempt')

  // A rule whose every group lacks its surface must not report. Most such rules detect an
  // ABSENCE — no error boundary, no empty state — and absence is trivially true where the
  // surface does not exist. Firing there is a false positive that teaches the reader the
  // tool is noise, which costs more than the rule ever earns.
  const inspectable = rule => SURFACES.has(RULE_NEEDS[rule] || 'repo')

  const selected = [...(allow || real)]
  const needsResponse = selected.some(r => RULE_NEEDS[r] === 'live-response' && !config.disabledRules.includes(r))
  const kept = findings.filter(f => {
    if (config.disabledRules.includes(f.rule) && f.rule !== 'unapproved-waiver') return false
    if (changed && !/^https?:\/\//.test(f.where) && !changed.has(f.where.replace(/\\/g, '/'))) return false
    const prerequisiteFailure = f.rule === 'unreachable' && needsResponse
    if (allow && !allow.has(f.rule) && f.rule !== 'unapproved-waiver' && !prerequisiteFailure) return false
    const places = waived.get(f.rule)
    if (places?.some(w => w.where === f.where)) return false
    if (f.rule !== 'unapproved-waiver' && !inspectable(f.rule)) return false
    return true
  })

  const fails = kept.filter(f => f.level === 'fail')
  const warns = kept.filter(f => f.level === 'warn')

  // Coverage: which groups had a surface to inspect, and which had none. A group with no
  // surface did not pass — it was never examined, and saying so is the difference between
  // a useful report and a green light over unlooked-at ground.
  const groupNames = Object.keys(RULE_GROUPS).filter(g =>
    g !== 'all' && (!allow || RULE_GROUPS[g]?.some(r => allow.has(r))))
  const applicable = selected.filter(r => !config.disabledRules.includes(r) && inspectable(r))
  const reason = r => config.disabledRules.includes(r) ? 'disabled in configuration' : SURFACE_LABEL[RULE_NEEDS[r] || 'repo']
  const skippedRules = selected.filter(r => !applicable.includes(r)).map(rule => ({ rule, reason: reason(rule) }))
  const groupOk = g => RULE_GROUPS[g].some(r => applicable.includes(r))
  const checked = groupNames.filter(groupOk)
  const skipped = groupNames.filter(g => !groupOk(g))
  const whySkipped = g => [...new Set(skippedRules.filter(x => RULE_GROUPS[g].includes(x.rule)).map(x => x.reason))].join(', ')
  const inconclusive = applicable.length === 0
  const exitCode = policyFailures ? 3 : fails.length || (STRICT && warns.length) ? 1 : inconclusive ? 2 : 0

  if (flag('sarif') || outputFormat === 'sarif' || outputFormat === 'github') {
    const mapped = kept.map(f => ({ ruleId: f.rule, severity: f.level, file: f.where || '.', line: f.line, message: f.msg }))
    console.log(flag('sarif') || outputFormat === 'sarif' ? formatSarif(mapped, VERSION) : formatGithub(mapped))
  } else if (JSON_OUT) {
    console.log(JSON.stringify({
      scanned, profile, disabledRules: config.disabledRules, changedOnly: Boolean(changed), pass: exitCode === 0,
      failed: fails.length, warnings: warns.length,
      coverage: {
        checked, applicable_rules: applicable, skipped_rules: skippedRules,
        not_applicable: skipped.map(g => ({ group: g, reason: whySkipped(g) })),
        note: 'not_applicable groups were never examined. They are not passes.',
      },
      waived: [...waived.entries()].flatMap(([rule, list]) => list.map(w => ({ rule, ...w }))),
      findings: kept,
    }, null, 2))
  } else {
    console.log(`\n${C.b}ship detect${C.x} ${C.d}${scanned.join(' · ')}${C.x}${changed ? ' (changed files only)' : ''}\n`)
    if (config.disabledRules.length) console.log(`  disabled rules: ${config.disabledRules.join(', ')}`)
    for (const f of [...fails, ...warns]) {
      const mark = f.level === 'fail' ? `${C.r}✗${C.x}` : `${C.y}⚠${C.x}`
      console.log(`  ${mark} ${C.b}${f.rule.padEnd(26)}${C.x} ${f.msg}`)
      if (f.where) console.log(`    ${C.d}${f.where}${C.x}`)
    }
    if (waived.size) {
      console.log(`\n  ${C.d}waived: ${[...waived.keys()].join(', ')}${C.x}`)
    }
    if (bogus.length) {
      console.log(`  ${C.y}ignored waivers (not real rules): ${bogus.join(', ')}${C.x}`)
    }
    const parts = []
    if (fails.length) parts.push(`${C.r}${fails.length} failed${C.x}`)
    if (warns.length) parts.push(`${C.y}${warns.length} warning${warns.length > 1 ? 's' : ''}${C.x}`)
    if (!parts.length) {
      // Never "all checks passed" when whole groups were never examined. A library author
      // reading that would conclude their library is fine, having had nothing about a
      // library looked at.
      parts.push(skipped.length
        ? `${C.g}${checked.length}/${groupNames.length} groups clean${C.x}`
        : `${C.g}all checks passed${C.x}`)
    }
    console.log(`\n  ${parts.join(' · ')}\n`)

    if (skipped.length) {
      console.log(`  ${C.d}not checked — no surface for these, so they are unexamined, not passing:${C.x}`)
      for (const g of skipped) console.log(`    ${C.d}${g.padEnd(10)} ${whySkipped(g)}${C.x}`)
      if (checked.length === 0) {
        console.log(`\n  ${C.y}Nothing here matches what this tool inspects.${C.x} It checks web`)
        console.log(`  ${C.d}surfaces. For a library, CLI, pipeline, or model, its silence is not${C.x}`)
        console.log(`  ${C.d}evidence — verify against that deliverable's own first-value contract.${C.x}`)
      }
      console.log('')
    }
  }

  process.exit(exitCode)
}

if (argv.includes('--version')) {
  console.log(VERSION)
  process.exit(0)
}
if (argv.includes('--help') || argv.includes('-h')) {
  // assembled at runtime: printing a live directive would waive our own checks
  const DIR = ['ship', 'disable'].join('-')
  console.log(`
ship detect — deterministic launch-readiness checks. No LLM, no key, no deps.

  npx ship-without-me detect                      auto-detect what to check
  npx ship-without-me detect --url https://...    check a deployed URL
  npx ship-without-me detect --rules launch       select a rule group (see docs/rules.md)
  npx ship-without-me detect --json               machine-readable, for CI
  npx ship-without-me detect --strict             warnings fail the build too
  ship detect --changed [--base <revision>]       scope to working changes and optional branch diff
  ship init | doctor | report                     local run state
  ship verify-claims                              lint evidence table (does not run commands)
  ship skill-new <slug>                            scaffold a skill
  ship baseline-waivers [--approve]               inspect or record local waivers

Waive a rule inline, with a reason — it applies only to that file or fetched URL:
  <!-- ${DIR} no-h1: intentional SPA shell -->
  //   ${DIR} float-money: legacy column, migration scheduled

Exit 0 clean · 1 findings · 2 usage/nothing to check · 3 unapproved waiver
`)
  process.exit(0)
}

if (['init', 'doctor', 'report', 'verify-claims', 'skill-new'].includes(argv[0])) {
  const { runCommand } = await import('./commands.mjs')
  process.exit(runCommand(argv[0], argv))
}
if (argv[0] && !argv[0].startsWith('-') && !['detect', 'baseline-waivers'].includes(argv[0])) {
  console.error(`Unknown command: ${argv[0]}`)
  process.exit(2)
}

run()
