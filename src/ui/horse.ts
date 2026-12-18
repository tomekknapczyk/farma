/**
 * Horse panel (spec 4.1, 4.2, 4.5, 5): a close-up of one horse or foal with its name („Zmień”), hearts in halves,
 * stars, outfit (4 slots, owned gear or none) and care: Szczotka (press and move a finger over the horse until the
 * 2 s meter fills), Kopyta (tap the four lit hooves in order), Marchewka, Weterynarz, Sprzedaj. Brushing and hooves
 * show the time left while resting and „Najpierw weterynarz” while sick.
 */
import { callVet, giveTreat } from '../core/animals';
import { starsOf } from '../core/arena';
import { GEAR, GEAR_SLOTS, MAX_HEARTS, SKILL_STARS, SPECIES } from '../core/config';
import { equipGear, gearForSlot } from '../core/gear';
import { brushHorse, cleanHooves, heartsOf, horseSalePrice } from '../core/horsecare';
import { sellHorse } from '../core/horses';
import type { ActionResult, Animal, GameState, GearSlot } from '../core/types';
import type { GameController } from '../game/controller';
import type { FarmScene } from '../game/FarmScene';
import { statusIcon } from '../game/render/animalArt';
import { T } from './copy';
import { btn, el, live, openModal, price } from './dom';
import { animalIcon, horsePortraitUrl, icon } from './icons';
import { askName } from './namePrompt';
import { openBuildingPanel } from './panels';
import { report, showToast } from './toast';

/** Brushing: this much finger-down-and-moving time fills the meter (spec 4.2: about 2 s). */
export const BRUSH_MS = 2000;
/** A pause between two moves longer than this counts only this much (resting a finger does not brush). */
const BRUSH_STEP_MAX_MS = 100;
const HOOVES = 4;

type Mode = 'brush' | 'hooves' | null;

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

/** Care button state: why it is off (sick / resting) or null when it can be done now. */
function careWait(s: GameState, a: Animal, kind: 'brush' | 'hooves'): string | null {
  if (a.sick) return T.reason('sick');
  const left = (a.careAtMs?.[kind] ?? 0) - s.timeMs;
  return left > 0 ? T.wait(left) : null;
}

