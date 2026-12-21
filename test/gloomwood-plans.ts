import type { TowerKind } from '../src/battle/roster.ts'
import type { Mode } from '../src/campaign/rules.ts'
import type { Upgrade } from '../src/battle/growth.ts'
import { price } from './greenvale-plans.ts'
import { gloomwoodStages } from '../src/campaign/gloomwood.ts'

type Site = [number, TowerKind, 'a' | 'b']
type GloomStage = keyof typeof gloomwoodStages

// Site indices:
// stage-07 (ruins): 0 lichen, 1 archway, 2 shrine, 3 hollow, 4 broken, 5 canopy, 6 stump
// stage-08 (causeway): 0 reed, 1 mire, 2 bog, 3 plank, 4 lantern, 5 tangle, 6 causeway
// stage-09 (grove): 0 root, 1 glade, 2 moss, 3 altar, 4 bark, 5 dew, 6 bough, 7 sanctum
const paths: Record<GloomStage, Record<Mode, Site[]>> = {
  'stage-07': {
    campaign: [
      [1, 'bow', 'b'],
      [2, 'mortar', 'b'],
      [3, 'bow', 'a'],
      [4, 'magic', 'a'],
      [0, 'bow', 'b'],
      [5, 'camp', 'b'],
      [6, 'magic', 'b'],
    ],
    heroic: [
      [1, 'bow', 'b'],
      [2, 'magic', 'a'],
      [3, 'bow', 'a'],
      [4, 'bow', 'b'],
      [5, 'magic', 'a'],
    ],
    iron: [
      [1, 'bow', 'a'],
      [2, 'bow', 'b'],
      [4, 'bow', 'b'],
      [3, 'magic', 'a'],
      [0, 'bow', 'a'],
      [5, 'magic', 'a'],
      [6, 'magic', 'a'],
    ],
  },
  'stage-08': {
    campaign: [
      [1, 'mortar', 'b'],
      [0, 'bow', 'b'],
      [2, 'magic', 'a'],
      [3, 'bow', 'a'],
      [4, 'mortar', 'b'],
      [5, 'camp', 'b'],
      [6, 'magic', 'a'],
    ],
    heroic: [
      [1, 'mortar', 'b'],
      [2, 'magic', 'a'],
      [3, 'mortar', 'b'],
      [4, 'magic', 'a'],
      [0, 'camp', 'b'],
    ],
    iron: [
      [1, 'mortar', 'b'],
      [2, 'magic', 'a'],
      [3, 'mortar', 'b'],
      [4, 'magic', 'b'],
    ],
  },
  'stage-09': {
    campaign: [
      [1, 'bow', 'b'],
      [2, 'mortar', 'b'],
      [4, 'bow', 'a'],
      [5, 'magic', 'a'],
      [0, 'bow', 'b'],
      [6, 'bow', 'a'],
      [7, 'magic', 'a'],
      [3, 'bow', 'b'],
    ],
    heroic: [
      [1, 'bow', 'b'],
      [2, 'magic', 'a'],
      [4, 'bow', 'a'],
      [5, 'camp', 'b'],
      [6, 'bow', 'a'],
    ],
    iron: [
      [1, 'bow', 'a'],
      [2, 'bow', 'b'],
      [4, 'magic', 'a'],
      [5, 'bow', 'b'],
      [6, 'magic', 'a'],
      [7, 'bow', 'a'],
      [0, 'bow', 'b'],
    ],
  },
}

export function purchases(stage: GloomStage, mode: Mode) {
  const path = paths[stage][mode]
  const steps: [number, TowerKind | Upgrade][] = []
  path.forEach(([index, kind, branch]) => {
    steps.push([index, kind])
    steps.push([index, 'upgrade'], [index, 'upgrade'], [index, branch])
  })
  return price(steps)
}
