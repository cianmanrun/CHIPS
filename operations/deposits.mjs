import {PublicKey,SystemProgram} from '@solana/web3.js'
import {check,positive} from './engine.mjs'

// A wallet transfer proves a deposit, not the source of the sender's funds.
export function depositRow(tx,signature,c){
  check(tx?.transaction?.signatures?.[0]===signature && tx.meta && positive(tx.blockTime),'DEPOSIT_RECEIPT')
  if(tx.meta.err)return null
  const {accountKeys, instructions}=tx.transaction.message
  const dst=accountKeys.findIndex(k=>String(k.pubkey)===c.treasury)
  const src=accountKeys.find(k=>String(k.pubkey)===c.fundingSender)
  if(!src?.signer || dst<0 || accountKeys[dst].signer || !accountKeys[dst].writable)return null
  const transfers=instructions.filter(ix=>String(ix.programId)===String(SystemProgram.programId)
    && ix.parsed?.type==='transfer' && ix.parsed.info.source===c.fundingSender
    && ix.parsed.info.destination===c.treasury)
  if(transfers.length!==1)return null
  const lamports=transfers[0].parsed.info.lamports
  const before=tx.meta.preBalances[dst],after=tx.meta.postBalances[dst]
  if(!positive(lamports)||!Number.isSafeInteger(before)||!Number.isSafeInteger(after)||after-before!==lamports)return null
  return {type:'deposit',at:new Date(tx.blockTime*1000).toISOString(),sig:signature,lamports,networkFee:0}
}

export async function deposits(conn,c,cursor){
  const account=new PublicKey(c.treasury)
  const signatures=[]
  let before
  // Stop only on our durable cursor or the end of the RPC's available history.
  for(;;){
    const page=await conn.getSignaturesForAddress(account,{limit:100,before},'finalized')
    const index=page.findIndex(r=>r.signature===cursor)
    signatures.push(...(index<0?page:page.slice(0,index)))
    if(index>=0)break
    if(page.length<100){check(!cursor,'MISSING_DEPOSIT_HISTORY');break}
    check(signatures.length<2000 && before!==page.at(-1).signature,'DEPOSIT_BACKLOG')
    before=page.at(-1).signature
  }
  const newest=signatures[0]?.signature||cursor
  const rows=[]
  for(const r of signatures.reverse()){
    if(r.err)continue
    const tx=await conn.getParsedTransaction(r.signature,{commitment:'finalized',maxSupportedTransactionVersion:0})
    const row=depositRow(tx,r.signature,c)
    if(row)rows.push(row)
  }
  return {rows,newest}
}
