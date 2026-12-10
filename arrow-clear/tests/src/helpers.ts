import { ArrowData, Direction, Level, LevelConfig } from '../../assets/scripts/core/Types';

/** 用一组手写的箭头拼一关，默认 3×3、步数上限 = 箭头数 + 3 */
export function makeLevel(arrows: Array<[number, number, Direction]>, overrides: Partial<LevelConfig> = {}): Level {
  const list: ArrowData[] = arrows.map(([x, y, dir], id) => ({ id, x, y, dir }));
  const config: LevelConfig = {
    id: 999,
    seed: 0,
    generatorVersion: 0,
    width: 3,
    height: 3,
    arrowCount: list.length,
    stepLimit: list.length + 3,
    holes: [],
    lockCount: 0,
    stackCount: 0,
    minClear: 1,
    maxClear: list.length,
    minScore: 0,
    maxScore: 1000,
    ...overrides,
  };
  return { config, arrows: list, solution: [] };
}
