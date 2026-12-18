/** Shop modal (Kup / Sprzedaj / Targ / Stroje) and placement mode for fields, buildings and parcels. */
import { buildBuilding, buyAnimal, capacity, upgradeBuilding } from '../core/animals';
import { hasArena } from '../core/arena';
import {
  BREEDS, BUILDINGS, CROPS, FIELD_COST, GEAR, GEAR_SLOTS, HARVESTER, MAP_SIZE, MARKET, PARCEL_LEVEL, PARCEL_SIZE, PRODUCTS,
  SPECIES, TRACTOR, UPGRADE,
} from '../core/config';
import { buildField } from '../core/crops';
import { isUnlocked, sell } from '../core/economy';
import { buyGear, GEAR_LEVEL, gearForSlot } from '../core/gear';
import { buyHarvester } from '../core/harvester';
import { buyHorse } from '../core/horses';
import { buyParcel, canPlace, nextParcelCost, parcelOf } from '../core/map';
import { buyCrop, marketPrice } from '../core/market';
import { getSeasonInfo } from '../core/seasons';
import { buyTractor } from '../core/tractor';
import { barracksOf } from '../core/workers';
import type { ActionResult, BreedId, Building, BuildingKind, CropId, GameState, ItemId, RosetteColor } from '../core/types';
import type { GameController } from '../game/controller';
import type { FarmScene, Placement, PlacementZone } from '../game/FarmScene';
import { T } from './copy';
import { btn, closeModal, el, getUiRoot, live, openModal, price } from './dom';
import { icon, itemIcon, visibleItems } from './icons';
import { askName } from './namePrompt';
import { report, showToast } from './toast';
import { gearSwatch } from './widgets';

export type ShopTab = 'buy' | 'sell' | 'market' | 'gear';
/** Most crops one market purchase can be (the field takes 3 digits). */
export const MARKET_MAX = 999;
const TAB_LEVEL: Record<ShopTab, number> = { buy: 1, sell: 1, market: MARKET.level, gear: GEAR_LEVEL };
/** A purchase that needs a building chosen first (animals, horses, upgrades). */
type Choice =
  | { kind: 'animal'; species: 'chicken' | 'cow' | 'sheep' }
  | { kind: 'horse'; breed: BreedId }
  | { kind: 'upgrade' };

/** Sell amount from a typed field or a step: digits only, empty -> 0, clamped to 0..max. */
export function clampQty(raw: string | number, max: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw.replace(/\D/g, '') || 0);
  return Math.max(0, Math.min(Math.floor(n), max));
}
let lastTab: ShopTab = 'buy';

