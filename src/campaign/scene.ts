export type Layer = 'fullscreen' | 'pause' | 'result' | 'briefing' | 'achievements' | 'skills'
export class Scenes {
  screen: 'battle' | 'map' = 'battle'
  private layers: Layer[] = []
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
    this.screen = screen
    this.layers = []
  }
}
