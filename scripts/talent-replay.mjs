// Frozen plans. Compare complete schedules and outcomes, including known regressions.
// No replacement targeting, damage, rewards, wave tables or level overrides.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Battle } from '../src/battle/game.ts'
import { first, stages, starsFor, storyIds } from '../src/campaign/rules.ts'
import { spentStars, talentIds } from '../src/campaign/talents.ts'
import { price, purchases as valley } from '../test/greenvale-plans.ts'
import { purchases as snow } from '../test/frost-plans.ts'
import { purchases as weald } from '../test/gloomwood-plans.ts'
import { purchases as caldera } from '../test/obsidian-plans.ts'
import expected from '../test/talent-results.json' with { type: 'json' }

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const campaignStars = Object.fromEntries(storyIds.slice(0, 6).map((id) => [id, 3]))
const campaignStars27 = Object.fromEntries(storyIds.slice(0, 9).map((id) => [id, 3]))
const campaignStars36 = Object.fromEntries(storyIds.map((id) => [id, 3]))
const early = [0, 1, 3, 6, 12, 18, 30]
const offsets = [-12, -6, -3, -1, 0, 1, 3, 6, 12]
const waits = [17, 120, 360]

function steps(stage, mode) {
  if (stage >= 'stage-10') return caldera(stage, mode)
  if (stage !== first.stage)
    return stage < 'stage-04' ? valley(stage, mode) : stage < 'stage-07' ? snow(stage, mode) : weald(stage, mode)
  // test/campaign.test.ts has its own one-second cadence and no early wave summons.
  if (mode === 'campaign') return price([
    [1, 'bow'], [4, 'magic'], [0, 'camp'], [5, 'mortar'], [2, 'magic'], [3, 'bow'],
    [1, 'upgrade'], [1, 'upgrade'], [1, 'a'], [7, 'bow'], [6, 'magic'],
  ])
  return price([
    [1, 'bow'], [1, 'upgrade'], [1, 'upgrade'], [1, 'b'],
    ...(mode === 'heroic' ? [[4, 'bow'], [0, 'camp']] : []),
  ])
}

// Only different launch/build sequences count. The first heroic plan buys everything at once.
function points({ mode, stage }) {
  const shift = (kind, values) => values.map((offset) => ({ kind, offset }))
  if (mode === 'heroic') return [
    ...shift('build', early),
    ...shift('later', stage === first.stage ? [] : offsets.filter(Boolean)),
  ]
  const original = { kind: 'original', offset: 0 }
  if (mode === 'campaign') return [original]
  return [original, ...shift('early', early), ...shift('chain', offsets)]
}

