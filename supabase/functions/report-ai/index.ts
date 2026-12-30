import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { REPORT_MODEL, REPORT_VERSION, DEFAULT_REPORT_SETTINGS, makeSnapshot, sourceHash, documentSchema, REVIEW_SCHEMA, generationPrompt, reviewPrompt, reportStep, extractResponse } from '../_shared/reportCore.mjs';

const MAX_REPORT_AGE_MS=45*60*1000; // stale jobs may not start more paid stages
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const validId=(id:unknown)=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
class SafeError extends Error { constructor(message:string,public status=400,public retryable=false,public diagnostic:unknown=null){super(message);} }
const result=async(query:any)=>{const {data,error}=await query;if(error)throw new SafeError('Não foi possível acessar os registros do laudo.',500,true);return data;};
const publicReport=(report:any)=>({id:report.id,patient_id:report.patient_id,status:report.status,model:report.model,validation:report.validation,usage:report.usage,error_message:report.error_message,created_at:report.created_at,completed_at:report.completed_at});
async function api(key:string,path:string,body?:unknown,method?:string){
  let r:Response; try { r=await fetch('https://api.openai.com/v1/'+path,{method:method||(body?'POST':'GET'),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)}); } catch { throw new SafeError('A comunicação com a OpenAI foi interrompida. A consulta será retomada.',502,true); }
  const raw=await r.text();
  let data:any;
  try { data=JSON.parse(raw); } catch { data={raw_response:raw}; }
  if(!r.ok)throw new SafeError('Falha na OpenAI ('+r.status+', '+(data.error?.code||'request_failed')+').',502,r.status===429||r.status>=500,{http_status:r.status,request_id:r.headers.get('x-request-id'),provider_response:data});
  if(data && typeof data==='object' && r.headers.get('x-request-id'))data._provider_request_id=r.headers.get('x-request-id');
  return data;
}
async function start(key:string,snapshot:any,stage:string,feedback:string[]=[],candidate?:unknown,audit?:(request:unknown)=>Promise<void>){
  const prompt=stage==='generating'?generationPrompt(snapshot,feedback,candidate):reviewPrompt(snapshot,candidate);
  const request={model:REPORT_MODEL,background:true,store:true,reasoning:{effort:'medium'},
    instructions:prompt.instructions,input:prompt.input,text:{format:{type:'json_schema',name:stage==='generating'?'neuropsychological_report':'report_fidelity_review',strict:true,schema:stage==='generating'?documentSchema(snapshot):REVIEW_SCHEMA}}};
  // Request includes clinical input but never credentials. Audit before any paid call.
  if(audit)await audit(request);
  return api(key,'responses',request);
}
async function logEvent(admin:any,reportId:string,stage:string,eventType:string,payload:unknown){
  // Logs contain patient data and provider output. They are private and service-role-only.
  await result(admin.rpc('psico_report_log_event',{
    p_report_id:reportId,p_stage:stage,p_event_type:eventType,p_payload:payload
  }));
}
function addUsage(current:any,response:any){const usage=response.usage||{};return {input_tokens:(current.input_tokens||0)+(usage.input_tokens||0),output_tokens:(current.output_tokens||0)+(usage.output_tokens||0),responses:(current.responses||0)+1};}
async function erase(key:string,id:string){try{await api(key,'responses/'+encodeURIComponent(id),undefined,'DELETE');}catch{/* The saved clinical record does not depend on provider cleanup. */}}
async function cancel(key:string,id:string){try{await api(key,'responses/'+encodeURIComponent(id)+'/cancel',undefined,'POST');}catch{/* Already completed or cancelled. */}}
Deno.serve(async(req:Request)=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='POST')return reply({error:'Método não permitido.'},405);
  let report:any=null,admin:any=null,state:any=null,key:string|null=null;
  try{
    const url=Deno.env.get('SUPABASE_URL')!,anon=Deno.env.get('SUPABASE_ANON_KEY')!,service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const token=req.headers.get('Authorization')?.replace(/^Bearer\s+/i,'');
    if(!token)throw new SafeError('Entre na sua conta para gerar laudos.',401);
    const userClient=createClient(url,anon,{global:{headers:{Authorization:'Bearer '+token}},auth:{persistSession:false,autoRefreshToken:false}});
    const {data:{user},error:authError}=await userClient.auth.getUser(token);
    if(authError||!user)throw new SafeError('Sessão inválida. Entre novamente.',401);
    admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
    const body=await req.json();
    if(!['generate','poll','check'].includes(body.action))throw new SafeError('Ação inválida.');
    if(body.action==='check'||body.action==='generate'){
      if(!validId(body.patient_id))throw new SafeError('Paciente inválido.');
      const raw=await result(userClient.rpc('psico_report_source',{p_patient_id:body.patient_id}));
      if(!raw?.patient)throw new SafeError('Paciente não encontrado.',404);
      raw.settings={...DEFAULT_REPORT_SETTINGS,...(raw.settings||{})};
      const hash=await sourceHash(raw);
      if(body.action==='check')return reply({source_hash:hash,counts:{sessions:raw.sessions.length,instruments:raw.instruments.length,forms:raw.forms.length}});
      if(!validId(body.request_id))throw new SafeError('Identificador da solicitação inválido.');
      const existing=await result(admin.from('psico_reports').select('*').eq('owner_id',user.id).eq('request_id',body.request_id).maybeSingle());
      if(existing)return reply({report:publicReport(existing)});
      const active=await result(admin.from('psico_reports').select('*').eq('patient_id',body.patient_id).eq('owner_id',user.id).in('status',['generating','reviewing']).maybeSingle());
      if(active)return reply({report:publicReport(active)});
      const snapshot=makeSnapshot(raw);
      if(!snapshot.settings.professional_name.trim()||!snapshot.settings.crp.trim())throw new SafeError('Preencha o nome da profissional e o CRP em Configurar Laudos.');
      if(!snapshot.sessions.length&&!snapshot.instruments.length&&!Object.values(snapshot.patient.anamnese||{}).some(v=>typeof v==='string'?v.trim():v&&Object.keys(v).length))throw new SafeError('Registre os dados clínicos antes de gerar o laudo.');
      key=await result(admin.rpc('psico_report_server_key'));
      if(!key)throw new SafeError('A chave da OpenAI ainda não está configurada no servidor.',503);
      const created=await admin.from('psico_reports').insert({owner_id:user.id,patient_id:body.patient_id,request_id:body.request_id,status:'generating',model:REPORT_MODEL,source_hash:hash,source_snapshot:snapshot,validation:{version:REPORT_VERSION,attempt:1}}).select('*').single();
      if(created.error?.code==='23505'){
        const winner=await result(admin.from('psico_reports').select('*').eq('owner_id',user.id).eq('patient_id',body.patient_id).in('status',['generating','reviewing']).maybeSingle());
        if(winner)return reply({report:publicReport(winner)});
      }
      if(created.error){
        if(created.error.code==='P0001')throw new SafeError(created.error.message,429);
        throw new SafeError('Não foi possível iniciar a versão do laudo.',500);
      }
      report=created.data;state={stage:'starting',attempt:1,usage:{},starting_at:Date.now()};
      await result(admin.rpc('psico_report_job_put',{p_report_id:report.id,p_state:state}));
      await logEvent(admin,report.id,'generating','request_created',{
        model:REPORT_MODEL,snapshot_bytes:new TextEncoder().encode(JSON.stringify(snapshot)).byteLength,
        source_hash:hash,stage:'generating',at:new Date().toISOString()
      });
      const response=await start(key!,snapshot,'generating',[],undefined,
        reqBody=>logEvent(admin,report.id,'generating','provider_request',reqBody));
      state={...state,stage:'generating',response_id:response.id};
      await logEvent(admin,report.id,'generating','provider_created',response);
      await result(admin.rpc('psico_report_job_put',{p_report_id:report.id,p_state:state}));
      return reply({report:publicReport(report)},202);
    }
    if(!validId(body.report_id))throw new SafeError('Laudo inválido.');
    report=await result(admin.from('psico_reports').select('*').eq('id',body.report_id).eq('owner_id',user.id).maybeSingle());
    if(!report)throw new SafeError('Laudo não encontrado.',404);
    if(['ready','failed'].includes(report.status))return reply({report:publicReport(report)});
    state=await result(admin.rpc('psico_report_job_claim',{p_report_id:report.id}));
    if(!state)return reply({report:publicReport(report)});
    if(!state.response_id){
      if(['ready','failed'].includes(state.stage))return reply({report:publicReport(report)});
      if(Date.now()-(state.starting_at||Date.parse(report.created_at))>120000)throw new SafeError('A geração foi interrompida antes da confirmação do modelo. Gere uma nova versão.',502);
      // The caller starting the request owns this transition. Never overwrite its response ID.
      return reply({report:publicReport(report)});
    }
    key=await result(admin.rpc('psico_report_server_key'));
    if(!key)throw new SafeError('Credencial da OpenAI indisponível.',503);
    if(Date.now()-Date.parse(report.created_at)>MAX_REPORT_AGE_MS){
      await cancel(key!,state.response_id);
      throw new SafeError('O limite de 45 minutos foi atingido. A geração foi encerrada sem reinício automático.',502);
    }
    const response=await api(key!,'responses/'+encodeURIComponent(state.response_id));
    if(['queued','in_progress'].includes(response.status)){
      await result(admin.rpc('psico_report_job_put',{p_report_id:report.id,p_state:state}));
      return reply({report:publicReport(report)});
    }
    // Save the complete provider response, including partial output, usage and failure reasons,
    // BEFORE validation or deletion of the remote provider response.
    await logEvent(admin,report.id,state.stage,'provider_terminal',response);
    if(response.status!=='completed'){
      // Persist the provider's incomplete reason and token usage for diagnosis.
      // Never retry or start another paid request automatically.
      const reason=response.incomplete_details?.reason||response.error?.code||response.status;
      const usage=addUsage(state.usage||{},response);
      const message=reason==='max_output_tokens'
        ? 'O modelo atingiu seu limite de tokens de saída antes de concluir o laudo.'
        : 'O provedor interrompeu a geração ('+reason+').';
      const failed=await result(admin.from('psico_reports').update({
        status:'failed',
        error_message:message+' Nenhuma nova tentativa foi iniciada automaticamente.',
        usage,
        validation:{version:REPORT_VERSION,attempt:state.attempt||1,stage:state.stage,provider_status:response.status,provider_reason:reason},
        completed_at:new Date().toISOString()
      }).eq('id',report.id).select('*').single());
      await result(admin.rpc('psico_report_job_put',{p_report_id:report.id,p_state:{stage:'failed'}}));
      await erase(key!,state.response_id);
      return reply({report:publicReport(failed)});
    }
    const output=extractResponse(response),usage=addUsage(state.usage||{},response),snapshot=report.source_snapshot;
    const step=reportStep(state,output,snapshot);
    const {errors,review,candidate,attempt,stage}=step;
    if(errors.length)await logEvent(admin,report.id,state.stage,'validation_failed',{attempt:state.attempt,errors,review,usage});
    if(stage==='failed'){
      const failed=await result(admin.from('psico_reports').update({
        status:'failed',document:candidate,
        error_message:candidate?'Rascunho não aprovado após duas correções. Confira as pendências.':'Não foi possível validar a estrutura ou a identificação do laudo.',
        validation:{version:REPORT_VERSION,errors,review,attempt,has_draft:!!candidate},usage,completed_at:new Date().toISOString()
      }).eq('id',report.id).select('*').single());
      report=failed;
      await admin.rpc('psico_report_job_put',{p_report_id:report.id,p_state:{stage:'failed'}});
      await erase(key!,state.response_id);
      return reply({report:publicReport(failed)});
    }
    if(stage==='generating'||stage==='reviewing'){
      const previousId=state.response_id;
      // Consume the previous response before POST. A timeout must never replay a paid stage.
      const pending={stage,attempt,usage,starting_at:Date.now()};
      await result(admin.rpc('psico_report_job_put',{p_report_id:report.id,p_state:pending}));
      state=pending;
      await erase(key!,previousId);
      if(Date.now()-Date.parse(report.created_at)>MAX_REPORT_AGE_MS)throw new SafeError('O limite de 45 minutos foi atingido.',502);
      report=await result(admin.from('psico_reports').update({
        status:stage,usage,validation:{version:REPORT_VERSION,attempt,deterministic_passed:stage==='reviewing'}
      }).eq('id',report.id).in('status',['generating','reviewing']).select('*').single());
      const next=await start(key!,snapshot,stage,errors,candidate,
        reqBody=>logEvent(admin,report.id,stage,'provider_request',reqBody));
      if(!next?.id)throw new SafeError('O provedor não confirmou a solicitação.',502);
      state={stage,attempt,usage,response_id:next.id,...(stage==='reviewing'?{candidate}:{})};
      await logEvent(admin,report.id,stage,'provider_created',next);
      await result(admin.rpc('psico_report_job_put',{p_report_id:report.id,p_state:state}));
      return reply({report:publicReport(report)});
    }
    const ready=await result(admin.from('psico_reports').update({status:'ready',document:state.candidate,usage,validation:{version:REPORT_VERSION,attempt:state.attempt,deterministic_passed:true,review,session_count:snapshot.sessions.length,instrument_count:snapshot.instruments.length,source_count:snapshot.sources.length},completed_at:new Date().toISOString()}).eq('id',report.id).select('*').single());
    report=ready;
    await logEvent(admin,report.id,state.stage,'completed',{usage,validation:ready.validation});
    await erase(key!,state.response_id);
    await admin.rpc('psico_report_job_put',{p_report_id:report.id,p_state:{stage:'ready'}});
    return reply({report:publicReport(ready)});
  }catch(error){
    if(report?.status==='ready'||report?.status==='failed')return reply({report:publicReport(report)});
    const safe=error instanceof SafeError?error:new SafeError('Não foi possível concluir a operação. Tente novamente.',502,false,{
      error_name:error instanceof Error?error.name:'UnknownError',
      error_message:error instanceof Error?error.message:String(error)
    });
    if(report&&admin&&state){
      try {
        await logEvent(admin,report.id,state.stage||'unknown','error',{
          message:safe.message,status:safe.status,retryable:safe.retryable,
          diagnostic:safe.diagnostic,at:new Date().toISOString(),response_id:state.response_id||null
        });
      } catch (logError) {
        // Preserve diagnostic details on the report too, even if private audit logging failed.
        await admin.from('psico_reports').update({validation:{
          version:REPORT_VERSION,logging_failed:true,
          error_diagnostic:safe.diagnostic||null,stage:state.stage||'unknown'
        }}).eq('id',report.id);
      }
      // Transient poll failures preserve the resumable provider job.
      if(state.response_id&&safe.retryable&&Date.now()-Date.parse(report.created_at)<86400000&&report.status!=='failed'){
        await admin.rpc('psico_report_job_put',{p_report_id:report.id,p_state:state});
        return reply({report:publicReport(report),warning:safe.message});
      }
      await admin.from('psico_reports').update({status:'failed',error_message:safe.message,usage:state.usage||{},completed_at:new Date().toISOString()}).eq('id',report.id);
      if(key&&state.response_id)await erase(key,state.response_id);
      await admin.rpc('psico_report_job_put',{p_report_id:report.id,p_state:{stage:'failed'}});
    }
    return reply({error:safe.message},safe.status);
  }
});
