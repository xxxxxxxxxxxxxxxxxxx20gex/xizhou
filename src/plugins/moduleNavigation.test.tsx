// @vitest-environment happy-dom
import { StrictMode, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Notebook } from "lucide-react";
import { AgentPluginPage } from "../features/app/AgentPluginPage";
import { ModuleCatalog } from "../features/commands/ModuleCatalog";
import { defaultConversation } from "../features/models/channels";
import { createModelDirectory } from "../features/models/modelDirectory";
import { createPluginHost } from "./host";
import { useWorkbenchModules } from "./useWorkbenchModules";
import type { PluginPageProps } from "./api";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); vi.restoreAllMocks(); });

const load = vi.fn(async () => ({ default: ({ setRetained, askAgent }: PluginPageProps) =>
  <input aria-label="草稿" data-agent={!!askAgent} onChange={() => setRetained?.(true)} /> }));
const loadMain = vi.fn(async () => ({}));
const { pluginPages, PluginHost } = createPluginHost([
  { apiVersion: 1, id: "notes", loadMain, activateOnStartup: () => false,
    page: { label: "笔记", Icon: Notebook, agent: false, Panel: { load } } },
  { apiVersion: 1, id: "clock", page: { label: "时钟", Icon: Notebook, Panel: () => <p>显示时间</p> } },
  { apiVersion: 1, id: "widget", widgets: { welcome: () => <p>挂件</p> } },
]);
const directory = createModelDirectory({ schemaVersion: 2, channels: [], activeChannelId: null });

function Workbench() {
  const modules = useWorkbenchModules(pluginPages, ["notes"]);
  const [active, show] = useState("catalog");
  return <>
    <nav>{modules.pinned.map(page => <span key={page.id}>{page.label}</span>)}</nav>
    {active === "catalog" && <ModuleCatalog modules={modules} query="" source="系统内置"
      onOpen={show} onSource={vi.fn()} onInstalled={vi.fn()} />}
    <button onClick={() => show("catalog")}>目录</button>
    {pluginPages.map(page => <AgentPluginPage key={page.id} active={page.id === active}
      Panel={page.Panel} onClose={vi.fn()} directory={directory} settings={defaultConversation()}
      loadModels={vi.fn()} askAgent={vi.fn()} />)}
  </>;
}
const renderWorkbench = () => render(<StrictMode><PluginHost label="main"><Workbench /></PluginHost></StrictMode>);
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const nav = () => screen.getByRole("navigation").textContent;

it("keeps a lazy editor alive across unpin, a second module and navigation, then restores only pins at restart", async () => {
  const view = renderWorkbench();
  expect(nav()).toBe("笔记");
  expect(screen.queryByText("挂件")).toBeNull();
  click("固定时钟到侧栏");
  expect(nav()).toBe("笔记时钟");
  expect(loadMain).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
  click("笔记");
  const draft = await screen.findByLabelText("草稿");
  expect(draft.getAttribute("data-agent")).toBe("false");
  fireEvent.change(draft, { target: { value: "待办" } });
  click("目录");
  click("固定笔记到侧栏");
  expect(nav()).toBe("时钟");
  click("时钟");
  expect(screen.getByText("显示时间")).toBeTruthy();
  expect(draft.closest("[hidden][inert]")).toBeTruthy();
  click("目录");
  click("笔记");
  expect(screen.getByDisplayValue("待办")).toBe(draft);
  expect(loadMain).toHaveBeenCalledOnce();
  expect(load).toHaveBeenCalledOnce();
  view.unmount();
  renderWorkbench();
  expect(nav()).toBe("时钟");
  expect(screen.queryByDisplayValue("待办")).toBeNull();
});

it("leaves pins unchanged on quota failure and allows retry", () => {
  renderWorkbench();
  vi.stubGlobal("localStorage", { setItem: () => { throw new Error("存储已满"); } });
  click("固定笔记到侧栏");
  expect(screen.getByRole("alert").textContent).toContain("存储已满");
  expect(nav()).toBe("笔记");
  vi.unstubAllGlobals();
  click("固定笔记到侧栏");
  expect(nav()).toBe("");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("protects unreadable records while leaving compiled pages reachable", async () => {
  localStorage.setItem("xizhou.modules.v1", "{");
  renderWorkbench();
  expect(screen.getByRole("alert").textContent).toContain("原数据已保留");
  expect(screen.getByRole("button", { name: "固定笔记到侧栏" })).toHaveProperty("disabled", true);
  expect(localStorage.getItem("xizhou.modules.v1")).toBe("{");
  localStorage.removeItem("xizhou.modules.v1");
  click("重试");
  expect(screen.queryByRole("alert")).toBeNull();
  click("时钟");
  expect(screen.getByText("显示时间")).toBeTruthy();
});
