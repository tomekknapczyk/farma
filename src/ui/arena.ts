/**
 * Arena panel (spec 4.3, 4.4, 5; v3c 4.1): pick a horse (adults; foals and sick horses greyed with the reason, resting
 * ones show the time left), one of four trainings (Skoki, Slalom, Cross, Przysmaki: mini-game -> onFinish(score, max)
 * -> finishTraining; one shared rest), this season's competition
 * (start -> mini-game -> finishCompetition -> result screen; a run left with „Wyjdź” can be finished in the same
 * season with „Dokończ zawody”, after that it shows as missed) and the last result. Also the trophy cabinet shown
 * in the stable panel.
 */
import { canTrain, currentCompetition, finishCompetition, finishTraining, startCompetition, trainingPoints, type CompetitionScores } from '../core/arena';
import { COMPETITION, TRAINING } from '../core/config';
import type { Animal, GameState, RosetteColor } from '../core/types';
import type { GameController } from '../game/controller';
import type { FarmScene } from '../game/FarmScene';
import { launchJump, launchTraining, type JumpData, type TrainingData } from '../game/launch';
import { TRAINING_KINDS, type TrainingKind } from '../game/train/progress';
import { SIDE_VIEW } from '../art/sideView';
import { T } from './copy';
import { btn, closeModal, el, live, openModal, price } from './dom';
import { animalIcon, icon } from './icons';
import { report, showToast } from './toast';
import { starIcons } from './widgets';

const ROSETTES: RosetteColor[] = ['gold', 'silver', 'bronze'];
/** Horse picked last time (kept when the panel reopens after a run). */
let picked: string | null = null;
/**
 * Horse that started the open competition („Dokończ zawody” rides it again, so the trophy names it), tagged with
 * controller.generation: ids repeat across farms, so after an import or a new game it is ignored.
 */
let compHorse: { gen: number; id: string } | null = null;

/** Why a horse cannot take part at all (foal, sick), or null. */
function blocked(a: Animal): string | null {
  if (a.youngMsLeft > 0) return T.reason('young');
  if (a.sick) return T.reason('sick');
  return null;
}

/** The farm UI is hidden during the mini-game: close any panel first, then launch. */
function run(scene: FarmScene, data: JumpData): void {
  closeModal();
  launchJump(scene, data);
}

function runTraining(scene: FarmScene, data: TrainingData): void {
  closeModal();
  launchTraining(scene, data);
}

export function openArenaPanel(controller: GameController, scene: FarmScene, buildingId: string): void {
  const m = openModal(T.building.arena, 'bld-arena');
  const reopen = () => openArenaPanel(controller, scene, buildingId);

  const horses = () => controller.state.animals.filter((a) => a.species === 'horse');
  const selected = (): Animal | undefined => {
    const list = horses();
    const cur = list.find((a) => a.id === picked && blocked(a) === null);
    if (cur) return cur;
    const first = list.find((a) => canTrain(controller.state, a.id).ok) ?? list.find((a) => blocked(a) === null);
    picked = first?.id ?? null;
    return first;
  };

  // every scene reports its own max (spec 4.1: points = round(8 × score / max))
  const train = (id: string, kind: TrainingKind) => runTraining(scene, {
    horseId: id, kind,
    onFinish: (score, max) => {
      if (report(controller.act(finishTraining, id, score, max))) {
        showToast(T.arena.trained(trainingPoints(score, max), TRAINING.points), 'good');
      }
      reopen();
    },
    onCancel: reopen,
  });

  const compete = (id: string) => run(scene, {
    horseId: id, mode: 'competition',
    onFinish: (clean) => {
      const out: CompetitionScores = { score: 0, rivals: [] };
      const r = controller.act(finishCompetition, id, clean, out);
      if (report(r) && r.ok) openResult(controller, id, r.n ?? COMPETITION.rivals + 1, out, reopen);
      else reopen();
    },
    onCancel: reopen, // the competition stays started: „Dokończ zawody” in this season
  });

  const key = () => {
    const s = controller.state;
    const list = horses().map((a) => [a.id, a.name, blocked(a), Math.max(0, Math.ceil(((a.trainAtMs ?? 0) - s.timeMs) / 1000)), a.skill]);
    return JSON.stringify([picked, list, currentCompetition(s), s.competition, s.trophies.length]);
  };

  const view = live((fn) => controller.subscribe(fn), key, m.body, (into) => {
    const s = controller.state;
    if (!s.buildings.some((b) => b.id === buildingId)) { m.close(); return; }
    const list = horses();
    const sel = selected();

    into.append(el('div', 'section-head', icon('horse-pony', 'row-icon'), T.arena.pick));
    if (list.length === 0) into.append(el('div', 'empty', T.arena.noHorse));
    const pick = el('div', 'arena-horses');
    for (const a of list) {
      const why = blocked(a);
      const rest = (a.trainAtMs ?? 0) - s.timeMs;
      const card = btn({
        icon: animalIcon(a), label: a.name ?? '', cls: `arena-horse${why === null && rest > 0 && a.id !== sel?.id ? ' off' : ''}`,
        sub: why ?? (rest > 0 ? T.horse.resting(rest) : undefined),
        disabled: why !== null, active: a.id === sel?.id,
        onTap: () => { picked = a.id; view.refresh(); },
      });
      if (why === null && rest <= 0) card.append(starIcons(a));
      pick.append(card);
    }
    into.append(pick);

    const trainOk = sel ? canTrain(s, sel.id) : null;
    const rest = sel ? (sel.trainAtMs ?? 0) - s.timeMs : 0;
    into.append(el('div', 'section-head', icon('bld-arena', 'row-icon'), T.arena.train));
    if (sel && !trainOk?.ok && rest > 0) into.append(el('div', 'arena-rest', T.horse.resting(rest)));
    const kinds = el('div', 'arena-trainings');
    for (const kind of TRAINING_KINDS) {
      kinds.append(btn({
        icon: SIDE_VIEW.trainIcon(kind), label: T.arena.kinds[kind], cls: `arena-train train-${kind}`,
        disabled: !trainOk?.ok,
        onTap: () => { if (sel) train(sel.id, kind); },
      }));
    }
    into.append(kinds);

    // this season's competition
    const cur = currentCompetition(s);
    const c = s.competition;
    const thisSeason = !!c && c.year === cur.year && c.season === cur.season;
    const box = el('div', 'competition', el('div', 'section-head', icon('icon-trophy', 'row-icon'), T.arena.competition(cur.season)));
    if (c && !c.done && !thisSeason) box.append(el('div', 'comp-missed', T.arena.missed));
    let go: HTMLButtonElement;
    if (thisSeason && c && !c.done) {
      // the starter if it can still ride (not sold, not sick), otherwise the current pick
      const starterId = compHorse?.gen === controller.generation ? compHorse.id : null;
      const starter = list.find((a) => a.id === starterId && blocked(a) === null) ?? sel;
      go = btn({
        icon: 'icon-rosette-gold', label: T.arena.finish, sub: starter?.name, cls: 'wide-btn comp-go comp-finish', disabled: !starter,
        onTap: () => { if (starter) compete(starter.id); },
      });
    } else if (thisSeason) {
      go = btn({ icon: 'icon-rosette-gold', label: T.arena.done, sub: T.arena.nextSeason, cls: 'wide-btn comp-go comp-done', disabled: true, onTap: () => {} });
    } else {
      go = btn({
        icon: 'icon-rosette-gold', label: T.arena.start, cls: 'wide-btn comp-go comp-start', disabled: !sel || !cur.available,
        onTap: () => {
          if (!sel || !report(controller.act(startCompetition, sel.id))) return;
          compHorse = { gen: controller.generation, id: sel.id };
          compete(sel.id);
        },
      });
    }
    box.append(go);
    const last = s.trophies[s.trophies.length - 1];
    if (last) box.append(el('div', 'comp-last', T.arena.last(last.place, last.horseName, last.season)));
    into.append(box);
  });
  m.onClose(view.stop);
}