/** Opens on `startTab` when given (storage bar -> sell), else on the last used tab. */
export function openShop(controller: GameController, scene: FarmScene, startTab?: ShopTab): void {
  let tab: ShopTab = startTab ?? lastTab;
  let choice: Choice | null = null;
  const m = openModal(T.tool.shop, 'icon-shop');

  const done = (r: ActionResult, level: number): boolean => {
    const ok = report(r, level);
    if (ok) showToast(T.bought, 'good');
    return ok;
  };

  const renderTabs = (into: HTMLElement) => {
    const lvl = controller.state.level;
    into.append(el('div', 'tabs', ...(['buy', 'sell', 'market', 'gear'] as ShopTab[]).map((t) => btn({
      label: T.tab[t], cls: `tab tab-${t}`, active: tab === t, lockedAt: lvl < TAB_LEVEL[t] ? TAB_LEVEL[t] : undefined,
      onTap: () => {
        if (lvl < TAB_LEVEL[t]) { showToast(T.locked(TAB_LEVEL[t]), 'error'); return; }
        tab = lastTab = t;
        if (t !== 'buy') choice = null;
        view.refresh();
      },
    }))));
  };

  const buyGrid = (into: HTMLElement) => {
    const s = controller.state;
    const lvl = s.level;
    const lockAt = (need: number) => (lvl < need ? need : undefined);
    const card = (o: Parameters<typeof btn>[0]) => btn({ ...o, cls: `card ${o.cls ?? ''}` });
    const cost = (n: number) => price(n, s.coins < n ? 'short' : '');
    const locked = (need: number, go: () => void) => () => {
      if (lvl < need) showToast(T.locked(need), 'error');
      else go();
    };

    if (choice) into.append(chooser(choice));

    const grid = el('div', 'grid');
    grid.append(card({
      icon: 'field-dry', label: T.field, sub: cost(FIELD_COST),
      onTap: () => placeField(controller, scene),
    }));
    grid.append(card({
      icon: 'icon-parcel', label: T.parcel, sub: cost(nextParcelCost(s)), lockedAt: lockAt(PARCEL_LEVEL),
      onTap: () => openParcelPlacement(controller, scene),
    }));
    for (const k of Object.keys(BUILDINGS) as BuildingKind[]) {
      const d = BUILDINGS[k];
      const one = (k === 'arena' && hasArena(s)) || (k === 'barracks' && barracksOf(s) !== undefined); // one per farm (core rejects a second)
      grid.append(card({
        icon: `bld-${k}`, label: T.building[k], sub: one ? T.owned : cost(d.cost), lockedAt: one ? undefined : lockAt(d.level),
        cls: 'wide-icon', disabled: one,
        onTap: locked(d.level, () => placeBuilding(controller, scene, k)),
      }));
    }
    for (const sp of ['chicken', 'cow', 'sheep'] as const) {
      const d = SPECIES[sp];
      grid.append(card({
        icon: sp, label: T.species[sp], sub: cost(d.cost ?? 0), lockedAt: lockAt(d.level),
        onTap: locked(d.level, () => choose({ kind: 'animal', species: sp })),
      }));
    }
    for (const b of Object.keys(BREEDS) as BreedId[]) {
      const d = BREEDS[b];
      grid.append(card({
        icon: `horse-${b}`, label: T.breed[b], sub: cost(d.cost), lockedAt: lockAt(d.level),
        onTap: locked(d.level, () => choose({ kind: 'horse', breed: b })),
      }));
    }
    grid.append(card({
      icon: 'tractor', label: T.tractor, sub: s.hasTractor ? T.owned : cost(TRACTOR.cost),
      lockedAt: s.hasTractor ? undefined : lockAt(TRACTOR.level), disabled: s.hasTractor,
      onTap: locked(TRACTOR.level, () => { done(controller.act(buyTractor), TRACTOR.level); }),
    }));
    grid.append(card({
      icon: 'harvester', label: T.harvester, sub: s.hasHarvester ? T.owned : cost(HARVESTER.cost),
      lockedAt: s.hasHarvester ? undefined : lockAt(HARVESTER.level), disabled: s.hasHarvester,
      onTap: locked(HARVESTER.level, () => { done(controller.act(buyHarvester), HARVESTER.level); }),
    }));
    grid.append(card({
      icon: 'icon-upgrade', label: T.upgradeItem, lockedAt: lockAt(UPGRADE.level),
      onTap: locked(UPGRADE.level, () => choose({ kind: 'upgrade' })),
    }));
    into.append(grid);
  };

  /** Animals/horses/upgrades need a building: buy straight away when there is exactly one candidate. */
  const choose = (c: Choice) => {
    const list = candidates(controller.state, c);
    if (list.length === 0) {
      if (c.kind === 'upgrade') {
        // nothing to upgrade: either no building yet, or every building is already upgraded
        const anyPen = controller.state.buildings.some((b) => UPGRADE.cost[b.kind] !== undefined);
        showToast(anyPen ? T.allUpgraded : T.buildFirst, 'error');
      } else {
        const need: BuildingKind = c.kind === 'animal' ? SPECIES[c.species].building : 'stable';
        showToast(T.needFirst(T.building[need]), 'error');
      }
      return;
    }
    if (list.length === 1) { buyIn(c, list[0]); return; }
    choice = c;
    view.refresh();
  };

  const buyIn = (c: Choice, b: Building) => {
    if (c.kind === 'animal') done(controller.act(buyAnimal, c.species, b.id), SPECIES[c.species].level);
    else if (c.kind === 'horse') {
      if (done(controller.act(buyHorse, c.breed, b.id), BREEDS[c.breed].level)) {
        const horses = controller.state.animals.filter((a) => a.species === 'horse');
        const bought = horses[horses.length - 1]; // buyHorse appends
        if (bought) askName(controller, bought.id);
      }
    }
    else if (done(controller.act(upgradeBuilding, b.id), UPGRADE.level)) choice = null;
    view.refresh();
  };

  const chooser = (c: Choice) => {
    const s = controller.state;
    const row = el('div', 'chooser', el('span', 'chooser-title', T.where));
    for (const b of candidates(s, c)) {
      const n = s.animals.filter((a) => a.buildingId === b.id).length;
      row.append(btn({
        icon: `bld-${b.kind}`, cls: 'wide-icon',
        sub: c.kind === 'upgrade' ? price(UPGRADE.cost[b.kind] ?? 0) : `${n}/${capacity(b)}`, // candidates() has a cost
        onTap: () => buyIn(c, b),
      }));
    }
    row.append(btn({ label: T.cancel, cls: 'cancel', onTap: () => { choice = null; view.refresh(); } }));
    return row;
  };

  // chosen amounts outlive re-renders of the list (sell: per item; market: per crop)
  const qty: Partial<Record<ItemId, number>> = {};
  const buyQty: Partial<Record<CropId, number>> = {};
  // each row follows the stock / coins itself (live() holds back re-renders while the field is focused)
  let rowSubs: (() => void)[] = [];
  const dropRows = () => { for (const u of rowSubs) u(); rowSubs = []; };

  const sellRow = (item: ItemId): HTMLElement => {
    const unit = item in CROPS ? CROPS[item as keyof typeof CROPS].price : PRODUCTS[item as keyof typeof PRODUCTS].price;
    const stock = () => controller.state.storage[item];
    const count = el('span', 'row-count');
    const p = qtyPicker({
      get: () => qty[item] ?? 0, set: (n) => { qty[item] = n; }, max: stock,
      quick: { label: T.all, cls: 'q-all', value: stock },
      goCls: 'sell-go', label: (n) => T.sellFor(n, n * unit),
      go: (n) => {
        const r = controller.act(sell, item, n);
        if (report(r) && r.ok) showToast(T.plus(r.n ?? 0), 'good');
        return r.ok;
      },
      onUpdate: () => { count.textContent = T.times(stock()); },
    });
    rowSubs.push(controller.subscribe(() => p.update(true)));
    return el('div', 'sell-row',
      el('div', 'row', icon(itemIcon(item), 'row-icon'), count, price(unit), el('span', 'spacer'), p.go),
      p.row,
    );
  };

  const sellList = (into: HTMLElement) => {
    const s = controller.state;
    const have = visibleItems(s.level).filter((i) => s.storage[i] > 0);
    if (have.length === 0) { into.append(el('div', 'empty', T.empty)); return; }
    for (const item of have) into.append(sellRow(item));
  };

  /** Market (spec 3): unlocked crops at marketPrice; off season a season icon and a short note. */
  const marketList = (into: HTMLElement) => {
    const s = controller.state;
    const crops = (Object.keys(CROPS) as CropId[]).filter((c) => isUnlocked(s, { crop: c }));
    if (crops.length === 0) { into.append(el('div', 'empty', T.market.empty)); return; }
    for (const c of crops) into.append(marketRow(c));
  };

  const marketRow = (crop: CropId): HTMLElement => {
    const unit = () => marketPrice(controller.state, crop);
    const afford = () => Math.min(MARKET_MAX, Math.floor(controller.state.coins / unit()));
    const unitTag = el('span', 'market-price');
    const count = el('span', 'row-count');
    const p = qtyPicker({
      get: () => buyQty[crop] ?? 0, set: (n) => { buyQty[crop] = n; }, max: () => MARKET_MAX,
      quick: { label: T.market.afford, cls: 'q-afford', value: afford },
      goCls: 'buy-go', label: (n) => T.market.buyFor(n, n * unit()),
      short: (n) => n * unit() > controller.state.coins,
      go: (n) => {
        const r = controller.act(buyCrop, crop, n);
        if (report(r, MARKET.level)) showToast(T.bought, 'good');
        return r.ok;
      },
      onUpdate: () => {
        unitTag.replaceChildren(price(unit()));
        count.textContent = T.times(controller.state.storage[crop]);
      },
    });
    rowSubs.push(controller.subscribe(() => p.update(true)));
    const season = getSeasonInfo(controller.state.timeMs).season;
    const off = !CROPS[crop].seasons.includes(season);
    const badge = off
      ? el('span', `season-badge ${season}`, icon(season === 'winter' ? 'icon-snow' : 'icon-sun', 'coin-sm'),
        season === 'winter' ? T.market.winter : T.market.offSeason)
      : null;
    const box = el('div', 'sell-row buy-row',
      el('div', 'row', icon(itemIcon(crop), 'row-icon'), count, unitTag, badge, el('span', 'spacer'), p.go),
      p.row,
    );
    box.dataset.crop = crop;
    return box;
  };

  /** Gear (spec 4.5): one section per slot, colour swatches, price in coins or rosettes, „Kupione” when owned. */
  const gearGrid = (into: HTMLElement) => {
    const s = controller.state;
    for (const slot of GEAR_SLOTS) {
      into.append(el('div', 'section-head', T.gear.slot[slot]));
      const grid = el('div', 'grid gear-grid');
      for (const id of gearForSlot(slot)) {
        const d = GEAR[id];
        const owned = s.ownedGear.includes(id);
        const rosettes = Object.entries(d.rosettes ?? {}) as [RosetteColor, number][];
        const short = (d.coins ?? 0) > s.coins || rosettes.some(([c, n]) => s.rosettes[c] < n);
        const tag = owned ? T.gear.owned
          : d.coins !== undefined ? price(d.coins, short ? 'short' : '')
            : el('span', `price rosette-price${short ? ' short' : ''}`, ...rosettes.flatMap(([c, n]) => [String(n), icon(`icon-rosette-${c}`, 'coin-sm')]));
        const b = btn({
          cls: `card gear-card gear-${id}${owned ? ' owned' : ''}`, sub: tag,
          onTap: () => { if (!owned) done(controller.act(buyGear, id), GEAR_LEVEL); },
        });
        b.prepend(gearSwatch(id));
        grid.append(b);
      }
      into.append(grid);
    }
  };

  const key = () => {
    const s = controller.state;
    // the market rows follow coins and stock themselves; the list only changes with level and season
    const market = tab === 'market' ? [] : [s.coins, s.storage];
    return JSON.stringify([tab, choice, s.level, ...market, s.hasTractor, s.hasHarvester, s.parcels,
      s.buildings.map((b) => [b.id, b.upgraded]), s.animals.length, getSeasonInfo(s.timeMs).season, s.ownedGear,
      tab === 'gear' ? [s.coins, s.rosettes] : []]);
  };
  // tabs live inside the re-rendered target so the press guard covers them too
  const view = live((fn) => controller.subscribe(fn), key, m.body, (into) => {
    dropRows();
    renderTabs(into);
    const content = el('div', 'shop-content');
    into.append(content);
    if (controller.state.level < TAB_LEVEL[tab]) tab = 'buy'; // e.g. a lower-level save was loaded
    if (tab === 'buy') buyGrid(content);
    else if (tab === 'sell') sellList(content);
    else if (tab === 'market') marketList(content);
    else gearGrid(content);
  });
  m.onClose(() => { view.stop(); dropRows(); });
}

