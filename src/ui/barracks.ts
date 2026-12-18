/**
 * Barracks and hired workers (v3b spec 3-5): the barracks panel (worker cards, „Zatrudnij” with 3 candidates,
 * „Zostań na rok” / „Do widzenia” when a contract is over), the worker panel (3 job buttons -> a building from
 * the list, or for the farmer a crop and then fields picked on the map) and the „Pracuje tu” row for building panels.
 */
import { CROPS, KEEPER_SPECIES, SEASON_MS, SPECIES, TRANSITION_MS, WORKERS } from '../core/config';
import { getSeasonInfo } from '../core/seasons';
import type {
  ActionResult, Building, BuildingKind, CropId, GameState, SpeciesId, Worker, WorkerCandidate, WorkerJob, WorkerNeed,
} from '../core/types';
import {
  assignJob, contractLeftMs, dismissWorker, hireCandidates, hireWorker, jobBuildings, renewWorker, workerAt, workerSlots,
} from '../core/workers';
import type { GameController } from '../game/controller';
import type { FarmScene } from '../game/FarmScene';
import { T } from './copy';
import { btn, closeModal, el, getUiRoot, live, openModal, price } from './dom';
import { icon, itemIcon } from './icons';
import { report, showToast } from './toast';

type JobKind = WorkerJob['kind'];
const JOBS: JobKind[] = ['animals', 'farmer', 'miller'];
const JOB_BUILDINGS: Record<Exclude<JobKind, 'farmer'>, BuildingKind[]> = {
  animals: ['coop', 'barn', 'pen'], miller: ['mill', 'dairy'],
};
/** Candidates are drawn in the UI, never from the game rng (keeps ?seed runs reproducible). */
const uiRng = { next: () => Math.random() };

export const faceIcon = (w: Pick<Worker, 'look'>) => `worker-${w.look}-idle`;

/** Whole seasons (with their transitions) left on the contract, rounded up; 0 = over. */
export function seasonsLeft(s: GameState, w: Worker): number {
  return Math.ceil(contractLeftMs(s, w) / (SEASON_MS + TRANSITION_MS));
}

const over = (s: GameState, w: Worker) => s.timeMs >= w.contractUntilMs;

/** Building name, with its ordinal (creation order) when the farm has several of that kind: „Kurnik 2”. */
export function buildingName(s: GameState, b: Building): string {
  const same = s.buildings.filter((v) => v.kind === b.kind);
  return same.length > 1 ? T.worker.nth(T.building[b.kind], same.indexOf(b) + 1) : T.building[b.kind];
}

/** The job's icon and target: building name, or the farmer's crop with the number of fields. */
function jobLine(s: GameState, w: Worker): HTMLElement {
  const j = w.job;
  if (!j) return el('div', 'worker-job', icon('icon-worker', 'job-icon off'), el('span', '', T.barracks.idle));
  if (j.kind === 'farmer') {
    return el('div', 'worker-job', icon('icon-job-farmer', 'job-icon'), icon(itemIcon(j.crop), 'job-target'),
      el('span', '', `${T.crop[j.crop]} ${T.times(j.fieldIds.length)}`));
  }
  // v3c: Task 2 — temporary label until the species job UI lands
  const label = j.kind === 'animals' ? T.species[j.species] : T.worker.job.miller;
  return el('div', 'worker-job', icon(`icon-job-${j.kind}`, 'job-icon'), el('span', '', label));
}

/**
 * While the contract runs: „Zostało: N pory roku” and, when there is one, the need bubble with its word.
 * Once it is over: only „Koniec umowy”.
 */
function statusLines(s: GameState, w: Worker): HTMLElement[] {
  if (over(s, w)) return [needLine(s, w, 'contract')];
  const left = el('div', 'worker-left', el('span', '', T.barracks.left(seasonsLeft(s, w))));
  return w.need ? [needLine(s, w, w.need), left] : [left];
}

