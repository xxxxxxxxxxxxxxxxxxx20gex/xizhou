import { useCallback, useState, type ComponentType } from "react";
import type { Model } from "../../generated/app-server/v2/Model";
import { defaultConversation } from "../models/channels";
import type { ModelDirectory } from "../models/modelDirectory";
import type { ModelSettings } from "../models/types";
import { ScopedModelPicker } from "../models/ScopedModelPicker";
import type { PluginAgent, PluginPageProps } from "../../plugins/api";

interface Props {
  active?: boolean;
  Panel: ComponentType<PluginPageProps>;
  onClose: () => void;
  directory: ModelDirectory;
  settings: ModelSettings;
  loadModels: () => Promise<Model[]>;
  askAgent: (request: Parameters<PluginAgent>[0], settings: ModelSettings) => Promise<string>;
}

export function AgentPluginPage(props: Props) {
  const [retained, setRetained] = useState(false);
  if (props.active === false && !retained) return null;
  return <PageSession {...props} setRetained={setRetained} />;
}

function PageSession({ Panel, onClose, directory, settings, loadModels, askAgent, active, setRetained }:
  Props & Pick<PluginPageProps, "setRetained">) {
  const [override, setOverride] = useState<ModelSettings | null>(null);
  const model = override ? directory.current(override) ?? defaultConversation() : settings;
  const renderModelPicker = useCallback<NonNullable<PluginPageProps["renderModelPicker"]>>(
    options => <ScopedModelPicker {...options} settings={model} loadModels={loadModels}
      followsMain={!override} onChange={setOverride} />,
    [model, loadModels, override]);
  return <Panel active={active} setRetained={setRetained} onClose={onClose}
    renderModelPicker={renderModelPicker} askAgent={request => askAgent(request, model)} />;
}
