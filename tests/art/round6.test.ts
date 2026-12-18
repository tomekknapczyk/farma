import { describe, expect, it } from 'vitest';
import { ROUND6_KEYS, SPRITES, TEXTURE_KEYS, textureFor } from '../../src/art/registry';
import { ROUND6 } from '../../src/art/sprites/round6';
import { SIDE_VIEW, TRAIN_ICONS } from '../../src/art/sideView';
import { CROSS } from '../../src/game/train/cross';
import { JUNK_KINDS, TREAT_KINDS, TREATS } from '../../src/game/train/treats';

const size = (key: string) => [SPRITES[key].rows[0].length, SPRITES[key].rows.length];
const opaque = (key: string, x: number, y: number) => SPRITES[key].rows[y]?.[x] !== undefined && SPRITES[key].rows[y][x] !== '.';
const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;

describe('round 6 (v3c)', () => {
  it('draws every v3c key (plus seasonal looks), and only those', () => {
    expect(new Set(ROUND6.map((sp) => sp.key.split('@')[0]))).toEqual(new Set(ROUND6_KEYS));
    for (const key of ROUND6_KEYS) {
      expect(SPRITES[key], key).toBeDefined();
      expect(TEXTURE_KEYS).toContain(key);
    }
    expect(new Set(ROUND6.map((sp) => sp.key)).size).toBe(ROUND6.length);
  });

  it('slalom flags: far red, near blue, each with a wobble frame of the same size; pole in the centre column', () => {
    const { w, h, poleX } = SIDE_VIEW.flag;
    expect(poleX).toBe(w / 2);
    for (const side of ['far', 'near'] as const) {
      for (const wobble of [false, true]) {
        const key = SIDE_VIEW.flag.key(side, wobble);
        expect(size(key), key).toEqual([w, h]);
        // the foot stands on the bottom row around the pole
        expect(opaque(key, poleX, h - 1), key).toBe(true);
      }
      expect(SPRITES[SIDE_VIEW.flag.key(side, true)].rows).not.toEqual(SPRITES[SIDE_VIEW.flag.key(side)].rows);
    }
    const count = (key: string, ch: string) => SPRITES[key].rows.join('').split(ch).length - 1;
    // red cloth ('R') on the far flag, blue ('l') on the near one, and a white arrow on both
    expect(count('flag-far', 'R')).toBeGreaterThan(30);
    expect(count('flag-far', 'l')).toBe(0);
    expect(count('flag-near', 'l')).toBeGreaterThan(30);
    expect(count('flag-near', 'R')).toBe(0);
    for (const k of ['flag-far', 'flag-near']) expect(count(k, 'w')).toBeGreaterThan(30);
  });

  it('the arrows point opposite ways: up on the far flag, down on the near one', () => {
    // widest white run of the arrow head: near the top of the cloth for 'far', near the bottom for 'near'
    const [y0, y1] = SIDE_VIEW.flag.clothY;
    const widestRow = (key: string) => {
      let best = -1;
      let bestW = 0;
      for (let y = y0; y <= y1; y++) {
        const wCount = [...SPRITES[key].rows[y].slice(SIDE_VIEW.flag.poleX + 2)].filter((c) => c === 'w').length;
        if (wCount > bestW) { bestW = wCount; best = y; }
      }
      return best;
    };
    const mid = (y0 + y1) / 2;
    expect(widestRow('flag-far')).toBeLessThan(mid);
    expect(widestRow('flag-near')).toBeGreaterThan(mid);
  });

  it('cross logs match CROSS: width, bar columns and height (top row at topX), lower when knocked down', () => {
    for (const kind of ['log', 'double'] as const) {
      const spec = SIDE_VIEW.cross[kind];
      expect(spec.w).toBe(CROSS[kind].w);
      expect(spec.h - spec.topY).toBe(CROSS[kind].height);
      const centre = spec.w / 2;
      // topX lies on the bar
      expect(spec.topX).toBeGreaterThanOrEqual(centre + CROSS[kind].l);
      expect(spec.topX).toBeLessThan(centre + CROSS[kind].r);
      const up = SIDE_VIEW.cross.key(kind);
      const down = SIDE_VIEW.cross.key(kind, true);
      for (const key of [up, down, `${up}@winter`, `${down}@winter`]) expect(size(key), key).toEqual([spec.w, spec.h]);
      expect(opaque(up, spec.topX, spec.topY), `${up} top`).toBe(true);
      expect(opaque(up, spec.topX, spec.topY - 1), `${up} nothing above`).toBe(false);
      expect(opaque(down, spec.topX, spec.topY), `${down} top log gone`).toBe(false);
      expect(spec.downTopY).toBeGreaterThan(spec.topY);
      expect(opaque(down, spec.topX, spec.downTopY), `${down} downTopY`).toBe(true);
      expect(opaque(down, spec.topX, spec.downTopY - 1), `${down} nothing above downTopY`).toBe(false);
      // something stands on the ground row across the bar
      const ground = SPRITES[up].rows[spec.h - 1];
      expect(ground.slice(centre + CROSS[kind].l, centre + CROSS[kind].r).replace(/\./g, '').length, up).toBeGreaterThan(0);
    }
    // the log pile and the rail of a double look different
    expect(SPRITES['cross-log'].rows).not.toEqual(SPRITES['cross-double'].rows);
  });

  it('the ditch matches CROSS: water exactly over [l, r) on the ground row, origin puts that row on the ground', () => {
    const d = SIDE_VIEW.cross.ditch;
    expect(d.w).toBe(CROSS.ditch.w);
    expect(d.originY).toBeCloseTo((d.groundRow + 1) / d.h);
    expect(d.waterX).toEqual([d.w / 2 + CROSS.ditch.l, d.w / 2 + CROSS.ditch.r - 1]);
    const water = new Set(['l', 'L', 'C', 'u', 'w', 'P']); // summer water / winter ice
    for (const s of SEASONS) {
      const key = textureFor(SIDE_VIEW.cross.key('ditch'), s);
      expect(size(key), key).toEqual([d.w, d.h]);
      const row = SPRITES[key].rows[d.groundRow];
      for (let x = d.waterX[0]; x <= d.waterX[1]; x++) expect(water.has(row[x]), `${key} x ${x} '${row[x]}'`).toBe(true);
      expect(water.has(row[d.waterX[0] - 1]), `${key} bank left`).toBe(false);
      expect(water.has(row[d.waterX[1] + 1]), `${key} bank right`).toBe(false);
    }
  });

  it('the hill surface follows terrainAt (sine of CROSS.hill.h over CROSS.hill.len), in every season', () => {
    const { w, h } = SIDE_VIEW.cross.hill;
    expect(w).toBe(CROSS.hill.len);
    for (const s of SEASONS) {
      const key = textureFor(SIDE_VIEW.cross.key('hill'), s);
      expect(size(key), key).toEqual([w, h]);
      for (let x = 0; x < w; x++) {
        const expected = h - Math.round(CROSS.hill.h * Math.sin((Math.PI * (x + 0.5)) / w));
        const top = SPRITES[key].rows.findIndex((r) => r[x] !== '.');
        expect(top === -1 ? h : top, `${key} column ${x}`).toBe(expected);
      }
    }
  });

  it('seasonal looks: hill and ditch for every season, logs a winter snow cap', () => {
    for (const s of ['spring', 'autumn', 'winter'] as const) {
      expect(textureFor('cross-hill', s)).toBe(`cross-hill@${s}`);
      expect(textureFor('cross-ditch', s)).toBe(`cross-ditch@${s}`);
    }
    expect(textureFor('cross-hill', 'summer')).toBe('cross-hill');
    for (const k of ['cross-log', 'cross-log-down', 'cross-double', 'cross-double-down']) {
      expect(textureFor(k, 'winter')).toBe(`${k}@winter`);
      expect(SPRITES[`${k}@winter`].rows.join('')).toContain('w');
    }
  });

  it('cross backgrounds tile in x, are opaque and share the jump ground line', () => {
    expect(SIDE_VIEW.crossBg.groundY).toBe(SIDE_VIEW.bg.groundY);
    expect(SIDE_VIEW.crossBg.groundY).toBe(TREATS.groundY);
    for (const s of SEASONS) {
      const key = SIDE_VIEW.crossBg.key(s);
      expect(size(key)).toEqual([SIDE_VIEW.crossBg.w, SIDE_VIEW.crossBg.h]);
      const rows = SPRITES[key].rows;
      expect(rows.every((r) => !r.includes('.')), key).toBe(true);
      expect(rows).not.toEqual(SPRITES[SIDE_VIEW.bg.key(s)].rows);
    }
    const seasons = SEASONS.map((s) => SPRITES[SIDE_VIEW.crossBg.key(s)].rows.join(''));
    expect(new Set(seasons).size).toBe(4);
  });

  it('treat and junk items: one 12x12 sprite per game kind, fitting the item hitbox', () => {
    expect(SIDE_VIEW.item.w).toBe(TREATS.itemHalf * 2);
    for (const kind of [...TREAT_KINDS, ...JUNK_KINDS]) {
      const key = SIDE_VIEW.item.key(kind);
      expect(key).toBe(TREAT_KINDS.includes(kind as never) ? `treat-${kind}` : `junk-${kind}`);
      expect(size(key), key).toEqual([SIDE_VIEW.item.w, SIDE_VIEW.item.h]);
    }
    const looks = [...TREAT_KINDS, ...JUNK_KINDS].map((k) => SPRITES[SIDE_VIEW.item.key(k)].rows.join(''));
    expect(new Set(looks).size).toBe(6);
  });

  it('training icons and pop-up effects exist', () => {
    for (const k of TRAIN_ICONS) expect(size(SIDE_VIEW.trainIcon(k)), k).toEqual([12, 12]);
    expect(SPRITES[SIDE_VIEW.fx.heart]).toBeDefined();
    expect(SPRITES[SIDE_VIEW.fx.minusOne]).toBeDefined();
  });
});
