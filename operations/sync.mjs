import {nextOffice,check} from './engine.mjs'

// Explicit allowlist. Never serialize the journal, a partner response or contacts.
export function publicView(s,c){
  return JSON.parse(JSON.stringify({version:1,mint:s.mint,treasury:s.treasury,queue:nextOffice(s,c),paused:!!s.hold,review:!!s.active,
    entries:s.entries.map(({type,at,sig,networkFee,lamports,micro,n})=>({type,at,sig,networkFee,lamports,micro,n})),
    boxes:s.boxes.map(({n,office,asin,bags,cost,sig,to,status,steps})=>{
      const {planned,quoted,paid,ordered,shipped,delivered}=steps
      return {n,office,asin,bags,cost,sig,to,status,steps:{planned,quoted,paid,ordered,shipped,delivered}}
    })}))
}
export async function publish(view,token,send=fetch) {
  const url='https://api.github.com/repos/cianmanrun/CHIPS/contents/operations/public.json'
  const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json'}
  const options=()=>({headers,redirect:'error',signal:AbortSignal.timeout(15000)})
  const res=await send(url+'?ref=main',options())
  check(res.ok||res.status===404,'PUBLISH_READ')
  const content=JSON.stringify(view)+'\n'
  let sha
  if(res.ok){
    const old=await res.json()
    sha=old.sha
    const text=Buffer.from(old.content,'base64').toString()
    if(content===text)return
    const prior=JSON.parse(text)
    check(prior.mint===view.mint && prior.treasury===view.treasury &&
      prior.entries.every((e,i)=>JSON.stringify(view.entries[i])===JSON.stringify(e)) &&
      prior.boxes.every((b,i)=>Object.entries(b.steps).every(([k,v])=>view.boxes[i]?.steps[k]===v)),'HISTORY_CONFLICT')
  }
  if(!sha){
    const announcement=await send('https://api.github.com/repos/cianmanrun/CHIPS/contents/mint.json?ref=launch-config',options())
    check(announcement.ok,'LAUNCH_READ')
    const current=JSON.parse(Buffer.from((await announcement.json()).content,'base64').toString())
    check(current.version===1 && current.mint===view.mint,'LAUNCH_MISMATCH')
  }
  check(Buffer.byteLength(content)<1000000,'ARCHIVE_REQUIRED')
  const push=await send(url,{...options(),method:'PUT',body:JSON.stringify({branch:'main',sha,
    message:'Sync verified CHIPS activity',content:Buffer.from(content).toString('base64')})})
  check(push.ok,'PUBLISH_WRITE')
}
