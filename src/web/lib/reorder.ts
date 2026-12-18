import { errorMessage, isUnreachable } from "./api.js";
import { sameOrder } from "./editing.js";

/** The order may have reached the server even if its answer did not come back. */
export const ORDER_LOST = "Connessione persa: quando torna, controlla l'ordine delle tappe";

export function orderErrorMessage(err: unknown): string {
  return isUnreachable(err) ? ORDER_LOST : errorMessage(err);
}

/**
 * Saves the order of a day's stops one request at a time. An order asked for while a save is
 * running replaces any other that waits, so quick moves (arrow keys) can neither overtake each
 * other on the way to the server nor be undone by the refresh of an earlier one.
 * The returned promise settles when nothing is left to save; it never rejects.
 */
export function createOrderSaver(deps: {
  /** Order on the server as far as the page knows; read when a run starts. */
  current: () => string[];
  save: (ids: string[]) => Promise<unknown>;
  /** Re-reads the trip after the last save of a run. */
  refresh: () => Promise<unknown>;
  /** A save failed (what was waiting is dropped) or the refresh did. */
  failed: (err: unknown) => void;
}): (ids: string[]) => Promise<void> {
  let next: string[] | null = null;
  let running = false;
  let run = Promise.resolve();

  async function drain() {
    let saved = deps.current();
    try {
      while (next) {
        let wrote = false;
        try {
          while (next) {
            const order: string[] = next;
            next = null;
            if (sameOrder(order, saved)) continue;
            await deps.save(order);
            saved = order;
            wrote = true;
          }
        } catch (err) {
          next = null;
          deps.failed(err);
        }
        if (!wrote) continue;
        try {
          await deps.refresh();
        } catch (err) {
          deps.failed(err);
        }
      }
    } finally {
      running = false;
    }
  }

  return function request(ids) {
    next = ids;
    if (!running) {
      running = true;
      run = drain();
    }
    return run;
  };
}

type AriaContext = { itemLabel: string; zoneLabel: string; position: number; count: number };

/** Screen-reader messages of the drag library (`setAriaStrings`), which are English by default. */
export const REORDER_ARIA = {
  dragStarted: ({ itemLabel, position, count }: AriaContext) =>
    `${itemLabel}, posizione ${position} di ${count}. Usa le frecce per spostare la tappa, spazio o invio per lasciarla.`,
  movedToPosition: ({ itemLabel, position, count }: AriaContext) => `${itemLabel} spostata in posizione ${position} di ${count}`,
  dropped: ({ itemLabel, position, count }: AriaContext) => `${itemLabel} lasciata in posizione ${position} di ${count}`,
  zoneActiveInstruction: "Vai sulla maniglia di una tappa e premi spazio o invio per spostarla",
  zoneDragDisabledInstruction: "Vai sulla maniglia di una tappa e premi spazio o invio per spostarla",
};
