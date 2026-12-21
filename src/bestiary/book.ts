import { saveKey, type CampaignStore } from '../save/campaign.ts'
import { heroIds, heroUnlocked } from '../battle/hero.ts'
import { bookIds, bookProgress, bosses, regular, towers } from './roster.ts'
import { entry, portrait } from './entries.ts'
import './book.css'

const groups = [
  { label: '敌军', ids: regular },
  { label: '首领', ids: bosses },
  { label: '防御塔', ids: towers },
  { label: '英雄', ids: heroIds },
]
const number = (index: number) => String(index + 1).padStart(2, '0')

export function mountBook(store: CampaignStore, title: HTMLElement, enter: () => void, exit: () => void) {
  const panel = document.getElementById('bestiary')!
  const opener = document.getElementById('bestiary-open')!
  const shortcut = document.createElement('button')
  shortcut.className = 'title-cta-secondary panel'
  shortcut.id = 'title-bestiary'
  shortcut.textContent = '战地图鉴'
  title.querySelector('.title-secondary-row')!.append(shortcut)
  shortcut.onclick = opener.onclick = enter
  const count = document.getElementById('book-count')!
  const close = document.getElementById('book-close')!
  const nav = document.getElementById('book-tabs')!
  const pager = document.getElementById('book-pager')!
  const prev = document.getElementById('book-prev')!
  const next = document.getElementById('book-next')!
  const list = document.getElementById('book-list')!
  const page = document.getElementById('book-page')!
  let group = 0
  let slot = 0
  let slots: HTMLButtonElement[] = []
  let rendered = ''
  const tabs = groups.map((_, i) => {
    const button = document.createElement('button')
    button.onclick = () => select(i)
    nav.append(button)
    return button
  })

  function item(index: number) {
    const id = groups[group]!.ids[index]!
    if (heroUnlocked(id)) return entry(id, store.data.heroXpById[id])
    return entry(store.data.sets.bestiarySeen.includes(id) ? id : undefined)
  }

  function revision() {
    return [store.data.sets.bestiarySeen, ...heroIds.map((id) => store.data.heroXpById[id])].join()
  }

  function render() {
    const seen = store.data.sets.bestiarySeen
    rendered = revision()
    count.textContent = `${bookProgress(seen)} / ${bookIds.length}`
    tabs.forEach((tab, i) => {
      const { label, ids } = groups[i]!
      const visible = ids.filter((id) => heroUnlocked(id) || seen.includes(id)).length
      tab.innerHTML = `${label} <span>${visible}/${ids.length}</span>`
      tab.setAttribute('aria-pressed', String(i === group))
    })
    slots = groups[group]!.ids.map((_, i) => {
      const data = item(i)
      const card = document.createElement('button')
      card.className = 'book-card' + (data.detail ? '' : ' unknown')
      card.innerHTML = `<small>${number(i)}</small><strong>${data.name.replace('·', '<wbr>·')}</strong>`
      card.prepend(portrait(data))
      card.onclick = () => showPage(i)
      return card
    })
    list.replaceChildren(...slots)
  }

  function flip(detail: boolean) {
    list.hidden = nav.hidden = detail
    page.hidden = pager.hidden = !detail
    close.setAttribute('aria-label', detail ? '返回图鉴目录' : '关闭图鉴')
    close.textContent = detail ? '‹' : '×'
  }
  function select(index: number) {
    group = index
    slot = 0
    flip(false)
    render()
    list.scrollTop = 0
    tabs[index]!.focus({ preventScroll: true })
  }
  function showPage(index: number) {
    const opening = page.hidden
    flip(true)
    slot = (index + slots.length) % slots.length
    const data = item(slot)
    document.getElementById('book-index')!.textContent = `${groups[group]!.label} · ${number(slot)}`
    const notes = data.detail ? `<b>${data.stats}</b><b>${data.base}</b>
      <p>${data.detail}</p><p><em>战术</em>${data.tactic}</p>` : ''
    page.innerHTML = `<div><h3>${data.name}</h3>${notes}</div>`
    page.prepend(portrait(data))
    page.scrollTop = 0
    if (opening) next.focus({ preventScroll: true })
  }
  function focusCard(index: number) {
    const card = slots[index]!
    card.focus({ preventScroll: true })
    card.scrollIntoView({ block: 'nearest' })
  }
  function back() {
    if (page.hidden) {
      slots = []
      list.replaceChildren()
      return exit()
    }
    flip(false)
    page.replaceChildren()
    focusCard(slot)
  }
  close.onclick = back
  prev.onclick = () => showPage(slot - 1)
  next.onclick = () => showPage(slot + 1)
  panel.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    if (!event.repeat) back()
  })
  window.addEventListener('storage', (event) => {
    if (panel.hidden || (event.key !== saveKey && event.key !== null)) return
    store.refresh()
    if (revision() === rendered) return
    const i = slots.findIndex((card) => card === document.activeElement)
    render()
    if (!page.hidden) showPage(slot)
    else if (i >= 0) focusCard(i)
  })
  return {
    panel, opener, shortcut, back,
    show() {
      store.refresh()
      panel.hidden = false
      select(0)
    },
    move(dx: number, dy: number) {
      if (!page.hidden) {
        if (dy) page.scrollBy({ top: dy * Math.max(48, page.clientHeight - 32) })
        else if (dx) showPage(slot + dx)
        return
      }
      const i = slots.findIndex((card) => card === document.activeElement)
      if (i < 0) {
        if (dy > 0) focusCard(0)
        else if (dy < 0) close.focus()
        else {
          const current = tabs.findIndex((tab) => tab === document.activeElement)
          select(((current < 0 ? group : current) + dx + tabs.length) % tabs.length)
        }
        return
      }
      const columns = getComputedStyle(list).gridTemplateColumns.split(' ').length
      const target = i + dx + dy * columns
      if (target < 0) tabs[group]!.focus()
      else focusCard(Math.min(target, slots.length - 1))
    },
  }
}
