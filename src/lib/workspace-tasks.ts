import * as hubspot from "./hubspot.ts";
import { createWorkspaceTaskStore } from "./workspace-task-store.ts";

export const workspaceTasks = createWorkspaceTaskStore(hubspot);
export const getWorkspaceTask = workspaceTasks.get;
