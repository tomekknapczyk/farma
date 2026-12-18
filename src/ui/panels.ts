/**
 * Building panel (trough, feeding, animals, upgrade), animal panel (status, collect, treat, vet, sell) and
 * processor panel (mill, dairy: load input, queue, progress, collect).
 */
import {
  animalStatus, callVet, capacity, collectProduct, fillTrough, giveTreat, troughCap, upgradeBuilding,
} from '../core/animals';
import { BREEDS, BUILDINGS, PROCESSORS, SPECIES, UPGRADE } from '../core/config';
import { collectProcessor, loadProcessor } from '../core/processors';
import { workerAt } from '../core/workers';
import type { BreedId, Building, CropId, GameState, ProcessorKind } from '../core/types';
import type { GameController } from '../game/controller';
import type { FarmScene } from '../game/FarmScene';
import { statusIcon } from '../game/render/animalArt';
import { openArenaPanel, trophyCabinet } from './arena';
import { openBarracksPanel, workerHere } from './barracks';
import { T } from './copy';
import { btn, el, live, openModal, price } from './dom';
import { animalIcon, icon, itemIcon } from './icons';
import { openHorsePanel } from './horse';
import { nav } from './nav';
import { report, showToast } from './toast';

const FEED_STEPS = [[1, T.one], [5, T.five]] as const;

/** „Pracuje tu” key part: who works at the building (name and look) or nobody. */
const workerKey = (s: GameState, buildingId: string) => {
  const w = workerAt(s, buildingId);
  return w ? [w.id, w.name, w.look] : null;
};

export function openBuildingPanel(controller: GameController, scene: FarmScene, buildingId: string): void {
  const b0 = controller.state.buildings.find((v) => v.id === buildingId);
  if (!b0) return;
  if (b0.kind in PROCESSORS) { openProcessorPanel(controller, scene, buildingId); return; }
  if (b0.kind === 'arena') { openArenaPanel(controller, scene, buildingId); return; }
  if (b0.kind === 'barracks') { openBarracksPanel(controller, scene, buildingId); return; }
  const m = openModal(T.building[b0.kind], `bld-${b0.kind}`);
  let feeding = false;

  const key = () => {
    const s = controller.state;
    const b = s.buildings.find((v) => v.id === buildingId);
    const animals = s.animals.filter((a) => a.buildingId === buildingId).map((a) => [a.id, animalStatus(a), a.breed]);
    const upCost = UPGRADE.cost[b0.kind] ?? Infinity;
    const names = animals.length && b0.kind === 'stable' ? s.animals.map((a) => a.name) : [];
    return JSON.stringify([feeding, b, animals, names, s.storage, s.level, s.coins >= upCost, s.ownedBreeds, s.rosettes, s.trophies.length,
      workerKey(s, buildingId)]);
  };
  const view = live((fn) => controller.subscribe(fn), key, m.body, (into) => {
    const s = controller.state;
    const b = s.buildings.find((v) => v.id === buildingId);
    if (!b) { m.close(); return; }
    const animals = s.animals.filter((a) => a.buildingId === b.id);
    const cap = troughCap(b);

    const here = workerHere(controller, scene, b.id);
    if (here) into.append(here);
    into.append(el('div', 'row trough',
      icon(b.trough > 0 ? 'trough-full' : 'trough-empty', 'row-icon wide'),
      meter(b.trough / cap),
      el('span', 'row-count', `${b.trough}/${cap}`),
      btn({ icon: 'icon-hungry', label: T.feed, active: feeding, onTap: () => { feeding = !feeding; view.refresh(); } }),
    ));
    if (feeding) into.append(feedChooser(controller, b));

    const herd = el('div', 'herd');
    for (const a of animals) {
      const st = statusIcon(a);
      const named = a.species === 'horse' && a.name;
      const card = btn({ icon: animalIcon(a), label: named || undefined, cls: `animal${named ? ' named' : ''}`, onTap: () => openAnimalPanel(controller, scene, a.id) });
      if (st) card.append(icon(st, 'status-badge'));
      herd.append(card);
    }
    into.append(el('div', 'section-head', icon(SPECIES_ICON[b.kind], 'row-icon'), `${animals.length}/${capacity(b)}`), herd);

    if (b.kind === 'stable') into.append(breedCollection(s), trophyCabinet(s));

    const upCost = UPGRADE.cost[b.kind];
    if (!b.upgraded && upCost !== undefined) {
      into.append(btn({
        icon: 'icon-upgrade', label: T.upgrade, cls: 'wide-btn', sub: price(upCost),
        lockedAt: s.level < UPGRADE.level ? UPGRADE.level : undefined,
        onTap: () => { if (report(controller.act(upgradeBuilding, b.id), UPGRADE.level)) showToast(T.bought, 'good'); },
      }));
    }
  });
  m.onClose(view.stop);
}

