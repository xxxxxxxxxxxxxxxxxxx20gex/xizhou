import { ListChecks } from "lucide-react";
import { useMemo, useState, type ComponentType } from "react";
import { loadLibrary, localId, saveLibrary, type InstalledModule, type ModuleLibrary } from "./moduleLibrary";

interface Page<Id extends string> {
  id: Id;
  label: string;
  Icon: ComponentType;
  local?: InstalledModule;
}

export interface WorkbenchModules<Id extends string = string> {
  pages: readonly Page<Id>[];
  library: ModuleLibrary;
  error: string;
  reload: () => void;
  save: (next: ModuleLibrary) => void;
}

export function useWorkbenchModules<Id extends string>(builtins: readonly Page<Id>[], defaults: readonly Id[]) {
  const [{ library, error }, setState] = useState(() => loadLibrary(defaults));
  const pages = useMemo(() => {
    const personal: Page<ReturnType<typeof localId>>[] = library.personal.map(local => ({
      id: localId(local.current.id), label: local.current.name, Icon: ListChecks, local,
    }));
    return [...builtins, ...personal];
  }, [builtins, library.personal]);
  const pinned = useMemo(() => pages.filter(page => library.pinned.includes(page.id)), [pages, library.pinned]);

  function save(next: ModuleLibrary) {
    if (error) throw new Error(error);
    saveLibrary(next);
    setState({ library: next, error: "" });
  }

  return { pages, pinned, library, error, save, reload: () => setState(loadLibrary(defaults)) };
}
