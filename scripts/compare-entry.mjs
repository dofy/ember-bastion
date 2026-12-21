// Replay identical orders against an archived pre-entry tree and current sources.
// git archive 4fc02dc src | tar -x -C <empty-directory>
// node scripts/compare-entry.mjs <directory> > output/comparison.json
// Append --report to record changed timings and rejected commands in a
// combat-aligned replay. The original exact-parity assertions remain the default.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Battle } from '../src/battle/game.ts'
import { step } from '../src/clock.ts'
import { stages, starsFor } from '../src/campaign/rules.ts'
import { foes } from '../src/battle/roster.ts'
import { price, purchases as greenvale } from '../test/greenvale-plans.ts'
import { purchases as frost } from '../test/frost-plans.ts'

if (!process.argv[2]) throw Error('Expected a directory containing the archived pre-entry src tree')
const { Battle: Before } = await import(pathToFileURL(resolve(process.argv[2], 'src/battle/game.ts')))
const campaignStars = Object.fromEntries(Object.keys(stages).map((id) => [id, 3]))
const waits = [17, 120, 360, 719]
const report = process.argv.includes('--report')

function shouldCall(policy, wave, waiting, decision, stage) {
  if (!wave || policy === 'earliest') return true
  if (policy === 'fixed') return decision && stage !== 'stage-01'
  if (policy === 'successive') return waiting === waits[(wave - 1) % waits.length]
  return false
}

function purchases({ stage, mode }) {
  if (stage >= 'stage-04') return frost(stage, mode)
  if (stage !== 'stage-01') return greenvale(stage, mode)
  if (mode === 'campaign') return price([
    [1, 'bow'], [4, 'magic'], [0, 'camp'], [5, 'mortar'], [2, 'magic'], [3, 'bow'],
    [1, 'upgrade'], [1, 'upgrade'], [1, 'a'], [7, 'bow'], [6, 'magic'],
  ])
  const plan = [[1, 'bow'], [1, 'upgrade'], [1, 'upgrade'], [1, 'b']]
  if (mode === 'heroic') plan.push([4, 'bow'], [0, 'camp'])
  return price(plan)
}

function run(Engine, order, defend, policy, replay, decisionStart = 0, delay = 0) {
  const { stage, mode, difficulty } = order
  const heroXp = stage >= 'stage-04' ? 50 : stage === 'stage-01' && mode === 'campaign' ? 0 : 20
  const plan = defend ? purchases(order) : []
  const launches = []
  const rewards = []
  const skills = []
  const actions = []
  let firstHit, firstKill
  let waiting = 0
  let bonus = 0
  let bounty = 0
  let tick = 0
  const game = new Engine((event) => {
    if (event.type === 'wave.start') {
      launches.push(tick)
      waiting = 0
    }
    if (event.type === 'enemy.hit') firstHit ??= tick
    if (event.type === 'enemy.death') {
      firstKill ??= tick
      const enemy = game.enemies.find((e) => e.id === event.enemyId)
      bounty += foes[enemy.kind].gold
    }
  }, order, { heroXp, campaignStars })
  const initial = game.gold
  function execute(method, ...args) {
    const success = game[method](...args)
    if (success) actions.push({ tick, method, args })
    return success
  }
  // Keep the original wall-time polling intervals, including the opening.
  // Independently replay successful orders at their original combat ticks.
  for (; tick < 300 / step && !game.ended; tick++) {
    while (replay?.length && tick === replay[0].tick + delay) {
      const { method, args } = replay.shift()
      const accepted = execute(method, ...args)
      if (!accepted && report) actions.push({ tick, method, args, denied: true, gold: game.gold, wave: game.wave })
      else assert(accepted)
    }
    const decision = (tick - decisionStart) % (stage === 'stage-01' ? 60 : 180) === 0
    if (decision) {
      if (!replay && defend && difficulty === 'veteran' && stage >= 'stage-04') {
        for (const tower of game.built.values()) if (tower.frozen) assert(execute('thaw', tower.site.id))
        const target = game.enemies.find((e) => e.kind === 'boss_skarg') ?? game.enemies[0]
        if (target) for (const power of ['aid', 'rain']) execute('cast', power, target.pos)
      }
      while (!replay && plan.length && game.gold >= plan[0].cost) {
        const { index, action, build } = plan.shift()
        const id = game.field.sites[index].id
        assert(execute(build ? 'build' : 'upgrade', id, action))
        if (stage === 'stage-01' && tick > decisionStart) break
      }
    }
    if (game.canLaunch) {
      if (shouldCall(policy, game.wave, waiting, decision, stage)) {
        const expected = game.gold + game.bonus
        rewards.push({ waiting, remaining: game.untilWave, bonus: game.bonus })
        bonus += game.bonus
        assert(game.launch())
        assert.equal(game.gold, expected)
        assert.equal(game.canLaunch, false)
      } else waiting++
    }
    game.update(step)
    for (const { kind, roar, throwIce, hammer } of game.enemies) {
      if (roar === 7) skills.push({ tick, kind, skill: 'roar' })
      if (throwIce === 5) skills.push({ tick, kind, skill: 'ice' })
      if (hammer === 6) skills.push({ tick, kind, skill: 'hammer' })
    }
  }
  const { phase, lives, kills, gold, patrolKills } = game
  const spent = [...game.built.values()].reduce((sum, tower) => sum + tower.spent, 0)
  assert.equal(initial + bonus + bounty - spent, gold)
  assert(['won', 'lost'].includes(phase))
  return {
    initial, bounty, stars: mode === 'campaign' ? starsFor(lives) : 0,
    badge: mode !== 'campaign' && phase === 'won' ? mode : null,
    pending: replay?.length ?? 0,
    phase, lives, kills, gold, spent, bonus, xp: game.hero.xp, patrolKills, launches, time: game.time,
    rewards, skills, firstHit, firstKill, ticks: tick, actions,
  }
}

