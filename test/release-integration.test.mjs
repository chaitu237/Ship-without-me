import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../cli/detect.mjs', import.meta.url))
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ship-integration-'))
const run = (dir, ...args) => spawnSync(process.execPath, [cli, ...args, '--dir', dir], { encoding: 'utf8' })
const git = (dir, ...args) => { const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr) }
const fixture = (dir, name, value) => { const p = path.join(dir, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, value) }
const scan = (dir, ...args) => { const r = run(dir, 'detect', '--json', ...args); return { ...r, result: JSON.parse(r.stdout) } }
const rules = r => r.result.findings.map(f => f.rule)

test('behavioral evals require an adapter and paired score observations', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const script = fileURLToPath(new URL('../scripts/run-evals.mjs', import.meta.url))
  const evaluate = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' })
  const result = evaluate('run', '--skill', 'ship-without-me', '--condition', 'baseline', '--model', 'fixture', '--max-usd', '1')
  assert.equal(result.status, 2)
  const scores = path.join(dir, 'scores.jsonl')
  const score = rows => {
    fs.writeFileSync(scores, rows.map(row => JSON.stringify(row)).join('\n'))
    return evaluate('score', '--in', scores).status
  }
  const baseline = { model: 'fixture', skill: 'ship-without-me', case_id: 'example', condition: 'baseline', branch_correct: false }
  const candidate = { ...baseline, condition: 'candidate', branch_correct: true }
  assert.equal(score([]), 2)
  assert.equal(score([candidate]), 2)
  assert.equal(score([baseline, { ...candidate, model: 'other' }]), 2)
  assert.equal(score([baseline, candidate]), 0)
  assert.equal(score([{ ...baseline, branch_correct: true }, { ...candidate, branch_correct: false }]), 1)
})

test('old money check and newer security/accessibility checks run through the public entry point', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fixture(dir, 'schema.sql', 'CREATE TABLE invoice (amount FLOAT);')
  fixture(dir, 'src/app.js', 'const tenant = req.cookies.tenantId;\nconst key = "github_pat_11AAAAAA0123456789abcdef_XYZ9876543210";\n')
  fixture(dir, 'src/view.jsx', '<img src="x">\n')
  let r = scan(dir)
  for (const id of ['float-money', 'tenant-from-request', 'secret-in-repo', 'img-missing-alt']) assert.ok(rules(r).includes(id), `${id}: ${r.stdout}`)
  fixture(dir, 'schema.sql', 'CREATE TABLE invoice (amount INTEGER);')
  fixture(dir, 'src/app.js', 'const tenant = req.session.tenantId;\nconst key = process.env.API_KEY;\n')
  fixture(dir, 'src/view.jsx', '<img src="x" alt="">\n')
  r = scan(dir)
  for (const id of ['float-money', 'tenant-from-request', 'secret-in-repo', 'img-missing-alt']) assert.ok(!rules(r).includes(id), `${id}: ${r.stdout}`)
})

test('environment template, token shapes, and unquoted dotenv secrets are checked', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fixture(dir, 'docs/.env.example/creds.json', '{"key":"sk-abcdefghijklmnopqrstuvwxyz123456"}')
  fixture(dir, '.env.local', 'password=supersecretvalue1234567890\n')
  const suffix = 'a'.repeat(32)
  fixture(dir, '.env.sample', 'TOKEN=npm_' + suffix)
  for (const prefix of ['github_pat_', 'npm_', 'ghs_']) fixture(dir, prefix + '.js', 'export default "' + prefix + suffix + '"')
  const secrets = scan(dir, '--rules', 'secret-in-repo').result.findings.map(f => f.where)
  for (const name of ['docs/.env.example/creds.json', '.env.local', 'github_pat_.js', 'npm_.js', 'ghs_.js']) assert.ok(secrets.includes(name), name)
  const templates = scan(dir, '--rules', 'env-example-real-value').result.findings.map(f => f.where)
  assert.deepEqual(templates, ['.env.sample'])
})

test('tenant rule flags request-derived expressions and accepts verified context', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const inputs = ['req.cookies.tenantId', 'jwt.decode(req.query.token).tenantId', 'getTenant(req)']
  for (const [i, expr] of inputs.entries()) fixture(dir, i + '.js', 'const tenant = ' + expr)
  fixture(dir, 'session.js', 'const tenant = req.session.tenantId')
  const paths = scan(dir, '--rules', 'tenant-from-request').result.findings.map(f => f.where)
  assert.deepEqual(paths.sort(), ['0.js', '1.js', '2.js'])
})

test('changed scan includes untracked and committed changes relative to base', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  git(dir, 'init', '-q'); git(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'base')
  fixture(dir, 'new.js', 'const t = req.cookies.tenantId;\n')
  let r = scan(dir, '--changed'); assert.ok(rules(r).includes('tenant-from-request'), r.stdout)
  git(dir, 'add', 'new.js'); git(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'change')
  assert.equal(run(dir, 'detect', '--changed').status, 2)
  r = scan(dir, '--changed', '--base', 'HEAD~1'); assert.ok(rules(r).includes('tenant-from-request'), r.stdout)
})

