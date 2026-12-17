import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { replyDraft } from "../src/lib/draft-asks.ts";
import { draftTask } from "../src/lib/workspace-copy-ai.ts";

// Exercise the actual system message, schema overrides, cache and local assembly.
async function preview(t, lang, scenario, fragments) {
  const dir = await mkdtemp(join(tmpdir(), "worklist-prompt-"));
  const env = {
    DEMO_MODE: "false", OPENAI_API_KEY: "mock", OPENAI_MODEL: "gpt-6-luna",
    OPENAI_STATE_PATH: join(dir, "usage.json"), OPENAI_DAILY_LIMIT: "1", OPENAI_WORKSPACE_DAILY_LIMIT: "1",
  };
  const original = Object.keys(env).map(key => [key, process.env[key]]);
  t.after(async () => {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  });
  Object.assign(process.env, env);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify(fragments) } }],
  }));
  const task = {
    firstName: "", country: "SA", company: "Example", domain: "example.invalid", title: "Recruitment",
    doNotContact: false, status: "NOT_STARTED", context: "private note", ...scenario,
  };
  const result = await draftTask(task, lang, false);
  const replay = await draftTask(task, lang, false);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(replay.cached, true);
  assert.deepEqual(replay.draft, result.draft);
  assert.deepEqual(replay.questions, { email: fragments.emailQuestion, linkedin: fragments.linkedinQuestion });
  const draft = replyDraft(task, lang, result.draft, result.questions);
  assert.equal(draft.subject, fragments.subject);
  assert.equal(draft.email.split("\n\n")[1], fragments.setting);
  for (const channel of ["email", "linkedin", "whatsapp"]) {
    assert.equal(draft[channel].match(/[؟?]/gu)?.length, 1, channel);
    if (channel !== "whatsapp") assert.ok(draft[channel].includes(fragments[channel + "Question"]));
    if (channel !== "email") assert.ok(draft[channel].includes(fragments[channel]));
  }
  const body = fetch.mock.calls[0].arguments[1].body;
  assert.doesNotMatch(body, /private note/);
  const { messages, response_format } = JSON.parse(body);
  const schema = response_format.json_schema.schema;
  assert.deepEqual(schema.required.toSorted(), Object.keys(fragments).sort());
  return { system: messages[0].content, input: JSON.parse(messages[1].content), fields: schema.properties };
}

test("Arabic follow-up uses a natural preview, a single easy choice and the hiring team's role on WhatsApp", async t => {
  const { system, fields, input } = await preview(t, "ar", { owner: "marita", caseId: "graduates", kind: "followup" }, {
    subject: "دعوة مقابلة واحدة للخريج",
    setting: "فريقين يبغون يقابلون نفس الخريج في نفس الأسبوع.",
    observed: "الفريق الأول حدّد الموعد المناسب له.",
    nextCheck: "منسق البرنامج ينتظر تأكيد الفريق الثاني قبل إرسال الدعوة.",
    call: "لو فريقين اختاروا نفس الخريج، تفيدكم مقابلة مشتركة؟",
    whatsapp: "فريقين ممكن يرسلون للخريج دعوتين في نفس الوقت.",
    linkedin: "مقابلة مشتركة ممكن توفّر على الخريج مشوار ثاني.",
    emailQuestion: "يفيدكم ظهور الموعد المقترح في ملف الخريج؟",
    linkedinQuestion: "تفضّلون مقابلة الخريج مع الفريقين سوا؟",
  });
  assert.equal(input.signal, "follow_up");
  assert.match(system, /سعودي مهني/);
  assert.match(system, /من غير ذكر السجل/);
  assert.match(system, /بنعم أو لا/);
  assert.match(system, /واتساب.*فريق التوظيف/);
  assert.doesNotMatch(system, /واتساب ملاحظة عن مرشح/);
  assert.match(fields.setting.description, /معاينة.*العنوان/);
  assert.match(fields.subject.description, /مقابلة.*استعجال/);
});

test("English first touch adds context to the subject in the preview and opens each chat independently", async t => {
  const { system, fields, input } = await preview(t, "en", { owner: "daniel", caseId: "refund" }, {
    subject: "Refund timing in a support interview",
    setting: "A bilingual applicant gets a refund request before the bank confirms.",
    firstAnswer: "I’ll update you today, even if the bank hasn’t replied.",
    secondAnswer: "I’ll call as soon as the bank confirms.",
    call: "Would screening catch a change in a bilingual applicant’s refund promise?",
    whatsapp: "A support applicant offers a refund update before the bank confirms.",
    linkedin: "A fluent support applicant can change the refund update between languages.",
    emailQuestion: "Would you check refund timing before or during the interview?",
    linkedinQuestion: "Does a refund promise belong in a language review?",
  });
  assert.equal(input.signal, "first_touch");
  assert.match(system, /yes or no/);
  assert.match(system, /prior contact/);
  assert.match(fields.subject.description, /interview.*urgency/);
  assert.match(fields.setting.description, /inbox preview.*subject/);
  assert.match(fields.whatsapp.description, /app adds/i);
  assert.match(fields.linkedin.description, /standalone/i);
  assert.match(fields.secondAnswer.description, /same applicant/i);
});
