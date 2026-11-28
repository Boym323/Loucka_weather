import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
test('expert climate components do not statically import ECharts runtime',async()=>{
 for(const name of ['ClimateDashboard','YearComparison','AllYearsTemperature']){
  const component=await read('src/features/climate/'+name+'.astro');
  assert.doesNotMatch(component,/import\s+(?!type\b)[^\n]*from 'echarts\//);
  assert.match(component,/import\('\.\.\/\.\.\/shared\/ui\/climate-chart-engine'\)/);
  assert.match(component,/IntersectionObserver/);
  assert.match(component,/signal\.aborted/);
 }
 const engine=await read('src/shared/ui/climate-chart-engine.ts');
 assert.match(engine,/echarts\.use\(\[BarChart,LineChart,GridComponent,TooltipComponent,LegendComponent,SVGRenderer\]\)/);
});
