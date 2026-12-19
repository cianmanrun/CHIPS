import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join,dirname} from 'node:path'
const usd=n=>n/1e6
function assert(x){if(!x)throw Error('Invalid CHIPS ledger')}
export function project(root,d){
  const read=k=>JSON.parse(readFileSync(join(root,k+'.json')))
  const write=(k,v)=>{
    const file=join(root,k+'.json')
    mkdirSync(dirname(file),{recursive:true})
    writeFileSync(file,JSON.stringify(v))
  }
  const st=read('state'), t=st.totals, treasury=d.treasury
  const offices=new Map(st.offices.map(o=>[o.id,o]))
  const key=x=>/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x)
  const pos=n=>Number.isSafeInteger(n)&&n>0
  const time=s=>new Date(s).toISOString()===s
  assert(key(d.mint)&&key(treasury)&&d.queue.every(id=>offices.has(id)))
  st.treasury=treasury
  Object.assign(st.coin,{mint:d.mint,pumpUrl:'https://pump.fun/coin/'+d.mint,launched:true})
  const orders=[], boxes=[], txs=[], seen=new Set()
  let available=0,lamports=0,income=0,claims=[],from=null
  for(const e of d.entries){
    assert(/^[1-9A-HJ-NP-Za-km-z]{85,88}$/.test(e.sig)&&!seen.has(e.sig)&&time(e.at))
    seen.add(e.sig)
    const row={type:e.type,at:e.at,sig:e.sig,networkFee:e.networkFee}
    txs.push(row)
    if(e.type==='fee'||e.type==='deposit'){
      if(e.type==='deposit'){row.type='fee';row.deposit=true}
      assert(pos(e.lamports))
      lamports+=e.lamports
      row.sol=e.lamports/1e9
      claims.push(row)
    }else if(e.type==='swap'){
      assert(pos(e.lamports)&&pos(e.micro)&&e.lamports<=lamports)
      lamports-=e.lamports
      available+=e.micro
      income+=e.micro
      row.sol=e.lamports/1e9
      row.usd=usd(e.micro)
    }else{
      const n=orders.length+1,b=d.boxes[n-1]
      assert(e.type==='order'&&b&&e.n===n&&b.n===n&&e.sig===b.sig&&key(b.to)&&pos(b.bags)&&offices.has(b.office))
      assert(pos(e.micro)&&b.cost===e.micro&&e.micro<=available&&/^[A-Z0-9]{10}$/.test(b.asin))
      assert(['paid','ordered','shipped','delivered'].includes(b.status)&&b.steps.paid===e.at)
      for(const [k,v] of Object.entries(b.steps))assert(['planned','quoted','paid','ordered','shipped','delivered'].includes(k)&&time(v))
      const {office,status,bags}=b
      const o=offices.get(office)
      const delivered=status==='delivered'?bags:0, shipped=status==='shipped'?bags:0
      o.boxes++
      o.bagsDelivered+=delivered
      o.bagsOnTheWay+=shipped
      t.bagsDelivered+=delivered
      t.bagsOnTheWay+=shipped
      t.bagsBought+=bags
      if(delivered)t.boxesDelivered++
      if(delivered||shipped)t.boxesSent++
      const box={id:n,order:n,office,status,bags,packs:1,asin:b.asin,paySig:b.sig,steps:b.steps,
        payment:{to:b.to},totalUsd:usd(b.cost)}
      boxes.push(box)
      const order={n,office,at:e.at,from,status,bags,packs:1,claims:claims.length,feesUsd:usd(income),
        fundUsd:usd(available),spentUsd:usd(e.micro),leftUsd:usd(available-e.micro),delivered,shipped}
      orders.push(order)
      Object.assign(row,{order:n,office,bags,usd:order.spentUsd})
      write('box/'+n,{box,office:o,treasury})
      const pages=Math.max(1,Math.ceil(claims.length/25))
      claims.reverse()
      for(let p=1;p<=pages;p++)write('order/'+n+'/'+p,{order,treasury,boxes:[box],prev:n>1?n-1:null,
        next:n<d.boxes.length?n+1:null,money:{feesUsd:order.feesUsd,teamPct:0},
        claims:{pages,page:p,total:claims.length,items:claims.slice(25*(p-1),25*p)}})
      available-=e.micro
      from=e.at
      claims=[]
      income=0
    }
  }
  assert(orders.length===d.boxes.length)
  const spent=d.boxes.reduce((a,b)=>a+b.cost,0)
  Object.assign(t,{depositedSol:d.entries.filter(e=>e.type==='deposit').reduce((n,e)=>n+e.lamports,0)/1e9,claimedSol:d.entries.filter(e=>e.type==='fee').reduce((n,e)=>n+e.lamports,0)/1e9,feesUsd:usd(spent+available),usdcIn:usd(spent+available),spentUsd:usd(spent),orders:orders.length})
  Object.assign(st.next,{number:orders.length+1,queue:d.queue,office:d.queue[0]||null,
    collectedUsd:usd(available),review:d.review===true,paused:d.paused===true})
  for(const o of st.offices){
    o.turn=d.queue.indexOf(o.id)
    write('office/'+o.id,{office:o,boxes:boxes.filter(b=>b.office===o.id).reverse()})
  }
  const meta=read('orders'), transactions=read('transactions')
  for(const o of meta.offices)o.count=offices.get(o.id).boxes
  transactions.treasury=treasury
  // Rebuild the summary from this ledger, even when the source is a prior snapshot.
  for(const k of Object.keys(transactions.counts)) transactions.counts[k]=0
  transactions.total=txs.length
  transactions.pages=Math.max(1,Math.ceil(txs.length/transactions.limit))
  transactions.items=txs.slice().reverse().slice(0,transactions.limit)
  transactions.counts.all=txs.length
  for(const row of txs)transactions.counts[row.type]++
  write('state',st)
  write('treasury',{treasury,totals:t})
  write('orders',meta)
  write('orders-all',orders.reverse())
  write('transactions',transactions)
  write('transactions-all',txs.reverse())
}
if(process.argv[2]&&process.argv[3]&&process.argv[1].endsWith('project.mjs'))
  project(process.argv[2],JSON.parse(readFileSync(process.argv[3])))
