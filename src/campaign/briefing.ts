import {
  chapters,
  chapterOf,
  difficulties,
  difficultyHp,
  modes,
  playableStages,
  isSecret,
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
    const spec = playableStages[stage]!
    const independent = isSecret(stage)
    const stars = independent ? 0 : save.campaignStars[stage] ?? 0
    const complete = independent ? save.secretStages.cleared.includes(stage) : stars > 0
    panel.classList.toggle('independent', independent)
    byId('brief-chapter').textContent = chapters[chapterOf(stage)]!.title + '　◆　出战简报'
    byId('stage-name').textContent = spec.name
    const rating = byId('stars')
    rating.hidden = independent
    rating.textContent = independent ? '' : '★'.repeat(stars) + '☆'.repeat(3 - stars)
    if (independent) rating.removeAttribute('aria-label')
    else rating.setAttribute('aria-label', '历史最高 ' + stars + ' 星')
    byId('mode-hint').textContent = independent
      ? complete ? '已通关 · 各难度独立记录' : '战役 · 各难度独立记录'
      : stars < 3 ? '战役获得三星后解锁两项挑战' : '两项挑战各记一枚徽章'
    byId('difficulty').hidden = mode !== 'campaign'
    for (const button of modeButtons) {
      const id = button.dataset.mode as Mode
      button.hidden = independent && id !== 'campaign'
      const won = id === 'campaign' ? complete : !independent && save.challengeBadges[id].includes(stage)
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
    let heading, detail, towerCap = 4
    if (mode === 'campaign') {
      heading =
        difficulties[difficulty] +
        ' · ' +
        spec.campaign.length +
        ' 波 · 敌军生命 ' +
        Math.round(difficultyHp[difficulty] * 100) +
        '%'
      detail = independent ? '守住城门即通关，不影响主线战绩。' : '剩余生命 ≥18 得三星，≥10 得两星。'
    } else if ('heroic' in spec) {
      const encounter = spec[mode]
      towerCap = encounter.maxTowerLevel ?? 4
      heading = encounter.towers.map((k) => towers[k].role).join('、') + ' · ' + encounter.gold + ' 金'
      detail =
        mode === 'heroic'
          ? '单波精英来袭，不能放过任何一名敌人。'
          : encounter.waves.length + ' 波攻势，城门仅 1 点生命，禁用天火与民兵法术。'
    } else return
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
      if (button.hidden) return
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
    deploy({ ...draft, difficulty: draft.mode === 'campaign' ? draft.difficulty : 'normal' })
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
      if (panel.classList.contains('independent')) {
        for (const id of ['stage-name', 'mode-hint', 'warden-cap', 'conditions', 'objective'])
          byId(id).replaceChildren()
        panel.classList.remove('independent')
      }
    },
    summary(game: Battle) {
      const { mode, name, difficulty, stage } = game.mission
      const cleared = game.phase === 'won'
      byId('battle-caption').textContent =
        name + '　◆　' + (mode === 'campaign' ? difficulties[difficulty] : modes[mode])
      const reward = byId('reward')
      reward.hidden = !cleared
      reward.replaceChildren()
      if (cleared && isSecret(stage)) reward.textContent = '战役通关'
      else if (cleared && mode === 'campaign') {
        const starCount = starsFor(game.lives)
        reward.textContent = '★'.repeat(starCount) + '☆'.repeat(3 - starCount)
      } else if (cleared) reward.textContent = mode === 'heroic' ? '银翼徽章' : '钢铁徽章'
      if (cleared && mode !== 'campaign') {
        reward.prepend(panel.querySelector('[data-mode="' + mode + '"] svg')!.cloneNode(true))
      }
      const recorded = !isSecret(stage) || store.data.clears[stage]?.campaign?.includes(difficulty)
      byId('save-status').textContent =
        store.status === 'session'
          ? '本地存储不可用，进度仅在本页保留'
          : store.status === 'recovered'
            ? '已从备份恢复进度'
            : cleared
              ? recorded ? '战绩和英雄经验已保存' : '当前战绩未保存'
              : ''
    },
  }
}
