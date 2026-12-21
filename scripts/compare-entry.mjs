// Replay identical orders against an archived pre-entry tree and current sources.
// git archive 4fc02dc src | tar -x -C <empty-directory>
// node scripts/compare-entry.mjs <directory> > output/comparison.json
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { Battle } from '../src/battle/game.ts'
import { approachSeconds } from '../src/battle/path.ts'
import { step } from '../src/clock.ts'
import { stages } from '../src/campaign/rules.ts'
import { price, purchases as greenvale } from '../test/greenvale-plans.ts'
import { purchases as frost } from '../test/frost-plans.ts'

if (!process.argv[2]) throw Error('Expected a directory containing the archived pre-entry src tree')
const { Battle: Before } = await import(pathToFileURL(resolve(process.argv[2], 'src/battle/game.ts')))
const campaignStars = Object.fromEntries(Object.keys(stages).map((id) => [id, 3]))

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

function run(Engine, order, defend, replay) {
  const { stage, mode, difficulty } = order
  const heroXp = stage >= 'stage-04' ? 50 : stage === 'stage-01' && mode === 'campaign' ? 0 : 20
  const plan = defend ? purchases(order) : []
  const launches = []
  const actions = []
  let firstHit, firstKill
  let bonus = 0
  let tick = 0
  const game = new Engine((event) => {
    if (event.type === 'wave.start') launches.push(tick)
    if (event.type === 'enemy.hit') firstHit ??= tick
    if (event.type === 'enemy.death') firstKill ??= tick
  }, order, { heroXp, campaignStars })
  function execute(method, ...args) {
    const success = game[method](...args)
    if (success) actions.push({ tick, method, args })
    return success
  }
  // Two controls: the live purchase policy, and the original successful
  // commands at identical combat ticks. Wave calls stay on the launch clock.
  for (; tick < 300 / step && !game.ended; tick++) {
    while (replay?.length && tick === replay[0].tick + approachSeconds / step) {
      const { method, args } = replay.shift()
      assert(execute(method, ...args))
    }
    if (tick % (stage === 'stage-01' ? 60 : 180) === 0) {
      if (!replay && defend && difficulty === 'veteran' && stage >= 'stage-04') {
        for (const tower of game.built.values()) if (tower.frozen) assert(execute('thaw', tower.site.id))
        const target = game.enemies.find((e) => e.kind === 'boss_skarg') ?? game.enemies[0]
        if (target) for (const power of ['aid', 'rain']) execute('cast', power, target.pos)
      }
      while (!replay && plan.length && game.gold >= plan[0].cost) {
        const { index, action, build } = plan.shift()
        const id = game.field.sites[index].id
        assert(execute(build ? 'build' : 'upgrade', id, action))
        if (stage === 'stage-01' && tick > 0) break
      }
      if (game.canLaunch && (!tick || stage !== 'stage-01')) {
        bonus += game.bonus
        assert(game.launch())
      }
    }
    game.update(step)
  }
  const { phase, lives, kills, gold, patrolKills } = game
  const spent = [...game.built.values()].reduce((sum, tower) => sum + tower.spent, 0)
  return {
    phase, lives, kills, gold, spent, bonus, xp: game.hero.xp, patrolKills, launches,
    firstHit, firstKill, ticks: tick, actions,
  }
}

const rows = []
for (const stage of Object.keys(stages)) {
  for (const mode of ['campaign', 'heroic', 'iron']) {
    for (const difficulty of mode === 'campaign' ? ['casual', 'normal', 'veteran'] : ['normal']) {
      for (const defend of [true, false]) {
        const order = { stage, mode, difficulty }
        const before = run(Before, order, defend)
        const after = run(Battle, order, defend)
        const aligned = defend ? run(Battle, order, true, [...before.actions]) : undefined
        const changed = Object.keys(before).filter((key) => !isDeepStrictEqual(before[key], after[key]))
        rows.push({ ...order, defend, before, after, aligned, changed })
      }
    }
  }
}
console.log(JSON.stringify(rows, null, 2))
for (const { before, after, defend, difficulty, aligned } of rows) {
  assert.equal(before.phase, defend ? 'won' : 'lost')
  assert.equal(after.phase, before.phase)
  if (!defend) continue
  assert.deepEqual(after.launches, before.launches)
  assert.equal(after.bonus, before.bonus)
  const delay = approachSeconds / step
  if (difficulty === 'normal') {
    for (const key of ['lives', 'kills', 'gold', 'spent', 'xp']) assert.equal(after[key], before[key])
    assert.equal(after.firstHit, before.firstHit + delay)
    assert.equal(after.firstKill, before.firstKill + delay)
  }
  assert.deepEqual(aligned, {
    ...before,
    firstHit: before.firstHit + delay,
    firstKill: before.firstKill + delay,
    ticks: before.ticks + delay,
    actions: before.actions.map((action) => ({ ...action, tick: action.tick + delay })),
  })
}
