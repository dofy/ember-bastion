import type { TowerKind } from '../src/battle/roster.ts'
import type { Mode } from '../src/campaign/rules.ts'
import type { Upgrade } from '../src/battle/growth.ts'
import { price } from './greenvale-plans.ts'
import { frostStages } from '../src/campaign/frost.ts'

type Site = [number, TowerKind, 'a' | 'b']
type SnowStage = keyof typeof frostStages

const paths: Record<SnowStage, Record<Mode, Site[]>> = {
  'stage-04': {
    campaign: [
      [1, 'bow', 'b'],
      [2, 'magic', 'a'],
      [3, 'mortar', 'b'],
      [4, 'magic', 'a'],
      [0, 'bow', 'a'],
      [5, 'camp', 'b'],
    ],
    heroic: [
      [1, 'mortar', 'b'],
      [2, 'magic', 'a'],
      [3, 'camp', 'b'],
      [4, 'magic', 'b'],
    ],
    iron: [
      [1, 'bow', 'a'],
      [2, 'bow', 'b'],
      [3, 'magic', 'a'],
      [4, 'magic', 'b'],
    ],
  },
  'stage-05': {
    campaign: [
      [2, 'bow', 'b'],
      [0, 'mortar', 'b'],
      [3, 'magic', 'a'],
      [4, 'magic', 'a'],
      [1, 'bow', 'a'],
      [5, 'camp', 'b'],
    ],
    heroic: [
      [2, 'bow', 'b'],
      [0, 'mortar', 'b'],
      [3, 'camp', 'b'],
      [4, 'mortar', 'b'],
    ],
    iron: [
      [2, 'mortar', 'b'],
      [0, 'camp', 'b'],
      [3, 'mortar', 'b'],
      [4, 'camp', 'b'],
    ],
  },
  'stage-06': {
    campaign: [
      [1, 'bow', 'b'],
      [2, 'mortar', 'b'],
      [4, 'magic', 'a'],
      [5, 'bow', 'a'],
      [6, 'bow', 'b'],
      [0, 'bow', 'a'],
      [3, 'magic', 'b'],
    ],
    heroic: [
      [1, 'bow', 'b'],
      [2, 'mortar', 'b'],
      [4, 'magic', 'a'],
      [5, 'magic', 'b'],
    ],
    iron: [
      [1, 'bow', 'a'],
      [2, 'bow', 'b'],
      [3, 'magic', 'a'],
      [4, 'magic', 'b'],
    ],
  },
}

export function purchases(stage: SnowStage, mode: Mode) {
  const path = paths[stage][mode]
  const steps: [number, TowerKind | Upgrade][] = []
  path.forEach(([index, kind, branch]) => {
    steps.push([index, kind])
    steps.push([index, 'upgrade'], [index, 'upgrade'], [index, branch])
  })
  return price(steps)
}
