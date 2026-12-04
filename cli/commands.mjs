import fs from 'node:fs'
import path from 'node:path'
import { readStateSafe, stateIssues, writeState, appendEvent, readEvents } from './core/state.mjs'
import { verifyClaimsMarkdown } from './rules/claims.mjs'

const runFiles = ['CLAIMS.md', 'DECISIONS.md', 'policy.json']

function ensureFile(file, content) {
  try {
    fs.writeFileSync(file, content, { flag: 'wx' })
  } catch (error) {
    if (error.code !== 'EEXIST' || !fs.lstatSync(file).isFile()) throw error
  }
}

// Evidence-table lint checks consistency, not whether commands ran or output is authentic.
export function runCommand(command, argv) {
  const get = name => {
    const i = argv.indexOf(name)
    if (i < 0) return null
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`${name} needs a value`)
    return argv[i + 1]
  }
  try {
    const root = path.resolve(get('--dir') || process.cwd())
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('Project directory does not exist')
    const dir = path.join(root, '.ship')
    const claims = path.join(dir, 'CLAIMS.md')
    const roadmap = path.join(dir, 'ROADMAP.md')
    const { state, error } = readStateSafe(root)
    if (error && ['doctor', 'report', 'init'].includes(command)) throw new Error(error)
    if (command === 'init') {
      const profile = get('--profile') || 'standard'
      if (!['spike', 'standard', 'strict'].includes(profile)) throw new Error('Profile must be spike, standard, or strict')
      fs.mkdirSync(dir, { recursive: true })
      const settings = Object.fromEntries(['spend', 'outbound_send', 'publish_registry', 'production_data', 'network_write', 'infra_mutation', 'physical_action'].map(key => [key, { allowed: false }]))
      ensureFile(claims, '| Claim | Command run | Actual output |\n| --- | --- | --- |\n')
      ensureFile(path.join(dir, 'DECISIONS.md'), '# Decisions\n\n')
      ensureFile(path.join(dir, 'policy.json'), JSON.stringify(settings, null, 2) + '\n')
      if (!state && writeState(root, { mode: 'without-me', profile, current_phase: 'phase-0-framing', selected_skills: ['ship-without-me'], completion_state: 'in-progress', open_critical_gaps: [], waivers_added: [] }, { createOnly: true })) {
        appendEvent(root, { action: 'init', profile })
        console.log('[OK] Initialized .ship/ run state.')
      } else {
        console.log('[OK] Existing run state preserved.')
      }
      return 0
    }
    if (command === 'verify-claims') {
      if (!fs.existsSync(claims)) throw new Error('.ship/CLAIMS.md not found')
      const result = verifyClaimsMarkdown(fs.readFileSync(claims, 'utf8'), fs.existsSync(roadmap) ? fs.readFileSync(roadmap, 'utf8') : '')
      result.evidenceAuthenticity = 'not checked: commands are not executed and output is not authenticated'
      if (argv.includes('--json')) console.log(JSON.stringify(result, null, 2))
      else {
        for (const issue of result.issues) console.log(`[ERROR] ${issue.ruleId}: ${issue.message}`)
        console.log(`${result.ok ? '[OK] Claim table lint passed.' : '[ERROR] Claim table lint failed.'} Commands and output were not verified.`)
      }
      return result.ok ? 0 : 3
    }
    if (command === 'doctor') {
      const supportedNode = Number(process.versions.node.split('.')[0]) >= 18
      console.log(`[${supportedNode ? 'OK' : 'ERROR'}] Node ${process.version}`)
      console.log(`[${state ? 'OK' : 'WARN'}] ${state ? 'Run state found' : 'No run state; run ship init to create it'}`)
      const issues = state ? stateIssues(state) : []
      for (const issue of issues) console.log(`[ERROR] .ship/state.json ${issue}`)
      const missing = runFiles.filter(name => !fs.lstatSync(path.join(dir, name), { throwIfNoEntry: false })?.isFile())
      for (const name of missing) console.log(`[WARN] Missing .ship/${name}; run ship init to restore required files`)
      return supportedNode && state && !issues.length && !missing.length ? 0 : 1
    }
    if (command === 'report') {
      const status = fs.existsSync(claims) ? verifyClaimsMarkdown(fs.readFileSync(claims, 'utf8'), fs.existsSync(roadmap) ? fs.readFileSync(roadmap, 'utf8') : '') : null
      console.log(`# Ship Run Report\n- Phase: ${state?.current_phase ?? 'unknown'}\n- Profile: ${state?.profile ?? 'unknown'}\n- Completion state: ${state?.completion_state ?? 'unknown'}\n- Claim table: ${status ? `${status.rowsChecked} rows, ${status.issues.length} lint issue(s)` : 'missing'}\n- Evidence authenticity: not checked\n- Logged events: ${readEvents(root).length}`)
      return 0
    }
    if (command === 'skill-new') {
      const slug = argv[1] && !argv[1].startsWith('-') ? argv[1] : null
      if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 64) throw new Error('Provide a lowercase hyphenated skill slug (at most 64 characters)')
      const target = path.join(root, 'skills', slug)
      if (fs.existsSync(target)) throw new Error(`Skill already exists: ${slug}`)
      fs.mkdirSync(path.join(target, 'eval'), { recursive: true })
      fs.writeFileSync(path.join(target, 'SKILL.md'), `---\nname: ${slug}\ndescription: >\n  Use when a project needs the ${slug.replace(/-/g, ' ')} decision.\nlicense: MIT\n---\n\n# ${slug}\n\n**The question this skill answers:** What is the safe choice for this surface?\n\n## Derive\n\n- Local use ├─ choose local state; verify persistence.\n- Shared use ├─ enforce access at the data boundary.\n- Risky use ├─ identify the failure path before implementation.\n\n## How you'll know you got it wrong\n\n| Symptom | Root cause |\n| --- | --- |\n| The result has no verification | The evidence step was skipped |\n\n## Verify\n\nRun a relevant positive and negative test.\n\n## Don't\n\n- Never claim an unrun check passed.\n`)
      const example = { id: `${slug}-01`, situation: `A local project needs ${slug.replace(/-/g, ' ')} without shared state.`, expect: { branch: 'local state', because: 'no shared state is required' }, forbid_symptoms: ['The result has no verification'], artifact_rules: [] }
      fs.writeFileSync(path.join(target, 'eval', 'cases.jsonl'), `${JSON.stringify(example)}\n`)
      console.log(`[OK] Scaffolded skills/${slug}; edit the example before treating it as an evaluation.`)
      return 0
    }
    throw new Error(`Unknown command: ${command}`)
  } catch (err) {
    console.error(`[ERROR] ${err.message}`)
    return 2
  }
}
