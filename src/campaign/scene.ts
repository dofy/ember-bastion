export type Layer = 'map' | 'fullscreen' | 'pause' | 'result' | 'briefing' | 'achievements' | 'skills'
export class Scenes {
  private base: 'battle' | 'map' = 'battle'
  private layers: Layer[] = []
  get screen() {
    return this.layers.includes('map') ? 'map' : this.base
  }
  get top() {
    return this.layers.at(-1)
  }
  get fighting() {
    return this.screen === 'battle' && !this.top
  }
  open(layer: Layer) {
    if (this.top !== layer) this.layers.push(layer)
  }
  back() {
    // A result is terminal. Only a deliberate new deployment can leave it for battle.
    if (this.top !== 'result') this.layers.pop()
  }
  enter(screen: 'battle' | 'map') {
    this.base = screen
    this.layers = []
  }
}
