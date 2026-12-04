/** Top bar: coins, XP bar with level, storage (always visible), weather icon, season label. */
import { xpProgress } from '../core/economy';
import type { ItemId } from '../core/types';
import { getSeasonInfo } from '../core/seasons';
import { textureFor } from '../art/registry';
import { saveMusicPref, type Music } from '../audio/music';
import type { GameController } from '../game/controller';
import type { Store } from '../game/storage';
import { T } from './copy';
import { el } from './dom';
import { icon, iconUrl, itemIcon, visibleItems } from './icons';

/** From this many slots on (level 11+) the storage pill is compact (small icon over count) so the HUD fits an iPad. */
const COMPACT_FROM = 7;

/** `onStorageTap` opens the shop on the sell tab; `sound` adds the speaker toggle. Returns the coin pill (parent-menu hold target). */
export function mountHud(
  root: HTMLElement, controller: GameController, onStorageTap: () => void,
  sound?: { music: Music; store: Store },
): HTMLElement {
  const coins = el('span', 'hud-num');
  const level = el('span', 'hud-level');
  const fill = el('div', 'xp-fill');
  const weather = icon('icon-sun', 'hud-icon');
  const seasonIcon = icon('tree', 'hud-icon tall');
  const season = el('span', 'hud-season');

  const coinPill = el('div', 'pill coins', icon('icon-coin', 'hud-icon'), coins);

  // built once; render only updates text/classes, so a finger on the bar never loses its node
  const store = el('button', 'pill storage');
  store.type = 'button';
  store.setAttribute('aria-label', T.storage);
  store.addEventListener('click', (e) => { e.stopPropagation(); onStorageTap(); });
  // slots are only rebuilt when the set of unlocked goods changes (level-up); the button node itself stays
  let shown = '';
  let counts: { item: ItemId; n: HTMLElement; slot: HTMLElement; prev: number }[] = [];
  const syncSlots = (items: ItemId[]) => {
    const k = items.join(',');
    if (k === shown) return;
    shown = k;
    counts = items.map((item) => {
      const n = el('span', 'store-num');
      const slot = el('span', 'store-item', icon(itemIcon(item), 'store-icon'), n);
      slot.dataset.item = item;
      return { item, n, slot, prev: -1 };
    });
    store.replaceChildren(...counts.map((c) => c.slot));
    store.classList.toggle('compact', items.length >= COMPACT_FROM);
  };
  const bar = el('div', 'hud',
    coinPill,
    el('div', 'pill xp', icon('icon-star', 'hud-icon'), level, el('div', 'xp-bar', fill)),
    store,
    el('div', 'spacer'),
    el('div', 'pill', weather, seasonIcon, season),
    sound && musicButton(sound.music, sound.store),
  );
  root.append(bar);

  let last = '';
  const render = () => {
    const s = controller.state;
    const xp = xpProgress(s);
    const info = getSeasonInfo(s.timeMs);
    const pct = (xp.current / xp.needed) * 100;
    const pctKey = Math.round(pct * 2) / 2; // render key changes every 0.5% of the bar; the fill itself is exact
    const items = visibleItems(s.level);
    const key = [s.coins, xp.level, pctKey, s.weather.kind, info.label, info.season, ...items.map((i) => s.storage[i])].join('|');
    if (key === last) return;
    last = key;
    syncSlots(items);
    coins.textContent = String(s.coins);
    level.textContent = String(xp.level);
    fill.style.width = `${pct.toFixed(2)}%`;
    weather.src = iconUrl(`icon-${s.weather.kind}`);
    seasonIcon.src = iconUrl(textureFor('tree', info.season));
    season.textContent = info.label;
    for (const c of counts) {
      const v = s.storage[c.item];
      if (v === c.prev) continue;
      c.n.textContent = String(v);
      c.slot.classList.toggle('zero', v === 0);
      if (c.prev >= 0 && v > c.prev) {
        c.slot.classList.remove('bump');
        void c.slot.offsetWidth; // restart the animation
        c.slot.classList.add('bump');
      }
      c.prev = v;
    }
  };
  render();
  controller.subscribe(render);
  return coinPill;
}

/** Speaker toggle: unlocks audio (it is a gesture), switches music, remembers the choice in `farma.music`. */
function musicButton(music: Music, store: Store): HTMLButtonElement {
  const img = icon('icon-music-on', 'hud-icon');
  const b = el('button', 'pill music', img);
  b.type = 'button';
  b.setAttribute('aria-label', T.music);
  const show = () => {
    const on = music.isEnabled();
    img.src = iconUrl(on ? 'icon-music-on' : 'icon-music-off');
    b.setAttribute('aria-pressed', String(on));
  };
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    music.unlock();
    const on = !music.isEnabled();
    music.setEnabled(on);
    saveMusicPref(store, on);
    show();
  });
  show();
  return b;
}
