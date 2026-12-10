"use client";

import { InstrumentTable } from './InstrumentTables';
import { carsChartUri, customInstrumentResult } from '../lib/customInstrumentResults.mjs';

function CarsResult({result,table,onChange,readOnly=false}){
  const src=carsChartUri(result.score,true);
  return <div className="cars-result">
    <InstrumentTable table={result.table} readOnly/>
    {!readOnly&&result.warning&&<p className="muted" role="status">{result.warning}</p>}
    {src&&<img src={src} alt={result.score===null?"Escala CARS — sem pontuação total":`Cotação total CARS: ${result.score} pontos`} style={{display:'block',width:'100%',maxWidth:720,height:'auto',margin:'12px auto'}}/>}
  </div>;
}

const renderers={cars:CarsResult};
export default function CustomInstrumentResult({instrument,table,result,onChange,readOnly=false}){
  const resolved=result||customInstrumentResult(instrument,table);
  const Renderer=renderers[resolved?.type];
  if(!Renderer)return <InstrumentTable table={table} onChange={onChange} readOnly={readOnly}/>;
  return <Renderer result={resolved} table={table||resolved.table} onChange={onChange} readOnly={readOnly}/>;
}
