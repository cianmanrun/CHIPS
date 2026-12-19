import {deposits} from './deposits.mjs'
import {inspect} from './launch.mjs'
import {sourceFor,claimPlan} from './fee-source.mjs'
import {Connection, PublicKey, Keypair, SystemProgram, ComputeBudgetProgram, TransactionInstruction,
  TransactionMessage, VersionedTransaction} from '@solana/web3.js'
import {getAssociatedTokenAddressSync as ata, NATIVE_MINT, createSyncNativeInstruction,
  createTransferCheckedInstruction as transfer, createAssociatedTokenAccountIdempotentInstruction as createAta,
  createCloseAccountInstruction, unpackAccount} from '@solana/spl-token'
import {OnlinePumpSdk} from '@pump-fun/pump-sdk'
import bs58 from 'bs58'
import {check, positive, units} from './engine.mjs'

const USDC=new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
const MEMO=new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
const SOL=NATIVE_MINT
const ROUTER='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'
const knownCodes=new Set([
  'ORDER_NOT_PAYMENT_READY','ORDER_NOT_PAYABLE','PAYMENT_SETTLEMENT_IN_PROGRESS',
  'PAYMENT_SETTLEMENT_UNKNOWN','IDEMPOTENCY_CONFLICT','PAYMENT_ATTEMPT_EXISTS','PAYMENT_ATTEMPT_INVALID',
  'ORDER_CHANGED','PAYMENT_TOTAL_INVALID','PAYMENT_AMOUNT_INVALID','TEST_PAYMENT_UNSUPPORTED',
  'QUOTE_EXPIRED','QUOTE_REVISION_MISMATCH','CART_EXPIRED','RATE_LIMITED'
])
export function providerError(status,data){
  const code=data?.code || data?.error?.code || data?.error_code || data?.error
  if(knownCodes.has(code))return code
  return status===429?'RATE_LIMITED':'HTTP_'+status
}
async function request(url, headers, body, postStatus) {
  const response=await fetch(url,{method:body?'POST':'GET',headers,redirect:'error',
    signal:AbortSignal.timeout(url.endsWith('/createPartnerCart')?60000:15000),body:body?JSON.stringify(body):undefined})
  const data=await response.json().catch(()=>null)
  check(response.ok && data && data.success!==false && !data.error, providerError(response.status,data))
  if(postStatus && data.status!=='confirmed')check(postStatus===response.status,'UNEXPECTED_PAYMENT_RESPONSE')
  return data
}
export function commerce(c,e,send=request) {
  const call=(path,body,key,status)=>send('https://us-central1-sp3nddotshop-prod.cloudfunctions.net/'+path,
    {'Content-Type':'application/json','X-API-Key':e.SP3ND_API_KEY,'X-API-Secret':e.SP3ND_API_SECRET,
      ...(key?{'Idempotency-Key':key}:{})},body,status)
  return {
    async checkAccess(){
      check(e.SP3ND_API_KEY?.trim() && e.SP3ND_API_SECRET?.trim(),'PARTNER_CREDENTIALS_REQUIRED')
      const result=await call('getAgentStatus')
      const agent=result?.agent
      check(result?.success===true && agent?.status==='approved','PARTNER_NOT_APPROVED')
      const wallet=agent.solana_public_key
      check(typeof wallet==='string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet),'PARTNER_RESPONSE')
      if(e.SP3ND_AGENT_PUBLIC_KEY)check(wallet===e.SP3ND_AGENT_PUBLIC_KEY,'PARTNER_WALLET_MISMATCH')
      const sample=await call('getPartnerOrders?limit=1')
      check(sample?.success===true && Array.isArray(sample.orders),'PARTNER_ORDERS_UNAVAILABLE')
      return {approved:true,walletMatched:!!e.SP3ND_AGENT_PUBLIC_KEY}
    },
    async cart(asin,zip,bags){
      check(/^[A-Z0-9]{10}$/.test(asin) && /^\d{5}$/.test(zip) && positive(bags),'CART_INPUT')
      const result=await call('createPartnerCart',{ship_to_country:'United States',
        ship_to_postal_code:zip,items:[{product_url:'https://www.amazon.com/dp/'+asin,quantity:1}]})
      const cart=result.cart??result
      check(typeof cart.cart_id==='string' && /^[a-zA-Z0-9_-]{1,160}$/.test(cart.cart_id),'CART_ID')
      const fresh=await call('getPartnerCart/'+cart.cart_id)
      const quote=fresh.cart??fresh
      check(quote.cart_id===cart.cart_id,'CART_MISMATCH')
      const item=quote.items?.[0]
      check(quote.items?.length===1 && item?.product_id===asin && item.quantity===1,'CART_CONTENTS')
      check(item.amazon_shipping_quote_postal_code===zip && item.amazon_shipping_quote_country==='UNITED STATES','CART_DESTINATION')
      check(item.source_currency==='USD' && item.pricing_status==='verified' &&
        quote.payment_ready===true && !quote.requires_manual_quote,'CART_UNVERIFIED')
      const title=String(item.product_title).toLowerCase().replaceAll('’',"'")
      check(title.includes('pack of '+bags+')') && (asin!=='B072M1NC4M' ||
        (bags===40 && title==="lay's potato chips, classic, 1 ounce (pack of 40)")),'CART_PACK_CHANGED')
      const expires=Date.parse(quote.expires_at)
      check(expires>Date.now()+60000,'CART_EXPIRED')
      const amount=units(quote.total_amount)
      const subtotal=units(quote.subtotal)
      check(amount>=subtotal && subtotal===units(item.price),'CART_TOTAL')
      return {id:cart.cart_id,amount,subtotal,expires}
    },
    async create(body,key){
      const result=await call('createPartnerOrder',body,key)
      return (result.order??result).order_id
    },
    order:async id=>{
      const r=await call('getPartnerOrder?order_id='+encodeURIComponent(id))
      const o=r.order || r
      check(o.order_id===id && typeof o.status==='string','ORDER_MISMATCH')
      return o
    },
    shipping:(id,opt)=>call('selectPartnerOrderShippingOption',{order_id:id,shipping_option_id:opt}),
    payment:id=>call('createPartnerTransaction',{order_id:id,sender_address:c.treasury},null,201)
  }
}
export function sendInstructions(owner,to,amount,memo){
  return [transfer(ata(USDC,owner),USDC,ata(USDC,to),owner,BigInt(amount),6),
    new TransactionInstruction({keys:[],programId:MEMO,data:Buffer.from(memo,'utf8')})]
}
export async function checkChain(conn,c){
  const owner=new PublicKey(c.treasury)
  const mint=new PublicKey(c.mint)
  const payee=new PublicKey(c.payee)
  check(PublicKey.isOnCurve(owner) && PublicKey.isOnCurve(payee) && !owner.equals(payee),'WALLETS')
  check(await conn.getGenesisHash()==='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d','NOT_MAINNET')
  const pump=new OnlinePumpSdk(conn)
  if(c.fundingMode==='manual'){
    const info=await inspect(c.mint,conn,'finalized')
    check(info.symbol.toUpperCase()==='CHIPS','WRONG_MINT')
  }else await sourceFor(conn,mint,owner)
  check(!(await conn.getAccountInfo(ata(SOL,owner))),'DEDICATED_NATIVE_ONLY')
  return pump
}
export const connection=url=>{
  check(new URL(url).protocol==='https:','HTTPS_RPC')
  return new Connection(url,{commitment:'finalized',disableRetryOnRateLimit:true})
}
// Build and validate exactly the same instruction plan for preflight and execution.
// The probe takes a public key only, without loading a signer or sending a transaction.
export async function probeSwap(conn,owner,amount,env={}){
  check(positive(amount),'PROBE_AMOUNT')
  return buildSwap(conn,owner,amount,env,1,async(ix,extra,tables,minBalance)=>{
    const message=new TransactionMessage({payerKey:owner,recentBlockhash:String(PublicKey.default),instructions:[
      ComputeBudgetProgram.setComputeUnitLimit({units:1000000}),...ix]}).compileToV0Message(tables)
    const size=new VersionedTransaction(message).serialize().length
    check(size<=1232,'OVERSIZE')
    return {size,signatures:message.header.numRequiredSignatures}
  })
}
export async function chain(c,e,signer) {
  const conn=connection(e.SOLANA_RPC)
  const pump=await checkChain(conn,c)
  const owner=signer.publicKey, dst=ata(USDC,owner)
  check(String(owner)===c.treasury,'WRONG_SIGNER')
  async function prepare(ix,extra=[],tables=[],outMin=0,amount=0) {
    const {blockhash,lastValidBlockHeight}=await conn.getLatestBlockhash('confirmed')
    const msg=new TransactionMessage({payerKey:owner,recentBlockhash:blockhash,instructions:[
      ComputeBudgetProgram.setComputeUnitLimit({units:1000000}),...ix]}).compileToV0Message(tables)
    const tx=new VersionedTransaction(msg)
    check(tx.serialize().length<=1232,'OVERSIZE')
    // No signed bytes leave this process before the journal is committed.
    const sim=await conn.simulateTransaction(tx,{sigVerify:false,commitment:'confirmed',
      accounts:{encoding:'base64',addresses:[String(owner),String(dst)]}})
    check(!sim.value.err && sim.value.accounts?.[0].lamports>=c.reserveLamports,'SIMULATION_OR_RESERVE')
    if(outMin){
      const a=sim.value.accounts[1]
      const account=unpackAccount(dst,{...a,owner:new PublicKey(a.owner),data:Buffer.from(a.data[0],'base64')})
      check(account.owner.equals(owner) && account.mint.equals(USDC) && account.amount>=BigInt(outMin),'SIM_OUTPUT')
      check(await conn.getBalance(owner)>=amount+c.reserveLamports+5000000,'RENT_AND_FEES')
    }
    tx.sign([signer,...extra])
    return {raw:Buffer.from(tx.serialize()).toString('base64'),sig:bs58.encode(tx.signatures[0]),height:lastValidBlockHeight}
  }
  return {
    deposits:cursor=>deposits(conn,c,cursor),
    balance:()=>conn.getBalance(owner,'finalized'),
    async claim(){
      check(c.fundingMode!=='manual','MANUAL_FUNDING')
      const mint=new PublicKey(c.mint)
      const source=await sourceFor(conn,mint,owner)
      const ix=await claimPlan(pump,mint,source,owner,c.minClaimLamports)
      return ix?prepare(ix):null
    },
    async swap(amount){
      return buildSwap(conn,owner,amount,e,c.minUsdPerSol,prepare)
    },
    async pay(amount,memo){return prepare(sendInstructions(owner,new PublicKey(c.payee),amount,memo))},
    async receipt(p){
      const status=(await conn.getSignatureStatuses([p.sig],{searchTransactionHistory:true})).value[0]
      if(status?.err)return {hold:'failed transaction'}
      if(!status){
        if(await conn.getBlockHeight('confirmed')>p.height)return {hold:'expired signature'}
        const bytes=Buffer.from(p.raw,'base64')
        const tx=VersionedTransaction.deserialize(bytes)
        check(bs58.encode(tx.signatures[0])===p.sig && tx.message.staticAccountKeys[0].equals(owner),'SIGNED_BYTES')
        const sent=await conn.sendRawTransaction(bytes,{maxRetries:1,preflightCommitment:'confirmed'})
        check(sent===p.sig,'SIGNATURE')
        return {}
      }
      if(status.confirmationStatus!=='finalized')return {}
      const r=await conn.getTransaction(p.sig,{commitment:'finalized',maxSupportedTransactionVersion:0})
      if(!r?.meta || !r.blockTime)return {}
      const m=r.meta
      check(!m.err && r.transaction.message.staticAccountKeys[0].equals(owner),'RECEIPT')
      const usd=rows=>rows.filter(x=>x.owner===c.treasury && x.mint===String(USDC))
        .reduce((n,x)=>n+BigInt(x.uiTokenAmount.amount),0n)
      const usdc=Number(usd(m.postTokenBalances)-usd(m.preTokenBalances))
      const keys=[...r.transaction.message.staticAccountKeys,...(m.loadedAddresses?.writable||[])]
      const i=keys.findIndex(k=>k.equals(dst))
      const rent=i<0?0:m.postBalances[i]-m.preBalances[i]
      const sol=m.postBalances[0]-m.preBalances[0]+m.fee+rent
      return {time:r.blockTime*1000,fee:m.fee,sol,usdc}
    }
  }
}

async function buildSwap(conn,owner,amount,e,minUsdPerSol,prepare){
  const dst=ata(USDC,owner)
  // A fresh account controls exactly the WSOL input. Jupiter never
  // receives the treasury signer. Discard all remote setup/cleanup ixs.
  const temp=Keypair.generate(), user=temp.publicKey, src=ata(SOL,user)
  const query=new URLSearchParams({inputMint:String(SOL),outputMint:String(USDC),amount:String(amount),
    taker:String(user),destinationTokenAccount:String(dst),wrapAndUnwrapSol:'false',
    slippageBps:'50',maxAccounts:'26',transactionVersion:'0'})
  const q=await request('https://api.jup.ag/swap/v2/build?'+query,e.JUP_API_KEY?{'x-api-key':e.JUP_API_KEY}:{})
  const floor=Number(q.otherAmountThreshold)
  check(q.inputMint===String(SOL) && q.outputMint===String(USDC) && q.swapMode==='ExactIn' &&
    Number(q.inAmount)===amount && positive(floor) && BigInt(floor)*1000n>=BigInt(amount)*BigInt(minUsdPerSol) &&
    BigInt(floor)*10000n>=BigInt(q.outAmount)*9950n,'SWAP_LIMIT')
  const route=q.swapInstruction
  check(route.programId===ROUTER,'ROUTER')
  const keys=route.accounts.map(k=>({...k,pubkey:new PublicKey(k.pubkey)}))
  check(keys.every(k=>!k.pubkey.equals(owner) && (!k.isSigner || k.pubkey.equals(user))) &&
    [src,dst].every(address=>keys.some(k=>k.isWritable && k.pubkey.equals(address))),'ROUTE_ACCOUNTS')
  const tables=await Promise.all(Object.keys(q.addressesByLookupTableAddress||{}).map(async a=>{
    const t=await conn.getAddressLookupTable(new PublicKey(a))
    check(t.value?.isActive(),'INVALID_LOOKUP')
    return t.value
  }))
  const before=await conn.getAccountInfo(dst)
  const minBalance=(before?unpackAccount(dst,before).amount:0n)+BigInt(floor)
  // RouteV2 can require a taker-owned output account even with a separate destination.
  const takerOut=ata(USDC,user)
  const needsOut=keys.some(k=>k.pubkey.equals(takerOut))
  const ix=[createAta(owner,src,user,SOL),createAta(owner,dst,owner,USDC),
    ...(needsOut?[createAta(owner,takerOut,user,USDC)]:[]),
    SystemProgram.transfer({fromPubkey:owner,toPubkey:src,lamports:amount}),createSyncNativeInstruction(src),
    new TransactionInstruction({programId:new PublicKey(ROUTER),keys,data:Buffer.from(route.data,'base64')}),
    // SPL Token checks available funds even on a self-transfer.
    transfer(dst,USDC,dst,owner,minBalance,6),createCloseAccountInstruction(src,owner,user),
    ...(needsOut?[createCloseAccountInstruction(takerOut,owner,user)]:[])]
  return {...await prepare(ix,[temp],tables,minBalance,amount),floor}
}