function needLine(s: GameState, w: Worker, need: WorkerNeed): HTMLElement {
  let word = T.worker.need[need];
  if (need === 'input' && w.job && w.job.kind !== 'farmer') {
    // v3c: Task 2 — first mill/dairy of the job until the species job UI lands
    const b = jobBuildings(s, w.job)[0];
    word = (b && T.worker.input[b.kind]) ?? word;
  }
  return el('div', `worker-need need-${need}`, icon(`bubble-${need}`, 'need-icon'), el('span', '', word));
}

/** „Zostań na rok (1000)”: shown once the contract is over. */
function stayBtn(controller: GameController, w: Worker): HTMLButtonElement {
  const s = controller.state;
  return btn({
    label: T.barracks.stay, sub: price(WORKERS.wage, s.coins < WORKERS.wage ? 'short' : ''), cls: 'stay',
    onTap: () => { if (report(controller.act(renewWorker, w.id))) showToast(T.super, 'good'); },
  });
}

/** „Do widzenia”, two taps: the second one („Na pewno?”, during the contract also „Pensja nie wraca”) dismisses. */
function byeBtn(controller: GameController, w: Worker, asking: boolean, ask: () => void, after?: () => void): HTMLButtonElement {
  const s = controller.state;
  return btn({
    label: asking ? T.parent.sure : T.barracks.bye,
    sub: asking && !over(s, w) ? T.barracks.noRefund : undefined,
    cls: `bye${asking ? ' danger' : ''}`,
    onTap: () => {
      if (!asking) { ask(); return; }
      if (report(controller.act(dismissWorker, w.id))) after?.();
    },
  });
}

const workersKey = (s: GameState) => s.workers.map((w) => [w.id, w.name, w.look, w.job, w.need, seasonsLeft(s, w)]);

export function openBarracksPanel(controller: GameController, scene: FarmScene, buildingId: string): void {
  const m = openModal(T.building.barracks, 'bld-barracks');
  let hiring: WorkerCandidate[] | null = null;
  let asking: string | null = null; // worker id whose „Do widzenia” waits for the second tap

  const key = () => {
    const s = controller.state;
    return JSON.stringify([hiring, asking, workersKey(s), workerSlots(s), s.level, s.coins < WORKERS.wage,
      s.buildings.some((b) => b.id === buildingId)]);
  };
  const view = live((fn) => controller.subscribe(fn), key, m.body, (into) => {
    const s = controller.state;
    if (!s.buildings.some((b) => b.id === buildingId)) { m.close(); return; }
    const slots = workerSlots(s);
    into.append(el('div', 'section-head', icon('icon-worker', 'row-icon'), T.have(s.workers.length, slots)));

    for (const w of s.workers) {
      const card = el('div', `worker-card${over(s, w) ? ' over' : ''}`,
        btn({ icon: faceIcon(w), cls: 'worker-face', onTap: () => openWorkerPanel(controller, scene, w.id) }),
        el('div', 'worker-info', el('div', 'worker-name', w.name), jobLine(s, w), ...statusLines(s, w)),
      );
      if (over(s, w)) {
        card.append(el('div', 'worker-end', stayBtn(controller, w),
          byeBtn(controller, w, asking === w.id, () => { asking = w.id; view.refresh(); }, () => { asking = null; })));
      } else {
        // the whole card opens the worker (a big target); the end-of-contract buttons above have their own taps
        card.classList.add('tappable');
        card.addEventListener('click', () => openWorkerPanel(controller, scene, w.id));
      }
      into.append(card);
    }

    if (s.workers.length < slots) {
      into.append(btn({
        icon: 'icon-worker', label: T.barracks.hire, sub: price(WORKERS.wage, s.coins < WORKERS.wage ? 'short' : ''),
        cls: 'wide-btn hire', active: hiring !== null,
        onTap: () => { hiring = hiring ? null : hireCandidates(s, uiRng); view.refresh(); },
      }));
      if (hiring) {
        const row = el('div', 'chooser candidates', el('span', 'chooser-title', T.barracks.pick));
        for (const c of hiring) {
          row.append(btn({
            icon: faceIcon(c), label: c.name, cls: 'candidate',
            onTap: () => {
              if (report(controller.act(hireWorker, c))) { hiring = null; showToast(T.super, 'good'); }
            },
          }));
        }
        into.append(row);
      }
    } else {
      // the next slot, greyed with the level it opens at
      const next = WORKERS.slots.find((v) => v.level > s.level);
      if (next) into.append(btn({ icon: 'icon-worker', cls: 'wide-btn next-slot', lockedAt: next.level, disabled: true, onTap: () => {} }));
    }
  });
  m.onClose(view.stop);
}

