/** Small display pieces shared by several panels (horse, arena, shop); no panel imports here. */
import { starsOf } from '../core/arena';
import { GEAR, MAX_HEARTS, SKILL_STARS } from '../core/config';
import { heartsOf } from '../core/horsecare';
import type { Animal } from '../core/types';
import { el } from './dom';
import { icon } from './icons';

/** Hearts 0..3 in halves as full / half / empty icons. */
export function heartIcons(a: Animal): HTMLElement {
  const h = heartsOf(a);
  const row = el('span', 'hearts');
  for (let i = 0; i < MAX_HEARTS; i++) {
    const key = h >= i + 1 ? 'icon-heart' : h >= i + 0.5 ? 'icon-heart-half' : 'icon-heart-empty';
    row.append(icon(key, `heart ${key}`));
  }
  return row;
}

/** Stars 0..5 (filled up to starsOf). */
export function starIcons(a: Animal): HTMLElement {
  const n = starsOf(a);
  const row = el('span', 'stars');
  for (let i = 1; i < SKILL_STARS.length; i++) row.append(icon(i <= n ? 'icon-star-skill' : 'icon-star-skill-empty', 'skill-star'));
  return row;
}

export function gearSwatch(gearId: string | null): HTMLElement {
  const sw = el('span', `swatch${gearId ? '' : ' none'}`);
  if (gearId && GEAR[gearId]) sw.style.background = GEAR[gearId].color;
  return sw;
}
