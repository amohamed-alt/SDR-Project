import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

test("legacy Marita queue remains readable and both retired POSTs reject even well-formed selections", async () => {
  let reads = 0;
  let getQueue;
  const adapters = {
    "next/server": { NextResponse: Response },
    "@/lib/marita-priority": { getMaritaPriorityQueue(refresh) {
      assert.equal(refresh, true);
      reads++;
      return { summary: {}, companies: [{ companyId: "87", callableTaskCount: 1 }] };
    } },
    "@/lib/marita-phone-first-priority": {
      getMaritaPhoneFirstPriority: () => ({ companies: [], companyCount: 0, taskCount: 0 }),
      mergeMaritaPriorityCompanies: companies => companies,
    },
  };
  for (const path of ["route.ts", "transfer-to-daniel/route.ts"]) {
    const source = readFileSync("src/app/api/marita-priority/" + path, "utf8");
    const code = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const exports = {};
    vm.runInNewContext(code, { exports, require: id => adapters[id], Response });
    if (path === "route.ts") getQueue = exports.GET;
    const res = await exports.POST(new Request("https://example.invalid", {
      method: "POST", body: JSON.stringify({ taskIds: ["77"], dueDate: "2099-01-02", dueTime:"09:00" }),
    }));
    assert.equal(res.status, 410);
    assert.equal((await res.json()).workspace, "/?signin=manager");
  }
  assert.equal(reads, 0);
  const response = await getQueue({ nextUrl: new URL("https://example.invalid/?refresh=1") });
  assert.equal(reads, 1);
  assert.equal((await response.json()).companies[0].companyId, "87");

  const ui = readFileSync("src/components/MaritaPriorityQueue.tsx", "utf8");
  assert.match(ui, /href="\/\?signin=manager"/);
  assert.doesNotMatch(ui, /transfer-to-daniel|method:\s*["']POST|Move selected tasks|selectedTaskIds/);
});
