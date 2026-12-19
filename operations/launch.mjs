import {parseSource,readFees} from './fee-source.mjs'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {PublicKey, Connection} from '@solana/web3.js'
import {getTokenMetadata, unpackMint, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID} from '@solana/spl-token'
import {bondingCurvePda, feeSharingConfigPda, isSolLikeQuoteMint, OnlinePumpSdk,
  PUMP_PROGRAM_ID, PUMP_SDK} from '@pump-fun/pump-sdk'

const genesis='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
const mpl=new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s')
const url='https://api.github.com/repos/cianmanrun/CHIPS/contents/mint.json?ref=launch-config'
const file='repos/cianmanrun/CHIPS/contents/mint.json'
function requireThat(ok,code){if(!ok)throw new Error('CHIPS_'+code)}

export function mintKey(value){
  requireThat(typeof value==='string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value),'INVALID_MINT')
  let key
  try{key=new PublicKey(value)}catch{throw new Error('CHIPS_INVALID_MINT')}
  requireThat(String(key)===value&&!key.equals(PublicKey.default),'INVALID_MINT')
  return key
}
function legacyMeta(mint,info){
  if(!info?.owner.equals(mpl) || info.data[0]!==4 || !mint.equals(new PublicKey(info.data.subarray(33,65))))return null
  let pos=65
  function read(){
    const size=info.data.readUInt32LE(pos)
    pos+=4
    requireThat(size<=256 && pos+size<=info.data.length,'METADATA')
    const value=info.data.subarray(pos,pos+size).toString('utf8').replaceAll('\0','')
    pos+=size
    return value
  }
  return {name:read(),symbol:read()}
}
export async function inspect(value,conn,commitment='confirmed'){
  const mint=mintKey(value),curve=bondingCurvePda(mint)
  const meta=PublicKey.findProgramAddressSync([Buffer.from('metadata'),mpl.toBuffer(),mint.toBuffer()],mpl)[0]
  const [network,batch]=await Promise.all([conn.getGenesisHash(),conn.getMultipleAccountsInfoAndContext([mint,curve,meta,feeSharingConfigPda(mint)],commitment)])
  requireThat(network===genesis,'NOT_MAINNET')
  const [account,bonding,metadata,config]=batch.value
  requireThat(account && [TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID].some(id=>id.equals(account.owner)),'UNKNOWN_MINT')
  const token=unpackMint(mint,account,account.owner)
  requireThat(token.isInitialized && token.supply>0n,'INACTIVE_MINT')
  requireThat(bonding?.owner.equals(PUMP_PROGRAM_ID),'NOT_PUMP')
  const decoded=PUMP_SDK.decodeBondingCurve(bonding)
  let info=legacyMeta(mint,metadata)
  if(account.owner.equals(TOKEN_2022_PROGRAM_ID)){
    const embedded=await getTokenMetadata(conn,mint,commitment,account.owner)
    if(embedded?.mint.equals(mint))info=embedded
  }
  requireThat(info?.symbol && info?.name,'MISSING_METADATA')
  const source=parseSource(mint,decoded,config)
  return {mint:value,slot:batch.context.slot,commitment,symbol:info.symbol,name:info.name,
    decimals:token.decimals,supplyRaw:token.supply.toString(),curve:String(curve),graduated:decoded.complete,
    quote:isSolLikeQuoteMint(decoded.quoteMint)?'SOL':String(decoded.quoteMint),
    creator:String(decoded.creator),creatorType:source.kind,soleRecipient:source.recipient?.toBase58()??null,
    cashback:!!decoded.isCashbackCoin,holderReward:!!decoded.isHolderReward}
}
export function publicRecord(old,info){
  requireThat(old?.version===1 && Number.isSafeInteger(old.revision) && old.revision>0,'CHANNEL_FORMAT')
  requireThat(old.mint===null || old.mint===info?.mint && !!info,'MINT_ALREADY_SET')
  if(info){
    mintKey(info.mint)
    requireThat(info.symbol.toUpperCase()==='CHIPS','UNEXPECTED_TICKER')
    requireThat(info.commitment==='finalized','NOT_FINALIZED')
    if(old.mint===info.mint)return old
  }
  return {version:1,revision:old.revision+1,mint:info?.mint??null}
}
function gh(args,input){
  return JSON.parse(execFileSync('gh',['api',...args],{input,encoding:'utf8',timeout:20000,
    windowsHide:true,stdio:['pipe','pipe','pipe']}))
}
function githubRecord(){
  const r=gh([file+'?ref=launch-config'])
  return {sha:r.sha,data:JSON.parse(Buffer.from(r.content,'base64').toString())}
}
export async function update(info){
  const old=githubRecord()
  const data=publicRecord(old.data,info)
  const start=Date.now()
  if(data!==old.data){
    const body={branch:'launch-config',sha:old.sha,message:info?'Publish verified CHIPS mint':'Check prelaunch delivery with empty mint',
      content:Buffer.from(JSON.stringify(data)+'\n').toString('base64')}
    gh(['--method','PUT',file,'--input','-'],JSON.stringify(body))
  }
  for(let i=0;i<12;i++){
    try{
      const r=await fetch(url+'&v='+Math.floor(Date.now()/2000),{headers:{Accept:'application/vnd.github.raw+json'},signal:AbortSignal.timeout(3000),redirect:'error'})
      if(r.ok){
        const seen=await r.json()
        if(seen.version===1 && seen.mint===data.mint && seen.revision===data.revision)
          return {...data,writeToReadMs:Date.now()-start}
      }
    }catch{}
    await new Promise(resolve=>setTimeout(resolve,1000))
  }
  throw new Error('CHIPS_CHECK_REMOTE_BEFORE_RETRY')
}
async function main(){
  const [cmd,value,...extra]=process.argv.slice(2)
  requireThat(!extra.length,'EXTRA_ARGUMENTS')
  if(cmd==='ping' && !value)return console.log(await update(null))
  requireThat(['inspect','publish'].includes(cmd),'EXPECTED_INSPECT_OR_PUBLISH')
  mintKey(value)
  const rpc=process.env.SOLANA_RPC||'https://api.mainnet-beta.solana.com'
  requireThat(new URL(rpc).protocol==='https:','HTTPS_RPC')
  const conn=new Connection(rpc,{disableRetryOnRateLimit:true,fetch:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(8000)})})
  const t=Date.now()
  const info=await inspect(value,conn,cmd==='publish'?'finalized':'confirmed')
  const result={...info,rpcMs:Date.now()-t}
  if(cmd==='publish'){
    const written=await update(info)
    console.log(JSON.stringify({...result,channel:written,totalMs:Date.now()-t}))
  }else{
    if(info.soleRecipient && info.quote==='SOL'){
      try{
        const fees=await readFees(new OnlinePumpSdk(conn),new PublicKey(value),{
          recipient:new PublicKey(info.soleRecipient),kind:info.creatorType,sol:true})
        result.fees={scope:fees.scope,lamports:String(fees.lamports),canCollect:fees.canCollect}
      }catch{ result.fees=null }
    }
    console.log(JSON.stringify({...result,readOnly:true,totalMs:Date.now()-t}))
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(e=>{
    console.error(/^CHIPS_[A-Z_]+$/.test(e.message)?e.message:'CHIPS_RPC_OR_GITHUB_ERROR')
    process.exitCode=1
  })
}