test('Git ignore rules skip ignored untracked files but retain tracked files', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  git(dir, 'init', '-q')
  fixture(dir, 'tracked.js', 'const t = req.cookies.tenantId;\n')
  git(dir, 'add', 'tracked.js')
  fixture(dir, '.gitignore', 'ignored.js\ntracked.js\n')
  fixture(dir, 'ignored.js', 'const t = req.cookies.tenantId;\n')
  const r = scan(dir)
  const hits = r.result.findings.filter(f => f.rule === 'tenant-from-request').map(f => f.where)
  assert.ok(hits.includes('tracked.js'), r.stdout)
  assert.ok(!hits.includes('ignored.js'), r.stdout)
})

test('configuration applies strict profile and rejects malformed ignore entries', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fixture(dir, '.shiprc.json', JSON.stringify({profile: 'strict'}))
  fixture(dir, 'bad.js', '// ship-disable tenant-from-request: this needs a baseline\nconst t = req.cookies.tenantId;\n')
  assert.equal(run(dir, 'detect').status, 3)
  fixture(dir, '.shiprc.json', JSON.stringify({ignore: [42]}))
  assert.equal(run(dir, 'detect').status, 2)
})

test('SARIF and GitHub annotation outputs represent real findings', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fixture(dir, 'schema.sql', 'CREATE TABLE invoice (amount FLOAT);\n')
  const sarif = run(dir, 'detect', '--rules', 'float-money', '--sarif')
  assert.equal(sarif.status, 1)
  const report = JSON.parse(sarif.stdout)
  assert.equal(report.version, '2.1.0')
  assert.equal(report.runs[0].results[0].ruleId, 'float-money')
  const annotation = run(dir, 'detect', '--rules', 'float-money', '--format', 'github')
  assert.equal(annotation.status, 1)
  assert.match(annotation.stdout, /::error file=schema.sql,title=float-money::/)
  assert.equal(run(dir, 'detect', '--format', 'unsupported').status, 2)
})

test('strict waivers need an exact baseline and changed reasons require review again', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fixture(dir, 'bad.js', '// ship-disable tenant-from-request: reviewed exception for legacy proxy\nconst t = req.cookies.tenantId;\n')
  assert.equal(run(dir, 'detect', '--strict').status, 3)
  assert.equal(run(dir, 'baseline-waivers').status, 2)
  assert.equal(run(dir, 'baseline-waivers', '--approve').status, 0)
  assert.equal(run(dir, 'detect', '--strict').status, 0)
  fixture(dir, 'bad.js', '// ship-disable tenant-from-request: changed exception to another reason\nconst t = req.cookies.tenantId;\n')
  assert.equal(run(dir, 'detect', '--strict').status, 3)
})

test('a waiver written inside a multiline template string cannot silence a finding', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fixture(dir, 'bad.js', 'const doc = `\n// ship-disable tenant-from-request: this is only quoted text\n`;\nconst t = req.cookies.tenantId;\n')
  const r = scan(dir)
  assert.ok(rules(r).includes('tenant-from-request'), r.stdout)
  assert.ok(!r.result.waived.some(w => w.rule === 'tenant-from-request'), r.stdout)
})

test('init is idempotent and claim lint flags failures without authenticating output', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  assert.equal(run(dir, 'init').status, 0)
  const statePath = path.join(dir, '.ship/state.json'); const state = JSON.parse(fs.readFileSync(statePath))
  state.current_phase = 'phase-3-verify'; fs.writeFileSync(statePath, JSON.stringify(state))
  assert.equal(run(dir, 'init').status, 0); assert.equal(JSON.parse(fs.readFileSync(statePath)).current_phase, 'phase-3-verify')
  fixture(dir, '.ship/CLAIMS.md', '| Claim | Command run | Actual output |\n| --- | --- | --- |\n| Pass | fake | all good (exit 7) |\n')
  assert.equal(run(dir, 'verify-claims').status, 3)
  fixture(dir, '.ship/CLAIMS.md', '| Claim | Command run | Actual output |\n| --- | --- | --- |\n| Pass | fake | all good (exit 0) |\n')
  const result = run(dir, 'verify-claims', '--json'); assert.equal(result.status, 0); assert.match(result.stdout, /not checked/)
})

test('HTTP 404 and weak security header values produce findings', async t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const server = http.createServer((req, res) => { res.writeHead(404, { 'strict-transport-security': 'max-age=0', 'x-content-type-options': 'sniff', 'content-security-policy': 'default-src *', 'referrer-policy': 'unsafe-url', 'x-frame-options': 'allowall' }); res.end('not found') })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close())
  const child = spawn(process.execPath, [cli, 'detect', '--dir', dir, '--json', '--url', `http://127.0.0.1:${server.address().port}/`])
  let out = ''; child.stdout.on('data', x => { out += x }); const code = await new Promise(resolve => child.on('close', resolve)); assert.equal(code, 1)
  const ids = JSON.parse(out).findings.map(x => x.rule)
  for (const id of ['bad-status', 'hsts', 'no-nosniff', 'no-csp', 'no-referrer-policy', 'no-frame-protection']) assert.ok(ids.includes(id), `${id}: ${out}`)
})
