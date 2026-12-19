import {createHash,randomUUID} from 'node:crypto'
import {PublicKey} from '@solana/web3.js'
import {DatabaseSync} from 'node:sqlite'

export function check(ok, code) {
  if (!ok) throw new Error('CHIPS_' + code)
}
export const positive = n => Number.isSafeInteger(n) && n > 0
export const digest = obj => createHash('sha256').update(JSON.stringify(obj)).digest('hex')
export function units(x) {
  const parts = /^(\d+)(?:\.(\d{1,6}))?$/.exec(String(x))
  check(parts, 'INVALID_PRICE')
  const n = Number(parts[1] + (parts[2] || '').padEnd(6,'0'))
  check(positive(n),'INVALID_PRICE')
  return n
}
export function validate(c, offices) {
  check(['manual','creator'].includes(c.fundingMode??'creator'),'FUNDING_MODE')
  if(c.fundingMode==='manual'){
    check(typeof c.fundingSender==='string' && c.fundingSender!==c.treasury &&
      PublicKey.isOnCurve(new PublicKey(c.fundingSender)) && c.fundingSender!==String(PublicKey.default),'FUNDING_SENDER')
  }else check(c.dedicatedCreator === true, 'DEDICATED_CREATOR_REQUIRED')
  check(/^[A-Z0-9]{10}$/.test(c.asin), 'ASIN')
  check(['hourly-balance','limited'].includes(c.purchasePolicy??'limited'),'PURCHASE_POLICY')
  const hourly=c.purchasePolicy==='hourly-balance'
  if(hourly)check(c.fundingMode==='manual' && c.maxOrder==null && c.maxDaily==null &&
    c.maxSwapLamports==null && c.maxOrders24h==null,'HOURLY_POLICY')
  const required=['bags','minClaimLamports','reserveLamports','minUsdPerSol','minCheckout']
  if(!hourly)required.push('maxOrder','maxDaily','maxSwapLamports')
  for(const k of required)check(positive(c[k]),'CONFIG_'+k)
  if(!hourly)check(c.maxDaily >= c.maxOrder && c.maxOrder >= c.minCheckout && c.minClaimLamports <= c.maxSwapLamports, 'BOUNDS')
  check(c.queue?.length && new Set(c.queue).size === c.queue.length, 'QUEUE')
  for (const id of c.queue) {
    const place = offices.find(o=>o.id===id)
    const entry = c.destinations[id]
    check(place && entry?.acceptedFood === true && positive(entry.maxShipments),'RECIPIENT')
    const address = entry.address
    check(address?.country === 'United States' && address.postalCode === place.zip && address.state===place.state &&
      ['name','recipient','address1','city','phone'].every(k=>typeof address[k]==='string' && address[k].trim()),'ADDRESS')
  }
  check(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email),'EMAIL')
}
export function fresh(c) {
  return {mint:c.mint,treasury:c.treasury,fundingMode:c.fundingMode??'creator',purchasePolicy:c.purchasePolicy??'limited',fundingSender:c.fundingSender,credits:0,lamports:0,entries:[],boxes:[],cursor:0}
}
// One writer for the entire operation. No order POST occurs until its key
// and payload fingerprint are durable. No broadcast until bytes are durable.
export async function locked(file, fn, initial) {
  const db = new DatabaseSync(file,{open:true,readOnly:false})
  try {
    db.exec('PRAGMA synchronous=FULL; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, body TEXT NOT NULL)')
    const row = db.prepare('SELECT body FROM ledger WHERE id=1').get()
    check(initial ? !row : row,initial?'ALREADY_INITIALIZED':'UNINITIALIZED')
    const s = row ? JSON.parse(row.body) : initial
    const result = await fn(s)
    db.prepare('INSERT OR REPLACE INTO ledger VALUES(1,?)').run(JSON.stringify(s))
    db.exec('COMMIT')
    return result
  } finally { db.close() }
}
const iso = t=>new Date(t).toISOString()
function allowance(s,c,now) {
  if(c.purchasePolicy==='hourly-balance')return s.credits
  const spent=s.boxes.filter(b=>Date.parse(b.steps.paid)>now-86400000).reduce((a,b)=>a+b.cost,0)
  return Math.min(c.maxOrder,c.maxDaily-spent,s.credits)
}
export function nextOffice(s,c) {
  const queue=c.queue.slice(s.cursor).concat(c.queue.slice(0,s.cursor))
  return queue.filter(id=>s.boxes.filter(b=>b.office===id).length<c.destinations[id].maxShipments)
}
function settle(s,c,p,r) {
  const at = iso(r.time)
  check(!s.entries.some(x=>x.sig===p.sig),'DUPLICATE')
  const row={type:p.kind,at,sig:p.sig,networkFee:r.fee}
  if(p.kind==='fee'){
    check(positive(r.sol) && r.usdc===0,'CLAIM_DELTA')
    s.lamports+=r.sol
    row.lamports=r.sol
  } else if (p.kind==='swap'){
    check(r.sol===-p.amount && r.usdc>=p.floor && positive(r.usdc),'SWAP_DELTA')
    s.lamports-=p.amount
    check(Number.isSafeInteger(s.credits+r.usdc),'CREDIT_OVERFLOW')
    s.credits+=r.usdc
    Object.assign(row,{lamports:p.amount,micro:r.usdc})
  } else {
    const a=s.active
    check(a && r.usdc===-p.amount && r.sol===0 && s.credits>=p.amount,'PAYMENT_DELTA')
    s.credits-=p.amount
    const n=s.boxes.length+1
    Object.assign(row,{n,micro:p.amount,office:a.office,bags:a.bags})
    s.boxes.push({n,office:a.office,asin:a.asin,bags:a.bags,cost:p.amount,remote:a.id,
      sig:p.sig,to:p.to,status:'paid',steps:{planned:a.at,quoted:p.quoted,paid:at}})
    // Only a reconciled payment authorizes trying the next box this hour.
    if(c.purchasePolicy==='hourly-balance')delete s.cartHour
    s.cursor=(c.queue.indexOf(a.office)+1)%c.queue.length
    delete s.active
  }
  s.entries.push(row)
  delete s.pending
}
const registrationPermits=new WeakMap()
// Persist the intent before calling the one-shot payment registration endpoint.
// A lost response is ambiguous. Never create a second registration on restart.
export async function step(s,c,io,now=Date.now()) {
  check(s.mint===c.mint && s.treasury===c.treasury,'IDENTITY')
  check((s.fundingMode??'creator')===(c.fundingMode??'creator') &&
    (c.fundingMode!=='manual'||s.fundingSender===c.fundingSender),'FUNDING_CHANGED')
  check((s.purchasePolicy??'limited')===(c.purchasePolicy??'limited'),'POLICY_MISMATCH')
  if(s.retryAt>now && !s.pending)return 'retry scheduled'
  try{
    const result=await advance(s,c,io,now)
    delete s.retryAt
    delete s.retries
    return result
  }catch(err){
    const code=err.message?.replace(/^CHIPS_/,'')
    const a=s.active
    if(a && !a.id && code==='CART_EXPIRED'){
      delete s.active
      return 'cart expired'
    }
    if(a && !s.pending && ['PAYMENT_SETTLEMENT_IN_PROGRESS','PAYMENT_ATTEMPT_EXISTS'].includes(code)){
      a.monitorSince??=now
      a.poll=now+60000
      return 'payment pending'
    }
    if(a && !s.pending && ['ORDER_NOT_PAYABLE','PAYMENT_SETTLEMENT_UNKNOWN','IDEMPOTENCY_CONFLICT',
      'PAYMENT_ATTEMPT_INVALID','PAYMENT_AMOUNT_INVALID','PAYMENT_TOTAL_INVALID','TEST_PAYMENT_UNSUPPORTED',
      'ORDER_CONTENTS','REFRESH_PAYMENT','PAYMENT_IDENTITY','PRICE_OR_LIMIT'].includes(code)){
      s.hold='checkout review '+code
      return 'reconciliation required'
    }
    if(a && !s.pending && ['QUOTE_EXPIRED','QUOTE_REVISION_MISMATCH','ORDER_CHANGED','ORDER_NOT_PAYMENT_READY','EXPIRING_QUOTE'].includes(code)){
      if(a.prepared || a.monitorSince!=null){s.hold='quote changed after registration';return 'reconciliation required'}
      delete a.registering
      a.poll=now+60000
      return 'quote pending'
    }
    if(!s.pending && (code==='RATE_LIMITED'||/^HTTP_5[0-9]{2}$/.test(code))){
      s.retries=Math.min(6,(s.retries||0)+1)
      s.retryAt=now+Math.min(1800000,60000*2**(s.retries-1))
      return 'retry scheduled'
    }
    throw err
  }
}
async function advance(s,c,io,now) {
  check(s.mint===c.mint && s.treasury===c.treasury,'IDENTITY')
  if (s.hold) return 'paused: '+s.hold
  if (s.pending) {
    const p=s.pending
    const r=await io.receipt(p)
    if (r.hold) { s.hold=r.hold; return 'reconciliation required' }
    if (!r.time) return 'confirming'
    settle(s,c,p,r)
    return 'finalized '+p.kind
  }
  const due=s.boxes.find(b=>b.status!=='delivered' && (!b.poll || b.poll<=now))
  if(due) {
    const o=await io.order(due.remote)
    const value=String(o.status).toLowerCase()
    const status=({purchased:'ordered',ordered:'ordered',shipped:'shipped',delivered:'delivered'})[value]
    const stages=['paid','ordered','shipped','delivered']
    if(stages.indexOf(status)>stages.indexOf(due.status)){
      due.status=status
      due.steps[status]=iso(now)
    }
    if (/cancel|refund|failed|return|disput/.test(value)) s.hold='fulfillment exception'
    due.poll=now+900000
    return 'tracking'
  }
  const hour=Math.floor(now/3600000)
  if(c.fundingMode==='manual'){
    if(!s.depositScanAt || now-s.depositScanAt>=30000){
      const {rows,newest}=await io.deposits(s.depositCursor)
      const known=new Set(s.entries.map(e=>e.sig))
      let total=s.lamports
      const incoming=[]
      for(const row of rows){
        if(known.has(row.sig))continue
        check(row.type==='deposit' && positive(row.lamports) && Number.isSafeInteger(total+row.lamports),'DEPOSIT_AMOUNT')
        total+=row.lamports
        incoming.push(row)
        known.add(row.sig)
      }
      s.lamports=total
      s.entries.push(...incoming)
      s.depositCursor=newest
      s.depositScanAt=now
      if(incoming.length)return 'deposits recorded'
    }
  }else if(s.claimHour==null || s.claimHour<hour){
    const tx=await io.claim()
    s.claimHour=hour
    if(tx){ s.pending={...tx,kind:'fee'}; return 'claim prepared' }
  }
  const hourly=c.purchasePolicy==='hourly-balance'
  let spendable=s.lamports
  if(hourly){
    // The cutoff is the last closed UTC hour. A late finalized deposit is
    // picked up on reconciliation. Never count a new deposit as old free SOL.
    const cutoff=hour*3600000
    const deferred=s.entries.filter(e=>e.type==='deposit' && Date.parse(e.at)>=cutoff)
      .reduce((sum,e)=>sum+e.lamports,0)
    const eligible=s.entries.filter(e=>e.type==='deposit' && Date.parse(e.at)<cutoff)
      .reduce((sum,e)=>sum+e.lamports,0)
    // Charge actual on-chain fees to the pool, not to a later unrelated transfer.
    const fees=s.entries.reduce((sum,e)=>sum+(e.networkFee||0),0)
    const converted=s.entries.filter(e=>e.type==='swap').reduce((sum,e)=>sum+e.lamports,0)
    spendable=Math.min(spendable-deferred,eligible-converted-fees-c.reserveLamports-5000000)
    if(!nextOffice(s,c).length || s.active?.registering || s.active?.prepared ||
       s.active?.monitorSince!=null || hour<(s.batchHour??0))spendable=0
    s.batchHour=Math.max(hour,s.batchHour??0)
  }
  if(c.fundingMode==='manual' && spendable>=c.minClaimLamports)
    spendable=Math.min(spendable,Math.max(0,await io.balance()-c.reserveLamports-5000000))
  if(spendable>=c.minClaimLamports){
    const amount=hourly?spendable:Math.min(spendable,c.maxSwapLamports)
    s.pending={...await io.swap(amount),amount,kind:'swap'}
    return 'swap prepared'
  }
  const available=allowance(s,c,now)
  if(!s.active) {
    const office=nextOffice(s,c)[0]
    if(!office || s.cartHour>=hour || (hourly && s.batchHour>hour) || available<c.minCheckout) return 'waiting'
    const estimate=await io.cart(c.asin,c.destinations[office].address.postalCode,c.bags)
    s.cartHour=hour
    check(positive(estimate?.amount) && estimate.expires>now,'INVALID_ESTIMATE')
    if(estimate.amount>available)return 'carry forward'
    const cart=estimate.id
    check(typeof cart==='string' && cart.length,'INVALID_CART')
    const payload={cart_id:cart,customer_email:c.email,shipping_address:c.destinations[office].address}
    s.active={cart,office,asin:c.asin,bags:c.bags,at:iso(now),hash:digest(payload),
      key:digest([c.mint,office,s.boxes.length+1,cart])}
    return 'cart reserved'
  }
  const a=s.active
  const body={cart_id:a.cart,customer_email:c.email,shipping_address:c.destinations[a.office]?.address}
  check(c.asin===a.asin && c.bags===a.bags && a.hash===digest(body) && nextOffice(s,c).includes(a.office),'CHECKOUT_CHANGED')
  if(!a.id){
    const id=await io.create(body,a.key)
    check(typeof id==='string' && id && !s.boxes.some(b=>b.remote===id),'ORDER_ID')
    a.id=id
    return 'checkout created'
  }
  if(a.registering && (!a.registering.permit || registrationPermits.get(io)!==a.registering.permit)){
    a.monitorSince??=now
  }
  if(a.poll>now) return 'quote pending'
  const o=await io.order(a.id)
  if(/cancel|refund|failed|return|^paid$|purchased|shipped|delivered/i.test(o.status)){
    s.hold='check external order'
    return 'reconciliation required'
  }
  if (a.monitorSince!=null){
    if(now-a.monitorSince>=1800000){
      s.hold='registration unresolved'
      return 'reconciliation required'
    }
    a.poll=now+60000
    return 'payment pending'
  }
  if(o.payment_ready===true && (o.requires_manual_quote===true ||
    (o.checkout_role!=null && o.checkout_role!=='direct_payment'))){
    s.hold='inconsistent checkout authorization'
    return 'reconciliation required'
  }
  if (o.payment_ready!==true) {
    if(o.pricing_status==='shipping_selection_required'){
      const option=o.shipping_options?.find(x=>x.shipping_option_id===c.shippingOption)
      if(option && option.currency==='USDC' && units(option.total)<=available)
        await io.shipping(a.id,option.shipping_option_id)
    }
    a.poll=now+300000
    return 'quote pending'
  }
  const expiry=Date.parse(o.quote_expires_at)
  if(o.quote_expires_at!=null) check(expiry>now+150000,'EXPIRING_QUOTE')
  if(o.items!=null){
    check(Array.isArray(o.items) && o.items.length===1 && o.items[0].product_id===a.asin &&
      o.items[0].quantity===1,'ORDER_CONTENTS')
  }
  const quote=o.selected_shipping_option?.total ?? o.total_amount ?? o.total
  if(quote!=null && units(quote)>available){a.poll=now+300000;return 'carry forward'}
  if (a.prepared) {
    check(a.revision===(o.quote_revision??null) && now-a.preparedAt<240000,'REFRESH_PAYMENT')
  }
  if(!a.prepared && !a.registering){
    const permit=randomUUID()
    registrationPermits.set(io,permit)
    a.registering={permit,at:now,revision:o.quote_revision??null,amount:quote==null?null:units(quote)}
    return 'registration reserved'
  }
  if(!a.prepared && (a.registering.revision!==(o.quote_revision??null) ||
      a.registering.amount!==(quote==null?null:units(quote)))){
    delete a.registering
    return 'quote pending'
  }
  const payment=a.prepared || await registerOnce(a,io,now)
  if(!payment)return 'payment pending'
  if(payment.status==='confirmed'){s.hold='external payment';return 'reconciliation required'}
  check(payment.status==='pending' && payment.currency==='USDC' && payment.order_id===a.id &&
    payment.recipient_address===c.payee && (!o.order_number || o.order_number===payment.order_number) && payment.memo && payment.memo===('SP3ND Order: '+payment.order_number) &&
    /^ORD-[A-Za-z0-9-]+$/.test(payment.order_number),'PAYMENT_IDENTITY')
  const amount=units(payment.amount)
  check(amount<=available && (quote==null || units(quote)===amount),'PRICE_OR_LIMIT')
  if(!a.prepared) {
    delete a.registering
    a.prepared=payment
    a.revision=o.quote_revision??null
    a.preparedAt=now
    return 'payment registered'
  }
  s.pending={...await io.pay(amount,payment.memo),amount,to:c.payee,kind:'order',quoted:iso(now)}
  return 'payment prepared'
}

async function registerOnce(a,io,now){
  try{
    registrationPermits.delete(io)
    const payment=await io.payment(a.id)
    check(payment && typeof payment.status==='string','PAYMENT_RESPONSE')
    return payment
  }catch(error){
    if(error.message==='CHIPS_RATE_LIMITED')delete a.registering
    if(['CHIPS_ORDER_NOT_PAYMENT_READY','CHIPS_QUOTE_EXPIRED','CHIPS_QUOTE_REVISION_MISMATCH',
        'CHIPS_ORDER_CHANGED','CHIPS_RATE_LIMITED','CHIPS_ORDER_NOT_PAYABLE',
        'CHIPS_TEST_PAYMENT_UNSUPPORTED','CHIPS_PAYMENT_SETTLEMENT_UNKNOWN'].includes(error.message))
      throw error
    a.monitorSince=now
    a.poll=now+60000
    return null
  }
}
