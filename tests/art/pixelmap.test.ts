import { describe, expect, it } from 'vitest';
import { validateSprite, type PixelSprite } from '../../src/art/pixelmap';
import { PLACEHOLDERS } from '../../src/art/sprites/placeholders';
import { PLACEHOLDER_KEYS, ROUND4_KEYS, ROUND5_KEYS, ROUND6_KEYS, SPRITES, TEXTURE_KEYS, textureFor } from '../../src/art/registry';
import { PALETTE } from '../../src/art/palette';
import { ROUND1 } from '../../src/art/sprites/round1';
import { ROUND2 } from '../../src/art/sprites/round2';
import { ROUND3 } from '../../src/art/sprites/round3';
import { ROUND4 } from '../../src/art/sprites/round4';
import { BUBBLES, ROUND5, WORKER_FRAMES, WORKER_LOOKS, WORKER_SIZE } from '../../src/art/sprites/round5';
import { ROUND6 } from '../../src/art/sprites/round6';
import { WORKER_LOOKS as CORE_LOOKS } from '../../src/core/config';
import { SIDE_BREEDS, SIDE_VIEW } from '../../src/art/sideView';

describe('validateSprite', () => {
  it('reports rows of different length', () => {
    const sp: PixelSprite = { key: 't', palette: { a: '#000000' }, rows: ['aaa', 'aaaa'] };
    expect(validateSprite(sp).length).toBeGreaterThan(0);
  });

  it('reports characters outside the palette', () => {
    const sp: PixelSprite = { key: 't', palette: { a: '#000000' }, rows: ['a.b'] };
    expect(validateSprite(sp).length).toBeGreaterThan(0);
  });

  it('accepts a valid sprite', () => {
    const sp: PixelSprite = { key: 't', palette: { a: '#000000' }, rows: ['a.a', '.a.'] };
    expect(validateSprite(sp)).toEqual([]);
  });
});

describe('placeholders', () => {
  it('every v1-v2 key has a valid placeholder (v3a keys are drawn as real art directly)', () => {
    expect(TEXTURE_KEYS).toEqual([...PLACEHOLDER_KEYS, ...ROUND4_KEYS, ...ROUND5_KEYS, ...ROUND6_KEYS]);
    for (const key of PLACEHOLDER_KEYS) {
      const sp = PLACEHOLDERS[key];
      expect(sp, key).toBeDefined();
      expect(sp.key).toBe(key);
      expect(validateSprite(sp), key).toEqual([]);
    }
  });

  it('has the expected sizes', () => {
    const size = (k: string) => [PLACEHOLDERS[k].rows[0].length, PLACEHOLDERS[k].rows.length];
    expect(size('tile-grass')).toEqual([32, 16]);
    expect(size('bld-barn')).toEqual([64, 48]);
    expect(size('chicken')).toEqual([16, 16]);
    expect(size('icon-lock')).toEqual([12, 12]);
  });

  it('textureFor falls back to the base key when no seasonal variant exists', () => {
    expect(textureFor('tile-grass', 'summer')).toBe('tile-grass');
  });

  it('textureFor returns a seasonal variant when one exists', () => {
    expect(textureFor('tile-grass', 'winter')).toBe('tile-grass@winter');
  });

  it('every seasonal variant is valid and has a base key', () => {
    for (const key of Object.keys(PLACEHOLDERS).filter((k) => k.includes('@'))) {
      expect(TEXTURE_KEYS).toContain(key.split('@')[0]);
      expect(validateSprite(PLACEHOLDERS[key]), key).toEqual([]);
    }
  });
});

/**
 * Deliberate size changes against the placeholders. All are bottom-anchored (origin 0.5, 1) and
 * picked by their actual width/height, so farmView needs no per-key maths:
 * - tree: taller round-1 crown;
 * - horses and foals: bigger so they read at zoom 2 (parent's request, round 2); the status icon
 *   follows the sprite height. Round 3's haflinger and appaloosa use the same sizes on purpose
 *   (same masks), so these patterns cover every breed;
 * - mill sails: a separate 35x35 sprite turned about its centre (the hub on the mill cap).
 */
