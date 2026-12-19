import {readFileSync,statSync,realpathSync,existsSync} from 'node:fs'
import {join,dirname,isAbsolute,relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {sign,verify,createPrivateKey,randomBytes} from 'node:crypto'
import {deposits} from './deposits.mjs'
import {sourceFor,readFees} from './fee-source.mjs'
import {Keypair,PublicKey} from '@solana/web3.js'
import {fresh,locked,step,validate,check,digest} from './engine.mjs'
import {chain,commerce,checkChain,connection} from './providers.mjs'
import {publicView,publish} from './sync.mjs'

process.umask(0o077)
const root=realpathSync(join(dirname(fileURLToPath(import.meta.url)),'..'))
const env=process.env
const need=['CHIPS_CONFIG','CHIPS_DB','SOLANA_RPC','CHIPS_SIGNER','SP3ND_API_KEY','SP3ND_API_SECRET','CHIPS_PUBLISH_TOKEN']
const json=p=>JSON.parse(readFileSync(p,'utf8'))
function external(path){
  check(path && isAbsolute(path),'PRIVATE_PATH')
  const actual=realpathSync(path)
  const rel=relative(root,actual)
  check(isAbsolute(rel)||rel.startsWith('..'),'PRIVATE_PATH')
  if(process.platform!=='win32')check(!(statSync(actual).mode&0o077),'PRIVATE_PERMISSIONS')
  return actual
}
function purchaseKey(owner){
  check(process.platform==='win32' && !process.stdin.isTTY,'PRIVATE_PIPE')
  const input=readFileSync(0)
  try{
    check(input.length===64,'SIGNER_LENGTH')
    const key=Keypair.fromSecretKey(Uint8Array.from(input))
    check(String(key.publicKey)===owner,'WRONG_SIGNER')
    return key
  }finally{input.fill(0)}
}
async function main(mode='--doctor'){
  if(mode==='--test-pipe'){
    const key=purchaseKey(env.CHIPS_TEST_OWNER)
    const sk=createPrivateKey({format:'der',type:'pkcs8',key:Buffer.concat([
      Buffer.from('302e020100300506032b657004220420','hex'),key.secretKey.slice(0,32)])})
    const challenge=Buffer.concat([Buffer.from('CHIPS disposable local self-test only'),randomBytes(32)])
    check(verify(null,challenge,sk,sign(null,challenge,sk)),'LOCAL_SIGNER')
    console.log('Disposable local signer verified. No RPC.')
    return
  }
  const missing=need.filter(k=>!env[k])
  if(mode==='--quote'){
    const {pack,offices}=json(join(root,'data/state.json'))
    const office=offices.find(o=>o.id===process.argv[3])
    check(office,'OFFICE_REQUIRED')
    const api=commerce({},env)
    await api.checkAccess()
    const q=await api.cart(pack.asin,office.zip,pack.bags)
    console.log(JSON.stringify({office:office.id,asin:pack.asin,bags:pack.bags,
      priceUsd:q.subtotal/1e6,estimatedTotalUsd:q.amount/1e6,expiresAt:new Date(q.expires).toISOString(),
      orderCreated:false}))
    return
  }
  if(mode==='--check-partner'){
    const result=await commerce({},env).checkAccess()
    console.log('SP3ND account approved. Order read access verified.')
    console.log(result.walletMatched?'Registered agent wallet matched.':'No expected wallet supplied.')
    console.log('No checkout or payment attempted.')
    return
  }
  if(mode==='--doctor'){
    console.log(missing.length?'Missing '+missing.join(', '):'Required settings present')
    console.log('Worker not started. No requests or transactions.')
    return
  }
  check(['--init','--check','--once','--sync','--status'].includes(mode),'COMMAND')
  const config=json(external(env.CHIPS_CONFIG))
  const {offices,pack}=json(join(root,'data/state.json'))
  validate(config,offices)
  if(mode==='--once')check(config.asin===pack.asin && config.bags===pack.bags,'CATALOG_MISMATCH')
  const file=env.CHIPS_DB
  check(file && isAbsolute(file),'DATABASE')
  external(dirname(file))
  if(mode==='--init'){
    check(!existsSync(file) && !existsSync(join(root,'operations/public.json')),'EXISTING_LEDGER')
    await locked(file,()=>{},fresh(config))
    console.log('Private journal initialized')
    return
  }
  if(mode==='--check'){
    const conn=connection(env.SOLANA_RPC)
    const pump=await checkChain(conn,config)
    if(config.fundingMode==='manual'){
      const {rows}=await deposits(conn,config)
      console.log('Manual SOL deposits:',rows.length,'Total lamports:',rows.reduce((n,r)=>n+BigInt(r.lamports),0n).toString())
      return
    }
    const mint=new PublicKey(config.mint)
    const source=await sourceFor(conn,mint,new PublicKey(config.treasury))
    const fees=await readFees(pump,mint,source)
    console.log('Verified recipient. Fee scope:',fees.scope,'Lamports:',fees.lamports.toString(),'Eligible:',fees.canCollect)
    return
  }
  external(file)
  if(mode==='--status')return locked(file,s=>console.log({
    hold:s.hold||null,creditsMicroUSDC:s.credits,unconvertedLamports:s.lamports,
    payments:s.boxes.length,pending:s.pending?.sig||null,review:!!s.active,
    lastDepositScan:s.depositScanAt?new Date(s.depositScanAt).toISOString():null,
    lastCheck:s.claimHour==null?null:new Date(s.claimHour*3600000).toISOString(),
    retryAfter:s.retryAt?new Date(s.retryAt).toISOString():null,
    checkout:s.active?.registering?'checking payment registration':s.active?.prepared?'prepared':null
  }))
  check(env.CHIPS_PUBLISH_TOKEN && env.CHIPS_PUBLIC_MINT===config.mint,'PUBLISH_DISABLED')
  const sync=()=>locked(file,async s=>{
    check(s.treasury===config.treasury && s.mint===config.mint,'IDENTITY')
    const view=publicView(s,config)
    if(digest(view)!==s.published || mode==='--sync'){
      await publish(view,env.CHIPS_PUBLISH_TOKEN)
      s.published=digest(view)
    }
    check(!s.hold,'RECONCILE')
  })
  if(mode==='--sync'){
    await checkChain(connection(env.SOLANA_RPC),config)
    return sync()
  }
  check(!missing.length && env.CHIPS_ENABLE===config.mint,'NOT_ARMED')
  const viaPipe=env.CHIPS_SIGNER==='windows-purchase-pipe'
  if(viaPipe)check(config.fundingMode==='manual' && config.purchasePolicy==='hourly-balance' &&
    env.SP3ND_AGENT_PUBLIC_KEY && !existsSync(file+'.pause'),'WINDOWS_POLICY')
  const key=viaPipe?purchaseKey(config.treasury):Keypair.fromSecretKey(Uint8Array.from(json(external(env.CHIPS_SIGNER))))
  const io={...await chain(config,env,key),...commerce(config,env)}
  await io.checkAccess()
  await sync()
  // The timer also re-checks this switch on each invocation.
  for(let i=0;i<18;i++){
    if(existsSync(file+'.pause'))break
    const result=await locked(file,async s=>{
      check(!s.pending||s.policy===digest(config),'POLICY_CHANGED')
      s.policy=digest(config)
      return step(s,config,io)
    })
    console.log(result)
    if(['waiting','carry forward','quote pending','reconciliation required','retry scheduled','payment pending'].includes(result))break
    if(result==='confirming')await wait(2500)
  }
  await sync()
}
main(process.argv[2]).catch(err=>{
  console.error(/^CHIPS_[A-Z0-9_]+$/.test(err.message)?err.message:'Worker stopped. Check configuration, RPC, providers and private journal.')
  process.exitCode=1
})
