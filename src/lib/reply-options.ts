export const replyKinds = ["unknown", "example", "process", "need", "meeting", "declined"] as const;
export type ReplyKind = (typeof replyKinds)[number];
export type ReplyEvidence = {
  value: ReplyKind;
  revision: number;
  channel: "email" | "whatsapp" | "linkedin";
};
export const replyLabels: Record<ReplyKind, string> = {
  unknown: "Unlabelled", example: "Example only", process: "Described process",
  need: "Named a need", meeting: "Asked to meet", declined: "Declined",
};
export function emptyEvidence(): Record<ReplyKind, number> {
  return {unknown: 0, example: 0, process: 0, need: 0, meeting: 0, declined: 0};
}
