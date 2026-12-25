import { createContext, useContext, useEffect, useRef, useState, type ReactElement, type RefObject } from "react";
import type { PluginProviderProps } from "@xizhou/plugin-api";
import { PetContext } from "./petContext";
import { mountPetController, type PetState } from "./petController";
import { PetPlayer } from "./PetPlayer";
import { useSprite } from "./useSprite";
import { usePetReaction, type Mood } from "./usePetReaction";

const ReactionContext = createContext<Mood & { lastMeal?: RefObject<string> }>({ phase: "idle", reaction: null });

export function Provider({ children, subscribe }: PluginProviderProps): ReactElement {
  const [pet, setPet] = useState<PetState | null>(null);
  const [managing, setManaging] = useState(false);
  const sprites = useSprite(managing || pet?.mode === "inline" ? "main" : "off");
  const reaction = usePetReaction(pet?.mode ?? "off", subscribe, sprites.ready);
  const lastMeal = useRef("");
  useEffect(() => mountPetController(setPet), []);
  return <PetContext.Provider value={{ pet, sprites, setManaging }}>
    <ReactionContext.Provider value={{...reaction, lastMeal}}>{children}</ReactionContext.Provider>
  </PetContext.Provider>;
}

function InlinePet({ docked }: { docked?: boolean }): ReactElement | null {
  const { pet, sprites } = useContext(PetContext)!;
  const reaction = useContext(ReactionContext);
  if (!sprites.ready) return null;
  const sprite = sprites.active;
  return pet?.mode === "inline" && pet.rules ? <PetPlayer sprite={sprite} docked={docked} key={sprite ? sprite.pack ?? "sprite" : JSON.stringify(pet.rules)} clips={pet.clips} rules={pet.rules} {...reaction} /> : null;
}

export const widgets = { welcome: InlinePet, conversationDock: () => <InlinePet docked /> };
