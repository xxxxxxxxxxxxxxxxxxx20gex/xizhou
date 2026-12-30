import { vi } from "vitest";
import type { Project } from "../../generated/app-server/v2/Project";
import type { ProjectCreateParams } from "../../generated/app-server/v2/ProjectCreateParams";
import type { ProjectUpdateParams } from "../../generated/app-server/v2/ProjectUpdateParams";

export function project(id: string, name: string, folders: string[], metadata: Project["metadata"] = {}): Project {
  return { id, name, roots: folders.map(path => ({ path })), metadata, createdAt: 0, updatedAt: 0, recencyAt: null };
}

export function projectClient(initial: Project[] = []) {
  const data = [...initial];
  return {
    listProjects: vi.fn(async () => ({ data: [...data], nextCursor: null })),
    onNotification: vi.fn(() => () => {}),
    createProject: vi.fn(async ({ name, roots, metadata }: ProjectCreateParams) => {
      const added = project(String(data.length + 1), name, roots.map(root => root.path), metadata ?? {});
      data.push(added);
      return { project: added };
    }),
    updateProject: vi.fn(async ({ projectId, name, roots }: ProjectUpdateParams) => {
      const i = data.findIndex(item => item.id === projectId);
      data[i] = { ...data[i], name: name!, roots: roots! };
      return { project: data[i] };
    }),
  };
}
