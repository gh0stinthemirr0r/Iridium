import type { Entry } from "../src/types";
type Resolver = { files: Set<string>; names: Map<string, string[]> };
export function normalized(path: string): string;
export function prepareResolver(entries: Entry[]): Resolver;
export function resolveLink(
  raw: string,
  from: string,
  entries: Entry[],
  prepared?: Resolver,
): string | null;
