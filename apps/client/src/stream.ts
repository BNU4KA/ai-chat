import { eventEnvelopeSchema } from '@ai-chat/contracts';
import {authorizedFetch} from './api';
export type RunEvent={run_id:string;seq:string;type:string;payload:Record<string,unknown>};
export async function readEvents(runId:string,after:string,signal:AbortSignal,onEvent:(event:RunEvent)=>void){
 const response=await authorizedFetch(`/v1/runs/${runId}/events?after_seq=${encodeURIComponent(after)}`,{signal});
 if(!response.body)throw new Error('Streaming is not available.');
 const reader=response.body.getReader();const decoder=new TextDecoder();let carry='';
 let cursor = BigInt(after);
 try {
  while (true) {
   const chunk = await reader.read();
   if (chunk.done) break;
   carry += decoder.decode(chunk.value, { stream: true });
   const blocks = carry.split(/\r?\n\r?\n/);
   carry = blocks.pop() ?? '';
   if (carry.length > 1_048_576) throw new Error('Stream event exceeded its size limit.');
   for (const block of blocks) {
    if (block.length > 1_048_576) throw new Error('Stream event exceeded its size limit.');
    const data = block.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
    if (!data) continue;
    const event = eventEnvelopeSchema.parse(JSON.parse(data));
    if (event.run_id !== runId || !/^\d{1,20}$/.test(event.seq)) throw new Error('Invalid run event.');
    const seq = BigInt(event.seq);
    if (seq <= cursor) continue;
    if (seq !== cursor + 1n) throw new Error('Run stream is missing events.');
    onEvent(event);
    cursor = seq;
   }
  }
 }
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
