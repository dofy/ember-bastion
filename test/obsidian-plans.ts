import type { TowerKind } from '../src/battle/roster.ts'
import type { Mode } from '../src/campaign/rules.ts'
import type { Upgrade } from '../src/battle/growth.ts'
import type { obsidianStages } from '../src/campaign/obsidian.ts'
import { price } from './greenvale-plans.ts'

type Stage = keyof typeof obsidianStages
type Site = [number, TowerKind, ('a' | 'b')?]
const paths: Record<Stage, Record<Mode, Site[]>> = {
  'stage-10': {
    campaign: [[1, 'mortar', 'b'], [2, 'bow', 'b'], [4, 'magic', 'a'], [6, 'bow', 'a'],
      [3, 'mortar', 'b'], [0, 'bow', 'b'], [5, 'magic', 'b'], [7, 'camp', 'a']],
    heroic: [[1, 'mortar', 'b'], [2, 'bow', 'b'], [4, 'magic', 'a'], [6, 'bow', 'a'], [3, 'bow', 'b']],
    iron: [[1, 'mortar', 'b'], [2, 'camp', 'b'], [4, 'mortar', 'b'], [6, 'mortar', 'b'],
      [3, 'mortar', 'b'], [5, 'camp', 'a'], [0, 'mortar', 'b']],
  },
  'stage-11': {
    campaign: [[1, 'mortar', 'b'], [2, 'mortar', 'b'], [5, 'magic', 'b'], [6, 'bow', 'a'],
      [3, 'mortar', 'b'], [4, 'magic', 'b'], [0, 'mortar', 'b'], [7, 'bow', 'b']],
    heroic: [[1, 'mortar', 'b'], [2, 'bow', 'b'], [5, 'bow', 'a'], [6, 'bow', 'b'], [3, 'camp', 'a']],
    iron: [[1, 'mortar', 'b'], [2, 'mortar', 'b'], [5, 'magic', 'a'], [6, 'bow', 'b'],
      [3, 'mortar', 'b'], [4, 'mortar', 'b'], [0, 'mortar', 'b']],
  },
  'stage-12': {
    campaign: [[1, 'mortar', 'b'], [2, 'mortar', 'b'], [4, 'mortar', 'a'], [7, 'bow', 'a'],
      [5, 'magic', 'b'], [3, 'mortar', 'a'], [6, 'mortar', 'b'], [8, 'bow', 'b'], [0, 'bow', 'b']],
    heroic: [[1, 'bow'], [2, 'magic'], [4, 'bow'], [5, 'magic'], [7, 'bow'], [3, 'magic'],
      [6, 'bow'], [8, 'magic'], [0, 'bow']],
    iron: [[1, 'mortar', 'b'], [2, 'mortar', 'b'], [4, 'magic', 'a'], [7, 'mortar', 'b'],
      [5, 'magic', 'b'], [3, 'mortar', 'b'], [6, 'camp', 'b']],
  },
}

export function purchases(stage: Stage, mode: Mode) {
  const steps: [number, TowerKind | Upgrade][] = []
  for (const [i, kind, branch] of paths[stage][mode]) {
    steps.push([i, kind], [i, 'upgrade'], [i, 'upgrade'])
    if (branch) steps.push([i, branch])
  }
  return price(steps)
}