function play(order, talents, { kind, offset } = {}, delay = 0) {
  const { stage, mode, difficulty } = order
  const plan = steps(stage, mode)
  const mill = stage === first.stage
  const period = mill ? 60 : 180
  const audit = kind === undefined
  const events = createHash('sha256'), frames = createHash('sha256')
  let count = 0, firstFire = null, firstHit = null, firstKill = null
  let frame = 0, tick = 0, last = -1, lead = 0, wait = 0, furthest = 0, leak = null
  const waveSteps = [], ops = []
  const isCh4 = stage >= 'stage-10'
  const isCh3 = !isCh4 && stage >= 'stage-07'
  const starPool = isCh4 ? campaignStars36 : isCh3 ? campaignStars27 : campaignStars
  const heroXp = isCh3 || isCh4 ? 90 : 80
  const maxFrames = isCh3 || isCh4 ? 22000 : 18000
  const boss = isCh4 ? 'boss_valkorn' : isCh3 ? 'boss_velsara' : 'boss_skarg'
  const game = new Battle((e) => {
    if (e.type === 'wave.start') {
      waveSteps.push([frame, tick, e.wave, game.gold])
      wait = 0
    }
    if (e.type === 'enemy.leak') leak = [frame, tick, e.enemyId]
    if (!audit || e.type === 'enemy.enter') return
    count++
    if (e.type === 'tower.fire') firstFire ??= frame
    if (e.type === 'enemy.hit') firstHit ??= frame
    if (e.type === 'enemy.death') firstKill ??= frame
    const baseEvent = isCh3 || isCh4
      ? e
      : e.type === 'wave.start' && 'early' in e
        ? (({ early: _e, ...rest }) => rest)(e)
        : e.type === 'enemy.death'
          ? (({ spellId: _s, foeKind: _f, flying: _fl, ...rest }) => rest)(e)
          : e
    events.update(JSON.stringify([frame, game.gold, baseEvent]))
  }, order, { heroXp, campaignStars: starPool, talents })
  if (audit) {
    // Observe the blocked set at the original march boundary, then delegate unmodified.
    const march = game.march.bind(game)
    game.march = (dt, blocked) => {
      frames.update(JSON.stringify([...blocked].map((e) => e.id)))
      return march(dt, blocked)
    }
  }
  for (; frame < maxFrames && !game.ended; frame++) {
    // The lead-in repeats combat tick zero; poll and launch only once per tick.
    tick = Math.round(game.time * 60)
    assert.equal(tick, frame - lead)
    const fresh = tick !== last
    last = tick
    const place = fresh && (kind === 'build' ? tick >= offset && (tick - offset) % period === 0 :
      kind === 'later' ? tick === 0 || (tick >= period + offset && (tick - offset) % period === 0) :
      tick % period === 0)
    if (place && tick >= delay * 60) {
      if (difficulty === 'veteran' && stage >= 'stage-04') {
        for (const t of game.built.values()) if (t.frozen) {
          assert(game.thaw(t.site.id))
          ops.push([frame, tick, 'thaw', t.site.id])
        }
        const target = game.enemies.find((e) => e.kind === boss) ?? game.enemies[0]
        if (target) for (const power of ['aid', 'rain']) {
          if (game.cast(power, target.pos)) ops.push([frame, tick, 'cast', power, target.id])
        }
      }
      while (plan.length && plan[0].cost <= game.gold) {
        const { build, action, index } = plan.shift()
        const id = game.field.sites[index].id
        assert(build ? game.build(id, action) : game.upgrade(id, action))
        ops.push([frame, tick, build ? 'build' : 'upgrade', id, action])
        if (mill && mode === 'campaign' && (tick || plan.length === 7)) break
      }
    }
    if (fresh && game.canLaunch) {
      const fire = !game.wave || (kind === 'early' ? wait === offset :
        kind === 'chain' ? wait === waits[game.wave - 1] + offset : place && !mill)
      if (fire) {
        assert(game.launch())
        ops.push([frame, tick, 'launch', game.wave])
      } else wait++
    }
    game.update(1 / 60)
    if (game.time === 0) lead++
    for (const e of game.enemies) furthest = Math.max(furthest, e.progress)
    if (audit) frames.update(JSON.stringify([
      frame, tick, game.time, game.awaitingFirstEnemy, game.entryElapsed, game.untilWave,
      game.approaching.map((e) => [e.id, e.kind, e.progress]),
      game.phase, game.wave, game.lives, game.gold, game.kills, game.hero.hp, game.hero.cooldown, game.hero.xp,
      game.enemies.map((e) => [e.id, e.hp, e.progress]),
      [...game.built.values()].map((t) => [t.site.id, t.form.name, t.target?.id, t.volleys, t.cool,
        t.guards.map((g) => [g.hp, g.cool, g.target?.id, g.pos.x, g.pos.y])]),
      game.shots.map((s) => [s.target.id, s.damage, s.age]),
    ]))
  }
  assert(game.ended)
  const won = game.phase === 'won'
  const campaign = mode === 'campaign'
  const margin = game.lives < (campaign ? 20 : 1) ? 0 : +(game.field.routeLength - furthest).toFixed(2)
  const result = { won, grade: campaign ? starsFor(game.lives) : Number(won), lives: game.lives, gold: game.gold, margin }
  if (audit) return { ...result, count, firstFire, firstHit, firstKill, frame,
    ops, lead, waveSteps, events: events.digest('hex'), perFrame: frames.digest('hex') }
  return { ...result, waveSteps, ops, leak }
}

function schedule({ waveSteps, ops }) {
  // Ignore the order between the free first launch and prebuilding at tick zero.
  return JSON.stringify([
    waveSteps.map(([, tick, wave]) => [tick, wave]),
    ops.filter(([, , action]) => action !== 'launch').map(([, ...op]) => op),
    ops.filter(([, , action]) => action === 'launch').map(([, ...op]) => op),
  ])
}