const LOAD_STEPS = [[1, T.one, 'load-1'], [5, T.five, 'load-5']] as const;

/**
 * Mill / dairy. Built once and updated in place on every notify (no re-render), so a finger on a button or
 * the progress bar never loses its node. "Włóż" 1 / 5 / Max portions (core clamps to queue room and stock).
 */
export function openProcessorPanel(controller: GameController, scene: FarmScene, buildingId: string): void {
  const b0 = controller.state.buildings.find((v) => v.id === buildingId);
  if (!b0 || !(b0.kind in PROCESSORS)) return;
  const def = PROCESSORS[b0.kind as ProcessorKind];
  const m = openModal(T.building[b0.kind], `bld-${b0.kind}`);

  const stock = el('span', 'row-count');
  const queued = el('span', 'row-count');
  const ready = el('span', 'row-count');
  const fill = el('div', 'meter-fill');
  const load = (n: number) => { report(controller.act(loadProcessor, buildingId, n)); };
  const loadBtns = [
    ...LOAD_STEPS.map(([n, label, cls]) => btn({ label, cls: `small ${cls}`, onTap: () => load(n) })),
    btn({ label: T.max, cls: 'small load-max', onTap: () => load(def.queueCap) }),
  ];
  const take = btn({
    icon: `icon-${def.output}`, label: T.take, cls: 'wide-btn proc-take',
    onTap: () => { report(controller.act(collectProcessor, buildingId)); },
  });

  const here = el('div', 'works-slot');
  let hereKey = '';
  m.body.append(
    here,
    // recipe: 3 x wheat -> 1 x flour, and how much input is in storage
    el('div', 'row proc-input',
      icon(itemIcon(def.input), 'row-icon'), el('span', '', T.times(def.inputQty)), el('span', 'proc-arrow', '→'),
      icon(itemIcon(def.output), 'row-icon'), el('span', 'spacer'), icon(itemIcon(def.input), 'row-icon'), stock),
    el('div', 'row proc-load', el('span', 'proc-label', T.load), el('span', 'spacer'), ...loadBtns),
    el('div', 'row proc-queued', el('span', 'proc-label', T.queued), el('div', 'meter', fill), queued),
    el('div', 'row proc-ready', el('span', 'proc-label', T.ready), icon(itemIcon(def.output), 'row-icon'), ready),
    take,
  );

  const update = () => {
    const s = controller.state;
    const b = s.buildings.find((v) => v.id === buildingId);
    if (!b?.proc) { m.close(); return; }
    const p = b.proc;
    const portions = Math.floor(s.storage[def.input] / def.inputQty);
    const room = def.queueCap - p.queued;
    stock.textContent = T.times(s.storage[def.input]);
    queued.textContent = T.have(p.queued, def.queueCap);
    ready.textContent = T.have(p.ready, def.readyCap);
    fill.style.width = `${Math.round(Math.min(1, p.progressMs / def.ms) * 100)}%`;
    // greyed when nothing would go in; still tappable so the toast explains why
    for (const x of loadBtns) x.classList.toggle('disabled', portions < 1 || room < 1);
    take.classList.toggle('disabled', p.ready <= 0);
    const k = JSON.stringify(workerKey(s, buildingId));
    if (k !== hereKey) { // replaced only when the worker changes, so a finger on it keeps its node
      hereKey = k;
      const row = workerHere(controller, scene, buildingId);
      if (row) here.replaceChildren(row);
      else here.replaceChildren();
    }
  };
  update();
  m.onClose(controller.subscribe(update));
}

