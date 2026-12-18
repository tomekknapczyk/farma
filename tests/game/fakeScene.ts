/** Fake Phaser scene for FarmView tests (no phaser import). */
/** Minimal stand-in for the Phaser game objects FarmView uses (chainable setters, position, texture). */
export class FakeObj {
  visible = true; destroyed = false; depth = 0; scale = 1; width = 16; height = 16; text = ''; angle = 0;
  texture: { key: string };
  constructor(public x: number, public y: number, key: string) { this.texture = { key }; }
  get displayWidth() { return this.width * this.scale; }
  setOrigin() { return this; }
  setDepth(d: number) { this.depth = d; return this; }
  setTint() { return this; }
  setAlpha() { return this; }
  setResolution() { return this; }
  flipX = false;
  setFlipX(f: boolean) { this.flipX = f; return this; }
  setAngle(a: number) { this.angle = a; return this; }
  setVisible(v: boolean) { this.visible = v; return this; }
  setTexture(k: string) { this.texture.key = k; return this; }
  setPosition(x: number, y: number) { this.x = x; this.y = y; return this; }
  setX(x: number) { this.x = x; return this; }
  setScale(s: number) { this.scale = s; return this; }
  setText(t: string) { this.text = t; this.width = 6 * t.length; return this; }
  destroy() { this.destroyed = true; }
}

export function fakeScene() {
  const objs: FakeObj[] = [];
  const make = (x: number, y: number, key: string) => { const o = new FakeObj(x, y, key); objs.push(o); return o; };
  const tweens: { targets: FakeObj; removed: boolean }[] = [];
  const scene = {
    add: { image: make, text: (x: number, y: number, t: string) => make(x, y, '__text').setText(t) },
    textures: { getPixelAlpha: () => 255 },
    tweens: {
      add: (cfg: { targets: FakeObj }) => {
        const t = { targets: cfg.targets, removed: false, remove: () => { t.removed = true; } };
        tweens.push(t);
        return t;
      },
    },
  };
  const live = (key: string) => objs.filter((o) => !o.destroyed && o.texture.key === key && o.depth > 0);
  return { scene: scene as never, objs, live, tweens };
}
