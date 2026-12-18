/** Texture keys for animals and their status icons (Phaser-free: shared by the scene and the DOM UI). */
import { textureFor } from '../../art/registry';
import { animalStatus } from '../../core/animals';
import { GEAR, GEAR_SLOTS, SPECIES } from '../../core/config';
import { heartsOf } from '../../core/horsecare';
import type { Animal, GearSlot, Season } from '../../core/types';

export function animalTexture(a: Animal): string {
  const young = a.youngMsLeft > 0;
  if (a.species === 'horse') return `${young ? 'foal' : 'horse'}-${a.breed ?? 'pony'}`;
  return young ? `${a.species}-young` : a.species;
}

/**
 * Body texture on the map for the season. A horse wearing its own blanket shows that blanket (a gear
 * overlay) instead of the breed's winter blanket, so in winter it uses the plain body.
 */
export function animalBodyTexture(a: Animal, season: Season): string {
  const base = animalTexture(a);
  return wearsGear(a, 'blanket') ? base : textureFor(base, season);
}

/** Gear colour '#rrggbb' -> Phaser tint 0xrrggbb. */
export const gearTint = (color: string): number => parseInt(color.slice(1), 16);

function wearsGear(a: Animal, slot: GearSlot): boolean {
  if (a.species !== 'horse' || a.youngMsLeft > 0) return false; // foals wear no gear
  const def = GEAR[a.outfit?.[slot] ?? ''];
  return def !== undefined && def.slot === slot;
}

export interface GearLayer { key: string; tint: number }

/**
 * Map gear overlays of a horse, one entry per GEAR_SLOTS slot (draw order: blanket, saddle,
 * ribbon, halter): the greyscale overlay key and the GEAR colour tint, or null if not worn.
 */
export function gearLayers(a: Animal): (GearLayer | null)[] {
  return GEAR_SLOTS.map((slot) => {
    if (!wearsGear(a, slot)) return null;
    return { key: `gear-${slot}`, tint: gearTint(GEAR[a.outfit![slot]!].color) };
  });
}

export function statusIcon(a: Animal): string | null {
  switch (animalStatus(a)) {
    case 'sick': return 'icon-sick';
    case 'ready': return `icon-${SPECIES[a.species].product ?? 'egg'}`;
    case 'hungry': return 'icon-hungry';
    default:
      // a cared-for horse (or foal) at 0 hearts looks sad (spec 4.2); nothing else happens
      return a.species === 'horse' && a.happiness !== undefined && heartsOf(a) === 0 ? 'icon-sad' : null;
  }
}
