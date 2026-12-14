export type ManagerMode = "simulate" | "live";

// The server still authenticates the original session and validates the selected
// workspace. Regular SDR requests never carry a delegated role or owner.
export function repHeaders(owner:string,mode?:ManagerMode):Record<string,string> {
  return mode ? {"x-workspace-owner":owner,"x-workspace-mode":mode} : {};
}
