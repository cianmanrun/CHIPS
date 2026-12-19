import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {PublicKey} from '@solana/web3.js'
import {check} from './engine.mjs'
import {observe} from './deposits.mjs'
import {connection,probeSwap} from './providers.mjs'
import {mintKey,inspect} from './launch.mjs'

const read=(file,def)=>existsSync(file)?JSON.parse(readFileSync(file,'utf8')):def
function replace(file,data){
  const tmp=file+'.'+process.pid+'.tmp'
  writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{mode:0o600})
  renameSync(tmp,file)
}
export function merge(previous,scan,treasury){
  check(!previous || previous.treasury===treasury,'WATCH_WALLET_CHANGED')
  const seen=new Map((previous?.rows||[]).map(x=>[x.sig,x]))
  for(const row of scan.rows){
    const old=seen.get(row.sig)
    check(!old || JSON.stringify(old)===JSON.stringify(row),'WATCH_CONFLICT')
    seen.set(row.sig,row)
  }
  return {treasury,cursor:scan.newest??previous?.cursor,rows:[...seen.values()]}
}
export function summary(rows,sender,now){
  const filtered=rows.filter(r=>sender && r.sender===sender)
  const cutoff=Math.floor(now/3600000)*3600000
  const sum=entries=>entries.reduce((n,x)=>n+BigInt(x.lamports),0n).toString()
  return {observedTransfers:rows.length,matchedTransfers:filtered.length,unmatchedTransfers:rows.length-filtered.length,
    lifetimeMatchedLamports:sum(filtered),matchedThisHourLamports:sum(filtered.filter(x=>Date.parse(x.at)>=cutoff))}
}
export async function watch(dir,{probe=false}={}){
  const now=Date.now(),statusFile=join(dir,'watch-status.json'),history=join(dir,'observations.json')
  const treasury=readFileSync(join(dir,'address.txt'),'utf8').trim()
  const owner=mintKey(treasury)
  check(PublicKey.isOnCurve(owner),'TREASURY')
  const state={checkedUTC:new Date(now).toISOString(),mode:'observation-only',treasury,checkoutEnabled:false}
  try{
    const conn=connection(process.env.SOLANA_RPC||'https://api.mainnet-beta.solana.com')
    check(await conn.getGenesisHash()==='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d','NOT_MAINNET')
    const prev=read(history,null)
    const [balance,scan]=await Promise.all([conn.getBalance(owner,'finalized'),observe(conn,treasury,prev?.cursor)])
    const journal=merge(prev,scan,treasury)
    if(!prev||prev.cursor!==journal.cursor)replace(history,journal)
    const cfg=read(join(dir,'policy.local.json'),{})
    check(cfg.treasury===treasury,'TREASURY_MISMATCH')
    if(cfg.fundingSender)check(PublicKey.isOnCurve(mintKey(cfg.fundingSender)) && cfg.fundingSender!==treasury,'SENDER')
    Object.assign(state,{balanceLamports:balance,senderConfigured:!!cfg.fundingSender,...summary(journal.rows,cfg.fundingSender,now)})
    const old=read(statusFile,{})
    try{
      if(!old.channel || now-old.channel.checked>=300000 || probe){
        const r=await fetch('https://raw.githubusercontent.com/cianmanrun/CHIPS/launch-config/mint.json?v='+Math.floor(now/300000),
          {redirect:'error',signal:AbortSignal.timeout(7000)})
        check(r.ok,'CHANNEL')
        const record=await r.json()
        check(record.version===1 && Number.isSafeInteger(record.revision),'CHANNEL_DATA')
        if(record.mint!==null){
          const token=await inspect(record.mint,conn,'finalized')
          check(token.symbol.toUpperCase()==='CHIPS','WRONG_MINT')
        }
        state.channel={checked:now,mint:record.mint,revision:record.revision}
      }else state.channel=old.channel
    }catch{state.channelUnavailable=true}
    if(probe){
      const amount=400000000
      const result=await probeSwap(conn,owner,amount,process.env)
      state.probe={checkedUTC:state.checkedUTC,inputLamports:amount,...result}
    }else if(old.probe)state.probe=old.probe
    state.ok=true
  }catch(e){
    state.ok=false
    state.error=/^CHIPS_[A-Z0-9_]+$/.test(e.message)?e.message:'CHECK_FAILED'
  }
  replace(statusFile,state)
  return state
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const status=await watch(join(process.env.LOCALAPPDATA,'CHIPS','purchase'),{probe:process.argv[2]==='--probe'})
  console.log(JSON.stringify(status))
  if(!status.ok)process.exitCode=1
}
