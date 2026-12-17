import { useEffect, useState } from "react";
import type { SearchResult, Snapshot } from "./types";

type Response = SearchResult & { query: string; root: string; error?: string };

export function useVaultSearch(vault: Snapshot | null, query: string) {
  const [results, setResults] = useState<Response | null>(null);
  const root = vault?.root;
  useEffect(() => {
    if (!root) {
      setResults(null);
      return;
    }
    let obsolete = false;
    const timer = setTimeout(
      async () => {
        try {
          const response = await window.iridium.search(query);
          if (!obsolete && response) setResults({ ...response, root, query });
        } catch (e) {
          if (!obsolete)
            setResults({
              items: [],
              more: false,
              root,
              query,
              error: e instanceof Error ? e.message : "Search unavailable",
            });
        }
      },
      query ? 130 : 0,
    );
    return () => {
      obsolete = true;
      clearTimeout(timer);
    };
  }, [root, vault?.notes, query]);
  return results?.root === root && results?.query === query ? results : null;
}
