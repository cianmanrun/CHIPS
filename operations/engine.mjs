import {createHash} from 'node:crypto'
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
  check(c.dedicatedCreator === true, 'DEDICATED_CREATOR_REQUIRED')
  check(/^[A-Z0-9]{10}$/.test(c.asin), 'ASIN')
  for (const k of ['bags','minClaimLamports','reserveLamports','maxOrder','maxDaily','minUsdPerSol','minCheckout','maxSwapLamports'])
    check(positive(c[k]), 'CONFIG_' + k)
  check(c.maxDaily >= c.maxOrder && c.maxOrder >= c.minCheckout && c.minClaimLamports <= c.maxSwapLamports, 'BOUNDS')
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
  return {mint:c.mint,treasury:c.treasury,credits:0,lamports:0,entries:[],boxes:[],cursor:0}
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
  const spent = s.boxes.filter(b=>Date.parse(b.steps.paid)>now-86400000).reduce((a,b)=>a+b.cost,0)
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
    s.cursor=(c.queue.indexOf(a.office)+1)%c.queue.length
    delete s.active
  }
  s.entries.push(row)
  delete s.pending
}
export async function step(s,c,io,now=Date.now()) {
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
  if(s.claimHour!==hour){
    const tx=await io.claim()
    s.claimHour=hour
    if(tx){ s.pending={...tx,kind:'fee'}; return 'claim prepared' }
  }
  if(s.lamports>=c.minClaimLamports){
    const amount=Math.min(s.lamports,c.maxSwapLamports)
    s.pending={...await io.swap(amount),amount,kind:'swap'}
    return 'swap prepared'
  }
  const available=allowance(s,c,now)
  if(!s.active) {
    const office=nextOffice(s,c)[0]
    if(!office || s.cartHour===hour || available<c.minCheckout) return 'waiting'
    const cart=await io.cart(c.asin,c.destinations[office].address.postalCode)
    check(typeof cart==='string' && cart.length,'INVALID_CART')
    const payload={cart_id:cart,customer_email:c.email,shipping_address:c.destinations[office].address}
    s.active={cart,office,asin:c.asin,bags:c.bags,at:iso(now),hash:digest(payload),
      key:digest([c.mint,office,s.boxes.length+1,cart])}
    s.cartHour=hour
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
  if(a.poll>now) return 'quote pending'
  const o=await io.order(a.id)
  if(/cancel|refund|failed|return|^paid$|purchased|shipped|delivered/i.test(o.status)){
    s.hold='check external order'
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
  const quote=o.selected_shipping_option?.total ?? o.total
  if(quote!=null && units(quote)>available){a.poll=now+300000;return 'carry forward'}
  if (a.prepared) {
    check(a.revision===(o.quote_revision??null) && now-a.preparedAt<240000,'REFRESH_PAYMENT')
  }
  const payment=a.prepared || await io.payment(a.id)
  if(payment.status==='confirmed'){s.hold='external payment';return 'reconciliation required'}
  check(payment.status==='pending' && payment.currency==='USDC' && payment.order_id===a.id &&
    payment.recipient_address===c.payee && payment.memo && payment.memo===('SP3ND Order: '+payment.order_number) &&
    /^ORD-[A-Za-z0-9-]+$/.test(payment.order_number),'PAYMENT_IDENTITY')
  const amount=units(payment.amount)
  check(amount<=available && (quote==null || units(quote)===amount),'PRICE_OR_LIMIT')
  if(!a.prepared) {
    a.prepared=payment
    a.revision=o.quote_revision??null
    a.preparedAt=now
    return 'payment registered'
  }
  s.pending={...await io.pay(amount,payment.memo),amount,to:c.payee,kind:'order',quoted:iso(now)}
  return 'payment prepared'
}
