import type { UserInput } from "../../generated/app-server/v2/UserInput";
import { assertModelVisibleInput } from "../../shared/modelVisibleInput";
import type { ModelSettings } from "../models/types";

export function turnModelParams(settings: ModelSettings) {
  return {
    model: settings.modelId,
    effort: settings.reasoningEffort,
    summary: settings.reasoningSummary,
    serviceTier: settings.serviceTier,
  };
}

export const ATTACHED_FILES_HEADING = "Attached files:";

export interface FileMention {
  directory?: boolean;
  name: string;
  path: string;
}

// Groups, labels and insertion offsets exist only in the draft.
export type ExtensionMention = (
  | { type?: "skill"; name: string; path: string }
  | Extract<UserInput, { type: "mention" }>
  | { type: "pluginGroup"; name: string; path: "group:office"; pluginIds: readonly string[] }
) & {
  label?: string;
  offset?: number;
};

export function extensionMentions(input: UserInput[]): ExtensionMention[] {
  return input.flatMap<ExtensionMention>(item => {
    if (item.type === "skill") return [{ name: item.name, path: item.path }];
    return item.type === "mention" && item.path.startsWith("plugin://") ? [item] : [];
  });
}

export type ImageAttachment =
  | {
      name: string;
      path: string;
      url?: never;
      fileId?: never;
    }
  | {
      name: string;
      path?: never;
      url: string;
      fileId?: never;
    }
  | {
      name: string;
      fileId: string;
      path?: never;
      url?: never;
    };

function utf8Length(value: string) {
  return new TextEncoder().encode(value).length;
}

function textInput(message: string, files: FileMention[]): UserInput {
  let text = message;
  const textElements: Extract<UserInput, { type: "text" }>["text_elements"] = [];
  if (files.length > 0) {
    text += `${text ? "\n\n" : ""}${ATTACHED_FILES_HEADING}\n`;
    files.forEach((file, index) => {
      text += "- ";
      const start = utf8Length(text);
      text += file.path;
      textElements.push({
        byteRange: { start, end: utf8Length(text) },
        placeholder: file.name,
      });
      if (index < files.length - 1) text += "\n";
    });
  }
  return { type: "text", text, text_elements: textElements };
}

export function buildUserInput(
  message: string,
  mentions: FileMention[],
  skills: ExtensionMention[],
  images: ImageAttachment[] = [],
): UserInput[] {
  const plugins = new Set<string>();
  const extensions: UserInput[] = [];
  function addPlugin(name: string, path: string) {
    if (plugins.has(path)) return;
    plugins.add(path);
    extensions.push({ type: "mention", name, path });
  }
  for (const item of skills) {
    if (item.type === "pluginGroup") {
      for (const id of item.pluginIds) addPlugin(id.split("@")[0], "plugin://" + id);
    } else if (item.type === "mention") {
      addPlugin(item.name, item.path);
    } else {
      extensions.push({ type: "skill", name: item.name, path: item.path });
    }
  }
  return [
    textInput(message, mentions),
    ...extensions,
    ...images.flatMap((image): UserInput[] => {
      if ("path" in image && typeof image.path === "string") {
        return [{ type: "localImage", path: image.path }];
      }
      if ("url" in image && typeof image.url === "string") {
        return [{ type: "image", url: image.url }];
      }
      if ("fileId" in image && typeof image.fileId === "string") {
        return [{ type: "image", fileId: image.fileId }];
      }
      return [];
    }),
  ];
}

export function validatedUserInput(
  message: string,
  mentions: FileMention[],
  skills: ExtensionMention[],
  images: ImageAttachment[],
  label = "消息和附件路径",
): UserInput[] {
  const input = buildUserInput(message, mentions, skills, images);
  const text = input[0];
  if (text?.type === "text" && text.text) assertModelVisibleInput(text.text, label);
  return input;
}
