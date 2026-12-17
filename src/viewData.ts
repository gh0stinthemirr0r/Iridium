import { parse } from "yaml";
import type { Note } from "./types";

type Result<T> = { data: T } | { error: string };

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function optionalText(value: unknown) {
  return value === undefined || typeof value === "string";
}

export type Card = {
  id: string;
  type: "text" | "file" | "group" | "link";
  text?: string;
  file?: string;
  url?: string;
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
};
type Edge = { id: string; fromNode: string; toNode: string; label?: string };
export type CanvasData = { nodes: Card[]; edges: Edge[] };

function isCard(node: unknown): node is Card {
  if (
    !record(node) ||
    !nonempty(node.id) ||
    !Number.isFinite(node.x) ||
    !Number.isFinite(node.y) ||
    typeof node.width !== "number" ||
    !Number.isFinite(node.width) ||
    node.width <= 0 ||
    typeof node.height !== "number" ||
    !Number.isFinite(node.height) ||
    node.height <= 0 ||
    !optionalText(node.color)
  )
    return false;
  switch (node.type) {
    case "text":
      return typeof node.text === "string";
    case "file":
      return nonempty(node.file);
    case "link":
      return typeof node.url === "string";
    case "group":
      return optionalText(node.label);
    default:
      return false;
  }
}

export function parseCanvas(value: string): Result<CanvasData> {
  let data: unknown;
  try {
    data = JSON.parse(value);
  } catch {
    return { error: "This file contains invalid JSON." };
  }
  if (!record(data) || !Array.isArray(data.nodes) || !Array.isArray(data.edges))
    return { error: "A canvas needs a list of nodes and a list of edges." };

  const nodes = new Set<string>(),
    edges = new Set<string>();
  for (const [i, node] of data.nodes.entries()) {
    if (!isCard(node))
      return {
        error: `Check the type, content, position and size of card ${i + 1}.`,
      };
    if (nodes.has(node.id))
      return { error: `Card ${i + 1} repeats a card ID.` };
    nodes.add(node.id);
  }
  for (const [i, edge] of data.edges.entries()) {
    if (
      !record(edge) ||
      !nonempty(edge.id) ||
      edges.has(edge.id) ||
      !nonempty(edge.fromNode) ||
      !nodes.has(edge.fromNode) ||
      !nonempty(edge.toNode) ||
      !nodes.has(edge.toNode) ||
      !optionalText(edge.label)
    )
      return {
        error: `Check the ID, endpoints and label of connection ${i + 1}.`,
      };
    edges.add(edge.id);
  }
  // Keep the original objects, including metadata from other canvas editors.
  return { data: data as CanvasData };
}

export function removeCard(data: CanvasData, id: string): CanvasData {
  return {
    ...data,
    nodes: data.nodes.filter((n) => n.id !== id),
    edges: data.edges.filter((e) => e.fromNode !== id && e.toNode !== id),
  };
}

export function editCard(
  data: CanvasData,
  id: string,
  value: string,
): CanvasData {
  return {
    ...data,
    nodes: data.nodes.map((n) => {
      if (n.id !== id || n.type === "file") return n;
      if (n.type === "group") return { ...n, label: value };
      if (n.type === "link") return { ...n, url: value };
      return { ...n, text: value };
    }),
  };
}

type Collection = {
  name?: string;
  filters?: { folder?: string; tag?: string };
  columns?: string[];
};

export function parseCollection(value: string): Result<Collection> {
  let config: unknown;
  try {
    config = parse(value, { maxAliasCount: 50 }) ?? {};
  } catch {
    return { error: "This file contains invalid YAML." };
  }
  if (!record(config) || !optionalText(config.name))
    return { error: "Use a YAML mapping with an optional text name." };
  const { columns, filters } = config;
  if (
    columns !== undefined &&
    (!Array.isArray(columns) ||
      !columns.length ||
      !columns.every(nonempty) ||
      new Set(columns).size !== columns.length)
  )
    return { error: "Columns must be a list of unique names." };
  if (
    filters !== undefined &&
    (!record(filters) ||
      !optionalText(filters.folder) ||
      !optionalText(filters.tag))
  )
    return { error: "Use text values for folder and tag filters." };
  return { data: config };
}

export function collectionCell(note: Note, key: string): string {
  if (key === "title") return note.title;
  if (key === "tags") return note.tags.join(", ");
  if (key === "modified") return new Date(note.mtime).toLocaleDateString();
  if (!Object.hasOwn(note.properties, key)) return "";
  const value = note.properties[key];
  if (value == null) return "";
  if (typeof value !== "object") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return "…";
  }
}

export function compareRows(a: Note, b: Note, key: string) {
  return key === "modified"
    ? a.mtime - b.mtime
    : collectionCell(a, key).localeCompare(collectionCell(b, key));
}