export function openHorsePanel(controller: GameController, scene: FarmScene, horseId: string): void {
  const a0 = controller.state.animals.find((v) => v.id === horseId && v.species === 'horse');
  if (!a0) return;
  const m = openModal(a0.name ?? T.species.horse, animalIcon(a0));
  const title = m.body.parentElement?.querySelector('.modal-head h2');
  let mode: Mode = null;
  let slotOpen: GearSlot | null = null;
  let brushed = 0; // ms of brushing done (kept while the panel is open)
  let hoof = 0; // hooves done in this round
  let selling = false;
  let fill: HTMLElement | null = null; // brush meter, updated in place while the finger moves

  const done = (r: ActionResult): boolean => {
    mode = null;
    brushed = 0;
    hoof = 0;
    const ok = report(r);
    if (ok) showToast(T.super, 'good');
    view.refresh();
    return ok;
  };

  const key = () => {
    const s = controller.state;
    const a = s.animals.find((v) => v.id === horseId);
    if (!a) return 'gone';
    const secs = (t: number | undefined) => Math.max(0, Math.ceil(((t ?? 0) - s.timeMs) / 1000));
    return JSON.stringify([mode, slotOpen, selling, hoof, a.name, heartsOf(a), starsOf(a), a.outfit, a.sick, a.treat,
      a.youngMsLeft > 0, secs(a.careAtMs?.brush), secs(a.careAtMs?.hooves), statusIcon(a), s.storage.carrot, s.coins,
      s.ownedGear]);
  };

  const outfit = (s: GameState, a: Animal): HTMLElement => {
    const box = el('div', 'outfit', el('div', 'section-head', icon('icon-gear', 'row-icon'), T.horse.outfit));
    const slots = el('div', 'outfit-slots');
    for (const slot of GEAR_SLOTS) {
      const worn = a.outfit?.[slot] ?? null;
      const b = btn({
        label: T.gear.slot[slot], cls: `slot slot-${slot}`, active: slotOpen === slot,
        onTap: () => { slotOpen = slotOpen === slot ? null : slot; view.refresh(); },
      });
      b.prepend(gearSwatch(worn));
      slots.append(b);
    }
    box.append(slots);
    if (slotOpen) {
      const slot = slotOpen;
      const worn = a.outfit?.[slot] ?? null;
      const wear = (id: string | null) => {
        if (report(controller.act(equipGear, a.id, id, slot))) { slotOpen = null; view.refresh(); }
      };
      const row = el('div', 'chooser outfit-choice');
      const none = btn({ label: T.gear.none, cls: 'gear-pick none', active: worn === null, onTap: () => wear(null) });
      none.prepend(gearSwatch(null));
      row.append(none);
      for (const id of gearForSlot(slot).filter((g) => s.ownedGear.includes(g))) {
        const pick = btn({ cls: `gear-pick gear-${id}`, active: worn === id, onTap: () => wear(id) });
        pick.prepend(gearSwatch(id));
        row.append(pick);
      }
      box.append(row);
    }
    return box;
  };

  const view = live((fn) => controller.subscribe(fn), key, m.body, (into) => {
    const s = controller.state;
    const a = s.animals.find((v) => v.id === horseId);
    if (!a) { m.close(); return; }
    const foal = a.youngMsLeft > 0;
    if (title) title.textContent = a.name ?? T.species.horse;

    // name, hearts, stars
    into.append(el('div', 'row horse-name',
      el('span', 'horse-title', a.name ?? ''),
      btn({ label: T.horse.rename, cls: 'small rename', onTap: () => askName(controller, a.id, true) }),
      el('span', 'spacer'),
      heartIcons(a),
    ));
    into.append(el('div', 'row horse-stats', foal ? el('span', 'foal-label', T.horse.foal) : starIcons(a)));

    // the close-up: brushing and hooves happen on it
    const st = statusIcon(a);
    const pic = el('img', 'horse-pic px');
    pic.src = horsePortraitUrl(a);
    pic.alt = '';
    pic.draggable = false;
    const hero = el('div', `horse-hero${mode ? ` mode-${mode}` : ''}`, pic, st ? icon(st, 'hero-status') : null);
    into.append(hero);
    if (mode === 'brush') {
      fill = el('div', 'meter-fill');
      fill.style.width = `${Math.round((brushed / BRUSH_MS) * 100)}%`;
      hero.append(icon('icon-brush', 'brush-cursor'));
      into.append(el('div', 'row care-hint', icon('icon-brush', 'row-icon'), el('span', '', T.horse.brushHint)),
        el('div', 'row brush-meter', el('div', 'meter', fill)));
      brushGesture(hero, () => {
        if (mode !== 'brush') return;
        if (brushed >= BRUSH_MS) done(controller.act(brushHorse, a.id));
      }, (dt) => {
        brushed = Math.min(BRUSH_MS, brushed + dt);
        if (fill) fill.style.width = `${Math.round((brushed / BRUSH_MS) * 100)}%`;
      });
    }
    if (mode === 'hooves') {
      const hooves = el('div', 'hooves');
      for (let i = 0; i < HOOVES; i++) {
        const b = btn({
          icon: 'icon-hoof', cls: `hoof hoof-${i}${i === hoof ? ' lit' : i < hoof ? ' clean' : ''}`,
          onTap: () => {
            if (i !== hoof) return;
            hoof++;
            if (hoof >= HOOVES) done(controller.act(cleanHooves, a.id));
            else view.refresh();
          },
        });
        hooves.append(b);
      }
      hero.append(hooves);
      into.append(el('div', 'row care-hint', icon('icon-hoof', 'row-icon'), el('span', '', T.horse.hoovesHint)));
    }

    // care and other actions
    const careBtn = (kind: 'brush' | 'hooves') => {
      const wait = careWait(s, a, kind);
      return btn({
        icon: kind === 'brush' ? 'icon-brush' : 'icon-hoof',
        label: kind === 'brush' ? T.horse.brush : T.horse.hooves,
        sub: wait ?? undefined,
        cls: `care-${kind}`,
        disabled: wait !== null,
        active: mode === kind,
        onTap: () => {
          mode = mode === kind ? null : kind;
          brushed = 0;
          hoof = 0;
          view.refresh();
        },
      });
    };
    const def = SPECIES.horse;
    const actions = el('div', 'actions',
      careBtn('brush'),
      careBtn('hooves'),
      btn({
        icon: 'crop-carrot-3', label: T.horse.carrot, sub: T.times(s.storage.carrot), disabled: a.treat, cls: 'care-carrot',
        onTap: () => { report(controller.act(giveTreat, a.id)); },
      }),
      btn({
        icon: 'icon-sick', label: T.vet, sub: price(def.vet, s.coins < def.vet ? 'short' : ''), disabled: !a.sick, cls: 'care-vet',
        onTap: () => { report(controller.act(callVet, a.id)); },
      }),
    );
    if (!foal) {
      actions.append(btn({
        icon: 'icon-coin', label: selling ? T.parent.sure : T.sell, sub: price(horseSalePrice(a)), cls: `horse-sell${selling ? ' danger' : ''}`,
        onTap: () => {
          if (!selling) { selling = true; view.refresh(); return; }
          if (report(controller.act(sellHorse, a.id))) m.close();
        },
      }));
    }
    const stable = s.buildings.find((v) => v.id === a.buildingId);
    if (stable) actions.append(btn({ icon: `bld-${stable.kind}`, label: T.horse.toStable, cls: 'wide-icon to-stable', onTap: () => openBuildingPanel(controller, scene, stable.id) }));
    into.append(actions);

    // outfit (adults only: foals wear no gear)
    if (!foal) into.append(outfit(s, a));
  });

  m.onClose(view.stop);
}

/**
 * Press-and-move on `target`: `onMove(dt)` with the time since the previous move while the pointer is down and
 * actually moving (gaps capped at BRUSH_STEP_MAX_MS); `onEnd` after each move (checks for a full meter).
 */
function brushGesture(target: HTMLElement, onEnd: () => void, onMove: (dt: number) => void): void {
  let down = false;
  let last = 0;
  let lx = 0;
  let ly = 0;
  target.addEventListener('pointerdown', (e) => {
    down = true;
    last = e.timeStamp;
    lx = e.clientX;
    ly = e.clientY;
    try { target.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
  });
  target.addEventListener('pointermove', (e) => {
    if (!down) return;
    const moved = e.clientX !== lx || e.clientY !== ly;
    const dt = Math.min(Math.max(0, e.timeStamp - last), BRUSH_STEP_MAX_MS);
    last = e.timeStamp;
    lx = e.clientX;
    ly = e.clientY;
    if (!moved) return;
    onMove(dt);
    onEnd();
  });
  const up = () => { down = false; };
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
  target.addEventListener('lostpointercapture', up);
}
