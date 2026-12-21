import { forms, type Form } from '../battle/growth.ts'
import { towerKinds, type FoeKind } from '../battle/roster.ts'

export const regular = [
  'imp', 'brute', 'knight', 'wolf', 'shaman', 'ogre', 'gargoyle', 'wraith', 'beetle', 'golem',
] as const satisfies readonly FoeKind[]
export const bosses = [
  'boss_grulk', 'boss_skarg', 'boss_velsara', 'boss_valkorn',
] as const satisfies readonly FoeKind[]

const names = { bow: 'archer', camp: 'barracks', magic: 'mage', mortar: 'artillery' }
export function formId(form: Form) {
  return `${names[form.kind]}_${form.level}${form.branch ?? ''}`
}
export const towerForms = new Map(towerKinds.flatMap((kind) =>
  forms[kind].map((form) => [formId(form), form] as const)))
export const towers = [...towerForms.keys()]
export const specializations = towers.filter((id) => towerForms.get(id)!.branch)
export const bookIds = [...regular, ...bosses, ...towers]
const allowed = new Set(bookIds)

export function bookProgress(seen: readonly string[]) {
  return new Set(seen.filter((id) => allowed.has(id))).size
}

export function restoreBook(seen: string[], defeated: string[], built: string[]) {
  const known = new Set(seen.filter((id) => allowed.has(id)))
  for (const id of bosses) if (defeated.includes(id)) known.add(id)
  for (const id of built) {
    const form = towerForms.get(id)
    if (!form?.branch) continue
    for (const base of forms[form.kind]) if (base.level < 4) known.add(formId(base))
    known.add(id)
  }
  return [...known]
}
