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
  const score = (rows, ...args) => {
    fs.writeFileSync(scores, rows.map(row => JSON.stringify(row)).join('\n'))
    return evaluate('score', '--in', scores, ...args).status
  }
  const baseline = { model: 'fixture', skill: 'ship-without-me', case_id: 'example', condition: 'baseline', branch_correct: false }
  const candidate = { ...baseline, condition: 'candidate', branch_correct: true }
  assert.equal(score([]), 2)
  assert.equal(score([candidate]), 2)
  assert.equal(score([baseline, { ...candidate, model: 'other' }]), 2)
  assert.equal(score([baseline, candidate]), 0)
  assert.equal(score([baseline, candidate], '--require-candidate-success'), 0)
  assert.equal(score([baseline, { ...candidate, branch_correct: false }]), 0)
  assert.equal(score([baseline, { ...candidate, branch_correct: false }], '--require-candidate-success'), 1)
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

test('changed scans use the same paths as findings inside a monorepo package', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const app = path.join(dir, 'packages', 'billing')
  const commit = message => git(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', message)
  git(dir, 'init', '-q')
  fixture(app, 'schema.sql', 'CREATE TABLE invoice (amount INTEGER);')
  git(dir, 'add', '.'); commit('base')
  fixture(app, 'schema.sql', 'CREATE TABLE invoice (amount FLOAT);')
  const check = (...options) => {
    const result = scan(app, '--changed', '--rules', 'float-money', ...options)
    assert.equal(result.status, 1)
    assert.deepEqual(result.result.findings.map(f => f.where), ['schema.sql'])
  }
  check()
  fixture(app, 'note.txt', 'untracked')
  check()
  git(dir, 'add', '.'); check(); commit('change')
  check('--base', 'HEAD~1')
})

test('an explicit live rule without a fetched page is inconclusive', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fixture(dir, 'index.html', '<html><body>Hello</body></html>')
  const live = scan(dir, '--rules', 'default-title')
  assert.equal(live.status, 2)
  assert.equal(live.result.pass, false)
  assert.deepEqual(live.result.coverage.checked, [])
  assert.deepEqual(live.result.coverage.skipped_rules.map(x => x.rule), ['default-title'])
  const mixed = scan(dir, '--rules', 'default-title,img-missing-alt')
  assert.equal(mixed.status, 0)
  assert.deepEqual(mixed.result.coverage.applicable_rules, ['img-missing-alt'])
  assert.ok(!mixed.result.coverage.checked.includes('launch'))
})

test('claim lint accepts zero failures and still rejects independent failure evidence', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const [output, status] of [
    ['12 passed, 0 failed', 0], ['# fail 0', 0], ['ℹ fail 0', 0], ['0 failures', 0],
    ['12 passed, 1 failed', 3], ['# fail 10', 3], ['0 failed, exit code 2', 3], ['0 failures, 1 failure', 3],
  ]) {
    fixture(dir, '.ship/CLAIMS.md', `| Claim | Command run | Actual output |\n| --- | --- | --- |\n| Tests pass | npm test | ${output} |\n`)
    assert.equal(run(dir, 'verify-claims').status, status, output)
  }
})

test('requesting help never creates files, and init repairs only missing companions', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const args of [['init'], ['skill-new', 'sample'], ['baseline-waivers', '--approve']]) {
    assert.equal(run(dir, ...args, '--help').status, 0)
    assert.deepEqual(fs.readdirSync(dir), [])
  }
  assert.equal(run(dir, 'init', '--profile', 'strict').status, 0)
  const file = name => path.join(dir, '.ship', name)
  const state = fs.readFileSync(file('state.json'), 'utf8')
  const events = fs.readFileSync(file('events.jsonl'), 'utf8')
  fs.writeFileSync(file('CLAIMS.md'), 'my existing evidence')
  fs.unlinkSync(file('policy.json'))
  assert.equal(run(dir, 'doctor').status, 1)
  assert.equal(run(dir, 'init').status, 0)
  assert.equal(run(dir, 'doctor').status, 0)
  assert.equal(fs.readFileSync(file('CLAIMS.md'), 'utf8'), 'my existing evidence')
  assert.equal(fs.readFileSync(file('state.json'), 'utf8'), state)
  assert.equal(fs.readFileSync(file('events.jsonl'), 'utf8'), events)
  assert.equal(JSON.parse(fs.readFileSync(file('policy.json'))).spend.allowed, false)
})

test('structured annotations preserve known source lines', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fixture(dir, 'card.jsx', '\n'.repeat(18) + 'const card = <img src="photo.png">')
  const sarif = run(dir, 'detect', '--rules', 'img-missing-alt', '--sarif')
  assert.equal(sarif.status, 1)
  assert.equal(JSON.parse(sarif.stdout).runs[0].results[0].locations[0].physicalLocation.region.startLine, 19)
  assert.match(run(dir, 'detect', '--rules', 'img-missing-alt', '--format', 'github').stdout, /file=card.jsx,line=19,/)
})

test('doctor detects invalid checkpoints without rewriting prior state', t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  assert.equal(run(dir, 'init').status, 0)
  const statePath = path.join(dir, '.ship/state.json')
  const valid = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  const invalid = {
    ...valid,
    current_phase: 'build',
    last_verified_commit: null,
    extra_note: 'should live in the brief',
    updated_at: '2026-02-30T14:00:00Z',
    waivers_added: [{ file: 'index.html', line: 0, ruleId: 'long-title', reason: 'reviewed' }]
  }
  delete invalid.mode
  const original = JSON.stringify(invalid)
  fs.writeFileSync(statePath, original)
  const result = run(dir, 'doctor')
  assert.equal(result.status, 1)
  for (const expected of ['state.mode is required', 'state.current_phase must be one of',
    'state.last_verified_commit must be string', 'unknown field "extra_note"', 'state.updated_at must be a date-time',
    'state.waivers_added[0].line must be at least 1', 'state.waivers_added[0].approved is required']) {
    assert.ok(result.stdout.includes(expected), result.stdout)
  }
  assert.equal(run(dir, 'init').status, 0)
  assert.equal(run(dir, 'report').status, 0)
  assert.equal(fs.readFileSync(statePath, 'utf8'), original)
  fs.writeFileSync(statePath, JSON.stringify({
    ...valid,
    current_phase: 'complete',
    updated_at: '2026-12-04T13:30:00+05:30',
    waivers_added: [{ file: 'index.html', line: 1, ruleId: 'long-title', reason: 'reviewed', approved: false }]
  }))
  assert.equal(run(dir, 'doctor').status, 0)
})

test('a failed live fetch cannot pass a mixed selection by checking only local markup', async t => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fixture(dir, 'index.html', '<html><body>Hello</body></html>')
  const server = http.createServer((req, res) => res.destroy())
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close())
  const child = spawn(process.execPath, [cli, 'detect', '--dir', dir, '--json', '--rules', 'default-title,img-missing-alt', '--url', `http://127.0.0.1:${server.address().port}/`])
  let stdout = ''; child.stdout.on('data', chunk => { stdout += chunk })
  assert.equal(await new Promise(resolve => child.on('close', resolve)), 1)
  const result = JSON.parse(stdout)
  assert.equal(result.pass, false)
  assert.ok(result.findings.some(f => f.rule === 'unreachable'))
  assert.deepEqual(result.coverage.applicable_rules, ['img-missing-alt'])
})
