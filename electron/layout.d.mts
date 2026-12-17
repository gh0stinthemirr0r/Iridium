import type { PaneLayout } from "../src/types";
export const paneLimit: number;
export const historyLimit: number;
export function clampRatio(ratio: number): number;
export function readLayout(
  value: unknown,
  mapPath?: (path: string) => string | null,
): PaneLayout | null;
