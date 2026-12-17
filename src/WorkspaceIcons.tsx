import { Network, Table2, FileText, File } from "lucide-react";
export function FileIcon({ path, size = 15 }: { path: string; size?: number }) {
  return path.endsWith(".canvas") ? (
    <Network size={size} />
  ) : path.endsWith(".base") ? (
    <Table2 size={size} />
  ) : path.endsWith(".md") ? (
    <FileText size={size} />
  ) : (
    <File size={size} />
  );
}
export function Logo({ large = false }: { large?: boolean }) {
  return (
    <div className={"logo " + (large ? "large" : "")}>
      <svg viewBox="0 0 32 32" fill="none">
        <path
          d="M16 2 29 9v14l-13 7L3 23V9Z"
          fill="currentColor"
          opacity=".14"
        />
        <path
          d="m16 5 10 6v10l-10 6-10-6V11Z"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="m16 5 0 22M6 11l20 10M26 11 6 21"
          stroke="currentColor"
          strokeWidth="1.1"
        />
      </svg>
    </div>
  );
}