/** assignJob's 'not-ready' means the contract is over, not a crop still growing. */
function reportJob(r: ActionResult): boolean {
  if (!r.ok && r.reason === 'not-ready') { showToast(T.worker.need.contract, 'error'); return false; }
  return report(r);
}

export function openWorkerPanel(controller: GameController, scene: FarmScene, workerId: string): void {
  const w0 = controller.state.workers.find((v) => v.id === workerId);
  if (!w0) return;
  const m = openModal(w0.name, faceIcon(w0));
  let mode: JobKind | null = null;
  let asking = false;

  const key = () => {
    const s = controller.state;
    const w = s.workers.find((v) => v.id === workerId);
    if (!w) return 'gone';
    const season = getSeasonInfo(s.timeMs).season;
    return JSON.stringify([mode, asking, w.job, w.need, seasonsLeft(s, w), s.level, s.coins < WORKERS.wage, season,
      s.buildings.map((b) => [b.id, b.kind]), s.animals.map((a) => a.buildingId), workersKey(s)]);
  };
  const assign = (job: WorkerJob | null) => {
    if (reportJob(controller.act(assignJob, workerId, job))) { mode = null; showToast(T.super, 'good'); view.refresh(); }
  };

  const view = live((fn) => controller.subscribe(fn), key, m.body, (into) => {
    const s = controller.state;
    const w = s.workers.find((v) => v.id === workerId);
    if (!w) { m.close(); return; }
    into.append(el('div', 'worker-card worker-top',
      icon(faceIcon(w), 'worker-hero'),
      el('div', 'worker-info', jobLine(s, w), ...statusLines(s, w)),
    ));

    if (over(s, w)) {
      into.append(el('div', 'actions', stayBtn(controller, w),
        byeBtn(controller, w, asking, () => { asking = true; view.refresh(); }, () => m.close())));
      return;
    }

    const current = w.job?.kind ?? null;
    into.append(el('div', 'actions jobs', ...JOBS.map((k) => btn({
      icon: `icon-job-${k}`, label: T.worker.job[k], cls: `job job-${k}`, active: (mode ?? current) === k,
      onTap: () => { mode = mode === k ? null : k; view.refresh(); },
    }))));

    if (mode === 'animals' || mode === 'miller') into.append(buildingChooser(s, w, mode, assign));
    if (mode === 'farmer') {
      const season = getSeasonInfo(s.timeMs).season;
      const row = el('div', 'chooser crops');
      for (const c of Object.keys(CROPS) as CropId[]) {
        if (s.level < CROPS[c].level) continue;
        const now = CROPS[c].seasons.includes(season);
        const b = btn({
          icon: itemIcon(c), label: T.crop[c], cls: 'crop job-crop',
          active: w.job?.kind === 'farmer' && w.job.crop === c,
          onTap: () => startFieldPick(controller, scene, workerId, c),
        });
        b.append(icon(now ? 'icon-sun' : 'icon-snow', 'season-mark'));
        row.append(b);
      }
      into.append(row);
    }

    const tail = el('div', 'actions worker-tail');
    if (w.job) tail.append(btn({ icon: 'icon-worker', label: T.worker.rest, cls: 'rest', onTap: () => assign(null) }));
    tail.append(byeBtn(controller, w, asking, () => { asking = true; view.refresh(); }, () => m.close()));
    into.append(tail);
  });
  m.onClose(view.stop);
}