interface QtyOpts {
  get(): number;
  set(n: number): void;
  max(): number;
  /** the extra step after +10 (sell: all of it; market: as many as the coins buy) */
  quick: { label: string; cls: string; value(): number };
  goCls: string;
  label(n: number): string;
  /** red price on the go button (not enough coins); it stays tappable so the core explains why */
  short?(n: number): boolean;
  /** true when the deal went through: only then the typed amount is reset */
  go(n: number): boolean;
  onUpdate?(): void;
}

/**
 * Quantity picker shared by the sell and market rows: field, −1 / +1 / +10 / quick, and the go button.
 * `update(true)` (on notify) leaves a field being typed in alone unless its number is above the new limit.
 */
function qtyPicker(o: QtyOpts): { row: HTMLElement; go: HTMLButtonElement; update(keepTyped?: boolean): void } {
  const input = el('input', 'qty');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.pattern = '[0-9]*';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', T.qty);
  const set = (n: number) => { o.set(clampQty(n, o.max())); update(); };
  const step = (label: string, cls: string, d: () => number) => btn({ label, cls: `small ${cls}`, onTap: () => set(d()) });
  const minus = step(T.minus1, 'q-minus', () => o.get() - 1);
  const plus1 = step(T.plus1, 'q-plus1', () => o.get() + 1);
  const plus10 = step(T.plus10, 'q-plus10', () => o.get() + 10);
  const quick = step(o.quick.label, o.quick.cls, o.quick.value);
  const go = btn({
    cls: o.goCls,
    onTap: () => {
      const n = clampQty(o.get(), o.max());
      if (n === 0) return;
      input.blur(); // let the list re-render after the deal
      o.set(0); // before the deal: its notify may rebuild the list from the stored amount
      if (!o.go(n)) o.set(n); // e.g. too few coins: the chosen amount stays
      update();
    },
  });
  const goLabel = el('span', 'btn-label');
  go.append(goLabel, icon('icon-coin', 'coin-sm'));
  const update = (keepTyped = false) => {
    const max = o.max();
    const n = clampQty(o.get(), max);
    o.set(n);
    // keepTyped: leave the field (and caret) alone unless its number is above the new limit
    if (!keepTyped || (input.value !== '' && Number(input.value) !== n)) input.value = String(n);
    minus.classList.toggle('disabled', n <= 0);
    plus1.classList.toggle('disabled', n >= max);
    plus10.classList.toggle('disabled', n >= max);
    go.classList.toggle('disabled', n === 0);
    go.classList.toggle('short', !!o.short?.(n));
    goLabel.textContent = o.label(n);
    o.onUpdate?.();
  };
  input.addEventListener('input', () => {
    o.set(clampQty(input.value, o.max()));
    update(true); // an emptied field stays empty while typing; a too-big or non-digit value is corrected
  });
  input.addEventListener('blur', () => update());
  input.addEventListener('focus', () => input.select());
  update();
  return { row: el('div', 'qty-row', minus, input, plus1, plus10, quick), go, update };
}

