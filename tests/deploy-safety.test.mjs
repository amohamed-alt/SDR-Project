import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { load } from "js-yaml";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const exists = async (path) => access(new URL(`../${path}`, import.meta.url)).then(() => true).catch(() => false);

test("deployment build ref survives persistent runtime env loading", async () => {
  const entrypoint = await read("docker/sdr-entrypoint.sh");
  const snapshot = entrypoint.indexOf('DEPLOY_SDR_BUILD_REF="${SDR_BUILD_REF:-}"');
  const source = entrypoint.indexOf('. "$RUNTIME_ENV_FILE"');
  const restore = entrypoint.indexOf('restore_if_set SDR_BUILD_REF "$DEPLOY_SDR_BUILD_REF"');
  const exported = entrypoint.indexOf('export SDR_BUILD_REF="${SDR_BUILD_REF:-unknown}"');

  assert.ok(snapshot >= 0, "deployment build ref must be snapshotted");
  assert.ok(source > snapshot, "persistent env must load after deployment snapshot");
  assert.ok(restore > source, "deployment build ref must be restored after persistent env");
  assert.ok(exported > restore, "restored build ref must be exported to Next.js");
});

test("retired outreach vendor env cannot survive runtime migration", async () => {
  const compose = await read("docker-compose.yml");
  const deploy = await read(".github/workflows/deploy-hostinger.yml");
  const envExample = await read(".env.example");
  const entrypoint = await read("docker/sdr-entrypoint.sh");

  for (const productionSurface of [compose, deploy, envExample]) {
    assert.doesNotMatch(productionSurface, /SMARTLEAD_API_KEY|SMARTLEAD_AUTOPILOT_ENABLED|PRIMEFORGE_API_KEY|PRIME_FORGE_API_KEY/);
  }
  assert.match(entrypoint, /SMARTLEAD_/);
  assert.match(entrypoint, /PRIMEFORGE_/);
  assert.match(entrypoint, /unset "\$RETIRED_KEY"/);
  assert.match(compose, /sed -i -E/);
});

test("production compose is canonical, Traefik-only, and volume-safe", async () => {
  const compose = await read("docker-compose.yml");

  assert.equal(await exists("docker-compose.light.yml"), false);
  assert.doesNotMatch(compose, /127\.0\.0\.1:3010|3010:3000/);
  assert.match(compose, /expose:\s*\n\s*- "3000"/);
  assert.match(compose, /traefik_proxy:\s*\n\s*external: true\s*\n\s*name: n8n_default/);
  assert.match(compose, /traefik\.http\.routers\.sdr-dashboard\.service=sdr-dashboard/);
  assert.match(compose, /traefik\.http\.services\.sdr-dashboard\.loadbalancer\.healthcheck\.path=\/api\/health/);
  assert.match(compose, /socket\.create_connection\(\('127\.0\.0\.1',8000\),3\)/);
  assert.match(compose, /max-size: "10m"/);
  assert.match(compose, /max-file: "3"/);
  assert.match(compose, /sdr_postgres_data:/);
  assert.match(compose, /sdr_runtime_env:/);
  assert.doesNotMatch(compose, /volume prune|--volumes/);
});

test("Hostinger consumes the exact prebuilt GitHub release without an unsupported remote build",async()=>{
  const ref="a".repeat(40);
  const compose=load((await read("docker-compose.yml")).replaceAll("${SDR_BUILD_REF:?SDR_BUILD_REF is required}",ref));
  const services=compose.services;
  assert.ok(Object.values(services).every(s=>!s.build));
  const image="ghcr.io/amohamed-alt/sdr-project:";
  assert.equal(services["sdr-dashboard"].image,image+"web-"+ref);
  assert.equal(services["dashboard-cache-api"].image,image+"cache-"+ref);
  assert.equal(services["sdr-dashboard"].environment.SDR_BUILD_REF,ref);
  for(const name of ["maqsam-sync","sdr-dashboard","dashboard-cache-api"]){
    assert.equal(services[name].pull_policy,"missing");
    assert.equal(services[name].ports,undefined);
  }
});

