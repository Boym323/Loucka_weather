export const sensorNames:Record<string,string>={ws80:'WS80',wh26:'WH26',wh31_ch1:'WH31 · kanál 1',
 wh31_ch2:'WH31 · kanál 2',wh40:'WH40',wh41_ch1:'WH41 · kanál 1',wh51_ch1:'WH51 · kanál 1',wh57:'WH57'};
import {signalLabels} from './signal-history.ts';
type Pair={n:number;r:number|null};
export type SensorCoverage={id:string;column:string;kind:'measurement'|'signal'|'rssi';channelAvailable:boolean;
 availableSeconds:number;missingSeconds:number;unknownSeconds:number;
 bins:[number,number,number][];gapCount:number;recentGaps:{start:number;end:number;state:'missing'|'unknown'}[]};
export type SensorCorrelation={column:string;gate:string|null;temperature:Pair;humidity:Pair};
export type AnalysisPeriod={hours:number;fromExclusive:number;sensors:SensorCoverage[];correlations:SensorCorrelation[]};
export type SensorAnalysis={schemaVersion:'1';source:'weewx_archive';receiver:'GW3000';method:'archive_interval_coverage';
 toInclusive:number;periods:AnalysisPeriod[]};
const evidence:Record<string,[string,SensorCoverage['kind']]>={ws80:['windSpeed','measurement'],wh26:['wh26_rssi','rssi'],
 wh31_ch1:['wh31_ch1_sig','signal'],wh31_ch2:['wh31_ch2_sig','signal'],wh40:['wh40_rssi','rssi'],
 wh41_ch1:['wh41_ch1_rssi','rssi'],wh51_ch1:['wh51_ch1_sig','signal'],wh57:['wh57_rssi','rssi']};
const int=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const pair=(p:Pair)=>p&&int(p.n)&&p.n<=10000&&(p.r===null||
  p.n>=30&&typeof p.r==='number'&&Number.isFinite(p.r)&&p.r>=-1&&p.r<=1);
export function parseSensorAnalysis(value:unknown):SensorAnalysis{
 const d=value as SensorAnalysis|null;
 if(!d||d.schemaVersion!=='1'||d.receiver!=='GW3000'||d.source!=='weewx_archive'||d.method!=='archive_interval_coverage'||
    !int(d.toInclusive)||!Array.isArray(d.periods)||d.periods.length!==3)throw Error('Neplatný formát analýzy');
 for(let i=0;i<3;i++){
  const p=d.periods[i]!,h=[24,168,720][i]!;
  if(!p||p.hours!==h||p.fromExclusive!==d.toInclusive-h*3600||
    !Array.isArray(p.sensors)||p.sensors.length!==Object.keys(evidence).length||
    new Set(p.sensors.map(s=>s?.id)).size!==Object.keys(evidence).length||
    !Array.isArray(p.correlations)||p.correlations.length>11||
    new Set(p.correlations.map(c=>c?.column)).size!==p.correlations.length)throw Error('Neplatné období analýzy');
  for(const s of p.sensors){
   if(!s||!Object.hasOwn(evidence,s.id)||s.column!==evidence[s.id]?.[0]||s.kind!==evidence[s.id]?.[1]||
      typeof s.channelAvailable!=='boolean'||![s.availableSeconds,s.missingSeconds,s.unknownSeconds,s.gapCount].every(int)||
      s.availableSeconds+s.missingSeconds+s.unknownSeconds!==h*3600||
      !Array.isArray(s.bins)||s.bins.length!==h||
      s.bins.some(b=>!Array.isArray(b)||b.length!==3||!b.every(int)||b[0]+b[1]+b[2]!==3600)||
      !Array.isArray(s.recentGaps)||s.recentGaps.length>5||s.recentGaps.length>s.gapCount||
      s.recentGaps.some(g=>!g||!int(g.start)||!int(g.end)||g.start<p.fromExclusive||
        g.end>d.toInclusive||g.start>=g.end||!['missing','unknown'].includes(g.state)))
    throw Error('Neplatné časové pokrytí');
   const sum=s.bins.reduce((a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]] as [number,number,number],[0,0,0] as [number,number,number]);
   if(sum[0]!==s.availableSeconds||sum[1]!==s.missingSeconds||sum[2]!==s.unknownSeconds||
     !s.channelAvailable&&(s.availableSeconds!==0||s.missingSeconds!==0))throw Error('Nesoulad pokrytí');
  }
  for(const c of p.correlations){
   if(!c||!Object.hasOwn(signalLabels,c.column)||!(/_(rssi|sig)$/.test(c.column))||
     !(c.gate===null||['windSpeed','wh31_ch1_sig','wh51_ch1_sig'].includes(c.gate))||
     !pair(c.temperature)||!pair(c.humidity))throw Error('Neplatná korelace');
  }
 }
 return d;
}