function candidates(s: GameState, c: Choice): Building[] {
  // processors (mill, dairy) have no upgrade cost and are never offered for an upgrade
  if (c.kind === 'upgrade') return s.buildings.filter((b) => !b.upgraded && UPGRADE.cost[b.kind] !== undefined);
  const kind = c.kind === 'animal' ? SPECIES[c.species].building : 'stable';
  return s.buildings.filter((b) => b.kind === kind);
}

// -------------------------------------------------------------------------------------------------
// Placement mode
// -------------------------------------------------------------------------------------------------

/** With `p.confirm` the bar gets a "Postaw" button, grey until a valid spot has been picked. */
function startPlacement(scene: FarmScene, iconKey: string, p: Placement): () => void {
  closeModal();
  const root = getUiRoot();
  const end = () => {
    scene.setPlacement(null);
    bar.remove();
    root.classList.remove('placing');
  };
  const label = el('span', 'place-label', T.placeHere);
  const ok = p.confirm
    ? btn({ label: T.placeOk, cls: 'ok off', onTap: () => { if (!scene.confirmPlacement()) showToast(T.placeHere); } })
    : null;
  const bar = el('div', 'place-bar', icon(iconKey, 'place-icon'), label, ok,
    btn({ label: T.cancel, cls: 'cancel', onTap: end }));
  root.querySelector('.place-bar')?.remove();
  root.append(bar);
  root.classList.add('placing');
  scene.setPlacement(!ok ? p : {
    ...p,
    onPick: (pick) => {
      label.textContent = pick ? T.placeAgain : T.placeHere;
      ok.classList.toggle('off', !pick?.ok);
      p.onPick?.(pick);
    },
  });
  return end;
}