test("publication builds clean tracked inputs and only grants package writes to the isolated image job",async()=>{
  const wf=load(await read(".github/workflows/deploy-hostinger.yml"));
  const images=wf.jobs.images;
  assert.equal(images.needs,"preflight");
  assert.deepEqual(images.permissions,{contents:"read",packages:"write"});
  assert.equal(wf.permissions.packages,undefined);
  assert.doesNotMatch(JSON.stringify(images),/secrets\.|HOSTINGER_|HUBSPOT_|OPEN_AI_API/);
  assert.equal(images.steps.find(x=>x.uses?.startsWith("actions/checkout@")).with["persist-credentials"],false);
  assert.match(wf.jobs.preflight.if,/github\.event\.workflow_run\.event == 'push'/);
  assert.match(wf.jobs.preflight.if,/github\.event\.workflow_run\.head_repository\.full_name == github\.repository/);
  const build=await read("scripts/release-images.sh");
  assert.match(build,/DOCKER_CONFIG="\$\(mktemp -d\)"\s+export DOCKER_CONFIG/);
  assert.ok(build.indexOf("export DOCKER_CONFIG") < build.indexOf("docker build"));
  assert.doesNotMatch(build,/docker login/);
  assert.match(build,/git archive "\$DEPLOY_SHA" -- Dockerfile/);
  assert.match(build,/\$DEPLOY_SHA:services\/dashboard-cache/);
  assert.doesNotMatch(build,/git archive "\$DEPLOY_SHA"\s*\||--build-arg|--secret|docker\.sock|\/root\/|--network host|\.env\.example/);
  assert.match(build,/--network none/);
  assert.match(build,/\/api\/health/);
  assert.match(build,/org\.opencontainers\.image\.revision/);
  assert.match(build,/git rev-parse HEAD/);
  assert.match(await read(".github/workflows/ci.yml"),/bash scripts\/release-images\.sh/);
  const steps=images.steps.map(s=>s.run||"").join("\n");
  assert.ok(steps.indexOf("bash scripts/release-images.sh")>=0&&steps.indexOf("docker login")>steps.indexOf("bash scripts/release-images.sh"));
  assert.match(steps,/--password-stdin/);
  assert.match(steps,/docker logout/);
  assert.match(steps,/docker push/);
});

