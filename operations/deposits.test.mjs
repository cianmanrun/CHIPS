import test from 'node:test'
import assert from 'node:assert/strict'
import {Keypair,SystemProgram} from '@solana/web3.js'
import {cpSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fresh,step} from './engine.mjs'
import {depositRow,deposits} from './deposits.mjs'
import {project} from './project.mjs'
import {publicView} from './sync.mjs'
const key=()=>String(Keypair.generate().publicKey)
const config={treasury:key(),mint:key(),fundingMode:'manual',fundingSender:key(),reserveLamports:10000000,
  maxSwapLamports:900000000,minClaimLamports:2000000,queue:[],maxOrder:1,maxDaily:1,minCheckout:1}
const sig='3'.repeat(87)
function receipt(){
  return {blockTime:1780012300,transaction:{signatures:[sig],message:{
    accountKeys:[{pubkey:config.fundingSender,signer:true},{pubkey:config.treasury,writable:true,signer:false}],
    instructions:[{programId:SystemProgram.programId,parsed:{type:'transfer',info:{source:config.fundingSender,
      destination:config.treasury,lamports:100000000}}}]}},meta:{err:null,preBalances:[200005000,0],postBalances:[100000000,100000000]}}
}
const row=depositRow(receipt(),sig,config)
test('a direct SOL deposit is not a creator claim',()=>{
  assert.equal(row.type,'deposit')
  assert.equal(row.lamports,100000000)
  assert.equal(row.networkFee,0)
  for(const change of [
    t=>t.meta.err='failed',t=>t.transaction.message.accountKeys[0].signer=false,
    t=>t.meta.postBalances[1]++,t=>t.transaction.message.instructions[0].parsed.info.destination=key(),
    t=>t.transaction.message.instructions[0].programId=key(),
    t=>t.transaction.message.instructions.push(t.transaction.message.instructions[0])
  ]){const tx=receipt();change(tx);assert.equal(depositRow(tx,sig,config),null)}
  assert.equal(depositRow(receipt(),sig,{...config,fundingSender:key()}),null)
})
test('finalized history skips the last cursor and fails closed on RPC gaps',async()=>{
  const api={getSignaturesForAddress:async(a,o,level)=>{
    assert.equal(level,'finalized');return [{signature:sig},{signature:'old'}]
  },getParsedTransaction:async(s,o)=>{assert.equal(o.commitment,'finalized');return receipt()}}
  assert.deepEqual(await deposits(api,config,'old'),{rows:[row],newest:sig})
  assert.deepEqual(await deposits(api,config,sig),{rows:[],newest:sig})
  await assert.rejects(deposits(api,config,'missing'),/HISTORY/)
  await assert.rejects(deposits({...api,getParsedTransaction:async()=>null},config,'old'),/RECEIPT/)
})
test('manual mode never claims, keeps reserves and will not double credit',async()=>{
  const s=fresh(config),io={deposits:async()=>({rows:[row,row],newest:sig}),balance:async()=>15000000,
    swap:async amount=>({sig:'4'.repeat(87),amount})}
  assert.equal(await step(s,config,io,50000),'deposits recorded')
  assert.equal(await step(s,config,io,81000),'waiting')
  assert.equal(s.lamports,row.lamports)
  assert.equal(s.entries.length,1)
  await assert.rejects(step(s,{...config,fundingSender:key()},io,83000),/FUNDING_CHANGED/)
  io.balance=async()=>100000000
  assert.equal(await step(s,config,io,85000),'swap prepared')
  assert.equal(s.pending.amount,85000000)
})
test('public deposit totals, receipts and funding filter stay distinct from Pump claims',t=>{
  const s=fresh(config)
  s.entries.push(row)
  const folder=mkdtempSync(join(tmpdir(),'chips-deposit-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  cpSync(new URL('../data',import.meta.url),folder,{recursive:true})
  const view=publicView(s,config)
  assert.ok(!JSON.stringify(view).includes(config.fundingSender))
  project(folder,view)
  const read=k=>JSON.parse(readFileSync(join(folder,k+'.json')))
  assert.equal(read('state').totals.depositedSol,0.1)
  assert.equal(read('state').totals.claimedSol,0)
  assert.equal(read('transactions').counts.fee,1)
  assert.equal(read('transactions-all')[0].deposit,true)
  project(folder,view)
  assert.equal(read('transactions').counts.fee,1)
  assert.equal(read('transactions').total,1)
  assert.deepEqual(read('transactions').items,read('transactions-all'))
})
