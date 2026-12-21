import { forms, nextForm, type Form, type Upgrade } from '../src/battle/growth.ts'
import { towerKinds, type TowerKind } from '../src/battle/roster.ts'
import type { Mode } from '../src/campaign/rules.ts'

type Stage = 'stage-02' | 'stage-03'
type Step = [number, TowerKind | Upgrade]
// Purchase priorities shared by the simulation and the real touch run.
// Every three seconds, spend only what has actually been earned.
const plans: Record<Stage, Record<Mode, Step[]>> = {
  'stage-02': {
    campaign: [
      [1, 'bow'],
      [5, 'magic'],
      [1, 'upgrade'],
      [1, 'upgrade'],
      [3, 'mortar'],
      [1, 'b'],
      [5, 'upgrade'],
      [5, 'upgrade'],
      [5, 'a'],
      [3, 'upgrade'],
      [3, 'upgrade'],
      [3, 'b'],
      [4, 'magic'],
      [4, 'upgrade'],
      [4, 'upgrade'],
      [4, 'a'],
      [2, 'camp'],
      [2, 'upgrade'],
      [2, 'upgrade'],
      [2, 'a'],
      [0, 'bow'],
      [0, 'upgrade'],
      [0, 'upgrade'],
      [0, 'a'],
    ],
    heroic: [
      [1, 'mortar'],
      [1, 'upgrade'],
      [1, 'upgrade'],
      [1, 'a'],
      [5, 'magic'],
      [5, 'upgrade'],
      [5, 'upgrade'],
      [5, 'a'],
      [3, 'magic'],
    ],
    iron: [
      [1, 'camp'],
      [1, 'upgrade'],
      [1, 'upgrade'],
      [1, 'b'],
      [5, 'magic'],
      [5, 'upgrade'],
      [5, 'upgrade'],
      [5, 'b'],
      [3, 'magic'],
      [3, 'upgrade'],
      [3, 'upgrade'],
      [3, 'a'],
    ],
  },
  'stage-03': {
    campaign: [
      [1, 'bow'],
      [1, 'upgrade'],
      [4, 'mortar'],
      [1, 'upgrade'],
      [3, 'magic'],
      [1, 'b'],
      [3, 'upgrade'],
      [3, 'upgrade'],
      [4, 'upgrade'],
      [4, 'upgrade'],
      [4, 'b'],
      [3, 'a'],
      [5, 'magic'],
      [5, 'upgrade'],
      [5, 'upgrade'],
      [5, 'a'],
      [2, 'bow'],
      [2, 'upgrade'],
      [2, 'upgrade'],
      [2, 'a'],
      [6, 'camp'],
      [6, 'upgrade'],
      [6, 'upgrade'],
      [6, 'a'],
    ],
    heroic: [
      [2, 'camp'],
      [2, 'upgrade'],
      [2, 'upgrade'],
      [2, 'b'],
      [3, 'bow'],
      [3, 'upgrade'],
      [3, 'upgrade'],
      [3, 'b'],
      [5, 'magic'],
      [5, 'upgrade'],
      [5, 'upgrade'],
      [5, 'a'],
    ],
    iron: [
      [1, 'bow'],
      [1, 'upgrade'],
      [1, 'upgrade'],
      [4, 'mortar'],
      [4, 'upgrade'],
      [4, 'upgrade'],
      [4, 'a'],
      [1, 'b'],
      [3, 'bow'],
      [3, 'upgrade'],
      [3, 'upgrade'],
      [3, 'a'],
      [5, 'mortar'],
      [5, 'upgrade'],
      [5, 'upgrade'],
    ],
  },
}
export function purchases(stage: Stage, mode: Mode) {
  return price(plans[stage][mode])
}
export function price(steps: Step[]) {
  const built = new Map<number, Form>()
  return steps.map(([index, action]) => {
    const current = built.get(index)
    const build = towerKinds.includes(action as TowerKind)
    const form = build ? forms[action as TowerKind][0]! : nextForm(current!, action as Upgrade)!
    built.set(index, form)
    return { index, action, cost: form.cost, build }
  })
}