const SIZE_OVERRIDES: [RegExp, [number, number]][] = [
  [/^tree$/, [24, 27]],
  [/^horse-(pony|arabian|friesian|haflinger|appaloosa)$/, [24, 20]],
  [/^foal-(pony|arabian|friesian|haflinger|appaloosa)$/, [20, 18]],
  [/^mill-sails$/, [35, 35]],
  // round 4 (v3a): no placeholders, sizes from the task brief / sideView.ts
  [/^bld-arena$/, [64, 48]],
  [/^gear-(blanket|saddle|ribbon|halter)$/, [24, 20]], // = adult horse sprite
  [/^gear-side-(blanket|saddle|ribbon|halter)$/, [32, 24]], // = side-view horse frame
  [/^jump-horse-(pony|arabian|friesian|haflinger|appaloosa)-(run[0-3]|jump)$/, [32, 24]],
  [/^fence-rail(-down)?$/, [16, 20]],
  [/^fence-oxer(-down)?$/, [24, 20]],
  [/^jump-bg-(spring|summer|autumn|winter)$/, [320, 120]],
  // round 5 (v3b): no placeholders
  [/^bld-barracks$/, [64, 48]],
  [/^worker-(hat|scarf|cap|beret)-(idle|walk0|walk1|work)$/, [12, 20]],
  [/^bubble-(feed|input|coins|sick|sleep|contract)$/, [12, 12]],
  [/^(icon-(worker|job-animals|job-farmer|job-miller)|mark-farmer)$/, [12, 12]],
  [/^icon-(brush|hoof|heart-half|heart-empty|star-skill|star-skill-empty|rosette-(gold|silver|bronze)|trophy|market|gear|sad)$/, [12, 12]],
  // round 6 (v3c): no placeholders, sizes from sideView.ts (SIDE_VIEW.flag/cross/crossBg/item)
  [/^flag-(far|near)(-wobble)?$/, [32, 30]],
  [/^cross-(log|double)(-down)?$/, [16, 16]],
  [/^cross-ditch$/, [32, 14]],
  [/^cross-hill$/, [72, 12]],
  [/^cross-bg-(spring|summer|autumn|winter)$/, [320, 120]],
  [/^(treat-(carrot|apple|sugar)|junk-(stone|boot|thistle)|icon-train-(jumps|slalom|cross|treats))$/, [12, 12]],
  [/^fx-heart$/, [11, 10]],
  [/^fx-minus1$/, [12, 10]],
];

describe.each([['round 1', ROUND1], ['round 2', ROUND2], ['round 3', ROUND3], ['round 4', ROUND4], ['round 5', ROUND5], ['round 6', ROUND6]] as const)('%s art', (_name, ART) => {
  const size = (sp: { rows: string[] }) => [sp.rows[0].length, sp.rows.length];

  it('every sprite is valid, overrides a known key and uses only palette colours', () => {
    const colours = new Set<string>(Object.values(PALETTE));
    for (const sp of ART) {
      expect(validateSprite(sp), sp.key).toEqual([]);
      expect(TEXTURE_KEYS, sp.key).toContain(sp.key.split('@')[0]);
      for (const row of sp.rows) {
        for (const ch of row) if (ch !== '.') expect(colours.has(sp.palette[ch]), `${sp.key} '${ch}'`).toBe(true);
      }
    }
  });

  it('keeps the placeholder sizes, except the documented overrides', () => {
    for (const sp of ART) {
      const base = sp.key.split('@')[0];
      const override = SIZE_OVERRIDES.find(([re]) => re.test(base));
      if (override) { expect(size(sp), sp.key).toEqual(override[1]); continue; }
      const ph = PLACEHOLDERS[base];
      expect(ph, `${sp.key}: no placeholder to compare with; add a SIZE_OVERRIDES entry`).toBeDefined();
      expect(size(sp), sp.key).toEqual(size(ph));
    }
  });

  it('seasonal variants match their base size', () => {
    for (const sp of ART.filter((s) => s.key.includes('@'))) {
      expect(size(sp), sp.key).toEqual(size(SPRITES[sp.key.split('@')[0]]));
    }
  });

  it('is what the registry serves (unless a later round overrides it)', () => {
    const rounds = [ROUND1, ROUND2, ROUND3, ROUND4, ROUND5, ROUND6];
    const later = new Set(rounds.slice(rounds.indexOf(ART) + 1).flatMap((r) => r.map((sp) => sp.key)));
    for (const sp of ART) if (!later.has(sp.key)) expect(SPRITES[sp.key]).toBe(sp);
  });
});

