import type { Entry } from "./types";
import { prepareResolver, resolveLink } from "../electron/resolve.mjs";
export function base(p: string) {
  return p.split("/").pop() || p;
}
export function title(p: string) {
  return base(p).replace(/\.(md|canvas|base)$/i, "");
}
export function folder(p: string) {
  return p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
}
const byInventory = new WeakMap<Entry[], ReturnType<typeof prepareResolver>>();

export function resolve(raw: string, from: string, entries: Entry[]) {
  let resolver = byInventory.get(entries);
  if (!resolver) {
    resolver = prepareResolver(entries);
    byInventory.set(entries, resolver);
  }
  return resolveLink(raw, from, entries, resolver);
}
export function dateString() {
  const d = new Date();
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  );
}