function buildingChooser(s: GameState, w: Worker, kind: Exclude<JobKind, 'farmer'>, assign: (j: WorkerJob) => void): HTMLElement {
  const row = el('div', 'chooser job-targets');
  const list = s.buildings.filter((b) => JOB_BUILDINGS[kind].includes(b.kind));
  if (list.length === 0) row.append(el('span', 'chooser-title', T.worker.noBuilding));
  for (const b of list) {
    const other = workerAt(s, b.id);
    const taken = other !== undefined && other.id !== w.id;
    const target = btn({
      icon: `bld-${b.kind}`, label: buildingName(s, b), sub: taken ? other.name : undefined,
      cls: 'wide-icon job-target', disabled: taken, active: other?.id === w.id,
      // v3c: Task 2 — a building stands for its species / all mills until the species job UI lands
      onTap: () => assign(kind === 'miller' ? { kind } : { kind, species: KEEPER_SPECIES.find((k) => SPECIES[k].building === b.kind)! }),
    });
    const species = (Object.keys(SPECIES) as SpeciesId[]).find((k) => SPECIES[k].building === b.kind);
    if (species) {
      const n = s.animals.filter((a) => a.buildingId === b.id).length;
      target.append(el('span', 'btn-sub job-count', icon(species, 'count-icon'), String(n)));
    }
    row.append(target);
  }
  return row;
}

let endPick: (() => void) | null = null;

/**
 * Farmer's fields: the panel closes, the map highlights picked fields, a bar shows „Stuknij grządki: n/6” with
 * „Gotowe” / „Anuluj”. Fields of another worker are refused straight away (toast with their name), so the final
 * assignJob never fails as 'occupied'. Ends by itself when the farm is swapped (import, new game) or the worker leaves.
 */
export function startFieldPick(controller: GameController, scene: FarmScene, workerId: string, crop: CropId): void {
  closeModal();
  endPick?.();
  const s0 = controller.state;
  const gen = controller.generation;
  const max = WORKERS.farmerFields;
  const free = (id: string) => {
    const o = workerAt(controller.state, id);
    return o === undefined || o.id === workerId;
  };
  const w0 = s0.workers.find((v) => v.id === workerId);
  let selected = w0?.job?.kind === 'farmer' ? w0.job.fieldIds.filter(free).slice(0, max) : [];

  const root = getUiRoot();
  const label = el('span', 'place-label');
  const done = btn({
    label: T.worker.done, cls: 'ok',
    onTap: () => {
      if (selected.length === 0) { showToast(T.worker.tapField); return; }
      if (reportJob(controller.act(assignJob, workerId, { kind: 'farmer', crop, fieldIds: selected }))) {
        end();
        showToast(T.super, 'good');
      }
    },
  });
  const update = () => {
    label.textContent = T.worker.pickFields(selected.length, max);
    done.classList.toggle('off', selected.length === 0);
  };
  const onChange = (ids: string[]) => {
    const ok = ids.filter(free);
    if (ok.length !== ids.length) {
      const other = workerAt(controller.state, ids.find((id) => !free(id))!);
      showToast(T.worker.taken(other?.name ?? ''), 'error');
      scene.setFieldPick({ selected: ok, max, onChange });
    }
    selected = ok;
    update();
  };
  const bar = el('div', 'place-bar pick-bar', icon('icon-job-farmer', 'place-icon'), icon(itemIcon(crop), 'place-icon'),
    label, done, btn({ label: T.cancel, cls: 'cancel', onTap: () => end() }));
  let unsub = () => {};
  const end = () => {
    if (endPick !== end) return;
    endPick = null;
    unsub();
    scene.setFieldPick(null);
    bar.remove();
    root.classList.remove('placing');
  };
  endPick = end;
  root.querySelector('.place-bar')?.remove();
  root.append(bar);
  root.classList.add('placing');
  update();
  scene.setFieldPick({ selected, max, onChange });
  unsub = controller.subscribe(() => {
    if (controller.generation !== gen || !controller.state.workers.some((v) => v.id === workerId)) end();
  });
}

/** „Pracuje tu: Bartek” for a building panel (tap opens the worker), or null when nobody works there. */
export function workerHere(controller: GameController, scene: FarmScene, buildingId: string): HTMLElement | null {
  const w = workerAt(controller.state, buildingId);
  if (!w) return null;
  return btn({
    icon: faceIcon(w), label: T.worker.worksHere(w.name), cls: 'wide-btn works-here',
    onTap: () => openWorkerPanel(controller, scene, w.id),
  });
}
