/** Bounded exact-revision gate for public camera playback. No network in this module. */
const validSha=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function waitForCameraDeployment({expected='',readCommit,now=Date.now,sleep=delay,
 timeoutMs=360000,pollMs=12000}){
 if(expected&&!validSha(expected))throw Error('Invalid expected DEV commit');
 if(!expected){
  const commit=await readCommit();
  if(!validSha(commit))throw Error('Invalid DEV commit');
  return commit;
 }
 const deadline=now()+timeoutMs;
 let last='metadata unavailable';
 while(now()<deadline){
  try{
   const commit=await readCommit();
   if(commit===expected&&now()<deadline)return commit;
   last=validSha(commit)?commit:'invalid DEV metadata';
  }catch(e){last=String(e);}
  const remaining=deadline-now();
  if(remaining<=0)break;
  await sleep(Math.min(pollMs,remaining));
 }
 throw Error('Exact DEV camera commit '+expected+' not available within gate deadline; last: '+last);
}