/** Parcel purchase from the shop card or a tapped lock (`parcel` = that parcel, previewed at once). */
export function openParcelPlacement(controller: GameController, scene: FarmScene, parcel?: number): void {
  if (controller.state.level < PARCEL_LEVEL) { showToast(T.locked(PARCEL_LEVEL), 'error'); return; }
  placeParcel(controller, scene);
  if (parcel === undefined) return;
  const perRow = MAP_SIZE / PARCEL_SIZE;
  scene.previewAt((parcel % perRow) * PARCEL_SIZE + 1, Math.floor(parcel / perRow) * PARCEL_SIZE + 1);
}

/** Fields: one tap places (cheap, 1x1); stays in placement so several can be laid in a row; "Anuluj" ends it. */
function placeField(controller: GameController, scene: FarmScene): void {
  startPlacement(scene, 'field-dry', {
    w: 1, h: 1,
    valid: (x, y) => canPlace(controller.state, x, y, 1, 1) && controller.state.coins >= FIELD_COST,
    onPlace: (x, y) => { report(controller.act(buildField, x, y)); },
  });
}

/** Buildings: two steps (tap shows the ghost, second tap or "Postaw" builds), see Placement.confirm. */
function placeBuilding(controller: GameController, scene: FarmScene, kind: BuildingKind): void {
  const level = BUILDINGS[kind].level;
  const end = startPlacement(scene, `bld-${kind}`, {
    w: 2, h: 2, texture: `bld-${kind}`, confirm: true,
    valid: (x, y) => canPlace(controller.state, x, y, 2, 2) && controller.state.coins >= BUILDINGS[kind].cost,
    onPlace: (x, y) => {
      if (report(controller.act(buildBuilding, kind, x, y), level)) { end(); showToast(T.bought, 'good'); }
    },
  });
}

