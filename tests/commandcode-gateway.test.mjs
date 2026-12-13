import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("OpenAI gateway coalesces duplicate requests, tracks costs and fails closed", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "openai-gateway-"));
  const stateFile = join(dir, "state.json");
  const overrides = {
    OPENAI_API_KEY: "sk-test-" + "synthetic".repeat(5),
    OPENAI_MODEL: "",
    OPENAI_DEEP_MODEL: "",
    OPENAI_GATEWAY_STATE_PATH: stateFile,
    OPENAI_FAST_DAILY_LIMIT: "1",
    OPENAI_DEEP_DAILY_LIMIT: "2",
    OPENAI_DEEP_MAX_OUTPUT_TOKENS: "300",
    OPENAI_FAST_MAX_OUTPUT_TOKENS: "200",
    OPENAI_MAX_INPUT_CHARS: "1000",
    OPENAI_CUSTOM_INPUT_USD_PER_M: "",
    OPENAI_CUSTOM_OUTPUT_USD_PER_M: "",
    COMMANDCODE_API: "retired-fixture",
    COMMANDCODE_API_KEY: "retired-fixture",
  };
  const original = Object.fromEntries(Object.keys(overrides).map(name => [name, process.env[name]]));
  t.after(async () => {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(dir, { recursive: true, force: true });
  });
  Object.assign(process.env, overrides);

  const requests = [];
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    assert.ok(new Headers(init.headers).get("authorization") === "Bearer " + overrides.OPENAI_API_KEY);
    const body = JSON.parse(init.body);
    requests.push(body);
    assert.equal(body.model, "gpt-6-luna");
    assert.equal(body.store, false);
    assert.equal(body.reasoning_effort, "none");
    assert.equal(body.tools, undefined);
    assert.equal(body.max_tokens, undefined);
    if (requests.length === 2) return Response.json({ error: { message: "private upstream data" } }, { status: 401 });
    return Response.json({
      model: "gpt-6-luna",
      choices: [{ finish_reason: "stop", message: { content: "اختبار رسالة سعودية" } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    });
  });
  const { commandCodeCompletion, getCommandCodeStatus, estimateCommandCodeCostUsd } =
    await import("../src/lib/commandcode-gateway.ts");

  const input = { cacheKey: "fixture", system: "Use supplied evidence", user: "شركة اختبار", maxOutputTokens: 5000 };
  await assert.rejects(commandCodeCompletion({ ...input, serverTools: [{ type: "web_search" }] }), /does not provide native web/);
  await assert.rejects(commandCodeCompletion({ ...input, forceServerTool: true }), /does not provide native web/);
  assert.equal(mock.mock.callCount(), 0);
  const [first, duplicate] = await Promise.all([commandCodeCompletion(input), commandCodeCompletion(input)]);
  assert.equal(first.cached, false);
  assert.deepEqual(duplicate, first);
  assert.equal(first.usage.estimatedCostUsd, 0.0000035);
  assert.equal(first.usage.reportedCostUsd, null);
  assert.equal(estimateCommandCodeCostUsd(first.model, 1_000_000, 1_000_000), 0.6);
  assert.equal(requests[0].max_completion_tokens, 200);
  assert.equal((await commandCodeCompletion(input)).cached, true);
  assert.equal(mock.mock.callCount(), 1);
  const status = await getCommandCodeStatus();
  assert.equal(status.provider, "openai");
  assert.equal(status.configured, true);
  assert.equal(status.today.fastRequests, 1);
  assert.equal(status.today.promptTokens, 10);
  assert.equal(status.today.completionTokens, 5);
  assert.equal(status.cacheEntries, 1);
  assert.ok(!JSON.stringify(status).includes(overrides.OPENAI_API_KEY));
  assert.ok(!(await readFile(stateFile, "utf8")).includes(overrides.OPENAI_API_KEY));

  await assert.rejects(commandCodeCompletion({ ...input, user: "شركة أخرى" }), /daily safety limit/);
  await assert.rejects(commandCodeCompletion({ ...input, json: true }), /daily safety limit/);
  const deep = { ...input, mode: "deep", system: "x".repeat(1200), user: "a".repeat(1200) };
  await assert.rejects(commandCodeCompletion(deep), e => e.message.includes("HTTP 401") && !e.message.includes("private upstream data"));
  assert.equal((await getCommandCodeStatus()).today.deepRequests, 1);
  assert.equal((await commandCodeCompletion(deep)).cached, false);
  assert.equal(mock.mock.callCount(), 3);
  assert.equal(requests[2].max_completion_tokens, 300);
  assert.ok(requests[2].messages.reduce((n, msg) => n + msg.content.length, 0) <= 1000);

  delete process.env.OPENAI_API_KEY;
  assert.equal((await getCommandCodeStatus()).configured, false);
  await assert.rejects(commandCodeCompletion(input), /not configured/);
  process.env.OPENAI_API_KEY = overrides.OPENAI_API_KEY;
  for (const broken of ["broken", "{}", '{"version":1,"fastRequests":-1}']) {
    await writeFile(stateFile, broken);
    await assert.rejects(commandCodeCompletion(input), /usage storage is unavailable/);
  }
  assert.equal(mock.mock.callCount(), 3);
});

test("production no longer injects the retired gateway and runtime strips its legacy keys", async () => {
  for (const path of ["docker-compose.yml", ".github/workflows/deploy-hostinger.yml", ".env.example"]) {
    assert.doesNotMatch(await readFile(path, "utf8"), /OPENROUTER/);
  }
  const entry = await readFile("docker/sdr-entrypoint.sh", "utf8");
  assert.match(entry, /OPENROUTER_/);
  assert.doesNotMatch(entry, /DEPLOY_OPENROUTER/);
  const hiring = await readFile("src/lib/hiring-verification.ts", "utf8");
  assert.doesNotMatch(hiring, /Completion\(/);
  assert.match(hiring, /ambiguous and stale roles are excluded/);
});
