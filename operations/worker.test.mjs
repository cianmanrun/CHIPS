import test from 'node:test'
import {OnlinePumpSdk} from '@pump-fun/pump-sdk'
import assert from 'node:assert/strict'
import {cpSync,readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Keypair,Transaction} from '@solana/web3.js'
import {fresh,locked,step,validate,units} from './engine.mjs'
import {sendInstructions,commerce,checkChain,providerError} from './providers.mjs'
import {publicView,publish} from './sync.mjs'
import {project} from './project.mjs'

const now=Date.UTC(2026,0,2)
const key=()=>String(Keypair.generate().publicKey)
const config={mint:key(),treasury:key(),payee:key(),dedicatedCreator:true,email:'private@example.invalid',
  bags:12,asin:'B000000000',minClaimLamports:1000000,maxSwapLamports:500000000,minUsdPerSol:70,
  reserveLamports:5000000,maxOrder:15000000,maxDaily:17000000,minCheckout:8000000,queue:['nvidia'],
  destinations:{nvidia:{acceptedFood:true,maxShipments:2,address:{name:'private',recipient:'private',
    phone:'private',address1:'private',city:'private',postalCode:'95051',state:'CA',country:'United States'}}}}
const signature=n=>String(n).repeat(87)
function fixture(){
  const s=fresh(config)
  const io={claim:async()=>({sig:signature(2)}),swap:async()=>({sig:signature(3),floor:25000000}),
    receipt:async p=>({time:now,sol:p.kind==='fee'?300000000:p.kind==='swap'?-p.amount:0,fee:5000,
      usdc:p.kind==='swap'?30000000:p.kind==='order'?-p.amount:0}),
    cart:async()=>({id:'private-cart',amount:10810000,expires:now+864000000}),create:async()=> 'private-id',order:async()=>({payment_ready:true,status:'Created',total:10.81}),
    payment:async()=>({status:'pending',order_id:'private-id',recipient_address:config.payee,amount:'10.81',
      memo:'SP3ND Order: ORD-123',order_number:'ORD-123',currency:'USDC'}),
    pay:async()=>({sig:signature(4),raw:'private-bytes'})}
  const tick=(offset=0)=>step(s,config,io,now+offset)
  const advance=async n=>{while(n-->0)await tick()}
  return {s,io,tick,advance}
}
test('integer amounts and invalid precision',()=>{
  assert.equal(units(10.81),10810000)
  assert.equal(units('0.000001'),1)
  for(const n of [0,-1,'1e3',0.0000001,Infinity,NaN])assert.throws(()=>units(n))
})
test('consent, budget and network bindings',async()=>{
  const offices=JSON.parse(readFileSync(new URL('../data/state.json',import.meta.url))).offices
  validate(config,offices)
  const c=structuredClone(config)
  c.destinations.nvidia.acceptedFood=false
  assert.throws(()=>validate(c,offices),/RECIPIENT/)
  assert.throws(()=>validate({...config,maxDaily:2},offices),/BOUNDS/)
  await assert.rejects(checkChain({getGenesisHash:async()=> 'devnet'},config),/MAINNET/)
})
test('checkout already registered on lost response reuses the exact key and body',async()=>{
  const {s,io,tick,advance}=fixture()
  await advance(5)
  const requests=[]
  io.create=async(...args)=>{requests.push(args);if(requests.length===1)throw Error('timeout');return 'ok'}
  await assert.rejects(tick(),/timeout/)
  await tick()
  assert.equal(s.active.id,'ok')
  assert.deepEqual(requests[0],requests[1])
})
test('review, cooldown, shipping and carried balance never authorize payment',async()=>{
  const {io,s,advance,tick}=fixture()
  await advance(6)
  let shipping=0
  io.order=async()=>({payment_ready:false,status:'Awaiting Review',total:10})
  await tick()
  io.order=async()=>({payment_ready:true,status:'Created',total:19})
  assert.equal(await tick(300001),'carry forward')
  io.order=async()=>({pricing_status:'shipping_selection_required',shipping_options:[{shipping_option_id:'no'}]})
  io.shipping=async()=>shipping++
  await tick(600002)
  assert.equal(shipping,0)
  assert.ok(!s.pending)
})
test('wrong payee, bad currency and changing price persist a review hold',async()=>{
  for(const patch of [{recipient_address:key()},{currency:'SOL'},{amount:10.82},{order_id:'other'},{memo:'other'}]){
    const {s,io,tick,advance}=fixture()
    await advance(7)
    const quote=await io.payment()
    io.payment=async()=>({...quote,...patch})
    assert.equal(await tick(),'reconciliation required')
    assert.match(s.hold,/PAYMENT_IDENTITY|PRICE_OR_LIMIT/)
    assert.ok(!s.pending)
  }
})
test('expiring quote waits for a refresh and confirmed orders cannot pay twice',async()=>{
  const {s,io,tick,advance}=fixture()
  await advance(6)
  io.order=async()=>({payment_ready:true,quote_expires_at:new Date(now).toISOString()})
  assert.equal(await tick(),'quote pending')
  io.order=async()=>({payment_ready:true})
  io.payment=async()=>({status:'confirmed'})
  await tick(62000)
  await tick(62001)
  assert.equal(s.hold,'external payment')
  assert.ok(!s.pending)
})
test('uncertain finalized result pauses the original signature',async()=>{
  const {s,io,tick,advance}=fixture()
  await advance(9)
  io.receipt=async()=>({})
  await tick()
  assert.equal(s.entries.length,2)
  io.receipt=async()=>({hold:'expired signature'})
  await tick()
  assert.match(await tick(),/paused/)
  assert.equal(s.pending.sig,signature(4))
})
test('payment, shipping, delivery, daily cap and privacy of all published routes',async t=>{
  const {s,io,tick,advance}=fixture()
  await advance(10)
  assert.equal(s.credits,19190000)
  io.order=async()=>({status:'Shipped'})
  await tick()
  assert.equal(s.boxes[0].status,'shipped')
  io.order=async()=>({status:'Delivered'})
  await tick(900001)
  io.claim=async()=>null
  assert.equal(await tick(3600001),'waiting')
  const view=publicView(s,config)
  assert.ok(!JSON.stringify(view).includes('private'))
  const folder=mkdtempSync(join(tmpdir(),'chips-preview-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  cpSync(new URL('../data',import.meta.url),folder,{recursive:true})
  project(folder,view)
  const read=p=>JSON.parse(readFileSync(join(folder,p+'.json')))
  assert.equal(read('state').totals.bagsDelivered,12)
  assert.equal(read('order/1/1').order.leftUsd,19.19)
  assert.equal(read('office/nvidia').boxes[0].status,'delivered')
  assert.equal(read('transactions').counts.all,3)
  assert.equal(read('box/1').box.paySig,signature(4))
  if(process.env.CHIPS_TEST_EXPORT)writeFileSync(process.env.CHIPS_TEST_EXPORT,JSON.stringify(view),{flag:'wx'})
})
test('database rollback, restart and refusal to replace history',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'chips-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const db=join(dir,'journal.sqlite')
  await locked(db,s=>{s.pending={sig:'original'}},fresh(config))
  await assert.rejects(locked(db,s=>{delete s.pending;throw Error('crash')}))
  await locked(db,s=>assert.equal(s.pending.sig,'original'))
  await assert.rejects(locked(db,()=>{},fresh(config)),/INITIALIZED/)
  const {s,advance}=fixture()
  await advance(10)
  const view=publicView(s,config)
  const send=async()=>Response.json({content:Buffer.from(JSON.stringify(view)).toString('base64'),sha:'test'})
  await assert.rejects(publish(publicView(fresh(config),config),'',send),/HISTORY/)
})
test('offline USDC transaction is one checked transfer and one exact memo',()=>{
  const kp=Keypair.generate(),to=Keypair.generate().publicKey,memo='SP3ND Order: ORD-123'
  const tx=new Transaction({feePayer:kp.publicKey,recentBlockhash:key()}).add(...sendInstructions(kp.publicKey,to,10810000,memo))
  tx.sign(kp)
  const decoded=Transaction.from(tx.serialize())
  assert.ok(decoded.verifySignatures())
  assert.equal(decoded.instructions.length,2)
  assert.equal(decoded.instructions[0].data.readBigUInt64LE(1),10810000n)
  assert.equal(decoded.instructions[1].data.toString(),memo)
})
test('partner adapter locks endpoint and preserves idempotency header',async()=>{
  const api=commerce(config,{},async(url,h,b)=>{
    assert.equal(new URL(url).hostname,'us-central1-sp3nddotshop-prod.cloudfunctions.net')
    assert.equal(h['Idempotency-Key'],'same-key')
    return {order_id:b.cart_id}
  })
  assert.equal(await api.create({cart_id:'abc'},'same-key'),'abc')
})

test('payment registration survives a wallet retry without creating another attempt',async()=>{
  const {io,s,advance,tick}=fixture()
  await advance(8)
  assert.ok(s.active.prepared)
  io.payment=async()=>{throw Error('duplicate registration')}
  await tick()
  assert.equal(s.pending.kind,'order')
})
test('changed quote revision after registration stops before signing',async()=>{
  const {io,s,advance,tick}=fixture()
  await advance(8)
  io.order=async()=>({payment_ready:true,quote_revision:2,status:'Created'})
  assert.equal(await tick(),'reconciliation required')
  assert.match(s.hold,/REFRESH_PAYMENT/)
  assert.ok(!s.pending)
})

test('installed Pump SDK builds both fee claims and unwraps SOL offline',async()=>{
  const creator=Keypair.generate()
  const pump=new OnlinePumpSdk({getMultipleAccountsInfo:async()=>[null,null]})
  const ixs=await pump.collectCoinCreatorFeeInstructions(creator.publicKey,creator.publicKey)
  const programs=ixs.map(ix=>String(ix.programId))
  assert.ok(programs.includes('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'))
  assert.ok(programs.includes('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA'))
  assert.equal(ixs.at(-1).data[0],9)
  const tx=new Transaction({feePayer:creator.publicKey,recentBlockhash:key()}).add(...ixs)
  tx.sign(creator)
  assert.ok(Transaction.from(tx.serialize()).verifySignatures())
})
test('approved queue rotates, then stops after all shipment allowances',async()=>{
  const {s,advance,io,tick}=fixture()
  await advance(10)
  io.order=async()=>({status:'Delivered'})
  await tick()
  io.claim=async()=>null
  const c=structuredClone(config)
  c.destinations.nvidia.maxShipments=1
  assert.deepEqual(publicView(s,c).queue,[])
  assert.equal(await step(s,c,io,now+90000000),'waiting')
})

test('prelaunch checks approved agent and order access without a signer or mint',async()=>{
  const urls=[]
  const wallet=key()
  const read=async(url,headers,body)=>{
    const u=new URL(url)
    urls.push(u.pathname+u.search)
    assert.equal(body,undefined)
    assert.equal(headers['X-API-Key'],'test')
    if(u.pathname==='/getAgentStatus')return {success:true,agent:{status:'approved',solana_public_key:wallet}}
    return {success:true,orders:[{private:'not returned'}]}
  }
  await assert.rejects(commerce({}, {},read).checkAccess(),/PARTNER_CREDENTIALS_REQUIRED/)
  const env={SP3ND_API_KEY:'test',SP3ND_API_SECRET:'local',SP3ND_AGENT_PUBLIC_KEY:wallet}
  assert.deepEqual(await commerce({},env,read).checkAccess(),{approved:true,walletMatched:true})
  assert.deepEqual(urls,['/getAgentStatus','/getPartnerOrders?limit=1'])
})
test('pending approval or mismatched agent wallet blocks order lookup',async()=>{
  const env={SP3ND_API_KEY:'test',SP3ND_API_SECRET:'local',SP3ND_AGENT_PUBLIC_KEY:key()}
  for(const status of ['pending','approved']){
    let count=0
    const read=async()=>{
      count++
      return {success:true,agent:{status,solana_public_key:key()}}
    }
    await assert.rejects(commerce({},env,read).checkAccess(),status==='pending'?/NOT_APPROVED/:/WALLET_MISMATCH/)
    assert.equal(count,1)
  }
})
test('approved identity alone does not establish order access',async()=>{
  const env={SP3ND_API_KEY:'test',SP3ND_API_SECRET:'local'}
  const read=async()=>({success:true,agent:{status:'approved',solana_public_key:key()}})
  await assert.rejects(commerce({},env,read).checkAccess(),/ORDERS_UNAVAILABLE/)
})
test('server error codes are allowlisted and rate limiting backs off',async()=>{
  assert.equal(providerError(409,{error:{code:'CART_EXPIRED'}}),'CART_EXPIRED')
  assert.equal(providerError(503,{error:'private data'}),'HTTP_503')
  assert.equal(providerError(429,{}),'RATE_LIMITED')
  const {s,io,tick}=fixture()
  let tries=0
  io.claim=async()=>{tries++;throw Error('CHIPS_RATE_LIMITED')}
  assert.equal(await tick(),'retry scheduled')
  await tick(1000)
  assert.equal(tries,1)
  await tick(60000)
  assert.equal(tries,2)
  assert.equal(s.retryAt,now+180000)
})
test('expired cart resets only before checkout and does not advance the office',async()=>{
  const {s,io,tick,advance}=fixture()
  await advance(5)
  io.create=async()=>{throw Error('CHIPS_CART_EXPIRED')}
  assert.equal(await tick(),'cart expired')
  assert.equal(s.cursor,0)
  assert.equal(s.active,undefined)
  assert.equal(await tick(),'waiting')
  io.claim=async()=>null
  assert.equal(await tick(3600000),'cart reserved')
})
test('a lost payment preparation response polls and never retries the payment',async()=>{
  const {s,io,tick,advance}=fixture()
  await advance(7)
  let calls=0
  io.payment=async()=>{calls++;throw Error('timeout')}
  assert.equal(await tick(),'payment pending')
  await tick(61000)
  await tick(1800001)
  assert.equal(s.hold,'registration unresolved')
  assert.equal(calls,1)
  assert.ok(!s.pending)
})
test('restart with registration already reserved cannot replay a POST',async()=>{
  const {s,io,advance}=fixture()
  await advance(7)
  let calls=0
  const restart={...io,payment:async()=>{calls++}}
  assert.equal(await step(JSON.parse(JSON.stringify(s)),config,restart,now),'payment pending')
  assert.equal(calls,0)
})
test('offices rotate on final payment only, with no duplicate after clock rollback',async()=>{
  const {s,io,advance}=fixture()
  const c=structuredClone(config)
  c.queue.push('openai')
  c.destinations.openai=structuredClone(c.destinations.nvidia)
  c.maxDaily=30000000
  await advance(8)
  assert.equal(publicView(s,c).queue[0],'nvidia')
  await step(s,c,io,now)
  await step(s,c,io,now)
  assert.equal(publicView(s,c).queue[0],'openai')
  io.order=async()=>({status:'Delivered'})
  await step(s,c,io,now)
  assert.equal(await step(s,c,io,now-3600000),'waiting')
  io.claim=async()=>null
  assert.equal(await step(s,c,io,now+3600000),'cart reserved')
  assert.equal(s.active.office,'openai')
})

// Based on the v2 response envelope. No real cart, payment or user IDs.
function pilotCart(){
  return {
    cart_id:'fixture-1',expires_at:new Date(Date.now()+1200000).toISOString(),
    payment_ready:true,pricing_status:'ready_for_payment',requires_manual_quote:false,
    subtotal:19.98,total_amount:19.98,items:[{
      product_id:'B072M1NC4M',quantity:1,price:19.98,source_currency:'USD',
      product_title:"Lay's Potato Chips, Classic, 1 Ounce (Pack of 40)",
      amazon_shipping_quote_country:'UNITED STATES',amazon_shipping_quote_postal_code:'95051',
      pricing_status:'verified'
    }]}
}
test('pilot inventory is consistent and lookup reads back the exact v2 cart',async()=>{
  const pack=JSON.parse(readFileSync(new URL('../data/state.json',import.meta.url))).pack
  const example=JSON.parse(readFileSync(new URL('config.example.json',import.meta.url)))
  assert.equal(example.asin,pack.asin)
  assert.equal(example.bags,pack.bags)
  const paths=[]
  const api=commerce({}, {},async(url,h,b)=>{
    paths.push(new URL(url).pathname)
    if(b)assert.deepEqual(b,{ship_to_country:'United States',ship_to_postal_code:'95051',items:[{quantity:1,product_url:pack.url}]})
    return {success:true,cart:pilotCart()}
  })
  const estimate=await api.cart(pack.asin,'95051',pack.bags)
  assert.equal(estimate.id,'fixture-1')
  assert.equal(estimate.amount,19980000)
  assert.deepEqual(paths,['/createPartnerCart','/getPartnerCart/fixture-1'])
})
test('mismatched listing, quantity, zip, pricing or cart ID cannot move to checkout',async()=>{
  for(const mutate of [
    c=>c.cart_id='other',c=>c.items[0].quantity=2,c=>c.items[0].product_id='B000000000',
    c=>c.items[0].product_title='Chips (Pack of 20)',c=>c.items[0].amazon_shipping_quote_postal_code='10007',
    c=>c.items[0].pricing_status='unknown',c=>c.total_amount=1,c=>c.payment_ready=false,
    c=>c.expires_at=new Date(0).toISOString()
  ]){
    const api=commerce({}, {},async(url,h,body)=>{
      const cart=pilotCart()
      if(!body)mutate(cart)
      return {success:true,cart}
    })
    await assert.rejects(api.cart('B072M1NC4M','95051',40),/CHIPS_CART/)
  }
})
test('v2 checkout consumes the nested order ID and preserves the original checkout key',async()=>{
  const api=commerce({}, {},async(url,h,b)=>{
    assert.equal(h['Idempotency-Key'],'test-checkout')
    assert.equal(b.cart_id,'fixture-1')
    return {success:true,schema_version:2,order:{order_id:'fixture-order',status:'Awaiting Review',payment_ready:false}}
  })
  assert.equal(await api.create({cart_id:'fixture-1'},'test-checkout'),'fixture-order')
})
test('over-budget cart is never submitted and will not be created again that hour',async()=>{
  const {s,io,tick,advance}=fixture()
  await advance(4)
  let calls=0
  io.cart=async()=>{calls++;return {id:'fixture',amount:15000001,expires:now+1800000}}
  assert.equal(await tick(),'carry forward')
  assert.equal(await tick(60000),'waiting')
  assert.equal(calls,1)
  assert.ok(!s.active)
  assert.equal(s.credits,30000000)
})
test('higher order total including shipping is checked before payment registration',async()=>{
  const {io,tick,advance,s}=fixture()
  await advance(6)
  io.order=async()=>({status:'Created',payment_ready:true,total_amount:22.01})
  assert.equal(await tick(),'carry forward')
  assert.ok(!s.active.registering)
})
test('refuse a product substitution after cart verification',async()=>{
  const {io,tick,advance,s}=fixture()
  await advance(6)
  io.order=async()=>({status:'Created',payment_ready:true,total_amount:10.81,items:[{product_id:'other',quantity:1}]})
  assert.equal(await tick(),'reconciliation required')
  assert.match(s.hold,/ORDER_CONTENTS/)
  assert.ok(!s.pending)
})