test("missing images and a stale ref prevent a production mutation",async()=>{
  const raw=await read(".github/workflows/deploy-hostinger.yml");
  const wf=load(raw);
  const deploy=wf.jobs.deploy;
  assert.deepEqual(deploy.needs,["preflight","images"]);
  const checks=deploy.steps.findIndex(s=>s.run?.includes("docker pull"));
  const mutate=deploy.steps.findIndex(s=>s.run?.includes('"$VM/docker"'));
  assert.ok(checks>=0&&checks<mutate);
  const verify=deploy.steps[checks].run;
  assert.match(verify,/DOCKER_CONFIG=/);
  assert.match(verify,/org\.opencontainers\.image\.revision/);
  assert.ok(verify.includes("docker image inspect --format '{{.Id}}'"));
  assert.match(verify,/\$WEB_CONFIG/);
  assert.match(verify,/\$CACHE_CONFIG/);
  assert.doesNotMatch(verify,/docker login|secrets\.|GITHUB_TOKEN/);
  assert.match(raw,/github\.rest\.repos\.getBranch/);
  assert.ok(deploy.steps.slice(checks+1,mutate).some(s=>s.with?.script?.includes("github.rest.repos.getBranch")));
  for(const image of ["WEB","CACHE"]){
    assert.match(deploy.env[image+"_DIGEST"],/needs\.images\.outputs/);
    assert.ok(raw.includes("$"+image+"_DIGEST"));
  }
  assert.match(raw,/sha256:\[a-f0-9\]/);
  assert.doesNotMatch(deploy.steps[mutate].run,/jq '.*correlation_id,errors/);
});

test("Hostinger inline Compose payload fits the 8192 byte limit after revision pinning", async () => {
  const pinned = (await read("docker-compose.yml")).replaceAll("${SDR_BUILD_REF:?SDR_BUILD_REF is required}", "f".repeat(40));
  const pinnedImages = pinned.replace(/:(?:cache|web)-f{40}/g, "@sha256:" + "a".repeat(64));
  assert.equal(pinnedImages.match(/@sha256:/g)?.length,3);
  const payload = JSON.stringify(load(pinnedImages));
  const bytes = Buffer.byteLength(payload);
  assert.ok(bytes <= 8192, `Pinned Compose is ${bytes} bytes. Hostinger accepts at most 8192.`);
});

test("Hostinger receives the validated compose file with the release pinned before deployment", async () => {
  const workflow = await read(".github/workflows/deploy-hostinger.yml");
  assert.match(workflow, /ref: \$\{\{ env\.DEPLOY_SHA \}\}/);
  assert.ok(workflow.includes('sed \'s/\\${SDR_BUILD_REF:?SDR_BUILD_REF is required}/\'"$SDR_BUILD_REF"\'/g\' docker-compose.yml'));
  assert.match(workflow, /JSON\.generate\(YAML\.safe_load_file\(ARGV\.fetch\(0\), aliases: true\)\)/);
  assert.match(workflow, /wc -c <\/tmp\/sdr-compose-hostinger\.json\)" -le 8192/);
  assert.match(workflow, /-f \/tmp\/sdr-compose-hostinger\.json config --quiet/);
  assert.match(workflow, /--rawfile content \/tmp\/sdr-compose-hostinger\.json/);
  assert.doesNotMatch(workflow, /--arg content "\$CONTENT_URL"/);
});

test("Docker build persists npm and Next compilation caches", async () => {
  const dockerfile = await read("Dockerfile");
  assert.match(dockerfile, /# syntax=docker\/dockerfile:1\.7/);
  assert.match(dockerfile, /--mount=type=cache,id=sdr-npm-cache,target=\/root\/\.npm/);
  assert.match(dockerfile, /npm ci --prefer-offline --no-audit --no-fund/);
  assert.match(dockerfile, /--mount=type=cache,id=sdr-next-cache,target=\/app\/\.next\/cache/);
});

test("Maqsam worker reuses the application image instead of rebuilding it", async () => {
  const compose = await read("docker-compose.yml");
  const section = compose.slice(compose.indexOf("  maqsam-sync:"));
  const stack = load(compose).services;
  assert.equal(stack["maqsam-sync"].image, stack["sdr-dashboard"].image);
  assert.match(section, /pull_policy: missing/);
  assert.doesNotMatch(section, /\n\s+build:/);
});

test("Hostinger workflow rejects stale CI candidates, retries reads, and queues server-side Compose work", async () => {
  const workflow = await read(".github/workflows/deploy-hostinger.yml");

  assert.match(workflow, /preflight:/);
  assert.match(workflow, /github\.rest\.repos\.getBranch/);
  assert.match(workflow, /candidate !== branch\.commit\.sha/);
  assert.deepEqual(load(workflow).jobs.images.needs, "preflight");
  assert.match(workflow, /needs\.preflight\.outputs\.should_deploy == 'true'/);
  assert.match(workflow, /api_get\(\)/);
  assert.match(workflow, /Hostinger GET retry/);
  assert.match(workflow, /for LOCK_ATTEMPT in \$\(seq 1 60\)/);
  assert.match(workflow, /Hostinger Compose action active:/);
  assert.match(workflow, /Hostinger Compose action remained active after 5 minutes/);
});

test("deployment requires the exact Hostinger images and exact public build", async () => {
  const workflow = await read(".github/workflows/deploy-hostinger.yml");
  const health = await read("src/app/api/health/route.ts");

  assert.match(workflow, /read_core_state\(\)/);
  assert.match(workflow, /Hostinger gate \$\{ATTEMPT\}\/72/);
  assert.match(workflow, /ACTION_SUCCEEDED=false/);
  assert.match(workflow, /success\|completed\|done/);
  assert.match(workflow, /\[ "\$ACTION_SUCCEEDED" = true \] && \[ "\$CORE_TOTAL" -ge 4 \] && \[ "\$CORE_UP" -eq "\$CORE_TOTAL" \]/);
  assert.match(workflow, /Hostinger deployment verified by action success and 4\/4 core containers/);
  assert.equal(workflow.match(/--arg image "\$REGISTRY@\$WEB_DIGEST"/g)?.length,2);
  assert.equal(workflow.match(/--arg image "\$REGISTRY@\$CACHE_DIGEST"/g)?.length,2);
  assert.match(workflow, /docker\/\$PROJECT\/update/);
  assert.doesNotMatch(workflow, /docker\/\$PROJECT\/restart|route-refresh restart/);
  assert.match(workflow, /verify-dashboard-release\.mjs/);
  assert.match(workflow, /docker\/\$PROJECT\/start/);
  assert.match(workflow, /Hostinger deploy succeeded but core containers are not all Up/);
  assert.match(workflow, /public-advisory:/);
  assert.match(workflow, /Public advisory \$\{ATTEMPT\}\/3/);
  assert.match(workflow, /GitHub runner could not verify public 443/);
  assert.match(workflow, /Cache-Control: no-cache/);
  assert.match(workflow, /deploy=\$\{DEPLOY_SHA\}&advisory=\$\{ATTEMPT\}/);
  assert.doesNotMatch(workflow, /docker-compose\.light\.yml/);
  assert.match(workflow, /docker-compose\.yml/);
  assert.match(health, /no-store, max-age=0/);
});

test("CI cancels stale branch work and verifies test-only changes", async () => {
  const workflow = await read(".github/workflows/ci.yml");
  assert.match(workflow, /cancel-in-progress: true/);
  assert.match(workflow, /- 'tests\/\*\*'/);
  assert.match(workflow, /npm ci --prefer-offline --no-audit/);
  assert.match(workflow, /if: github\.event_name == 'pull_request'/);
  assert.match(workflow, /Production build/);
  assert.match(workflow, /Validate production compose/);
});

test("acquisition bootstrap retries transient people-scan gateway failures", async () => {
  const workflow = await read(".github/workflows/acquisition-bootstrap.yml");

  assert.match(workflow, /for ATTEMPT in 1 2 3 4 5/);
  assert.match(workflow, /\^\(408\|429\|5\[0-9\]\[0-9\]\)\$/);
  assert.match(workflow, /retrying/);
  assert.match(workflow, /ATTEMPT \* 5/);
});

test("production coverage smoke authenticates protected acquisition reads", async () => {
  const workflow = await read(".github/workflows/coverage-production-smoke.yml");
  assert.match(workflow, /OWNER_TOKEN: \$\{\{ secrets\.ACQUISITION_OWNER_TOKEN \|\| secrets\.SDR_ADMIN_PASSWORD \|\| secrets\.DASHBOARD_PASSWORD \}\}/);
  assert.match(workflow, /Validate production smoke credential/);
  assert.equal((workflow.match(/x-acquisition-owner-token: \$OWNER_TOKEN/g) || []).length, 2);
});

test("today task queue and full task drawer expose WhatsApp for associated contacts", async () => {
  const workspace = await read("src/components/MaritaWorkspace.tsx");
  const drawer = await read("src/components/DashboardRecordColumns.tsx");

  assert.match(workspace, /function TaskQueueItem/);
  assert.match(workspace, /row\.relatedContactId && row\.relatedContactHasPhone && <WhatsAppQuickAction contactId=\{row\.relatedContactId\}/);
  assert.match(drawer, /row\.type === "Task" && row\.relatedContactId && row\.relatedContactHasPhone && <WhatsAppQuickAction contactId=\{row\.relatedContactId\}/);
});

test("public production keeps browser Basic Auth off and protects admin tools in-app", async () => {
  const proxy = await read("src/proxy.ts");
  const acquisition = await read("src/app/api/acquisition/route.ts");
  const workflow = await read(".github/workflows/deploy-hostinger.yml");
  const adminAuth = await read("src/lib/sdr-admin-auth.ts");
  const adminRoute = await read("src/app/api/sdr-admin/route.ts");

  assert.match(proxy, /dashboardAuthResponse/);
  assert.doesNotMatch(acquisition, /OWNER_PIN_SHA256|e0f05da9/);
  assert.match(workflow, /DISABLE_AUTH=true/);
  assert.doesNotMatch(workflow, /--user\s+"\$\{DASHBOARD_USERNAME\}:\$\{DASHBOARD_PASSWORD\}"/);
  assert.match(adminAuth, /return clean\(process\.env\.SDR_ADMIN_PASSWORD \|\| process\.env\.DASHBOARD_PASSWORD/);
  assert.match(adminRoute, /configured: sdrAdminConfigured\(\)/);
  assert.match(adminRoute, /validateSdrAdminPassword/);
});

test("HubSpot association reads prefer the stable v4 endpoint with a versioned fallback", async () => {
  const hubspot = await read("src/lib/hubspot.ts");
  const stable = hubspot.indexOf("/crm/v4/associations/${fromObjectType}/${toObjectType}/batch/read");
  const fallback = hubspot.indexOf("/crm/associations/2026-03/${fromObjectType}/${toObjectType}/batch/read");
  assert.ok(stable >= 0);
  assert.ok(fallback > stable);
});

test("a failed public check is separately rerunnable without Hostinger changes or protected requests",async()=>{
  const doc=load(await read(".github/workflows/deploy-hostinger.yml"));
  const verify=doc.jobs["verify-live"];
  assert.deepEqual(verify.needs,["preflight","deploy"]);
  assert.match(verify.if,/needs\.deploy\.result == 'success'/);
  assert.equal(verify.env.DEPLOY_SHA,"${{ needs.preflight.outputs.deploy_sha }}");
  assert.doesNotMatch(JSON.stringify(verify),/HOSTINGER_API|docker\/\$PROJECT|restart|docker compose|OPENAI_API_KEY|OPEN_AI_API|ghcr\.io/);
  const probe=verify.steps.findIndex(s=>s.run?.includes("verify-dashboard-release.mjs"));
  const smoke=verify.steps.findIndex(s=>s.run?.includes("commandcode-live-smoke.mjs"));
  const mark=verify.steps.findIndex(s=>s.name==="Mark deployment successful");
  assert.ok(probe>0&&smoke>probe&&mark>smoke);
  assert.equal(verify.steps[probe].env,undefined);
  assert.equal(verify.steps[probe]["continue-on-error"],undefined);
  assert.equal(verify.steps[smoke]["continue-on-error"],undefined);
  assert.equal(verify.steps[mark].if,"success()");
  const host=JSON.stringify(doc.jobs.deploy);
  assert.match(host,/OPENAI_API_KEY/);
  assert.match(host,/OPENAI_MODEL/);
  assert.equal(verify.steps.filter(s=>s.env?.ACQUISITION_OWNER_TOKEN).length,1);
  assert.doesNotMatch(host,/Mark deployment successful|commandcode-live-smoke|verify-dashboard-release/);
  assert.match(host,/Mark deployment failed/);
  assert.ok(doc.jobs["public-advisory"].needs.includes("verify-live"));
});

test("release health rejects an unreachable server, old revision, invalid JSON and a non-healthy exact response",async()=>{
  const {verifyRelease}=await import("../scripts/verify-dashboard-release.mjs");
  const sha="a".repeat(40),older="b".repeat(40);
  const response=(buildRef=sha,status="ok",code=200)=>new Response(JSON.stringify({buildRef,status,service:"sdr-project"}),{status:code});
  let requests=[],messages=[];
  const opts={sleep:async()=>{},log:l=>messages.push(l),attempts:3};
  for(const result of [()=>{throw Error("do not print network detail")},()=>response(older),()=>response(sha,"degraded"),
    ()=>response(sha,"ok",503),()=>new Response(JSON.stringify({buildRef:sha,status:"ok",service:"other"})),()=>new Response("upstream detail"),()=>new Response("moved",{status:302})]){
    let i=0;
    assert.equal(await verifyRelease(sha,{...opts,request:async(url,init)=>{i++;requests.push([url,init]);return result();}}),false);
    assert.equal(i,3);
  }
  let attempts=0;
  assert.equal(await verifyRelease(sha,{...opts,request:async()=>++attempts===1?response(older):response()}),true);
  assert.equal(attempts,2);
  assert.equal(messages.join("").includes("detail"),false);
  assert.ok(requests.length>0);
  for(const [url,init] of requests){
    const parsed=new URL(url);
    assert.equal(parsed.origin,"https://sdr.dashboardtalentera.tech");
    assert.equal(parsed.pathname,"/api/health");
    assert.equal(parsed.searchParams.get("deploy"),sha);
    assert.equal(init.method,"GET");
    assert.equal(init.redirect,"error");
    assert.ok(init.signal instanceof AbortSignal);
    assert.deepEqual(init.headers,{"Cache-Control":"no-cache"});
  }
  await assert.rejects(verifyRelease("../"+sha,opts),/revision/);
});
