import { atDesk, role, roleCount } from "./companion";
import { actorOf, atlasClips, dog } from "./dogAtlas";
import { defaultRules, type Clip, type PetRules, type poolsFor } from "./petRules";
import { companionPack, sleepPack, sleepRow, spritePack, whitePack, type Sprite } from "./sprite";
import { picks } from "./petCatalog";
import type { Gesture } from "./usePetGestures";

const clips = [...companionPack.clips, ...atlasClips];
const names = (...rows: number[]) => rows.map(row => clips[row].name);

export function spriteLibrary(count: number, pack?: Sprite["pack"]): { clips: (Clip & {row: number; label: string})[]; rules: PetRules } {
  if (count !== roleCount) return count > sleepRow ? sleepPack : spritePack;
  if (pack === "friends-v1") return friendsPack;
  if (pack === "white-v1") return whitePack;
  return companionPack;
}

// The brief lead-in is played once; the last pose keeps working until the
// next shift. A handoff never implies that the user's task has succeeded.
export const workShifts: ([number] | [number, number])[] = [
  [role.work], [dog.pairWork, dog.write], [dog.record, dog.pairWork], [dog.read, dog.note],
];

// Share the GIF catalog's event pools and meal slots. Only override cues
// that need a staged entrance, an editable base action or a stable loop.
export const friendsPack = { clips, rules: {
  ...defaultRules(clips), initial: clips[role.idle].name,
  bindings: {
    opening: names(role.wave, dog.wave, dog.friends),
    working: names(...new Set(workShifts.flat())),
    waitingOnUserInput: names(role.look, dog.watch, dog.pairRest),
    typing: names(role.wait, dog.watch, dog.pairWork),
    turnCompleted: names(role.cheer, dog.clap, dog.highFive, dog.hooray, dog.applause),
    turnFailed: names(role.sad, dog.why, dog.wonder, dog.hug, dog.question),
    longRunning: names(dog.drink, dog.sip, dog.wipe, dog.support, dog.sleepy),
    doze: names(role.sleep, dog.sleep, dog.blanket, dog.mat, dog.phone, dog.bed, dog.nap),
    wake: names(dog.curious, dog.listening, dog.wake, dog.handshake),
    undo: names(role.sad, dog.question, dog.tumble, dog.wipe),
  },
} };

// A solo doesn't turn into its partner by chance. Bring the pair together
// before passing the leading role to the other dog.
export const day = [
  { rest: role.idle, tired: role.tired, visit: [[dog.ears], [role.stretch, dog.cushion], [role.wait, dog.ears]] },
  { rest: dog.pairRest, tired: dog.sleepyHug, visit: [[dog.pat, dog.rub], [dog.close, dog.cheek], [dog.cheek, dog.pat]] },
  { rest: dog.legs, tired: dog.sleepy, visit: [[dog.ready], [dog.watch], [dog.watch, dog.ready]] },
  { rest: dog.pairRest, tired: dog.sleepyHug, visit: [[dog.reassure, dog.friends], [dog.sleepyHug], [dog.friends, dog.close]] },
];

export function sameCast(options: Clip[], row: number) {
  const matches = options.filter(c => c.row !== undefined && actorOf(c.row) === actorOf(row));
  return matches.length ? matches : options;
}

export function thinkingRow(row: number) {
  if (atDesk(row)) return role.think;
  const actor = actorOf(row);
  return actor === "小黄" ? dog.idea : actor === "双狗" ? dog.pairRest : role.wait;
}

type Library = ReturnType<typeof poolsFor>;
type GestureContext = {
  library: Library;
  visible: Clip;
  rotation: { sleeping: boolean; clip: Clip };
  working: boolean;
  sprite?: Sprite;
};

export function friendsGesture(kind: Gesture, row: number, working: boolean, pools: Library["pools"]) {
  const actor = actorOf(row);
  if (kind === "drag") return pools.drag;
  if (working && atDesk(row)) return [clips[role.reply]];
  if (kind === "click") {
    const taps = actor === "小白" ? [role.wave, role.done, dog.friends] :
      actor === "小黄" ? [dog.here, dog.yes, dog.hug] : [dog.handshake, dog.cheek, dog.friends];
    return taps.map(i => clips[i]);
  }
  if (kind === "puzzled") return [clips[actor === "小白" ? role.sad : actor === "小黄" ? dog.tumble : dog.wipe]];
  if ((kind === "hover" || kind === "hold") && actor !== "小黄") {
    return [clips[actor === "小白" ? (kind === "hold" ? dog.question : role.wait) : (kind === "hold" ? dog.poke : dog.cheek)]];
  }
  return sameCast(pools[kind], row);
}

function companionGesture(kind: Gesture, { library, visible, rotation, working, sprite }: GestureContext) {
  const { pools } = library;
  const pack = sprite?.pack;
  if (pack === "friends-v1") {
    const row = visible.row ?? role.idle;
    if (rotation.sleeping && kind !== "drag") return sameCast(pools.wake, row);
    return friendsGesture(kind, row, working, pools);
  }
  if (pack && !working) {
    if (rotation.clip.row === role.sleep && kind !== "drag") {
      return kind === "stroke" ? [whitePack.clips[dog.listening]] : pools.wake;
    }
    if (kind !== "click" && kind !== "hover") return pools[kind === "puzzled" ? "hold" : kind];
  }
  if (kind !== "hover") {
    const friendly = working ? role.reply : kind === "repeatedClick" || kind === "puzzled" ? role.done : role.wave;
    return [companionPack.clips[friendly]];
  }
}

// Candidate selection is independent from gesture timing and workflow priority.
export function gestureChoices(kind: Gesture, context: GestureContext): Clip[] {
  const { library, visible, rotation, sprite } = context;
  const { pools, themed, manual, customized, initial } = library;
  if ((kind === "hold" || kind === "stroke") && !pools[kind].length) return [];
  if (sprite?.tracks.length === roleCount) {
    const choices = companionGesture(kind, context);
    if (choices) return choices;
  }
  if (rotation.sleeping && kind !== "drag") return pools.wake.length ? pools.wake : [initial];
  if (kind === "click") {
    const taps = sprite ? [...pools.stroke, ...pools.repeatedClick] : themed(picks.tap);
    return taps.some(c => c !== visible) ? taps : manual;
  }
  if (kind === "puzzled") return customized("repeatedClick") ? pools.repeatedClick : themed(picks.puzzled);
  return pools[kind];
}
