import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("health, guarded agent creation and approval-gated tasks", async t => {
  const data=await mkdtemp(join(tmpdir(),"nova-agent-os-"));
  const port=18000+Math.floor(Math.random()*1000);
  const child=spawn(process.execPath,["server.mjs"],{env:{...process.env,PORT:String(port),DATA_DIR:data,ADMIN_TOKEN:"test-secret"},stdio:"ignore"});
  const base="http://127.0.0.1:"+port;
  t.after(async()=>{child.kill("SIGTERM");await rm(data,{recursive:true,force:true})});
  let ready=false;
  for(let i=0;i<40;i++){try{const r=await fetch(base+"/health");if(r.ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,100))}
  assert.equal(ready,true,"server should start");
  assert.equal((await (await fetch(base+"/health")).json()).ok,true);
  assert.equal((await fetch(base+"/api/agents",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Blocked"})})).status,401);
  const headers={"content-type":"application/json",authorization:"Bearer test-secret"};
  const created=await fetch(base+"/api/agents",{method:"POST",headers,body:JSON.stringify({name:"Test agent",instructions:"Be precise"})});
  assert.equal(created.status,201);
  const agent=(await created.json()).agent;
  const queued=await fetch(base+"/api/tasks",{method:"POST",headers,body:JSON.stringify({agentId:agent.id,prompt:"Summarize a test"})});
  assert.equal(queued.status,201);
  const task=(await queued.json()).task;
  assert.equal(task.status,"awaiting_approval");
  assert.equal((await fetch(base+"/api/tasks/"+task.id+"/run",{method:"POST",headers})).status,409);
  const approved=await fetch(base+"/api/tasks/"+task.id+"/approve",{method:"POST",headers});
  assert.equal((await approved.json()).task.status,"approved");
});
