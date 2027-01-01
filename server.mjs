import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const dataDir = process.env.DATA_DIR || join(root, "data");
const stateFile = join(dataDir, "state.json");
const port = Number(process.env.PORT || 8080);
const maxBody = 64 * 1024;
const mime = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".svg":"image/svg+xml" };
let state = { agents: [], tasks: [], audit: [] };
let writeQueue = Promise.resolve();

async function loadState() {
  try { state = { ...state, ...JSON.parse(await readFile(stateFile, "utf8")) }; }
  catch (e) { if (e.code !== "ENOENT") throw e; }
  await mkdir(dataDir, { recursive: true });
}
function persist() {
  const snapshot = JSON.stringify(state, null, 2);
  writeQueue = writeQueue.then(() => writeFile(stateFile, snapshot, { mode: 0o600 }));
  return writeQueue;
}
function audit(type, detail) {
  state.audit.unshift({ id: randomUUID(), type, detail, at: new Date().toISOString() });
  state.audit = state.audit.slice(0, 100);
}
function authorized(req) {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected) return false;
  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(supplied), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
function send(res, status, data, headers={}) {
  res.writeHead(status, { "content-type":"application/json; charset=utf-8", "cache-control":"no-store", "x-content-type-options":"nosniff", ...headers });
  res.end(JSON.stringify(data));
}
async function body(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > maxBody) throw Object.assign(new Error("Request body too large"), { status:413 });
  }
  try { return raw ? JSON.parse(raw) : {}; }
  catch { throw Object.assign(new Error("Invalid JSON"), { status:400 }); }
}
const clean = (v, max=4000) => typeof v === "string" ? v.trim().slice(0,max) : "";
function publicState() {
  return { agents:state.agents, tasks:state.tasks, audit:state.audit, model:{configured:Boolean(process.env.MODEL_BASE_URL && process.env.MODEL_NAME), name:process.env.MODEL_NAME || null}, adminEnabled:Boolean(process.env.ADMIN_TOKEN) };
}
async function runModel(task, agent) {
  const base = process.env.MODEL_BASE_URL;
  const model = agent.model || process.env.MODEL_NAME;
  if (!base || !model) throw Object.assign(new Error("Connect a model by setting MODEL_BASE_URL and MODEL_NAME on the service."), { status:503 });
  const url = new URL("chat/completions", base.endsWith("/") ? base : base + "/");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(url, { method:"POST", signal:controller.signal, headers:{ "content-type":"application/json", ...(process.env.MODEL_API_KEY ? { authorization:"Bearer " + process.env.MODEL_API_KEY } : {}) }, body:JSON.stringify({ model, messages:[{role:"system",content:agent.instructions || "You are a careful NOVA AI agent. Do not claim to have performed external actions. Explain uncertainty."},{role:"user",content:task.prompt}], temperature:0.3 }) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error?.message || "Model provider returned HTTP " + response.status);
    return clean(result.choices?.[0]?.message?.content, 12000) || "The model returned an empty response.";
  } finally { clearTimeout(timeout); }
}
const server = createServer(async (req,res) => {
  res.setHeader("x-frame-options","DENY");
  res.setHeader("referrer-policy","strict-origin-when-cross-origin");
  res.setHeader("permissions-policy","camera=(), microphone=(), geolocation=()");
  const url = new URL(req.url, "http://localhost");
  if (req.method === "GET" && url.pathname === "/health") return send(res,200,{ok:true,service:"nova-ai-agent-os",version:"0.1.0"});
  if (req.method === "GET" && url.pathname === "/api/state") { if (!authorized(req)) return send(res, process.env.ADMIN_TOKEN ? 401 : 503, {error:process.env.ADMIN_TOKEN ? "Admin token required" : "Admin access is not configured. Set ADMIN_TOKEN on the service."}); return send(res,200,publicState()); }
  if (url.pathname.startsWith("/api/")) {
    if (!authorized(req)) return send(res, process.env.ADMIN_TOKEN ? 401 : 503, {error:process.env.ADMIN_TOKEN ? "Admin token required" : "Admin access is not configured. Set ADMIN_TOKEN on the service."});
    try {
      if (req.method === "POST" && url.pathname === "/api/agents") {
        const input = await body(req), name = clean(input.name,80), instructions = clean(input.instructions,3000);
        if (!name) return send(res,400,{error:"Agent name is required"});
        const agent = {id:randomUUID(),name,instructions,status:"ready",model:clean(input.model,120),createdAt:new Date().toISOString()};
        state.agents.unshift(agent); audit("agent.created",name); await persist(); return send(res,201,{agent});
      }
      const agentMatch = url.pathname.match(/^\/api\/agents\/([\w-]+)$/);
      if (agentMatch && req.method === "PATCH") {
        const agent = state.agents.find(x=>x.id===agentMatch[1]); if (!agent) return send(res,404,{error:"Agent not found"});
        const input=await body(req);
        if (input.status && !["ready","paused"].includes(input.status)) return send(res,400,{error:"Invalid status"});
        if (input.status) agent.status=input.status;
        if (input.name) agent.name=clean(input.name,80);
        audit("agent.updated",agent.name); await persist(); return send(res,200,{agent});
      }
      if (agentMatch && req.method === "DELETE") {
        const index=state.agents.findIndex(x=>x.id===agentMatch[1]); if(index<0)return send(res,404,{error:"Agent not found"});
        const [agent]=state.agents.splice(index,1); audit("agent.deleted",agent.name); await persist(); return send(res,200,{ok:true});
      }
      if (req.method === "POST" && url.pathname === "/api/tasks") {
        const input=await body(req), agent=state.agents.find(x=>x.id===input.agentId && x.status==="ready"), prompt=clean(input.prompt,6000);
        if(!agent)return send(res,400,{error:"Choose a ready agent"});
        if(!prompt)return send(res,400,{error:"Task prompt is required"});
        const task={id:randomUUID(),agentId:agent.id,agentName:agent.name,prompt,status:"awaiting_approval",createdAt:new Date().toISOString(),result:null,error:null};
        state.tasks.unshift(task); audit("task.created",agent.name); await persist(); return send(res,201,{task});
      }
      const taskMatch=url.pathname.match(/^\/api\/tasks\/([\w-]+)\/(approve|run)$/);
      if(taskMatch && req.method==="POST"){
        const task=state.tasks.find(x=>x.id===taskMatch[1]); if(!task)return send(res,404,{error:"Task not found"});
        if(taskMatch[2]==="approve"){
          if(task.status!=="awaiting_approval")return send(res,409,{error:"Task is not awaiting approval"});
          task.status="approved"; task.approvedAt=new Date().toISOString(); audit("task.approved",task.agentName); await persist(); return send(res,200,{task});
        }
        if(task.status!=="approved")return send(res,409,{error:"Explicit approval is required before execution"});
        const agent=state.agents.find(x=>x.id===task.agentId && x.status==="ready");
        if(!agent)return send(res,409,{error:"Agent is unavailable or paused"});
        task.status="running"; await persist();
        try { task.result=await runModel(task,agent); task.status="completed"; task.completedAt=new Date().toISOString(); audit("task.completed",task.agentName); }
        catch(e){task.status="failed";task.error=clean(e.message,500);audit("task.failed",task.agentName);}
        await persist(); return send(res,task.status==="failed"?502:200,{task});
      }
      return send(res,404,{error:"Route not found"});
    } catch(e) { return send(res,e.status||500,{error:e.message||"Internal error"}); }
  }
  if (req.method !== "GET" && req.method !== "HEAD") return send(res,405,{error:"Method not allowed"});
  const requested = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const safe = normalize(requested).replace(/^([/\\]*\.\.[/\\])+/, "");
  const file = join(publicDir, safe);
  if (!file.startsWith(publicDir)) return send(res,403,{error:"Forbidden"});
  try { const content=await readFile(file); res.writeHead(200,{"content-type":mime[extname(file)]||"application/octet-stream","cache-control":"no-cache","x-content-type-options":"nosniff"}); return res.end(req.method==="HEAD"?undefined:content); }
  catch { return send(res,404,{error:"Not found"}); }
});
await loadState();
server.listen(port,"0.0.0.0",()=>console.log("NOVA AI Agent OS listening on "+port));
