/** Order board (spec 4.6): up to 3 cards, each with goods (have/need), reward, "Oddaj" and "Odrzuć". */
import { discardOrder, fulfillOrder } from '../core/orders';
import type { GameState, ItemId, Order } from '../core/types';
import type { GameController } from '../game/controller';
import { T } from './copy';
import { btn, el, live, openModal, price } from './dom';
import { icon, itemIcon } from './icons';
import { report, showToast } from './toast';

const entries = (o: Order) => Object.entries(o.items) as [ItemId, number][];

/** Everything the order needs is in storage. */
export function canFulfill(s: GameState, o: Order): boolean {
  return entries(o).every(([i, q]) => s.storage[i] >= q);
}

/** Orders that can be handed in right now (toolbar badge). */
export function readyOrders(s: GameState): number {
  return s.orders.filter((o) => canFulfill(s, o)).length;
}

export function openOrders(controller: GameController): void {
  const m = openModal(T.orders, 'icon-orders');

  const key = () => {
    const s = controller.state;
    return JSON.stringify(s.orders.map((o) => [o.id, entries(o).map(([i, q]) => Math.min(s.storage[i], q))]));
  };

  const card = (o: Order): HTMLElement => {
    const s = controller.state;
    const goods = el('div', 'order-goods');
    for (const [item, need] of entries(o)) {
      const have = Math.min(s.storage[item], need);
      goods.append(el('div', `order-item${have < need ? ' short' : ''}`,
        icon(itemIcon(item), 'row-icon'), el('span', 'order-count', T.have(have, need))));
    }
    const reward = el('div', 'order-reward', price(o.coins), el('span', 'order-xp', icon('icon-star', 'coin-sm'), String(o.xp)));
    const give = btn({
      label: T.give, cls: 'order-give', disabled: !canFulfill(s, o),
      onTap: () => {
        // the reward is shown here as a toast (core's gain event has no map tile, so it is not floated)
        if (report(controller.act(fulfillOrder, o.id))) showToast(T.reward(o.coins, o.xp), 'good');
      },
    });
    const drop = btn({ label: T.drop, cls: 'order-drop', onTap: () => { report(controller.act(discardOrder, o.id)); } });
    return el('div', 'order-card', goods, el('div', 'order-foot', reward, el('span', 'spacer'), drop, give));
  };

  const view = live((fn) => controller.subscribe(fn), key, m.body, (into) => {
    const s = controller.state;
    if (s.orders.length === 0) { into.append(el('div', 'empty', T.noOrders)); return; }
    for (const o of s.orders) into.append(card(o));
  });
  m.onClose(view.stop);
}
