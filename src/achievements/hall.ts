import { entries, sections, type Category, type Entry } from './catalog.ts'
import { icons } from './icons.ts'
import { saveKey, type CampaignStore } from '../save/campaign.ts'
import './hall.css'

export function badge(entry: Entry) {
  if (entry.id === 'ach.prog.all_heroes') return icons.trio
  if (entry.id === 'ach.prog.hero_max') return icons.mastery
  if (entry.id.includes('.iron_')) return icons.iron
  if (entry.id.includes('.heroic_')) return icons.heroic
  if (entry.category === 'combat') return icons.combat
  if (entry.category === 'progression' || entry.id.includes('stars')) return icons.crown
  return icons.cup
}

function card(entry: Entry, store: CampaignStore) {
  const { id, name, target, hint, secret, scope } = entry
  const { unlocked, progress } = store.data
  const won = id in unlocked
  const sealed = secret && !won
  const title = sealed ? scope === 'once_ever' ? '???（隐藏彩蛋）' : '???（隐藏成就）' : name
  const value = Math.min(target, progress[id] ?? 0)
  const state = won ? 'earned' : sealed ? 'sealed' : 'locked'
  const stamp = won ? new Date(unlocked[id]!).toLocaleDateString('zh-CN') : ''
  const meter = won || (sealed && target === 1) ? '' :
    '<div class="hall-meter"><progress max="' + target + '" value="' + value + '"></progress>' +
    value + ' / ' + target + '</div>'
  // All strings are static catalog copy. Never render a sealed title, ID or trigger.
  return '<article role="listitem" class="' + state + '">' +
    (sealed ? icons.sealed : badge(entry)) + '<h3>' + title + '</h3>' +
    (won ? '<time>✔ ' + stamp + '</time>' : '') +
    '<div class="hall-hint">' + hint + '</div>' + meter + '</article>'
}

export function mountHall(store: CampaignStore, title: HTMLElement, enter: () => void, back: () => void) {
  const panel = document.getElementById('achievements')!
  const list = document.getElementById('hall-list')!
  const nav = document.getElementById('hall-tabs')!
  const close = document.getElementById('hall-close')!
  const opener = document.getElementById('achievements-open')!
  const shortcut = document.createElement('button')
  shortcut.className = 'title-cta-secondary panel'
  shortcut.id = 'title-achievements'
  shortcut.textContent = '成就殿堂'
  title.querySelector('.title-secondary-row')!.append(shortcut)
  shortcut.onclick = opener.onclick = enter
  close.onclick = back
  panel.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    if (!event.repeat) back()
  })
  let selected = 0
  const filters: (Category | 'all')[] = ['all', 'combat', 'collection', 'challenge', 'progression']
  const groups = filters.map((key) => entries.filter((e) => key === 'all' || e.category === key))
  const tabs = filters.map((key, i) => {
    const tab = document.createElement('button')
    const label = key === 'all' ? '全部' : sections[key]
    tab.textContent = label + ' (' + groups[i]!.length + ')'
    tab.onclick = () => select(i)
    nav.append(tab)
    return tab
  })
  function reveal() {
    if (!panel.hidden) tabs[selected]!.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  new ResizeObserver(reveal).observe(nav)
  window.addEventListener('resize', reveal)
  function select(index: number) {
    selected = index
    tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)))
    list.innerHTML = groups[index]!.map((entry) => card(entry, store)).join('')
    list.scrollTop = 0
    const current = tabs[index]!
    current.focus({ preventScroll: true })
    reveal()
  }
  function updateCount() {
    const n = entries.filter((entry) => entry.id in store.data.unlocked).length
    const total = n + '/' + entries.length
    document.getElementById('hall-count')!.textContent = total
    opener.innerHTML = icons.cup + '<span class="hall-label" aria-hidden="true"></span>' + total
    opener.setAttribute('aria-label', '成就殿堂，已解锁 ' + total)
  }
  updateCount()
  window.addEventListener('storage', (event) => {
    if (event.key !== saveKey && event.key !== null) return
    store.refresh()
    updateCount()
    if (!panel.hidden) {
      const y = list.scrollTop
      list.innerHTML = groups[selected]!.map((entry) => card(entry, store)).join('')
      list.scrollTop = y
    }
  })
  return {
    panel, opener, shortcut, updateCount,
    show() {
      store.refresh()
      updateCount()
      panel.hidden = false
      select(0)
    },
    move(dx: number, dy: number) {
      if (dy) {
        list.scrollBy({ top: dy * Math.min(170, Math.max(70, list.clientHeight - 35)) })
      } else if (dx) {
        const index = tabs.findIndex((tab) => tab === document.activeElement)
        select((Math.max(index, 0) + dx + tabs.length) % tabs.length)
      }
    },
  }
}
