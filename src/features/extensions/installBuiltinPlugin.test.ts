import { expect, it, vi } from "vitest";
import type { AppServerClient } from "../runtime/appServerClient";
import { installBuiltinPlugin } from "./installBuiltinPlugin";
import { builtinPlugins } from "./builtinPlugins";
import marketplace from "../../../bundled/builtin-plugins/.agents/plugins/marketplace.json";

const officeId = "xizhou-office@xizhou-builtin";

vi.mock("@tauri-apps/api/path", () => ({ resolveResource: async (path: string) => path }));

function fixture() {
  const release = vi.fn();
  const plugin = {
    summary: { id: officeId, source: { type: "local" }, availability: "AVAILABLE", installPolicy: "AVAILABLE" },
    skills: [{ name: "xizhou-office:office" }], apps: [], hooks: [], appTemplates: [], mcpServers: [] as string[],
  };
  const extensions = {
    readPlugin: vi.fn(async () => ({ plugin })), installPlugin: vi.fn(), uninstallPlugin: vi.fn(),
  };
  const client = {
    generation: 1, serverInfo: { codexHome: "home" }, connectionStatus: "ready", extensions,
    pauseExecution: () => release, listSkills: vi.fn(async () => ({ data: [] })),
  };
  return { plugin, extensions, release, client, install: () => installBuiltinPlugin(client as unknown as AppServerClient, "home", officeId) };
}

it("rejects extra service declarations before installing a skills-only builtin", async () => {
  const { plugin, extensions, release, install } = fixture();
  plugin.mcpServers.push("extra");
  await expect(install()).rejects.toThrow("清单");
  expect(extensions.installPlugin).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledOnce();
});

it("rolls back a missing guide only on the runtime where installation succeeded", async () => {
  const { client, extensions, install, release } = fixture();
  await expect(install()).rejects.toThrow("未启用");
  expect(extensions.uninstallPlugin).toHaveBeenCalledExactlyOnceWith({ pluginId: officeId });
  client.listSkills.mockImplementationOnce(async () => {
    client.generation++;
    return { data: [] };
  });
  await expect(install()).rejects.toThrow("运行环境已变化");
  expect(extensions.uninstallPlugin).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledTimes(2);
});

it("does not read or install an unregistered package from the bundled index", async () => {
  const { client, extensions } = fixture();
  await expect(installBuiltinPlugin(client as unknown as AppServerClient, "home", "xizhou-office@other"))
    .rejects.toThrow("找不到内置插件");
  expect(extensions.readPlugin).not.toHaveBeenCalled();
});

it("has one declaration per bundled plugin and a single display group per source skill", () => {
  const { plugins } = builtinPlugins;
  expect(plugins.map(plugin => plugin.reference.name).sort()).toEqual(marketplace.plugins.map(pkg => pkg.name).sort());
  const members = plugins.flatMap(plugin => plugin.members.map(item => item.owner + ":" + item.name));
  expect(new Set(members).size).toBe(members.length);
});
