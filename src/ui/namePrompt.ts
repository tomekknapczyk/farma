/**
 * Horse name prompt (spec 4.1): a small card at the top of the screen, not a modal: the farm keeps running and
 * other panels stay usable. Prompts queue up (bought horse, foals born, „Zmień”) and are shown one at a time.
 * The card is built once per horse and never re-rendered, so the field keeps its focus and text while the game
 * notifies. Empty field -> the suggestion shown as placeholder. A horse gone meanwhile (sold, new game) is skipped.
 */
import { HORSE_NAME_MAX } from '../core/config';
import { cleanName, renameHorse, suggestName } from '../core/horsecare';
import type { GameEvent } from '../core/types';
import type { GameController } from '../game/controller';
import { T } from './copy';
import { btn, el, getUiRoot } from './dom';
import { animalIcon, icon } from './icons';
import { report } from './toast';

const queue: string[] = [];
let open: { horseId: string; card: HTMLElement } | null = null;
/** Suggestions in the UI never draw from the game rng (keeps ?seed runs reproducible). */
const uiRng = { next: () => Math.random() };

/** Queues a name prompt for `horseId`; `now` puts it first (the child asked for it with „Zmień”). */
export function askName(controller: GameController, horseId: string, now = false): void {
  if (open?.horseId === horseId || queue.includes(horseId)) return;
  if (now) queue.unshift(horseId); else queue.push(horseId);
  if (!open) showNext(controller);
}

/** Foals born on the farm get a prompt too (other species are ignored). */
export function onBornEvent(controller: GameController, e: GameEvent): void {
  if (e.type !== 'born') return;
  const a = controller.state.animals.find((v) => v.id === e.animalId);
  if (a?.species === 'horse') askName(controller, a.id);
}

/** Closes the prompt and forgets the queue (tests, new game). */
export function clearNamePrompts(): void {
  queue.length = 0;
  open?.card.remove();
  open = null;
}

function showNext(controller: GameController): void {
  while (queue.length > 0) {
    const id = queue.shift() as string;
    const a = controller.state.animals.find((v) => v.id === id && v.species === 'horse');
    if (!a) continue;
    const suggestion = suggestName(controller.state, uiRng);
    const input = el('input', 'name-input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.setAttribute('autocapitalize', 'words');
    input.spellcheck = false;
    input.maxLength = HORSE_NAME_MAX * 2; // cleanName cuts at 12 characters (emoji count as one)
    input.value = a.name ?? '';
    input.placeholder = suggestion;
    input.setAttribute('aria-label', T.name.title);
    const done = () => {
      const name = cleanName(input.value, input.placeholder || suggestion);
      input.blur();
      if (!report(controller.act(renameHorse, id, name))) return;
      close();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); });
    const close = () => {
      card.remove();
      open = null;
      showNext(controller);
    };
    const x = btn({ label: T.closeMark, cls: 'close', onTap: close });
    x.setAttribute('aria-label', T.close);
    const card = el('div', 'name-card',
      el('div', 'name-head', icon(animalIcon(a), 'name-horse'), el('h2', '', T.name.title), x),
      el('div', 'name-row', input,
        btn({ label: T.name.random, cls: 'name-random', onTap: () => { input.value = suggestName(controller.state, uiRng); } }),
        btn({ label: T.name.ok, cls: 'ok name-ok', onTap: done })),
    );
    card.addEventListener('click', (e) => e.stopPropagation());
    getUiRoot().append(card);
    open = { horseId: id, card };
    return;
  }
}
