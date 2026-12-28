import { PluginBoundary, PluginFailure } from "./PluginBoundary";
import { PluginView } from "./host";
import type { InstalledModule } from "./moduleLibrary";
import type { WorkbenchModules } from "./useWorkbenchModules";

const checklist = { load: () => import("./ChecklistPage") };

export function LocalModulePage({ item, modules, onClose }: {
  item: InstalledModule;
  modules: WorkbenchModules;
  onClose: () => void;
}) {
  return <PluginBoundary fallback={retry => <PluginFailure retry={retry} onClose={onClose} />}>
    <PluginView entry={checklist} props={{ item, onClose, onChange(checked: string[]) {
      const { library } = modules;
      modules.save({ ...library, personal: library.personal.map(m => m === item ? { ...item, checked } : m) });
    } }} />
  </PluginBoundary>;
}
