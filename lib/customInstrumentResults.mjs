// Custom result renderers are registered here; the original table data stays intact.
const CARS_FINAL='CARS — Resultado final';
const CARS_ITEMS='CARS — Resultado por item';
export const carsRanges=[
  {min:15,max:29.5,label:'Normal: 15–29,5',short:'Normal',color:'#DCE9E1'},
  {min:30,max:36.5,label:'Autismo leve/moderado: 30–36,5',short:'Leve/moderado',color:'#F3E5BC'},
  {min:37,max:60,label:'Autismo grave: 37–60',short:'Grave',color:'#E9D0CD'}
];
const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const cellAt=(table,row,col)=>table?.cells?.find(c=>c.row===row&&c.col===col);
const number=value=>{
  const str=String(value??'').trim();
  if(!/^\d+(?:[.,]\d+)?$/.test(str))return null;
  const n=Number(str.replace(',','.'));
  return Number.isFinite(n)&&Number.isInteger(n*2)?n:null;
};
export const carsRangeIndex=score=>Number.isFinite(score)?carsRanges.findIndex(r=>score>=r.min&&score<=r.max):-1;
const validItem=n=>n!==null&&n>=1&&n<=4;
const format=n=>String(n).replace('.',',');
const hasText=cell=>String(cell?.text??'').trim()!=='';
const hasFinalShape=t=>t?.title===CARS_FINAL&&t.rows===4&&t.cols===2&&
  [1,2,3].every(row=>cellAt(t,row,1)?.editable&&cellAt(t,row,0)&&!cellAt(t,row,0).editable);
const hasItemShape=t=>t?.title===CARS_ITEMS&&t.rows===16&&t.cols===3&&
  Array.from({length:15},(_,i)=>i+1).every(row=>cellAt(t,row,2)?.editable);
export function carsResult(instrument,table){
  const itemTable=(instrument.tables||[]).find(hasItemShape);
  const items=itemTable?Array.from({length:15},(_,i)=>cellAt(itemTable,i+1,2)):[];
  const scores=items.map(c=>number(c.text));
  const complete=scores.length===15&&scores.every(validItem);
  const invalid=items.some((c,i)=>hasText(c)&&!validItem(scores[i]));
  const computed=complete?scores.reduce((a,b)=>a+b,0):null;
  const legacy=[1,2,3].map(row=>cellAt(table,row,1)).filter(hasText);
  const manual=legacy.length===1?number(legacy[0].text):null;
  const manualMatches=manual!==null&&carsRangeIndex(manual)===legacy[0]?.row-1;
  const markerMatches=legacy.length===1&&computed!==null&&carsRangeIndex(computed)===legacy[0].row-1&&
    /^(x|✓|sim|marcado)$/i.test(String(legacy[0].text).trim());
  // Explicit total is independent of the optional item scores.
  const explicit=Object.prototype.hasOwnProperty.call(table,'carsTotal');
  const entered=explicit?String(table.carsTotal??''):manualMatches?format(manual):'';
  const enteredNumber=number(entered);
  const enteredValid=enteredNumber!==null&&carsRangeIndex(enteredNumber)>=0;
  let score=null;
  if(explicit){
    if(enteredValid)score=enteredNumber;
  }else if(!invalid){
    if(computed!==null){
      if(!legacy.length||markerMatches||(manualMatches&&manual===computed))score=computed;
    }else if(manualMatches)score=manual;
  }
  const unresolved=!explicit&&legacy.length>0&&score===null;
  const legacyText=unresolved?legacy.map(c=>c.text).join(' · '):'';
  const inputValue=explicit?entered:score!==null?format(score):legacyText;
  const rows=['Faixa de interpretação',...carsRanges.map(r=>r.label),'Resultado: '+(score!==null?format(score):legacyText||'—')];
  const displayTable={...table,cols:1,rows:5,cells:rows.map((text,row)=>({row,col:0,text,rowSpan:1,colSpan:1,editable:false}))};
  return {type:'cars',table:displayTable,score,inputValue,invalidTotal:explicit&&!!entered.trim()&&!enteredValid,
    automatic:!explicit&&complete&&!legacy.length,hasResults:legacy.length>0||score!==null};

}
// Store the total in existing result cells for report compatibility. Keep previous legacy entries.
export function setCarsTotal(table,value){
  const n=number(value),range=n===null?-1:carsRangeIndex(n);
  const previous=table.carsPreviousResults??table.cells.filter(c=>c.col===1&&c.row>=1&&c.row<=3&&hasText(c)).map(c=>({row:c.row,text:c.text}));
  return {...table,carsTotal:value,carsPreviousResults:previous,cells:table.cells.map(c=>c.col===1&&c.row>=1&&c.row<=3?{...c,text:range>=0&&c.row===range+1?format(n):''}:c)};
}
export const customResultRegistry=[
  {type:'cars',matches:(instrument,table)=>/^cars(?:\s|$|[-—–])/.test(normalize(instrument?.name))&&hasFinalShape(table),resolve:carsResult}
];
export function customInstrumentResult(instrument,table){
  const entry=customResultRegistry.find(r=>r.matches(instrument,table));
  return entry?entry.resolve(instrument,table):null;
}
// One deterministic SVG for the panel, printable report and Word export.
export function carsChartSvg(score,showEmpty=false){
  const scored=carsRangeIndex(score)>=0;
  if(!scored&&!showEmpty)return null;
  const x=n=>48+(n-15)* (624/45);
  const marker=x(score), labelX=Math.min(645,Math.max(75,marker));
  const ticks=Array.from({length:91},(_,i)=>15+i/2).map(n=>
    '<line x1="'+x(n)+'" x2="'+x(n)+'" y1="54" y2="'+(Number.isInteger(n)?66:60)+'" stroke="#475569" stroke-width="0.7"/>').join('');
  const labels=[15,21,27,30,37,42,48,54,60].map(n=>'<text x="'+x(n)+'" y="87" text-anchor="middle">'+n+'</text>').join('');
  const segments=carsRanges.map((r,i)=>{
    const start=i===0?15:r.min,end=i===2?60:carsRanges[i+1].min;
    return '<rect x="'+x(start)+'" y="54" width="'+(x(end)-x(start))+'" height="24" fill="'+r.color+'"/>'+
      '<text x="'+((x(start)+x(end))/2)+'" y="114" text-anchor="middle">'+r.short+'</text>';
  }).join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="132" viewBox="0 0 720 132">'+
    '<rect width="720" height="132" fill="white"/><g font-family="Arial,sans-serif" font-size="12" fill="#20252b">'+
    '<text x="360" y="15" font-weight="bold" text-anchor="middle">COTAÇÃO TOTAL</text>'+segments+
    '<rect x="48" y="54" width="624" height="24" fill="none" stroke="#64748b" stroke-width="1"/>'+ticks+labels+
    (scored?'<line x1="'+marker+'" x2="'+marker+'" y1="39" y2="80" stroke="#9f2525" stroke-width="2"/>'+
    '<path d="M '+(marker-5)+' 42 L '+(marker+5)+' 42 L '+marker+' 52 Z" fill="#9f2525"/>'+
    '<text x="'+labelX+'" y="35" text-anchor="middle" font-weight="bold" fill="#9f2525">'+format(score)+' pontos</text>':'')+
    '</g></svg>';
}
export const carsChartUri=(score,showEmpty=false)=>{
  const svg=carsChartSvg(score,showEmpty);
  return svg?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg):null;
};