describe('registry after round 3', () => {
  it('serves art for every key and winter variants for outdoor objects', () => {
    for (const key of TEXTURE_KEYS) expect(SPRITES[key], key).toBeDefined();
    expect(textureFor('crop-wheat-3', 'winter')).toBe('crop-wheat-3@winter');
    expect(textureFor('horse-pony', 'winter')).toBe('horse-pony@winter');
    expect(textureFor('bld-coop', 'winter')).toBe('bld-coop@winter');
    const outdoor = [
      'tile-grass', 'tile-locked', 'field-dry', 'field-wet', 'bld-coop', 'bld-barn', 'bld-stable',
      'trough-empty', 'trough-low', 'trough-full', 'chicken', 'chicken-young', 'cow', 'cow-young', 'tree',
      ...['wheat', 'carrot', 'corn', 'pumpkin'].flatMap((c) => [0, 1, 2, 3].map((n) => `crop-${c}-${n}`)),
      ...['pony', 'arabian', 'friesian'].flatMap((b) => [`horse-${b}`, `foal-${b}`]),
      // v2 (round 3); the mill sails turn, so they have no winter look
      'bld-pen', 'bld-mill', 'bld-dairy', 'sheep', 'sheep-young',
      ...['potato', 'sunflower', 'strawberry'].flatMap((c) => [0, 1, 2, 3].map((n) => `crop-${c}-${n}`)),
      ...['haflinger', 'appaloosa'].flatMap((b) => [`horse-${b}`, `foal-${b}`]),
    ];
    for (const key of outdoor) expect(textureFor(key, 'winter'), key).toBe(`${key}@winter`);
  });

  it('no placeholder art is left: every placeholder key is overridden by a real art round', () => {
    const real = new Set([...ROUND1, ...ROUND2, ...ROUND3].map((sp) => sp.key));
    const left = Object.keys(PLACEHOLDERS).filter((k) => !real.has(k));
    expect(left).toEqual([]);
  });
});

describe('round 4 (v3a)', () => {
  const size = (sp: { rows: string[] }) => [sp.rows[0].length, sp.rows.length];
  const opaque = (key: string, x: number, y: number) => SPRITES[key].rows[y][x] !== '.';

  it('draws every v3a key, and only those', () => {
    expect(ROUND4.map((sp) => sp.key.split('@')[0]).sort()).toEqual([...ROUND4_KEYS, 'bld-arena'].sort());
    for (const key of ROUND4_KEYS) expect(SPRITES[key], key).toBeDefined();
  });

  it('the arena is an outdoor map object with a winter look', () => {
    expect(textureFor('bld-arena', 'winter')).toBe('bld-arena@winter');
    expect(textureFor('bld-arena', 'summer')).toBe('bld-arena');
  });

  it('gear overlays are greyscale templates (tinted at draw time)', () => {
    const greys = new Set(['w', 'e', 'E', 'm', 'M']);
    for (const key of ROUND4_KEYS.filter((k) => k.startsWith('gear-'))) {
      for (const row of SPRITES[key].rows) for (const ch of row) if (ch !== '.') expect(greys.has(ch), `${key} '${ch}'`).toBe(true);
    }
  });

  it('map gear fits the adult horse sprite; side gear and frames match the side-view manifest', () => {
    for (const slot of ['blanket', 'saddle', 'ribbon', 'halter']) {
      expect(size(SPRITES[`gear-${slot}`])).toEqual(size(SPRITES['horse-pony']));
      expect(size(SPRITES[`gear-side-${slot}`])).toEqual([SIDE_VIEW.gear.w, SIDE_VIEW.gear.h]);
    }
    for (const b of SIDE_BREEDS) {
      for (const f of [...SIDE_VIEW.horse.runFrames, 'jump'] as const) {
        expect(size(SPRITES[SIDE_VIEW.horse.key(b, f)]), `${b} ${f}`).toEqual([SIDE_VIEW.horse.w, SIDE_VIEW.horse.h]);
      }
    }
  });

  it('side-view frames share one body above the legs, so one gear overlay fits every frame', () => {
    const top = (key: string) => SPRITES[key].rows.slice(0, SIDE_VIEW.horse.body.y1 - 1).join('');
    for (const b of SIDE_BREEDS) {
      const run0 = top(SIDE_VIEW.horse.key(b, 'run0'));
      for (const f of ['run1', 'run2', 'run3', 'jump'] as const) expect(top(SIDE_VIEW.horse.key(b, f)), `${b} ${f}`).toBe(run0);
    }
  });

  it('run frames have a hoof on the ground row; the jump frame tucks its legs up', () => {
    for (const b of SIDE_BREEDS) {
      for (const f of SIDE_VIEW.horse.runFrames) {
        const key = SIDE_VIEW.horse.key(b, f);
        expect(SPRITES[key].rows[SIDE_VIEW.horse.hoofY].replace(/\./g, '').length, key).toBeGreaterThan(0);
      }
      const jump = SPRITES[SIDE_VIEW.horse.key(b, 'jump')].rows;
      for (let y = SIDE_VIEW.horse.jumpLowY + 1; y < SIDE_VIEW.horse.h; y++) expect(jump[y], `${b} jump row ${y}`).toMatch(/^\.+$/);
    }
  });

  it('fence manifest rows match the art: top pole at topY on the near standard side, lower when knocked down', () => {
    for (const kind of ['rail', 'oxer'] as const) {
      const f = SIDE_VIEW.fence[kind];
      const x = f.poleX[1]; // near end of the highest pole
      const up = SIDE_VIEW.fence.key(kind);
      const down = SIDE_VIEW.fence.key(kind, true);
      expect(opaque(up, x, f.topY), `${up} pole at topY`).toBe(true);
      expect(opaque(up, x, f.topY - 1), `${up} nothing above the top pole`).toBe(false);
      expect(opaque(down, x, f.topY), `${down} top pole gone`).toBe(false);
      expect(opaque(down, 12, f.downTopY), `${down} pole at downTopY`).toBe(true);
      expect(opaque(down, 12, f.downTopY - 1), `${down} nothing above downTopY`).toBe(false);
    }
  });

  it('the backgrounds tile horizontally (left and right edge columns join without a seam)', () => {
    for (const s of ['spring', 'summer', 'autumn', 'winter'] as const) {
      const rows = SPRITES[SIDE_VIEW.bg.key(s)].rows;
      expect(rows.every((r) => !r.includes('.')), `${s} fully opaque`).toBe(true);
      // the ground band (lane) must continue across the wrap
      const g = SIDE_VIEW.bg.groundY - 1;
      expect(rows[g][0] !== '.' && rows[g][SIDE_VIEW.bg.w - 1] !== '.').toBe(true);
    }
  });
});

