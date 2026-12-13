export const MAQSAM_CALLS_API = "https://api.mq.maqsam.com/v3/calls";
export const MAQSAM_AGENT_DEFAULTS = Object.freeze({ marita: "m.chedid@bayt.net", daniel: "d.beaini@bayt.net" });

// Used only by server callers. Keep credential precedence identical for sync and calls.
export function maqsamAuthorization(basic, key, secret) {
  if (basic) return basic.toLowerCase().startsWith("basic ") ? basic : "Basic " + basic;
  return key && secret ? "Basic " + Buffer.from(key + ":" + secret).toString("base64") : "";
}

export function maqsamAgentKey(agent, identities = {}) {
  const email = String(agent?.email ?? agent?.agentEmail ?? "").trim().toLowerCase();
  const name = String(agent?.name ?? agent?.agentName ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const maritaEmail = String(identities.maritaEmail || MAQSAM_AGENT_DEFAULTS.marita).toLowerCase();
  const danielEmail = String(identities.danielEmail || MAQSAM_AGENT_DEFAULTS.daniel).toLowerCase();
  if (email && email === maritaEmail) return "marita";
  if (email && danielEmail && email === danielEmail) return "daniel";
  if (name === "marita chedid") return "marita";
  if (name === "daniel beaini") return "daniel";
  return "unknown";
}

export function isCompletedMaqsamCall(record) {
  return ["completed", "serviced", "answered", "connected", "finished", "done"].includes(String(record.state ?? "").trim().toLowerCase());
}
