import type { ExampleId } from "./conversation-examples.ts";

export const replyKinds = ["unknown", "example", "price", "process", "need", "meeting", "declined"] as const;
export type ReplyKind = (typeof replyKinds)[number];
export type ReplyEvidence = {
  value: ReplyKind;
  revision: number;
  pack?: { example: ExampleId; language: "en" | "ar" };
  channel: "email" | "whatsapp" | "linkedin";
};
export const replyLabels: Record<ReplyKind, string> = {
  unknown: "Unlabelled", example: "Example only", price: "Price only", process: "Described process",
  need: "Named a need", meeting: "Asked to meet", declined: "Declined",
};
export function emptyEvidence(): Record<ReplyKind, number> {
  return {unknown: 0, example: 0, price: 0, process: 0, need: 0, meeting: 0, declined: 0};
}

// A restricted response has to be reviewed before any invitation.
export function invitationHeld(value?: ReplyKind) {
  return reviewHold(value) || value === "example";
}


export function reviewHold(value?:ReplyKind) {
  return value === "declined" || value === "price";
}
