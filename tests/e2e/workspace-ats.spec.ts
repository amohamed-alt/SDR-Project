import { test, expect } from "@playwright/test";

for (const status of ["preview", "protected", "insufficient"] as const) {
  test("manager ATS search shows safe, scoped evidence in simulation · " + status, async ({ page }) => {
    const ats = { vendor: "", status: "", careerUrl: "", evidenceUrl: "", linked: true };
    const task = { id: "17", companyId: "8", contactId:"33", doNotContact:false, status:"NOT_STARTED", owner: "daniel", company: "Example", firstName: "Sam", subject: "Call",
      domain: "example.org", country: "Kuwait", type: "CALL", phone: "+96500000000", due: new Date(Date.now()-3600000).toISOString(), ats };
    const careerUrl = "https://career2.successfactors.eu/career?company=TestEmployer&site=VjItMjA";
    const vendor = "SAP SuccessFactors";
    const result = status === "insufficient" ? {
      kind: "inconclusive", vendor: "", careerUrl: "", evidenceUrl: "https://example.org/?tracking=hidden"
    } : {
      kind: "vendor", vendor, careerUrl, evidenceUrl: careerUrl + "&tracking=hidden", reason: "Official hiring portal."
    };
    const info = status === "preview" ? { ...ats, vendor, careerUrl, evidenceUrl: result.evidenceUrl }
      : status === "protected" ? { ...ats, vendor: "Lever", evidenceUrl: "javascript:alert(1)" } : ats;
    const posts: string[] = [];
    await page.route("**/api/**", route => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (req.method() !== "GET") posts.push(path);
      if (path.endsWith("/session")) return route.fulfill({ json: { actor: "manager", managerName:"Abdullah", ai: true } });
      if (path.endsWith("/tasks")) return route.fulfill({ json: { tasks: [task], owner: task.owner, total: 1, after:null } });
      if (path.endsWith("/ats")) {
        expect(req.headers()["x-workspace-mode"]).toBe("simulate");
        expect(req.headers()["x-workspace-owner"]).toBe(task.owner);
        return route.fulfill({ json: { status, result, info } });
      }
      return route.fulfill({ json: { items: [] } });
    });
    await page.goto("/worklist?rep=daniel&signin=manager");
    await page.getByRole("button",{name:"Preview without writes"}).click();
    await page.getByRole("button",{name:"View Sam"}).click();
    await page.getByRole("button",{name:"Contact tools"}).click();
    const panel = page.getByRole("region", { name: "Company hiring tools" });
    await expect(panel.getByRole("button",{name:"Search ATS & save"})).toHaveCount(0);
    await expect(panel).toContainText("Real search");
    await expect(panel).toContainText("Open live worklist");
    await panel.getByRole("button", { name: "Search ATS" }).click();
    const links = panel.getByRole("link");
    await expect(links).toHaveCount(1);
    await expect(links).toHaveAttribute("target", "_blank");
    await expect(links).toHaveAttribute("rel", "noopener noreferrer");
    await expect(links).toHaveAttribute("href", status === "insufficient" ? "https://example.org/" : careerUrl);
    if (status === "insufficient") {
      await expect(panel).toContainText("Unverified");
      await expect(panel).toContainText("pages checked");
      await expect(panel).not.toContainText("Not found");
    } else {
      await expect(panel).toContainText(vendor);
      if (status === "protected") {
        await expect(panel).toContainText("HubSpot ATS · Lever");
        await expect(panel).toContainText("Search result · SAP SuccessFactors");
      } else await expect(panel).toContainText("HubSpot is unchanged");
    }
    await page.setViewportSize({ width: 375, height: 810 });
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(posts).toEqual(["/api/workspace/ats"]);
  });
}

test("the rep sees the linked company, requests one ATS lookup and gets a verified update without a Save step", async ({ page }) => {
  const ats = { vendor: "", status: "", careerUrl: "", evidenceUrl: "", linked: true };
  const task = { id: "17", companyId: "8", contactId:"33", doNotContact:false, status:"NOT_STARTED", owner: "daniel", company: "Example", firstName: "Sam", subject: "Call",
    domain: "example.org", country: "Saudi Arabia", type: "CALL", phone: "+966500000001", due: new Date(Date.now()-3600000).toISOString(), ats };
  let lookups = 0;
  await page.route("**/api/workspace/**", route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path.endsWith("/session")) return route.fulfill({ json: { actor: task.owner, ai: true } });
    if (path.endsWith("/tasks")) return route.fulfill({ json: { tasks: [task], owner: task.owner, total: 1, after:null } });
    if (path.endsWith("/ats")) {
      lookups++;
      expect(req.method()).toBe("POST");
      expect(req.postDataJSON()).toEqual({ taskId: task.id, companyId: task.companyId, action: "search" });
      return route.fulfill({ json: {
        status: "saved", result: { reason: "Official careers page links to Lever." },
        info: { ...ats, vendor: "Lever", careerUrl: "https://example.org/careers", evidenceUrl: "https://jobs.lever.co/example" },
      } });
    }
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/worklist");
  await page.getByRole("button",{name:"View Sam"}).click();
  await page.getByRole("button",{name:"Contact tools"}).click();
  const panel = page.getByRole("region", { name: "Company hiring tools" });
  await expect(panel).toContainText("auto-save");
  expect(lookups).toBe(0);
  await panel.getByRole("button", { name: "Search ATS" }).click();
  await expect(panel).toContainText("Saved and verified in HubSpot.");
  await expect(panel.getByRole("link", { name: "Careers" })).toHaveAttribute("href", "https://example.org/careers");
  await expect(panel.getByRole("link", { name: "Evidence" })).toHaveAttribute("href", "https://jobs.lever.co/example");
  await expect(panel.getByRole("button")).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 810 });
  await expect(panel.getByRole("link", { name: "Careers" })).toBeVisible();
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(lookups).toBe(1);
});
