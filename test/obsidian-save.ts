import { reconcile } from '../src/achievements/engine.ts'
import { storyIds } from '../src/campaign/rules.ts'
import { fresh, mainEggIds } from '../src/save/schema.ts'

export function chapterThreeSave() {
  const s = fresh()
  s.heroXp = 90
  s.talentRevision = 1
  s.talents = { camp: 1 }
  s.progress['ach.prog.upgrades_25'] = 1
  for (const id of storyIds.slice(0, 9)) {
    s.campaignStars[id] = 3
    s.clears[id] = { campaign: ['normal', 'veteran'], heroic: ['normal'], iron: ['normal'] }
    s.challengeBadges.heroic.push(id)
    s.challengeBadges.iron.push(id)
  }
  s.sets.heroesClearedWith = ['hero_kaelen']
  s.sets.bossesDefeated = ['boss_grulk', 'boss_skarg', 'boss_velsara']
  s.sets.bestiarySeen = ['boss_grulk', 'boss_skarg', 'boss_velsara']
  s.easterEggsFound = [...mainEggIds].filter((id) => id.startsWith('egg.s0'))
  reconcile(s)
  return s
}

// The chapter four opening wave includes imp; the nine plans cover both branches of every line.
export const chapterFourBook = [
  'imp', 'brute', 'knight', 'wolf', 'shaman', 'ogre', 'gargoyle', 'wraith', 'beetle', 'golem',
  'boss_grulk', 'boss_skarg', 'boss_velsara', 'boss_valkorn',
  ...['archer', 'barracks', 'mage', 'artillery'].flatMap((name) =>
    ['1', '2', '3', '4a', '4b'].map((tier) => name + '_' + tier)),
].sort()