nav.openBuildingPanel = openBuildingPanel;

const SPECIES_ICON: Record<Building['kind'], string> = {
  coop: 'chicken', barn: 'cow', stable: 'horse-pony',
  pen: 'sheep', mill: 'icon-flour', dairy: 'icon-cheese',
  arena: 'bld-arena',
  barracks: 'icon-worker',
};

function feedChooser(controller: GameController, b: Building): HTMLElement {
  const s = controller.state;
  const box = el('div', 'feed');
  for (const f of BUILDINGS[b.kind].feeds as CropId[]) {
    const fill = (n: number) => { report(controller.act(fillTrough, b.id, f, n)); };
    box.append(el('div', 'row',
      icon(itemIcon(f), 'row-icon'),
      el('span', 'row-count', T.times(s.storage[f])),
      el('span', 'spacer'),
      ...FEED_STEPS.map(([n, label]) => btn({ label, cls: 'small', onTap: () => fill(n) })),
      btn({ label: T.max, cls: 'small', onTap: () => fill(Math.max(1, controller.state.storage[f])) }),
    ));
  }
  return box;
}

export function openAnimalPanel(controller: GameController, scene: FarmScene, animalId: string): void {
  const a0 = controller.state.animals.find((v) => v.id === animalId);
  if (!a0) return;
  if (a0.species === 'horse') { openHorsePanel(controller, scene, animalId); return; } // horses have their own close-up
  const title = a0.breed ? T.breed[a0.breed] : T.species[a0.species];
  const m = openModal(title, animalIcon(a0));

  const key = () => {
    const s = controller.state;
    const a = s.animals.find((v) => v.id === animalId);
    return JSON.stringify([a && [animalStatus(a), a.treat, a.youngMsLeft > 0], s.storage.carrot, s.coins, s.ownedBreeds]);
  };
  const view = live((fn) => controller.subscribe(fn), key, m.body, (into) => {
    const s = controller.state;
    const a = s.animals.find((v) => v.id === animalId);
    if (!a) { m.close(); return; }
    const def = SPECIES[a.species];
    const st = statusIcon(a) ?? (a.treat ? 'icon-heart' : null);
    into.append(el('div', 'animal-hero', icon(animalIcon(a), 'hero'), st ? icon(st, 'hero-status') : null));

    const actions = el('div', 'actions');
    if (def.product) {
      actions.append(btn({
        icon: itemIcon(def.product), label: T.collect, disabled: !a.productReady,
        onTap: () => { report(controller.act(collectProduct, a.id)); },
      }));
    }
    actions.append(btn({
      icon: 'crop-carrot-3', label: T.treat, sub: T.times(s.storage.carrot), disabled: a.treat,
      onTap: () => { report(controller.act(giveTreat, a.id)); },
    }));
    actions.append(btn({
      icon: 'icon-sick', label: T.vet, sub: price(def.vet, s.coins < def.vet ? 'short' : ''), disabled: !a.sick,
      onTap: () => { report(controller.act(callVet, a.id)); },
    }));
    const building = s.buildings.find((v) => v.id === a.buildingId);
    if (building) {
      actions.append(btn({ icon: `bld-${building.kind}`, cls: 'wide-icon', onTap: () => openBuildingPanel(controller, scene, building.id) }));
    }
    into.append(actions);
  });
  m.onClose(view.stop);
}

/** Owned breeds in colour, the rest as grey silhouettes (no text). */
function breedCollection(s: GameState): HTMLElement {
  const row = el('div', 'collection');
  for (const b of Object.keys(BREEDS) as BreedId[]) {
    row.append(icon(`horse-${b}`, s.ownedBreeds.includes(b) ? 'breed' : 'breed silhouette'));
  }
  return row;
}

function meter(frac: number): HTMLElement {
  const fill = el('div', 'meter-fill');
  fill.style.width = `${Math.round(Math.min(1, Math.max(0, frac)) * 100)}%`;
  return el('div', 'meter', fill);
}
