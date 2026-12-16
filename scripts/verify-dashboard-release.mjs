import {setTimeout as wait} from "node:timers/promises";
import {pathToFileURL} from "node:url";

// A failed external connection is not evidence that the project needs a restart.
// The Actions job that calls this probe has no Hostinger credentials.
export async function verifyRelease(sha,{request=fetch,sleep=wait,attempts=8,log=console.log}={}){
  if(!/^[a-f0-9]{40}$/.test(sha))throw Error("Invalid deployment revision");
  for(let attempt=1;attempt<=attempts;attempt++){
    const url=new URL("https://sdr.dashboardtalentera.tech/api/health");
    url.searchParams.set("deploy",sha);
    url.searchParams.set("attempt",String(attempt));
    url.searchParams.set("ts",String(Date.now()));
    let report="connection unavailable";
    try{
      const response=await request(url.href,{
        method:"GET",redirect:"error",headers:{"Cache-Control":"no-cache"},signal:AbortSignal.timeout(11000)
      });
      report="HTTP "+response.status;
      if(response.status===200){
        report="invalid health response";
        const health=await response.json();
        if(health?.status==="ok"&&health.service==="sdr-project"&&health.buildRef===sha){
          log("Public HTTPS verified the healthy release "+sha);
          return true;
        }
        report=health?.buildRef===sha?"release not ready":"expected revision not observed";
      }
    }catch{
      // Never echo response bodies, redirect URLs or network error details here.
    }
    log("Public check "+attempt+"/"+attempts+" · "+report);
    if(attempt<attempts)await sleep(5000);
  }
  return false;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!await verifyRelease(process.env.DEPLOY_SHA)){
    console.error("::error::Could not verify the exact public release. Retry the failed checks without redeploying the workspace.");
    process.exitCode=1;
  }
}