function placeParcel(controller: GameController, scene: FarmScene): void {
  // dry run on a copy: buyParcel owns the adjacency, level and price rules
  const dryRun = (index: number, coins?: number) => {
    const copy = structuredClone(controller.state);
    if (coins !== undefined) copy.coins = coins;
    return buyParcel(copy, { rng: { next: () => 0 }, events: [] }, index).ok;
  };
  const perRow = MAP_SIZE / PARCEL_SIZE;
  const zones = (): PlacementZone[] => {
    const out: PlacementZone[] = [];
    controller.state.parcels.forEach((owned, i) => {
      if (owned || !dryRun(i, Number.MAX_SAFE_INTEGER)) return; // not adjacent (or locked)
      out.push({
        x: (i % perRow) * PARCEL_SIZE, y: Math.floor(i / perRow) * PARCEL_SIZE, w: PARCEL_SIZE, h: PARCEL_SIZE,
        kind: dryRun(i) ? 'ok' : 'expensive',
      });
    });
    return out;
  };
  const end = startPlacement(scene, 'icon-parcel', {
    w: PARCEL_SIZE, h: PARCEL_SIZE, snap: PARCEL_SIZE,
    valid: (x, y) => dryRun(parcelOf(x, y)),
    zones,
    onPlace: (x, y) => {
      if (report(controller.act(buyParcel, parcelOf(x, y)), PARCEL_LEVEL)) { end(); showToast(T.bought, 'good'); }
    },
  });
}
