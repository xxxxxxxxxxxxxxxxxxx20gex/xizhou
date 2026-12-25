import { PawPrint } from "lucide-react";
import type { DeferredPlugin } from "@xizhou/plugin-api";
import { modeKey, petWindowLabel } from "./petContext";

export const desktopPet = {
  apiVersion: 1,
  id: "pet",
  activateOnStartup() {
    try { return localStorage.getItem(modeKey) !== "off"; }
    catch { return true; } // The controller surfaces storage errors in the management page.
  },
  loadMain: () => import("./PetProvider"),
  page: { label: "桌宠", Icon: PawPrint, agent: true, Panel: { load: () => import("./PetPage") } },
  window: { label: petWindowLabel, View: { load: () => import("./FloatingPet") } },
} as const satisfies DeferredPlugin;
