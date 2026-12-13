// Low latency SDR copy uses direct generation. Older non-reasoning models
// reject reasoning_effort, so omit the field for those configurations.
export function openAIModelOptions(model: string) {
  return /^gpt-(?:6|5\.[1-9])(?:[-.]|$)/.test(model)
    ? { reasoning_effort: "none" as const }
    : {};
}
