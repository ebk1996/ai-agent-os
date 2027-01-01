import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.mjs";

const env={ADMIN_TOKEN:"unit-test-token",DB:{prepare(){return {all:async()=>({results:[]})}}},ASSETS:{fetch:async()=>new Response("asset")}};
test("Worker health endpoint is public and identifies the runtime",async()=>{
 const response=await worker.fetch(new Request("https://ai-agent-os.novacode.win/health"),env,{});
 assert.equal(response.status,200);const data=await response.json();assert.equal(data.ok,true);assert.equal(data.runtime,"cloudflare-workers");
});
test("agent and task state is never public without an admin token",async()=>{
 const response=await worker.fetch(new Request("https://ai-agent-os.novacode.win/api/state"),{...env,ADMIN_TOKEN:""},{});assert.equal(response.status,503);
 const wrong=await worker.fetch(new Request("https://ai-agent-os.novacode.win/api/state"),env,{});assert.equal(wrong.status,401);
});
test("authenticated state reads return bounded empty state",async()=>{
 const response=await worker.fetch(new Request("https://ai-agent-os.novacode.win/api/state",{headers:{authorization:"Bearer unit-test-token"}}),env,{});
 assert.equal(response.status,200);const data=await response.json();assert.deepEqual(data.agents,[]);assert.deepEqual(data.tasks,[]);assert.deepEqual(data.audit,[]);
});