const rows = []
for (const stage of Object.keys(stages)) {
  for (const mode of ['campaign', 'heroic', 'iron']) {
    for (const difficulty of mode === 'campaign' ? ['casual', 'normal', 'veteran'] : ['normal']) {
      for (const defend of [true, false]) {
        const order = { stage, mode, difficulty }
        const policies = ['fixed']
        if (difficulty === 'normal' && mode !== 'heroic') policies.push('earliest', 'successive', 'auto')
        for (const policy of policies) {
          const before = run(Before, order, defend, policy)
          const after = run(Battle, order, defend, policy)
          const delay = after.ticks - Math.round(after.time / step)
          const aligned = run(Battle, order, defend, policy, [...before.actions], 0, delay)
          // Separately measure the original policy starting at first contact.
          // Unlike the command replay, this still checks funds at each poll.
          const control = report ? run(Battle, order, defend, policy, undefined, delay) : undefined
          rows.push({ ...order, defend, policy, before, after, aligned, control })
        }
      }
    }
  }
}
console.log(JSON.stringify(rows, null, 2))
for (const { before, after, defend, policy, aligned } of rows) {
  const delay = after.ticks - Math.round(after.time / step)
  const later = (tick) => tick === undefined ? undefined : tick + delay
  if (policy === 'fixed' || !defend) assert.equal(before.phase, defend ? 'won' : 'lost')
  assert(['won', 'lost'].includes(before.phase))
  if (report) {
    if (before.phase === 'won') assert.equal(after.phase, 'won')
    if (!defend) assert.equal(after.phase, 'lost')
    assert(after.stars >= before.stars)
    if (before.badge) assert.equal(after.badge, before.badge)
    if (policy === 'auto') assert.equal(after.bonus, 0)
    // The fixed policy can cast before a replayed order. Both must wait
    // until the first crossing, including when a hero starts in range.
    for (const result of [after, aligned]) {
      if (result.firstHit !== undefined) assert(result.firstHit >= delay)
      if (result.firstKill !== undefined) assert(result.firstKill >= result.firstHit)
    }
    continue
  }
  const expected = {
    ...before,
    launches: before.launches.map((t) => t ? later(t) : 0),
    skills: before.skills.map((skill) => ({ ...skill, tick: later(skill.tick) })),
    firstHit: later(before.firstHit),
    firstKill: later(before.firstKill),
    ticks: before.ticks + delay,
  }
  assert.deepEqual(after, {
    ...expected,
    actions: before.actions.map((action) => ({ ...action, tick: action.tick ? later(action.tick) : 0 })),
  })
  assert.deepEqual(aligned, {
    ...expected,
    actions: before.actions.map((action) => ({ ...action, tick: later(action.tick) })),
  })
}
