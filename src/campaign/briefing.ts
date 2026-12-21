import {
  available,
  chapters,
  chapterOf,
  difficulties,
  difficultyHp,
  modes,
  stages,
  starsFor,
  type Orders,
  type Mode,
  type Difficulty,
} from './rules.ts'
import { towers } from '../battle/roster.ts'
import type { Battle } from '../battle/game.ts'
import type { CampaignStore } from '../save/campaign.ts'
import './briefing.css'

const byId = (id: string) => document.getElementById(id)!
const panel = byId('briefing')
const modeButtons = panel.querySelectorAll<HTMLButtonElement>('[data-mode]')
const settings = panel.querySelectorAll<HTMLButtonElement>('[data-difficulty]')

export function mountBriefing(
  store: CampaignStore,
  deploy: (orders: Orders) => void,
  feedback: (ok: boolean) => void,
) {
  let draft: Orders
  function update() {
    const { stage, mode, difficulty } = draft
    const save = store.data
    const spec = stages[stage]!
    const stars = save.campaignStars[stage] ?? 0
    byId('brief-chapter').textContent = chapters[chapterOf(stage)]!.title + '　◆　出战简报'
    byId('stage-name').textContent = spec.name
    byId('stars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars)
    byId('stars').setAttribute('aria-label', '历史最高 ' + stars + ' 星')
    byId('mode-hint').textContent = stars < 3 ? '战役获得三星后解锁两项挑战' : '两项挑战各记一枚徽章'
    byId('difficulty').hidden = mode !== 'campaign'
    for (const button of modeButtons) {
      const id = button.dataset.mode as Mode
      const won = id === 'campaign' ? stars > 0 : save.challengeBadges[id].includes(stage)
      button.setAttribute('aria-pressed', String(id === mode))
      button.setAttribute('aria-disabled', String(id !== 'campaign' && stars < 3))
      button.classList.toggle('cleared', won)
      button.setAttribute(
        'aria-label',
        modes[id] + (won ? '，已通关' : id !== 'campaign' && stars < 3 ? '，未解锁' : ''),
      )
    }
    for (const button of settings) {
      const key = button.dataset.difficulty as Difficulty
      button.setAttribute('aria-pressed', String(key === difficulty))
      button.classList.toggle('cleared', save.clears[stage]?.campaign?.includes(key) ?? false)
    }
    let heading, detail
    if (mode === 'campaign') {
      heading =
        difficulties[difficulty] +
        ' · ' +
        spec.campaign.length +
        ' 波 · 敌军生命 ' +
        Math.round(difficultyHp[difficulty] * 100) +
        '%'
      detail = '剩余生命 ≥18 得三星，≥10 得两星。'
    } else {
      const encounter = spec[mode]
      heading = encounter.towers.map((k) => towers[k].role).join('、') + ' · ' + encounter.gold + ' 金'
      detail =
        mode === 'heroic'
          ? '单波精英来袭，不能放过任何一名敌人。'
          : encounter.waves.length + ' 波攻势，城门仅 1 点生命，禁用天火与民兵法术。'
    }
    byId('conditions').textContent = heading
    const goal = byId('objective')
    goal.replaceChildren(
      ...detail.split(/(?<=，)/).map((part) => {
        const span = document.createElement('span')
        span.textContent = part
        if (mode === 'campaign') span.style.whiteSpace = 'nowrap'
        return span
      }),
    )
    const towerCap = mode === 'campaign' ? 4 : spec[mode].maxTowerLevel ?? 4
    byId('warden-cap').textContent =
      '凯兰上限 ' +
      spec.levelCap +
      ' 级' +
      (towerCap < 4 ? '　◆　防御塔上限 ' + towerCap + ' 级' : '') +
      (mode !== 'campaign'
        ? ''
        : stage === 'stage-03'
          ? '　◆　末波迎战格鲁克'
          : stage === 'stage-06'
            ? '　◆　斯卡格 · 点塔破冰'
            : stage === 'stage-09'
              ? '　◆　末波迎战维尔萨拉'
              : spec.briefing
                ? '　◆　' + spec.briefing
                : '')
  }
  for (const button of modeButtons)
    button.onclick = () => {
      if (button.getAttribute('aria-disabled') === 'true') {
        byId('mode-hint').textContent = '尚未解锁 · 战役至少保留 18 点生命'
        feedback(false)
        return
      }
      draft.mode = button.dataset.mode as Mode
      update()
      feedback(true)
    }
  for (const button of settings)
    button.onclick = () => {
      draft.difficulty = button.dataset.difficulty as Difficulty
      update()
      feedback(true)
    }
  byId('deploy').onclick = () => {
    const next: Orders = { ...draft, difficulty: draft.mode === 'campaign' ? draft.difficulty : 'normal' }
    if (!available(next, store.data)) {
      feedback(false)
      return
    }
    deploy(next)
  }
  return {
    show(orders: Orders) {
      draft = { stage: orders.stage, mode: orders.mode, difficulty: orders.difficulty }
      update()
      panel.hidden = false
      panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
    },
    hide() {
      panel.hidden = true
    },
    summary(game: Battle) {
      const { mode, name, difficulty } = game.mission
      const cleared = game.phase === 'won'
      byId('battle-caption').textContent =
        name + '　◆　' + (mode === 'campaign' ? difficulties[difficulty] : modes[mode])
      const starCount = starsFor(game.lives)
      const reward = byId('reward')
      reward.hidden = !cleared
      if (cleared)
        reward.textContent =
          mode === 'campaign'
            ? '★'.repeat(starCount) + '☆'.repeat(3 - starCount)
            : mode === 'heroic'
              ? '银翼徽章'
              : '钢铁徽章'
      if (cleared && mode !== 'campaign') {
        reward.prepend(panel.querySelector('[data-mode="' + mode + '"] svg')!.cloneNode(true))
      }
      byId('save-status').textContent =
        store.status === 'session'
          ? '本地存储不可用，进度仅在本页保留'
          : store.status === 'recovered'
            ? '已从备份恢复进度'
            : cleared
              ? '战绩和英雄经验已保存'
              : ''
    },
  }
}
