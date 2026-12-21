import { ok } from 'node:assert/strict'
import type { Battle } from '../src/battle/game.ts'
import { entrance, entryProgress } from '../src/battle/path.ts'
import { foes, type FoeKind } from '../src/battle/roster.ts'
import { step } from '../src/clock.ts'
import type { View } from '../src/world.ts'

// The first combat tick follows the last full stride of the approach.
export function marchTicks(kind: FoeKind, view?: View) {
  return Math.ceil((entryProgress - entrance(view)(kind)) / (foes[kind].speed * step))
}

export function waitForContact(game: Battle) {
  for (let i = 0; i < 5 / step && game.awaitingFirstEnemy; i++) game.update(step)
  ok(!game.awaitingFirstEnemy && game.enemies.length > 0, 'expected an active enemy within five seconds')
}
