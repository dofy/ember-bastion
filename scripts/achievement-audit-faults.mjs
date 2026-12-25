// Negative controls for scripts/achievement-audit.mjs: each injects one test-side fault and must fail
// the named rows with the named reason and exit non-zero. Output carries ids: internal only.
import { spawnSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const out = resolve(process.argv[2] ?? join(root, 'output/achievement-audit-faults'))
const unproven = '重复触发条件未证实'
const controls = [
  { fault: 'rematch', only: 'first-run', note: unproven,
    ids: ['ach.combat.early_waves', 'ach.challenge.perfect_stage', 'ach.challenge.only_archer', 'ach.challenge.max_5_towers'] },
  { fault: 'source', only: 'veteran', note: unproven, ids: ['ach.challenge.veteran_one'] },
  { fault: 'evidence', only: 'first-run,kills,book,talents', note: unproven,
    ids: ['ach.combat.first_blood', 'ach.prog.first_lv4', 'ach.combat.kill_100', 'ach.prog.all_8_lv4',
      'ach.collection.bestiary', 'ach.prog.upgrades_25'] },
  { fault: 'whisper', only: 'tour', stops: 'stage-01', note: '首触未见本次新发现提示',
    ids: ['egg.s01.waterfall_vault', 'egg.s01.fluffy_sheep'] },
  { fault: 'replay-write', only: 'tour', stops: 'stage-01', note: '重复触发未保持首解或有新增写入',
    ids: ['egg.s01.windmill_meal', 'egg.s01.waterfall_vault', 'egg.s01.fluffy_sheep'] },
  { fault: 'twin', only: 'pair', note: '浏览器结果与同源推演不一致', ids: ['ach.challenge.steel_powder'] },
  { fault: 'pageerror', only: 'pair', note: '页面异常（pageerror 或 console.error）', ids: ['ach.challenge.steel_powder'] },
]

await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
const results = []
for (const c of controls) {
  const dir = join(out, c.fault)
  const env = { ...process.env, AUDIT_FAULT: c.fault, AUDIT_ONLY: c.only, ...(c.stops ? { AUDIT_STOPS: c.stops } : {}) }
  const run = spawnSync(process.execPath, [join(root, 'scripts/achievement-audit.mjs'), dir], { cwd: root, env, encoding: 'utf8' })
  const audit = JSON.parse(await readFile(join(dir, 'internal/audit.json'), 'utf8'))
  const rows = c.ids.map((id) => ({ id, code: audit.rows[id].code, status: audit.rows[id].status, notes: audit.rows[id].notes }))
  const caught = run.status !== 0 && rows.every((r) => r.status === '失败' && r.notes.includes(c.note))
  results.push({ ...c, exit: run.status, caught, rows })
  process.stdout.write(`${c.fault} exit=${run.status} ${caught ? 'caught' : 'MISSED'} ${rows.map((r) => r.code + ':' + r.status).join(' ')}\n`)
}
await writeFile(join(out, 'negative-controls.json'), JSON.stringify(results, null, 2))
if (results.some((r) => !r.caught)) process.exitCode = 1
