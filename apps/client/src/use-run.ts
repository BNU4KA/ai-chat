import {useEffect,useRef,useState} from 'react';
import {replaceEqualDeep,useQuery,useQueryClient} from '@tanstack/react-query';
import {appendUiText,appendUiWidget,uiBlockEventSchema,uiDocumentSchema} from '@ai-chat/contracts';
import {api} from './api';
import {readEvents,type RunEvent} from './stream';
import type {Snapshot,Approval,ToolCall,AgentQuestionItem} from './types';
export const activeStatus=(status:string)=>['queued','running','waiting_approval','waiting_input'].includes(status);
export function applyRunEvent(old:Snapshot,event:RunEvent):Snapshot{
 if(event.run_id!==old.run.id||BigInt(event.seq)<=BigInt(old.run.last_event_seq))return old;
 const value:Snapshot={...old,run:{...old.run,last_event_seq:event.seq},assistant_message:{...old.assistant_message}};
 const p=event.payload;
 if(event.type==='message.delta'&&p.message_id===old.assistant_message.id&&typeof p.delta==='string'){
   value.assistant_message.content+=p.delta;
   if(old.assistant_message.ui&&p.projection_only!==true)
     value.assistant_message.ui=appendUiText(old.assistant_message.ui,p.delta);
 }
 if(event.type==='message.ui.block'){
   const incoming=uiBlockEventSchema.safeParse(p);
   if(incoming.success&&incoming.data.message_id===old.assistant_message.id)
     value.assistant_message.ui=appendUiWidget(old.assistant_message.ui,old.assistant_message.content,incoming.data.block);
 }
 if(event.type==='run.started')value.run.status='running';
 if(event.type==='approval.required'){value.run.status='waiting_approval';value.approvals=[...old.approvals.filter(a=>a.id!==p.id),p as unknown as Approval];}
 if(event.type==='question.required'){value.run.status='waiting_input';value.questions=[...(old.questions??[]).filter(q=>q.id!==p.id),p as unknown as AgentQuestionItem];}
 if(event.type==='question.required'||event.type==='approval.required'){
   value.tool_calls=old.tool_calls.map(tool=>tool.id===p.tool_call_id?{...tool,status:value.run.status}:tool);
 }
 if(event.type==='question.resolved')value.questions=(old.questions??[]).filter(q=>q.id!==p.id);
 if(event.type==='approval.resolved')value.approvals=old.approvals.map(a=>a.id===p.approval_id?{...a,status:String(p.status)}:a);
 if(event.type==='tool.started')value.tool_calls=[...old.tool_calls.filter(t=>t.id!==p.tool_call_id),{id:String(p.tool_call_id),name:String(p.name),status:'executing',arguments:{}}];
 if(event.type==='tool.completed')value.tool_calls=old.tool_calls.map(t=>t.id===p.tool_call_id?{...t,status:String(p.status),safe_result:p.safe_result} as ToolCall:t);
 if(event.type==='run.completed'||event.type==='run.cancelled'||event.type==='run.failed'){
   value.run.status=event.type==='run.completed'?'completed':event.type==='run.cancelled'?'cancelled':'failed';
   value.run.error_code=typeof p.error_code==='string'?p.error_code:null;
   value.assistant_message.content=String(p.final_content??p.partial_content??value.assistant_message.content);
   if(p.ui!==undefined)value.assistant_message.ui=uiDocumentSchema.safeParse(p.ui).data;
   value.assistant_message.status=value.run.status==='completed'?'complete':value.run.status==='cancelled'?'cancelled':value.assistant_message.content?'partial':'failed';
 }
 return value;
}
function latestSnapshot(old: Snapshot|undefined, fresh: Snapshot) {
 return old&&BigInt(old.run.last_event_seq)>BigInt(fresh.run.last_event_seq)?old:fresh;
}
export const runQuery=(runId:string|undefined)=>({
 queryKey:['run',runId] as const,
 queryFn:async({signal}:{signal:AbortSignal})=>{
   const snapshot=await api<Snapshot>(`/v1/runs/${runId}`,{signal});
   if(snapshot.assistant_message.ui!==undefined)
     snapshot.assistant_message.ui=uiDocumentSchema.safeParse(snapshot.assistant_message.ui).data;
   return snapshot;
 },
 structuralSharing:(previous:unknown,next:unknown)=>replaceEqualDeep(
   previous,
   next&&typeof next==='object'&&'run'in next
     ?latestSnapshot(previous as Snapshot|undefined,next as Snapshot)
     :next,
 ),
});
export const withoutLiveText=(s:Snapshot):Snapshot=>activeStatus(s.run.status)?{...s,run:{...s.run,last_event_seq:''},assistant_message:{...s.assistant_message,content:'',ui:undefined}}:s;
export function useRun(runId:string|undefined,onEvent?:(event:RunEvent)=>void){
 const cache=useQueryClient();const[reconnecting,setReconnecting]=useState(false);
 const onEventRef=useRef(onEvent);onEventRef.current=onEvent;
 const query=useQuery({...runQuery(runId),select:withoutLiveText,enabled:!!runId,refetchInterval:q=>q.state.data&&activeStatus(q.state.data.run.status)?5000:false});
 useEffect(()=>{if(!runId)return;const controller=new AbortController();let mounted=true;
 void(async()=>{let delay=1000;let initial=true;while(!controller.signal.aborted){try{
   // Join the observer's in-flight read. Reconnects need a fresh cursor.
   const incoming=await cache.fetchQuery({...runQuery(runId),staleTime:initial?3000:0});
   initial=false;
   if(!mounted)return;
   const snapshot=cache.getQueryData<Snapshot>(['run',runId])??incoming;
   if(!activeStatus(snapshot.run.status))break;
   setReconnecting(false);
   let queued:RunEvent[]=[];let frame:ReturnType<typeof setTimeout>|null=null;
   const flush=()=>{frame=null;const events=queued;queued=[];if(events.length)cache.setQueryData<Snapshot>(['run',runId],old=>old?events.reduce(applyRunEvent,old):old);};
   try {await readEvents(runId,snapshot.run.last_event_seq,controller.signal,event=>{
     onEventRef.current?.(event);
     queued.push(event);
     if(event.type!=='message.delta'){if(frame)clearTimeout(frame);flush();}else if(!frame)frame=setTimeout(flush,32);
     if(event.type==='tool.completed'){void cache.invalidateQueries({queryKey:['run',runId]});void cache.invalidateQueries({queryKey:['conversation']});void cache.invalidateQueries({queryKey:['files']});}
     if(['run.completed','run.failed','run.cancelled'].includes(event.type)){void cache.invalidateQueries({queryKey:['run',runId]});void cache.invalidateQueries({queryKey:['messages']});void cache.invalidateQueries({queryKey:['runs']});void cache.invalidateQueries({queryKey:['conversations']});void cache.invalidateQueries({queryKey:['conversation']});void cache.invalidateQueries({queryKey:['files']});}
   });} finally {
     if(frame)clearTimeout(frame);
     if(mounted)flush();
   }
   const current=cache.getQueryData<Snapshot>(['run',runId]);if(current&&!activeStatus(current.run.status))break;
 }catch{if(controller.signal.aborted)break;if(mounted)setReconnecting(true);}
 await new Promise<void>(resolve=>{
   function done(){clearTimeout(timer);controller.signal.removeEventListener('abort',done);resolve();}
   const timer=setTimeout(done,delay);
   if(controller.signal.aborted)done();
   else controller.signal.addEventListener('abort',done,{once:true});
 });delay=Math.min(delay*2,10000);
 }})().finally(()=>{if(mounted)setReconnecting(false);});
 return()=>{mounted=false;controller.abort();};},[cache,runId]);
 return {data:query.data,reconnecting};
}
