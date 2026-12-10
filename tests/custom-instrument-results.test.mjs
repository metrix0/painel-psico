import test from 'node:test';
import assert from 'node:assert/strict';
import { customInstrumentResult, carsChartSvg, carsRangeIndex, setCarsTotal } from '../lib/customInstrumentResults.mjs';
const cell=(row,col,text='',editable=false)=>({row,col,text,editable,rowSpan:1,colSpan:1});
function sample(values=[],legacy=['','','']){
  const items={id:'result-0',title:'CARS — Resultado por item',rows:16,cols:3,cells:Array.from({length:15},(_,i)=>cell(i+1,2,values[i]??'',true))};
  const final={id:'result-1',title:'CARS — Resultado final',rows:4,cols:2,cells:[cell(0,0,'Faixa de interpretação'),cell(0,1,'Resultado'),...legacy.flatMap((v,i)=>[cell(i+1,0,'Faixa'),cell(i+1,1,v,true)])]};
  return {name:'CARS — Autismo',tables:[items,final]};
}
const resolve=i=>customInstrumentResult(i,i.tables[1]);
test('empty and incomplete records have no automatic score',()=>{
  for(const i of [sample(),sample(['1','1,5'])]){assert.equal(resolve(i).score,null);assert.equal(resolve(i).hasResults,false);}
});
test('all 15 half-point scores sum, never mutate stored cells',()=>{
  const i=sample(Array(15).fill('1,5'));const before=JSON.stringify(i);
  const result=resolve(i);assert.equal(result.score,22.5);assert.equal(result.automatic,true);
  assert.equal(result.table.cells.find(c=>c.row===4).text,'Resultado: 22,5');
  assert.equal(JSON.stringify(i),before);
});
test('classification boundaries',()=>{
  for(const [score,index] of [[15,0],[29.5,0],[30,1],[36.5,1],[37,2],[60,2],[14,-1],[61,-1],[null,-1]])assert.equal(carsRangeIndex(score),index);
});
test('preserve legacy numeric results, reject conflicting and ambiguous values',()=>{
  const numeric=sample([],['','35,5','']);assert.equal(resolve(numeric).score,35.5);
  const wrong=sample([],['35','','']);assert.equal(resolve(wrong).score,null);
  const multiple=sample([],['15','35','']);assert.equal(resolve(multiple).score,null);
  const conflicting=sample(Array(15).fill('1'),['','35','']);assert.equal(resolve(conflicting).score,null);
  assert.equal(resolve(conflicting).inputValue,'35');
  assert.equal(resolve(sample(Array(15).fill('1'),['X','',''])).score,15);
  assert.equal(resolve(sample(Array(15).fill('5'))).score,null);
});
test('only original CARS final table uses custom renderer',()=>{
  const i=sample();assert.equal(customInstrumentResult(i,i.tables[0]),null);
  assert.equal(customInstrumentResult({...i,name:'Other'},i.tables[1]),null);
  assert.equal(customInstrumentResult(i,{...i.tables[1],rows:5}),null);
});
test('chart contains actual score and valid range; blank result has no marker',()=>{
  assert.equal(carsChartSvg(null),null);
  assert.match(carsChartSvg(37),/37 pontos/);
  assert.match(carsChartSvg(15),/15 pontos/);
  assert.match(carsChartSvg(60),/60 pontos/);
});

test('empty graph displays scale without a score or marker',()=>{
  const svg=carsChartSvg(null,true);
  assert.match(svg,/COTAÇÃO TOTAL/);
  assert.match(svg,/Leve\/moderado/);
  assert.doesNotMatch(svg,/pontos<\/text>/);
  assert.doesNotMatch(svg,/#9f2525/);
});

test('one editable total works independently of missing or invalid item scores',()=>{
  const i=sample(['9']);
  i.tables[1]=setCarsTotal(i.tables[1],'37,5');
  const r=resolve(i);
  assert.equal(r.score,37.5);
  assert.equal(r.inputValue,'37,5');
  assert.equal(r.table.cols,1);
  assert.equal(r.table.cells.find(c=>c.row===4).text,'Resultado: 37,5');
  assert.equal(i.tables[1].cells.find(c=>c.row===3&&c.col===1).text,'37,5');
  assert.match(carsChartSvg(r.score),/37,5 pontos/);
  i.tables[1]=setCarsTotal(i.tables[1],'');
  assert.equal(resolve(i).score,null);
});
test('manual result persists, preserves original entries, and can be cleared',()=>{
  const i=sample(Array(15).fill('1'),['','35','']);
  i.tables[1]=setCarsTotal(i.tables[1],'30');
  assert.equal(resolve(i).score,30);
  assert.deepEqual(i.tables[1].carsPreviousResults,[{row:2,text:'35'}]);
  i.tables[1]=setCarsTotal(i.tables[1],'61');
  assert.equal(resolve(i).score,null);
  assert.equal(resolve(i).invalidTotal,true);
  i.tables[1]=setCarsTotal(i.tables[1],'');
  assert.equal(resolve(i).score,null);
  assert.deepEqual(i.tables[1].carsPreviousResults,[{row:2,text:'35'}]);
});
