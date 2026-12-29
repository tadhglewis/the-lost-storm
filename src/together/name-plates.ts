import type { PlayerState, World } from '../../sim/world/types.ts';
import { HEAD_TOP } from '../render/head-top.ts';
import { createPlateLabel } from '../render/others-label.ts';
import { standLift } from '../render/terrain-lift.ts';
import type { WorldTag } from '../render/world-tag.ts';

export interface NamePlates {
  tags(world: World, nameOf: (hero: number) => string | null, dt: number): readonly WorldTag[];
}

interface Plate {
  readonly element: HTMLElement;
  readonly name: string;
}

export function createNamePlates(parent: HTMLElement, headRiseOf: (id: number, dt: number) => number): NamePlates {
  const plates: Map<number, Plate> = new Map<number, Plate>();
  const plateFor = (id: number, name: string): Plate => {
    const known: Plate | undefined = plates.get(id);
    if (known?.name === name) return known;
    known?.element.remove();
    const made: Plate = { element: createPlateLabel(parent, name, false).label, name };
    made.element.style.opacity = '1';
    plates.set(id, made);
    return made;
  };
  return {
    tags(world: World, nameOf: (hero: number) => string | null, dt: number): readonly WorldTag[] {
      const tags: WorldTag[] = world.heroes.flatMap((hero: PlayerState): WorldTag[] => {
        const name: string | null = hero.id === world.player.id ? null : nameOf(hero.id);
        if (name === null) return [];
        const { x, z } = hero.pos;
        const y: number = world.zone.floorHeight + standLift(world.zone, world.content.props, x, z) + headRiseOf(hero.id, dt) + HEAD_TOP.gap;
        return [{ element: plateFor(hero.id, name).element, x, y, z, shown: hero.alive }];
      });
      for (const [id, plate] of plates) {
        if (tags.some((tag: WorldTag): boolean => tag.element === plate.element)) continue;
        plate.element.remove();
        plates.delete(id);
      }
      return tags;
    },
  };
}
