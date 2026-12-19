import test from 'node:test'
import assert from 'node:assert/strict'
import {Keypair,SystemProgram} from '@solana/web3.js'
import {merge,summary} from './watch.mjs'
import {observeDeposit} from './deposits.mjs'
import {step,fresh,validate} from './engine.mjs'
const key=()=>String(Keypair.generate().publicKey)
const sender=key(), treasury=key(),now=Date.UTC(2026,11,1,10,5)
const c={mint:key(),treasury,fundingSender:sender,fundingMode:'manual',purchasePolicy:'hourly-balance',
  asin:'B072M1NC4M',bags:40,minCheckout:1,reserveLamports:5000000,minClaimLamports:100000,
  minUsdPerSol:40,queue:['nvidia'],payee:key(),email:'example@example.invalid',
  destinations:{nvidia:{maxShipments:5,acceptedFood:true,address:{name:'test',city:'test',phone:'test',
    country:'United States',state:'CA',postalCode:'95051',recipient:'test',address1:'test'}}}}
const row=(sig,lamports,time)=>({sig,lamports,type:'deposit',at:new Date(time).toISOString(),networkFee:0})
const recent=row('a',100000000,now-5*60000),prior=row('b',2000000000,now-5*60000-1)
const base={balance:async()=>2100000000,deposits:async()=>({rows:[prior,recent],newest:'a'}),swap:async amount=>({sig:'swap',floor:1})}
test('private watcher handles unassigned sends, duplicates and a later approved sender',()=>{
  const tx={blockTime:now/1000,transaction:{signatures:['s'],message:{accountKeys:[{pubkey:sender,signer:true},
    {pubkey:treasury,writable:true}],instructions:[{programId:SystemProgram.programId,parsed:{type:'transfer',
    info:{source:sender,destination:treasury,lamports:15000}}}]}},meta:{preBalances:[50000,0],postBalances:[30000,15000]}}
  const event=observeDeposit(tx,'s',treasury)
  assert.equal(event.sender,sender)
  const scan={rows:[event],newest:'s'}
  const journal=merge(merge(null,scan,treasury),scan,treasury)
  assert.equal(journal.rows.length,1)
  assert.equal(summary(journal.rows,null,now).matchedTransfers,0)
  assert.equal(summary(journal.rows,key(),now).matchedTransfers,0)
  assert.equal(summary(journal.rows,sender,now).matchedThisHourLamports,'15000')
  assert.throws(()=>merge(journal,scan,key()),/WALLET_CHANGED/)
})
test('hourly mode has no fixed SOL, daily spend or per-order ceiling and needs a real recipient',()=>{
  const offices=[{id:'nvidia',zip:'95051',state:'CA'}]
  validate(c,offices)
  assert.throws(()=>validate({...c,queue:[]},offices),/QUEUE/)
  assert.throws(()=>validate({...c,maxOrder:1},offices),/HOURLY_POLICY/)
})
test('only closed hours convert, net of one reserve and network fees, even across restarts',async()=>{
  const s=fresh(c)
  await step(s,c,base,now)
  assert.equal(await step(s,c,base,now),'swap prepared')
  assert.equal(s.pending.amount,1990000000)
  const io={...base,receipt:async()=>({time:now,sol:-1990000000,usdc:1,fee:10000})}
  await step(s,c,io,now)
  s.cartHour=Math.floor(now/3600000)
  assert.equal(await step(s,c,io,now),'waiting')
  const again=JSON.parse(JSON.stringify(s))
  assert.equal(await step(again,c,io,now+3600000),'swap prepared')
  assert.equal(again.pending.amount,99990000)
})
test('no approved offices left means no further swaps or payments',async()=>{
  const s=fresh(c)
  const done={...c,queue:[]}
  await step(s,done,base,now)
  assert.equal(await step(s,done,base,now),'waiting')
  assert.equal(s.pending,undefined)
})
test('several complete boxes in one hour, no repeat charge or retry storm on remainder',async()=>{
  const s=fresh(c)
  s.credits=65000000
  let n=0,quotes=0
  const io={deposits:async()=>({rows:[]}),cart:async()=>({id:'cart'+(++quotes),amount:19980000,expires:now+600000}),
    create:async()=>String(++n),order:async id=>({status:'Created',payment_ready:true,total:19.98,order_number:'ORD-'+id}),
    payment:async id=>({order_id:id,status:'pending',recipient_address:c.payee,amount:19.98,currency:'USDC',
      memo:'SP3ND Order: ORD-'+id,order_number:'ORD-'+id}),pay:async()=>({sig:'pay'+n}),
    receipt:async p=>({time:now,fee:5000,sol:0,usdc:-p.amount})}
  for(let i=0;i<48;i++){if(await step(s,c,io,now)==='carry forward')break}
  assert.equal(s.credits,5060000)
  assert.equal(s.boxes.length,3)
  assert.equal(n,3)
  assert.equal(await step(s,c,io,now+1000),'waiting')
  assert.equal(quotes,4)
})

test('an order under review never registers a payment or starts the next cart',async()=>{
  const s=fresh(c)
  s.credits=50000000
  const io={deposits:async()=>({rows:[]}),cart:async()=>({id:'one',amount:19980000,expires:now+600000}),
    create:async()=>'order',order:async()=>({status:'Created',payment_ready:true,checkout_role:'manual_review'})}
  await step(s,c,io,now)
  await step(s,c,io,now)
  assert.equal(await step(s,c,io,now),'reconciliation required')
  assert.ok(s.hold)
  assert.equal(s.credits,50000000)
  assert.equal(s.boxes.length,0)
})
