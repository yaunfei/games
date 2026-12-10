import { Level } from './Types';
import { MoveValidator } from './MoveValidator';
import { initialStateOf } from './GameSession';

export interface SolveResult {
  /** 一组合法解（箭头 id 的发射顺序）；不可解时为 null */
  solution: number[] | null;
  visitedStates: number;
}

/**
 * 求解器：搜索“每次发射一支当前可发射的箭头”的顺序，找到就返回。
 * 访问过的局面会记下来避免重复；超过 maxStates 仍未找到则放弃。
 */
export function solve(level: Level, maxStates = 200000): SolveResult {
  const validator = new MoveValidator(level);
  const total = level.arrows.length;
  const state = initialStateOf(level);
  const visited = new Set<string>();
  const path: number[] = [];
  let budget = maxStates;

  const key = () => {
    let s = '';
    for (const arrow of level.arrows) s += state.removed.has(arrow.id) ? '1' : '0';
    return s;
  };

  const dfs = (): boolean => {
    if (state.clearedCount === total) return true;
    if (budget-- <= 0) return false;
    const k = key();
    if (visited.has(k)) return false;
    visited.add(k);
    const legal = validator.legalArrows(state);
    for (const id of legal) {
      state.removed.add(id);
      state.clearedCount++;
      path.push(id);
      if (dfs()) return true;
      path.pop();
      state.clearedCount--;
      state.removed.delete(id);
    }
    return false;
  };

  return { solution: dfs() ? path.slice() : null, visitedStates: visited.size };
}
