const jsonHeaders={"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"};
const clean=(v,n=4000)=>typeof v==="string"?v.trim().slice(0,n):"";
const id=()=>crypto.randomUUID();
const now=()=>new Date().toISOString();
function json(status,data){return new Response(JSON.stringify(data),{status,headers:jsonHeaders});}
function secureEqual(a,b){if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
function authorized(request,env){const expected=env.ADMIN_TOKEN||"";const supplied=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");return Boolean(expected)&&secureEqual(supplied,expected);}
async function readBody(request){const text=await request.text();if(text.length>65536)throw Object.assign(new Error("Request body too large"),{status:413});try{return text?JSON.parse(text):{};}catch{throw Object.assign(new Error("Invalid JSON"),{status:400});}}
async function audit(db,type,detail){await db.prepare("INSERT INTO audit (id,type,detail,at) VALUES (?,?,?,?)").bind(id(),type,clean(detail,500),now()).run();}
function headers(){return {"x-content-type-options":"nosniff","x-frame-options":"DENY","referrer-policy":"strict-origin-when-cross-origin","permissions-policy":"camera=(), microphone=(), geolocation=()"};}
async function publicState(db,env){
 const [agents,tasks,auditRows]=await Promise.all([
  db.prepare("SELECT id,name,instructions,model,status,created_at AS createdAt FROM agents ORDER BY created_at DESC").all(),
  db.prepare("SELECT id,agent_id AS agentId,agent_name AS agentName,prompt,status,created_at AS createdAt,approved_at AS approvedAt,completed_at AS completedAt,result,error FROM tasks ORDER BY created_at DESC LIMIT 100").all(),
  db.prepare("SELECT id,type,detail,at FROM audit ORDER BY at DESC LIMIT 100").all()
 ]);
 return {agents:agents.results||[],tasks:tasks.results||[],audit:auditRows.results||[],model:{configured:Boolean(env.MODEL_BASE_URL&&env.MODEL_NAME),name:env.MODEL_NAME||null},adminEnabled:Boolean(env.ADMIN_TOKEN)};
}
async function runModel(task,agent,env){
 const base=env.MODEL_BASE_URL,model=agent.model||env.MODEL_NAME;
 if(!base||!model)throw new Error("Connect a model by configuring MODEL_BASE_URL and MODEL_NAME in Cloudflare Worker secrets/variables.");
 const url=new URL("chat/completions",base.endsWith("/")?base:base+"/");
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),60000);
 try{
  const response=await fetch(url,{method:"POST",signal:controller.signal,headers:{"content-type":"application/json",...(env.MODEL_API_KEY?{authorization:"Bearer "+env.MODEL_API_KEY}:{})},body:JSON.stringify({model,messages:[{role:"system",content:agent.instructions||"You are a careful NOVA AI agent. Do not claim external actions were performed."},{role:"user",content:task.prompt}],temperature:.3})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error?.message||"Model provider returned HTTP "+response.status);
  return clean(data.choices?.[0]?.message?.content,12000)||"The model returned an empty response.";
 }finally{clearTimeout(timeout);}
}
async function handleApi(request,env){
 const url=new URL(request.url),path=url.pathname,method=request.method;
 if(!authorized(request,env))return json(env.ADMIN_TOKEN?401:503,{error:env.ADMIN_TOKEN?"Admin token required":"Admin access is not configured. Set ADMIN_TOKEN in Cloudflare Worker secrets."});
 const db=env.DB;
 try{
  if(method==="GET"&&path==="/api/state")return json(200,await publicState(db,env));
  if(method==="POST"&&path==="/api/agents"){
   const input=await readBody(request),name=clean(input.name,80);
   if(!name)return json(400,{error:"Agent name is required"});
   const agent={id:id(),name,instructions:clean(input.instructions,3000),model:clean(input.model,120),status:"ready",createdAt:now()};
   await db.prepare("INSERT INTO agents (id,name,instructions,model,status,created_at) VALUES (?,?,?,?,?,?)").bind(agent.id,agent.name,agent.instructions,agent.model,agent.status,agent.createdAt).run();
   await audit(db,"agent.created",name);return json(201,{agent});
  }
  const agentMatch=path.match(/^\/api\/agents\/([\w-]+)$/);
  if(agentMatch&&method==="PATCH"){
   const agent=await db.prepare("SELECT * FROM agents WHERE id=?").bind(agentMatch[1]).first();if(!agent)return json(404,{error:"Agent not found"});
   const input=await readBody(request);if(input.status&&!["ready","paused"].includes(input.status))return json(400,{error:"Invalid status"});
   const name=input.name?clean(input.name,80):agent.name,status=input.status||agent.status;
   await db.prepare("UPDATE agents SET name=?,status=? WHERE id=?").bind(name,status,agent.id).run();
   await audit(db,"agent.updated",name);return json(200,{agent:{...agent,name,status}});
  }
  if(agentMatch&&method==="DELETE"){
   const agent=await db.prepare("SELECT * FROM agents WHERE id=?").bind(agentMatch[1]).first();if(!agent)return json(404,{error:"Agent not found"});
   const linked=await db.prepare("SELECT COUNT(*) AS count FROM tasks WHERE agent_id=? AND status IN ('awaiting_approval','approved','running')").bind(agent.id).first();
   if(Number(linked?.count||0))return json(409,{error:"Resolve active tasks before removing this agent"});
   await db.prepare("DELETE FROM agents WHERE id=?").bind(agent.id).run();await audit(db,"agent.deleted",agent.name);return json(200,{ok:true});
  }
  if(method==="POST"&&path==="/api/tasks"){
   const input=await readBody(request),agent=await db.prepare("SELECT * FROM agents WHERE id=? AND status='ready'").bind(clean(input.agentId,80)).first(),prompt=clean(input.prompt,6000);
   if(!agent)return json(400,{error:"Choose a ready agent"});if(!prompt)return json(400,{error:"Task prompt is required"});
   const task={id:id(),agentId:agent.id,agentName:agent.name,prompt,status:"awaiting_approval",createdAt:now(),result:null,error:null};
   await db.prepare("INSERT INTO tasks (id,agent_id,agent_name,prompt,status,created_at) VALUES (?,?,?,?,?,?)").bind(task.id,task.agentId,task.agentName,task.prompt,task.status,task.createdAt).run();
   await audit(db,"task.created",agent.name);return json(201,{task});
  }
  const taskMatch=path.match(/^\/api\/tasks\/([\w-]+)\/(approve|run)$/);
  if(taskMatch&&method==="POST"){
   const task=await db.prepare("SELECT * FROM tasks WHERE id=?").bind(taskMatch[1]).first();if(!task)return json(404,{error:"Task not found"});
   if(taskMatch[2]==="approve"){
    if(task.status!=="awaiting_approval")return json(409,{error:"Task is not awaiting approval"});
    await db.prepare("UPDATE tasks SET status='approved',approved_at=? WHERE id=?").bind(now(),task.id).run();await audit(db,"task.approved",task.agent_name);return json(200,{task:{...task,status:"approved",approvedAt:now()}});
   }
   if(task.status!=="approved")return json(409,{error:"Explicit approval is required before execution"});
   const agent=await db.prepare("SELECT * FROM agents WHERE id=? AND status='ready'").bind(task.agent_id).first();if(!agent)return json(409,{error:"Agent is unavailable or paused"});
   const claim=await db.prepare("UPDATE tasks SET status='running' WHERE id=? AND status='approved'").bind(task.id).run();
   if(Number(claim.meta?.changes||0)!==1)return json(409,{error:"Task is no longer approved or is already running"});
   let result=null,error=null,status="completed";
   try{result=await runModel({prompt:task.prompt},agent,env);}catch(e){status="failed";error=clean(e.message,500);}
   const completedAt=now();
   await db.prepare("UPDATE tasks SET status=?,result=?,error=?,completed_at=? WHERE id=?").bind(status,result,error,completedAt,task.id).run();
   await audit(db,status==="completed"?"task.completed":"task.failed",task.agent_name);
   return json(status==="failed"?502:200,{task:{id:task.id,agentId:task.agent_id,agentName:task.agent_name,prompt:task.prompt,status,result,error,createdAt:task.created_at,approvedAt:task.approved_at,completedAt}});
  }
  return json(404,{error:"Route not found"});
 }catch(e){return json(e.status||500,{error:e.message||"Internal error"});}
}
export default {async fetch(request,env,ctx){
 const url=new URL(request.url);let response;
 if(request.method==="GET"&&url.pathname==="/health")response=json(200,{ok:true,service:"nova-ai-agent-os",runtime:"cloudflare-workers",version:"0.2.0"});
 else if(url.pathname.startsWith("/api/"))response=await handleApi(request,env);
 else if(["GET","HEAD"].includes(request.method))response=await env.ASSETS.fetch(request);
 else response=json(405,{error:"Method not allowed"});
 const out=new Response(response.body,response);for(const [k,v] of Object.entries(headers()))out.headers.set(k,v);return out;
}};