describe('round 5 (v3b)', () => {
  const size = (sp: { rows: string[] }) => [sp.rows[0].length, sp.rows.length];

  it('draws every v3b key, and only those', () => {
    expect(ROUND5.map((sp) => sp.key.split('@')[0]).sort()).toEqual([...ROUND5_KEYS, 'bld-barracks'].sort());
    for (const key of ROUND5_KEYS) expect(SPRITES[key], key).toBeDefined();
  });

  it('the barracks is a 64x48 building with a winter look of the same size', () => {
    expect(size(SPRITES['bld-barracks'])).toEqual([64, 48]);
    expect(size(SPRITES['bld-barracks@winter'])).toEqual([64, 48]);
    expect(textureFor('bld-barracks', 'winter')).toBe('bld-barracks@winter');
    expect(textureFor('bld-barracks', 'spring')).toBe('bld-barracks');
    expect(SPRITES['bld-barracks@winter'].rows).not.toEqual(SPRITES['bld-barracks'].rows);
  });

  it('every worker look the core can hire has all four frames, same size, feet on the bottom', () => {
    expect([...WORKER_LOOKS].sort()).toEqual([...CORE_LOOKS].sort());
    for (const look of CORE_LOOKS) {
      for (const frame of WORKER_FRAMES) {
        const sp = SPRITES[`worker-${look}-${frame}`];
        expect(sp, `${look} ${frame}`).toBeDefined();
        expect(size(sp)).toEqual([WORKER_SIZE.w, WORKER_SIZE.h]);
        // boots' outline on the last row, so the bottom-anchored sprite stands on its tile
        expect(sp.rows[WORKER_SIZE.h - 1].replace(/\./g, '').length, `${look} ${frame}`).toBeGreaterThan(0);
      }
    }
  });

  it('the four looks differ (headwear and clothes), and the frames of one look differ', () => {
    const idle = WORKER_LOOKS.map((l) => SPRITES[`worker-${l}-idle`].rows.join(''));
    expect(new Set(idle).size).toBe(WORKER_LOOKS.length);
    for (const l of WORKER_LOOKS) {
      const frames = WORKER_FRAMES.map((f) => SPRITES[`worker-${l}-${f}`].rows.join(''));
      expect(new Set(frames).size, l).toBe(WORKER_FRAMES.length);
    }
  });

  it('has a bubble for every worker need', () => {
    const needs = ['feed', 'input', 'coins', 'sick', 'sleep', 'contract'];
    expect([...BUBBLES].sort()).toEqual([...needs].sort());
    for (const n of needs) expect(size(SPRITES[`bubble-${n}`]), n).toEqual([12, 12]);
  });
});
