#!/usr/bin/env node
import {createInterface} from 'node:readline';
import {evaluateObservability} from './observability-attestation-lib.mjs';
try{
 const args=process.argv.slice(2);
 if(args.some(x=>!['--gateway','--marker'].includes(x)))throw Error('Invalid options');
 const lines=[];let total=0;
 const input=createInterface({input:process.stdin,crlfDelay:Infinity});
 for await(const line of input){
  if(++total>50000)throw Error('Input exceeds bounded evidence window');
  if(line.length<=4096)lines.push(line);else lines.push(null);
 }
 const result=evaluateObservability(lines,{gateway:args.includes('--gateway'),marker:args.includes('--marker')});
 console.log(JSON.stringify(result));
 process.exitCode=result.status==='pass'?0:result.status==='partial'?2:1;
}catch{console.error('Observability evidence unavailable or invalid');process.exitCode=1;}
