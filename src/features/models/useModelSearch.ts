import { useState, type UIEvent } from "react";

const PAGE_SIZE = 50;

export function useModelSearch<T>(items: T[], id: (item: T) => string) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const matches = needle ? items.filter(item => id(item).toLowerCase().includes(needle)) : items;
  const { reset, ...page } = useModelPage(matches);
  return { query, matches, ...page, search(value: string) { setQuery(value); reset(); } };
}

export function useModelPage<T>(items: T[], selected?: T) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const more = items.length > limit ? () => setLimit(limit + PAGE_SIZE) : undefined;
  const visible = items.slice(0, limit);
  if (selected && !visible.includes(selected)) visible.unshift(selected);
  return {
    visible, more, reset: () => setLimit(PAGE_SIZE),
    onScroll({ currentTarget }: UIEvent<HTMLDivElement>) {
      if (currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 96) more?.();
    },
  };
}
