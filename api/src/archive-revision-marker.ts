import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
const MAX_BYTES=256;
/** An operator-owned opaque revision marker; never a public endpoint or database write. */
export async function readArchiveRevisionMarker(path:string):Promise<string|undefined>{
 try{
  const handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
   const stat=await handle.stat();
   if(!stat.isFile()||stat.size>MAX_BYTES)return undefined;
   const buffer=Buffer.alloc(MAX_BYTES+1);let length=0;
   while(length<buffer.length){
    const part=await handle.read(buffer,length,buffer.length-length,length);
    if(part.bytesRead===0)break;
    length+=part.bytesRead;
   }
   if(length>MAX_BYTES)return undefined;
   const token=buffer.subarray(0,length).toString('utf8').replace(/\r?\n$/,'');
   return /^[A-Za-z0-9._:-]{1,128}$/.test(token)?token:undefined;
  }finally{await handle.close();}
 }catch{return undefined;}
}
export function configuredRevisionSource(env:NodeJS.ProcessEnv=process.env):(()=>Promise<string|undefined>)|undefined{
 const path=env.WEATHER_ARCHIVE_REVISION_FILE;
 if(path===undefined)return undefined;
 if(!isAbsolute(path)||path.includes('\0'))throw Error('Invalid archive revision marker configuration');
 return ()=>readArchiveRevisionMarker(path);
}
