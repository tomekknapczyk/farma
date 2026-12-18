/**
 * Cross-panel navigation without import cycles: panels.ts imports horse.ts (animal tap -> horse panel), so the
 * horse panel's way back to its stable goes through this slot, which panels.ts fills in when it loads.
 */
import type { GameController } from '../game/controller';
import type { FarmScene } from '../game/FarmScene';

export const nav = {
  openBuildingPanel: (controller: GameController, scene: FarmScene, buildingId: string): void => {
    void controller; void scene; void buildingId;
  },
};
