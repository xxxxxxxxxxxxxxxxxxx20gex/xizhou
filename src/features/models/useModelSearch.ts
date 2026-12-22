import { useState, type UIEvent } from "react";

const PAGE_SIZE = 50;

export function useModelSearch<T>(items: T[], id: (item: T) => string) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const needle = query.trim().toLowerCase();
  const matches = needle ? items.filter(item => id(item).toLowerCase().includes(needle)) : items;
  const more = matches.length > limit ? () => setLimit(limit + PAGE_SIZE) : undefined;
  return {
    query, matches, visible: matches.slice(0, limit), more,
    search(value: string) {
      setQuery(value);
      setLimit(PAGE_SIZE);
    },
    onScroll({ currentTarget }: UIEvent<HTMLDivElement>) {
      if (currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 96) more?.();
    },
  };
}
