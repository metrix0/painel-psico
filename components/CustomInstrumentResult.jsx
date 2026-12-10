"use client";

import { InstrumentTable } from './InstrumentTables';
import { carsChartUri, customInstrumentResult, setCarsTotal } from '../lib/customInstrumentResults.mjs';

function CarsResult({result,table,onChange,readOnly=false}){
  const src=carsChartUri(result.score,true);
  return <div className="cars-result">
    {readOnly?<InstrumentTable table={result.table} readOnly/>:<div className="instrument-table-wrap"><table className="instrument-table">
      <caption>{result.table.title}</caption>
      <tbody>
        {result.table.cells.filter(c=>c.row<4).map(c=><tr key={c.row}><td><span>{c.text}</span></td></tr>)}
        <tr><td><label style={{display:'flex',alignItems:'center',gap:12}}><span>Resultado</span>
          <input aria-label="Resultado" inputMode="decimal" value={result.inputValue} aria-invalid={result.invalidTotal}
            onChange={e=>onChange?.(setCarsTotal(table,e.target.value))} style={{maxWidth:180}} />
        </label></td></tr>
      </tbody>
    </table></div>}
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
