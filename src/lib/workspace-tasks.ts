import * as hubspot from "./hubspot.ts";
import { createWorkspaceTaskStore } from "./workspace-task-store.ts";

export const workspaceTasks = createWorkspaceTaskStore(hubspot, undefined, true);
export const getWorkspaceTask = workspaceTasks.get;