const verified = new Set()
let samples = 0, pairs = 0, restrictions = 0, campaign = 0, challenges = 0
let ch3Samples = 0, ch3Restrictions = 0, ch3Campaign = 0, ch3Challenges = 0
let ch4Samples = 0, ch4Restrictions = 0, ch4Campaign = 0, ch4Challenges = 0
assert.equal(expected.length, 50)
for (const row of expected) {
  const { stage, type, track } = row
  const isCh4 = stage >= 'stage-10'
  const isCh3 = !isCh4 && stage >= 'stage-07'
  if (isCh4) assert.deepEqual(track, talentIds)
  const mode = ['normal', 'veteran'].includes(type) ? 'campaign' : type
  const order = { stage, mode, difficulty: type === 'veteran' ? type : 'normal' }
  const trials = points(order)
  const cells = []
  const levels = {}
  const ranks = isCh3 ? 14 : track.length * 3
  for (let i = 0; i <= ranks; i++) {
    if (i) levels[track[Math.floor((i - 1) / 3)]] = (i - 1) % 3 + 1
    const distinct = new Map()
    for (const trial of trials) {
      const result = play(order, levels, trial)
      const key = schedule(result)
      if (distinct.has(key)) assert.equal(result.won, distinct.get(key).won)
      else distinct.set(key, result)
    }
    const detail = [...distinct.values()]
    if (isCh4) ch4Samples += detail.length
    else if (isCh3) ch3Samples += detail.length
    else samples += detail.length
    cells.push({ cost: spentStars(levels), wins: detail.filter((t) => t.won).length, detail })
  }
  const scores = cells.map((cell) => mode === 'campaign' ? cell.detail[0].grade : cell.wins)
  if (isCh4) {
    assert.equal(cells.at(-1).cost, 36)
    assert(scores[0] > 0)
  }
  console.log(stage, type, track.join('/'), trials.length, scores.join(','))
  for (let i = 1; i < scores.length; i++) {
    if (mode === 'campaign') {
      assert(scores[i] >= scores[i - 1], `${stage} ${type} rank ${i} lost stars`)
      if (isCh4) ch4Campaign++
      else if (isCh3) ch3Campaign++
      else campaign++
    } else {
      assert(scores[i] >= scores[0], `${stage} ${type} rank ${i} below zero investment`)
      if (isCh4) ch4Challenges++
      else if (isCh3) ch3Challenges++
      else challenges++
    }
  }
  const zero = verified.has(stage + type) ? null : play(order, {})
  assert.deepEqual(scores, row.scores)
  assert.equal(hash(cells), row.hash, 'per-point results and timing')
  if (verified.has(stage + type)) continue
  verified.add(stage + type)
  assert.equal(hash(zero), row.zero, 'zero-investment event and state trace')
  if (isCh4) assert(zero.won)
  if (mode === 'campaign') continue
  const allowed = stages[stage][mode].towers
  const disabled = ['bow', 'magic', 'camp', 'mortar'].filter((id) => !allowed.includes(id))
  const active = Object.fromEntries(allowed.slice(0, 2).map((id) => [id, 3]))
  const spells = mode === 'iron' ? { rain: 3, aid: 3 } : {}
  if (stage === 'stage-12' && mode === 'heroic') {
    assert.deepEqual(disabled, [])
    const game = new Battle(undefined, order, { heroXp: 90, campaignStars: campaignStars36, talents: levels })
    assert.equal(game.mission.maxTowerLevel, 3)
    for (const [i, kind] of allowed.entries()) {
      const id = game.field.sites[i].id
      assert(game.build(id, kind) && game.upgrade(id) && game.upgrade(id))
      const before = game.gold
      for (const branch of ['upgrade', 'a', 'b']) assert.equal(game.upgrade(id, branch), false)
      assert.equal(game.gold, before)
      assert.equal(game.built.get(id).form.level, 3)
    }
  } else {
    assert(disabled.length)
    for (const id of isCh4 ? disabled : disabled.slice(0, 1)) {
      assert.deepEqual(play(order, { [id]: 3, ...spells }), zero)
      assert.deepEqual(play(order, { ...active, [id]: 3 }), play(order, active))
    }
  }
  if (isCh4) ch4Restrictions++
  else if (isCh3) ch3Restrictions++
  else restrictions++
  if (!isCh3 && !isCh4 && mode === 'iron' && stage !== 'stage-06') {
    for (let delay = 0; delay <= 30; delay += 3) {
      assert.deepEqual(play(order, active, undefined, delay), play(order, { ...active, rain: 3 }, undefined, delay))
      pairs++
    }
  }
}
for (const stage of storyIds)
  for (const type of ['normal', 'veteran', 'heroic', 'iron']) assert(verified.has(stage + type))
assert.deepEqual([samples, verified.size, restrictions, pairs, campaign, challenges], [2040, 48, 12, 55, 117, 117])
assert.deepEqual([ch3Samples, ch3Restrictions, ch3Campaign, ch3Challenges], [1530, 6, 84, 84])
assert.deepEqual([ch4Samples, ch4Restrictions, ch4Campaign, ch4Challenges], [1938, 6, 108, 108])
console.log(
  `2040+1530+${ch4Samples} schedules, 24+12+12 zero traces, 12+6+6 restrictions, 55 delayed pairs and 117+84+108/117+84+108 rank checks passed`,
)
