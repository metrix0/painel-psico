"use client";
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { reportBlocks, reportFilename } from '../lib/reportContent.mjs';
import { InstrumentTable } from './InstrumentTables';
import CustomInstrumentResult from './CustomInstrumentResult';
const active=report=>['generating','reviewing'].includes(report?.status);
const viewable=r=>r?.status==='ready';
const stamp=value=>new Date(value).toLocaleString('pt-BR');
async function invoke(body){
  const {data,error}=await supabase.functions.invoke('report-ai',{body});
  if(error){let message='Não foi possível consultar a geração. Tente novamente.';try{message=(await error.context.json()).error||message;}catch{}throw new Error(message);}
  if(data.error)throw new Error(data.error);return data;
}
export default function ReportPanel({patientId,beforeGenerate,conclusion,onConclusionChange}){
  const [versions,setVersions]=useState([]),[selectedId,setSelectedId]=useState(''),[report,setReport]=useState(null);
  const [job,setJob]=useState(null),[loading,setLoading]=useState(true),[starting,setStarting]=useState(false),[downloading,setDownloading]=useState(false);
  const [error,setError]=useState(''),[warning,setWarning]=useState(''),[stale,setStale]=useState(false);
  const readyVersions=versions.filter(viewable);
  const failure=versions[0]?.status==='failed'&&!job&&!starting?versions[0]:null;
  const mounted=useRef(true),requestId=useRef(null);
  const refresh=useCallback(async(preferred)=>{
    const {data,error}=await supabase.from('psico_reports').select('id,status,source_hash,created_at,completed_at,error_message,validation,model').eq('patient_id',patientId).order('created_at',{ascending:false}).limit(50);
    if(error)throw new Error('Não foi possível carregar os laudos.');
    if(!mounted.current)return;
    setVersions(data||[]);setJob((data||[]).find(active)||null);
    if(data?.[0]?.status==='failed')setSelectedId('');
    else setSelectedId(prev=>preferred||prev||data?.find(viewable)?.id||'');
  },[patientId]);
  useEffect(()=>{mounted.current=true;void refresh().catch(e=>setError(e.message)).finally(()=>setLoading(false));return()=>{mounted.current=false;};},[refresh]);
  useEffect(()=>{
    let cancelled=false;setReport(null);setStale(false);
    if(!selectedId)return;
    void supabase.from('psico_reports').select('*').eq('id',selectedId).eq('patient_id',patientId).eq('status','ready').single().then(({data,error})=>{
      if(cancelled)return;if(error){setError('Não foi possível abrir esta versão.');return;}setReport(data);
    });return()=>{cancelled=true;};
  },[selectedId,patientId]);
  useEffect(()=>{
    if(!report)return;let cancelled=false;
    void invoke({action:'check',patient_id:patientId}).then(data=>{if(!cancelled)setStale(data.source_hash!==report.source_hash);}).catch(()=>{if(!cancelled)setWarning('Não foi possível conferir se há alterações posteriores a esta versão.');});
    return()=>{cancelled=true;};
  },[report,patientId]);
  useEffect(()=>{
    if(!job?.id)return;
    let cancelled=false,timer,failures=0;
    async function poll(){
      try{
        const data=await invoke({action:'poll',report_id:job.id});if(cancelled)return;
        failures=0;
        setJob(active(data.report)?data.report:null);setWarning(data.warning||'');
        if(!active(data.report)){await refresh(viewable(data.report)?data.report.id:undefined);return;}
      }catch(e){
        if(cancelled)return;
        failures++;
        if(failures>=5){
          setWarning('A consulta falhou repetidamente e as verificações automáticas foram interrompidas. Recarregue esta página para consultar a situação; nenhuma nova geração será iniciada automaticamente.');
          return;
        }
        setWarning(e.message+' A próxima verificação será feita com intervalo maior.');
      }
      if(!cancelled)timer=setTimeout(poll,Math.min(120000,7000*2**failures));
    }
    void poll();return()=>{cancelled=true;clearTimeout(timer);};
  },[job?.id,refresh]);
  async function generate(){
    if(starting||job)return;setStarting(true);setError('');setWarning('');
    try{
      if(!await beforeGenerate())throw new Error('Existem alterações não salvas. Corrija o salvamento antes de gerar.');
      requestId.current ||= crypto.randomUUID();
      const data=await invoke({action:'generate',patient_id:patientId,request_id:requestId.current});
      if(!mounted.current)return;requestId.current=null;
      await refresh(viewable(data.report)?data.report.id:undefined);
    }catch(e){if(mounted.current)setError(e.message);}finally{if(mounted.current)setStarting(false);}
  }
  async function download(){
    if(report?.status!=='ready')return;
    setDownloading(true);setError('');
    try{
      const {reportDocxBlob}=await import('../lib/reportDocx.mjs');
      const blob=await reportDocxBlob(report);const url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download=reportFilename(report);document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(e){setError(e.message||'Não foi possível gerar o Word.');}finally{setDownloading(false);}
  }
  return <div className="ai-report">
    <div className="card report-tools"><div className="cardhead"><div><h2>Laudo com inteligência artificial</h2><p className="muted">{"Modelo de seis seções"}</p></div><button className="btn primary" disabled={starting||!!job||loading} onClick={generate}>{starting?'Iniciando…':job?'Geração em andamento…':'Gerar Laudo'}</button></div>
      <div className="cardbody">
        {error&&<p role="alert" className="report-error">{error}</p>}{warning&&<p role="status" className="report-warning">{warning}</p>}
        {job&&<div className="report-progress" role="status"><span className="report-spinner"/><div><b>{job.status==='reviewing'?'Revisando a fidelidade clínica…':'Redigindo e conferindo o laudo…'}</b><p>Isso pode levar alguns minutos. Você pode mudar de seção; o acompanhamento será retomado ao abrir o laudo.</p>{job.validation?.attempt>1&&<p>Correção {job.validation.attempt-1} de 2</p>}</div></div>}
        {!!readyVersions.length&&<label className="field"><span>Versões do laudo</span><select aria-label="Versões do laudo" value={selectedId} onChange={e=>setSelectedId(e.target.value)}><option value="">Selecione uma versão</option>{readyVersions.map(r=><option key={r.id} value={r.id}>{stamp(r.completed_at||r.created_at)}</option>)}</select></label>}
        {failure&&<div role="alert" className="report-error">
          <strong>{failure.error_message||'Não foi possível gerar o laudo.'}</strong>
          {!!failure.validation?.errors?.length&&<ul>{failure.validation.errors.map((message,i)=><li key={i}>{message}</li>)}</ul>}
        </div>}
        {report&&<>
          {stale&&<p className="report-warning" role="status">Os registros ou o modelo foram alterados após esta geração. Gere uma nova versão para incluir as alterações.</p>}
          {report.status==='ready'&&<div className="actions"><button className="btn primary" disabled={downloading} onClick={download}>{downloading?'Preparando Word…':'Baixar DOCX'}</button><button className="btn" onClick={()=>window.print()}>Imprimir / PDF</button></div>}
        </>}
      </div>
    </div>
    <details className="card report-tools report-clinician-notes"><summary>Conclusão registrada pela profissional</summary><div className="cardbody"><label className="field"><span>Informações clínicas para considerar na próxima geração</span><textarea value={conclusion||''} onChange={e=>onConclusionChange(e.target.value)} rows={5}/></label><p className="muted">Salva automaticamente na ficha. Para incorporar alterações ao laudo, gere uma nova versão.</p></div></details>
    {loading?<p role="status">Carregando laudos…</p>:!report&&!job&&!failure?<div className="card cardbody report-tools"><h3>{selectedId?'Abrindo versão…':'Seu laudo começa com os registros do paciente'}</h3><p>Use Gerar Laudo para criar uma versão com o modelo configurado. As versões anteriores são preservadas.</p></div>:null}
    {viewable(report)&&report.document&&<article className="paper">
      {reportBlocks(report).map((block,i)=>block.type==='heading'?(block.level===1?<h1 key={i}>{block.text}</h1>:block.level===2?<h2 key={i}>{block.text}</h2>:<h3 key={i}>{block.text}</h3>):block.type==='table'?<InstrumentTable key={i} table={block.table} readOnly/>:block.type==='custom-result'?<CustomInstrumentResult key={i} result={block.result} readOnly/>:<p key={i} className={(block.metadata?'report-meta-line ':'')+(block.signature?'report-signature':'')}>{block.text}</p>)}</article>}
  </div>;
}