/** The place, rosette (or a well-done note), prize and the five scores, best first (a tie goes to the player). */
export function openResult(
  controller: GameController, horseId: string, place: number, scores: CompetitionScores, onDone?: () => void,
): void {
  const m = openModal(T.result.title, 'icon-trophy');
  const prize = COMPETITION.prizes[place - 1];
  const coins = prize ? prize.coins : COMPETITION.restCoins;
  const xp = prize ? prize.xp : COMPETITION.restXp;
  const horse = controller.state.animals.find((a) => a.id === horseId);
  const name = horse?.name ?? T.result.you;
  m.body.append(el('div', 'result-hero',
    prize ? icon(`icon-rosette-${prize.rosette}`, 'result-rosette') : (horse ? icon(animalIcon(horse), 'result-rosette') : null),
    el('div', 'result-place', T.result.place(place)),
    prize ? null : el('div', 'result-thanks', T.result.thanks),
  ));
  m.body.append(el('div', 'row result-prize', el('span', 'spacer'), price(coins),
    el('span', 'order-xp', icon('icon-star', 'coin-sm'), String(xp)), el('span', 'spacer')));
  const rows = [
    { name, score: scores.score, me: true },
    ...scores.rivals.map((v, i) => ({ name: T.result.rivals[i % T.result.rivals.length], score: v, me: false })),
  ].sort((a, b) => b.score - a.score || Number(b.me) - Number(a.me));
  const board = el('div', 'scoreboard');
  rows.forEach((r, i) => board.append(el('div', `score-row${r.me ? ' me' : ''}`,
    el('span', 'score-pos', `${i + 1}.`), el('span', 'score-name', r.name), el('span', 'score-val', T.result.score(r.score)))));
  m.body.append(board);
  m.body.append(btn({ label: T.super, cls: 'super result-ok', onTap: () => { m.close(); onDone?.(); } }));
}

/** Rosette counts and the trophy list, newest first (stable panel). */
export function trophyCabinet(s: GameState): HTMLElement {
  const box = el('div', 'cabinet', el('div', 'section-head', icon('icon-trophy', 'row-icon'), T.cabinet.title));
  box.append(el('div', 'cabinet-rosettes', ...ROSETTES.map((c) =>
    el('span', `cabinet-rosette rosette-${c}`, icon(`icon-rosette-${c}`, 'row-icon'), T.times(s.rosettes[c])))));
  if (s.trophies.length === 0) {
    box.append(el('div', 'cabinet-empty', T.cabinet.empty));
    return box;
  }
  const list = el('div', 'trophies');
  for (const t of [...s.trophies].reverse()) {
    const color = ROSETTES[t.place - 1];
    list.append(el('div', 'trophy-row',
      icon(color ? `icon-rosette-${color}` : 'icon-trophy', 'coin-sm trophy-icon'),
      el('span', '', T.cabinet.trophy(t.horseName, t.season, t.year, t.place))));
  }
  box.append(list);
  return box;
}
