// CHIPS, page by page: "/" overview, "/orders" every order, "/order/<n>" one order (its fees, what it bought),
// "/offices" + "/office/<id>", "/money" every transaction, "/rules", "/box/<id>" one SP3ND order. No reloads between them.
(function () {
  const { $, esc, n, usd, short, date, time, dateTime, logo, ext, addr, office, picture, label } = U;
  let st = window.__ST;
  let page = null; // { kind, refresh() }
  let maps = [];

  const NAV = [['/', 'Home', 'home'], ['/orders', 'Orders', 'box'], ['/offices', 'Offices', 'office'], ['/money', 'Transactions', 'coin'], ['/rules', 'Rules', 'rules']];
  const T = () => esc(st.coin.ticker);

  const coName = o => (o.company === 'The Boring Company' ? 'Boring Co.' : o.company);


  const hhmm = iso => new Date(iso).toISOString().slice(11, 16);
  const left = iso => { const s = Math.max(0, Math.floor((Date.parse(iso) - Date.now()) / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(x).padStart(2, '0')}s`; };
  const until = iso => `<b data-until="${iso}">${left(iso)}</b>`;
  const head = (title, lead, more = '') => `<div class="shead"><div><h2 class="h2">${title}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}</div>${more}</div>`;

  // live numbers: drawn with their value; when an update changes one, it counts from the old value to the new one
  const lastVal = {};
  const cnt = (key, v, kind = 'int') => `<span class="cnt" data-k="${key}" data-v="${v}" data-f="${kind}">${kind === 'usd' ? usd(v) : n(v)}</span>`;
  function animateCounts() {
    document.querySelectorAll('.cnt').forEach(el => {
      const k = el.dataset.k, v = Number(el.dataset.v), from = lastVal[k];
      lastVal[k] = v;
      if (from === undefined || from === v) return;
      const fmt = x => (el.dataset.f === 'usd' ? usd(x) : n(x)), t0 = performance.now();
      el.textContent = fmt(from);
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
      const step = now => { const p = Math.min(1, (now - t0) / 900), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(from + (v - from) * e); if (p < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  }
  const more = (href, text) => `<a class="more" href="${href}">${text}${icon('arrow')}</a>`;

  // ---------------- chrome: sidebar, top bar (narrow), tab bar (phone) ----------------
  function chrome() {
    const ca = st.coin.mint
      ? `<button class="cabox" title="${esc(st.coin.mint)}" data-copy="${esc(st.coin.mint)}"><span class="k">Contract<span>copy</span></span><span class="v">${esc(short(st.coin.mint))}${icon('copy')}</span></button>`
      : '<div class="cabox"><span class="k">Contract</span><span class="v">TBA</span></div>';
    const social = (compact=false) => {
      const mark=`<img src="${logo('x.svg')}" alt="X">`;
      return st.xUrl
        ? `<a class="xl" href="${esc(st.xUrl)}" target="_blank" rel="noopener" aria-label="CHIPS on X">${mark}${compact?'':'Follow on X'}</a>`
        : `<span class="xl" title="CHIPS on X · TBA" aria-label="X account to be announced">${mark}${compact?'':'Account TBA'}</span>`;
    };
    const mint = st.coin.mint;
    const pump = mint ? 'https://pump.fun/coin/' + encodeURIComponent(mint) : 'https://pump.fun/';
    const buy = `<a class="buy" href="${esc(pump)}" target="_blank" rel="noopener" title="${mint ? 'Open $CHIPS on pump.fun' : 'CHIPS has not launched yet. Open the pump.fun homepage.'}"><img src="${logo('pumpfun.svg')}" alt="">Buy $CHIPS</a>`;
    $('#side').innerHTML = `
      <a class="logo" href="/">${chipMark()}<span><b>CHIPS</b><span>$${T()}</span></span></a>
      <nav>${NAV.map(([h, t, ic]) => `<a href="${h}" data-nav="${h}">${icon(ic)}${t}</a>`).join('')}</nav>
      <div class="foot">${ca}
        ${buy}${social()}

      </div>`;
    $('#top').innerHTML = `<a class="logo" href="/">${chipMark()}CHIPS</a><div class="social">${mint ? `<button class="ca" aria-label="Copy contract address" title="${esc(mint)}" data-copy="${esc(mint)}">${esc(short(mint))}</button>` : '<span class="ca">CA TBA</span>'}${social(true)}${buy}</div>`;
    $('#tabs').innerHTML = NAV.map(([h, t, ic]) => `<a href="${h}" data-nav="${h}">${icon(ic)}${t === 'Transactions' ? 'Money' : t}</a>`).join('');
  }
  function markNav() {
    const p = location.pathname.replace(/\/$/, '') || '/';
    const on = p === '/' ? '/' : p.startsWith('/order') || p.startsWith('/box/') ? '/orders' : p.startsWith('/office') ? '/offices' : p;
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === on));
  }

  // ---------------- routing ----------------
  function go(url) { history.pushState(null, '', url); route(); }
  function route() {
    maps.forEach(m => m.remove()); maps = [];
    const p = location.pathname.replace(/\/$/, '') || '/'; let m;
    const section = p.split('/')[1];
    const title = {orders:'Orders',offices:'Offices',money:'Transactions',rules:'Rules',order:'Order',office:'Office',box:'Shipment'}[section];
    document.title = title ? 'CHIPS · '+title : 'CHIPS · The unofficial chip supplier for AI companies';
    if (p === '/') home();
    else if (p === '/orders') ordersPage();
    else if ((m = p.match(/^\/order\/(\d+)$/))) orderPage(Number(m[1]));
    else if (p === '/offices') officesPage();
    else if ((m = p.match(/^\/office\/([\w-]+)$/))) officePage(m[1]);
    else if (p === '/money') moneyPage();
    else if (p === '/rules') rulesPage();
    else if ((m = p.match(/^\/box\/(\d+)$/))) boxPage(m[1]);
    else notFound('This page does not exist', 'Check the address, or start from the top.');
    window.scrollTo(0, 0);
    markNav();
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href]');
    if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname.startsWith('/api') || /\.\w+$/.test(url.pathname)) return;
    e.preventDefault();
    go(url.pathname + url.search);
  });
  window.addEventListener('popstate', route);

  const footer = () => `<footer class="ft">
    <div class="wk"><span>Planned route</span><a href="${esc(st.coin.pumpUrl)}" target="_blank" rel="noopener"><img src="${logo('pumpfun.svg')}" alt="pump.fun"></a><a href="${esc(st.pack.url)}" target="_blank" rel="noopener"><img src="${logo('amazon-word.svg')}" alt="Amazon"></a><a href="https://sp3nd.shop" target="_blank" rel="noopener"><img class="sm" src="${logo('sp3nd.svg')}" alt="SP3ND"></a><a href="https://www.circle.com/usdc" target="_blank" rel="noopener"><img src="${logo('usdc.svg')}" alt="USDC"></a><a href="https://solana.com" target="_blank" rel="noopener"><img src="${logo('solana.svg')}" alt="Solana"></a></div>
    <p>Photos from Wikimedia Commons: ${st.offices.filter(o => o.photo).map(o => `${esc(o.name)} by ${esc(o.photo.by)} (${esc(o.photo.license)})`).join(', ')}. Satellite imagery © Esri, Maxar, Earthstar Geographics. Map © OpenFreeMap, OpenStreetMap contributors. Logos belong to their companies. ${st.offices.filter(o => o.logoCredit).map(o => esc(o.logoCredit)).join(' ')}</p>
    <p>CHIPS is an independent project on Solana. Listed companies are proposed destinations. They have no affiliation with CHIPS and have not endorsed it.</p>
  </footer>`;
  const shell = (inner, cls = '') => `<div class="page ${cls}">${inner}${footer()}</div>`;

  // ================= home: the overview =================
  function home() {

    const fanOffice = (id, cls) => { const o = office(id); return `<a class="fcard ${cls}" href="/office/${o.id}">${o.photo ? `<div class="ph" style="background-image:url(/img/offices/${o.photo.src})"></div>` : `<div class="ph satph">${picture(o)}</div>`}<div class="cap"><img class="lg" src="${logo(o.logo)}" alt="${esc(o.company)}"><b>${esc(o.name)}</b><span>${esc(o.city)}, ${esc(o.stateName)}</span></div></a>`; };
    const fan = ['nvidia','apple','meta','google'];
    const who = [['nvidia','nvidia-full.svg',''],['openai','openai-word.svg',''],['anthropic','anthropic-word.svg',''],['google','google-word.svg',''],['microsoft','microsoft-word.svg',''],['meta','meta-word.svg',''],['apple','apple.svg','tall'],['xai','xai.svg','tall'],['amd',office('amd').logo,''],['giga','tesla-word.svg','tall'],['starbase','spacex-word.svg',''],['x','x.svg','tall'],['linkedin','linkedin-word.svg',''],['neuralink','neuralink.svg','']];

    // founder-led companies added later: their logo files come from the office list
    for (const o of st.offices) if (!who.some(([id]) => id === o.id)) who.push([o.id, o.logo, /ycombinator|replit|figure/.test(o.id) ? 'tall' : '']);
    $('#view').innerHTML = shell(`
      <section class="hero">
        <div>
          <div class="via">${st.coin.launched?"":"Plan · "}<a href="${esc(st.pack.url)}" target="_blank" rel="noopener"><img src="${logo('amazon-word.svg')}" alt="Amazon"></a> through <a href="https://sp3nd.shop" target="_blank" rel="noopener"><img class="sp" src="${logo('sp3nd.svg')}" alt="SP3ND"></a><i></i> <a href="https://www.circle.com/usdc" target="_blank" rel="noopener"><img src="${logo('usdc.svg')}" alt=""> USDC</a> on <a href="https://solana.com" target="_blank" rel="noopener"><img src="${logo('solana.svg')}" alt=""> Solana</a></div>
          <h1 class="long">The unofficial <span class="hl">chip</span> supplier for the world’s biggest AI companies.</h1>
          <p class="lead">Everyone needs more chips. <span data-token-intro>${st.coin.launched?'We use':st.coin.mint?'We plan to use':'After launch, we’ll use'}</span> $CHIPS creator fees to ship bags of potato chips to AI teams, one office at a time.</p>

          <div class="acts">
            <a class="btn goldb" href="/money">${icon('coin')}Follow the fees</a>
            <a class="btn inkb" href="/orders">${icon('box')}See the orders</a>
          </div>
        </div>
        <div class="fan">
          ${fanOffice(fan[0], 'f1')}${fanOffice(fan[1], 'f2')}
          <a class="fcard f3" href="/rules" aria-label="Potato chips. See what we plan to ship"><div class="ph pack" style="background-image:url(/img/chips-pack.png)"></div><div class="cap"><b>Potato chips</b><span>Packaging concept</span></div></a>
          ${fanOffice(fan[2], 'f4')}${fanOffice(fan[3], 'f5')}
        </div>
      </section>
      <div class="forwho${who.length > 8 ? " many" : ""}"><span class="k">On the list</span><div class="row">${who.slice(0, 14).map(([id, f, c]) => `<a href="/office/${id}" title="${esc(office(id).company)}"><img class="${c}" src="${logo(f)}" alt="${esc(office(id).company)}"></a>`).join('')}${who.length > 14 ? `<a class="wmore" href="/offices">+${who.length - 14} more</a>` : ''}</div></div>
      <div class="bankrow" id="totals"></div>

      <section class="sec">
        ${head(personalOrder() ? 'First order' : 'Next order', personalOrder() ? 'One sealed multipack for a private recipient in Santa Clara.' : st.coin.launched ? 'Only offices that accept food deliveries enter the shipping queue.' : 'NVIDIA is first on the proposed route. Each shipment depends on the office accepting food deliveries.', more('/orders', 'Order details'))}
        <div class="nb" id="nb"></div>
        ${prodStrip()}
      </section>

      <section class="sec">
        ${head('Orders', 'Follow each purchase from the first deposit to the shipping receipt.', more('/orders', 'All orders'))}
        <div class="olist" id="olist"></div>
      </section>

      <section class="sec">
        ${head('Offices', `${st.offices.length} possible stops. Open an office to see its place in the queue and its shipping history.`, more('/offices', 'All offices'))}
        <div class="mapbox" id="map"></div>
      </section>`);
    maps.push(officeMap($('#map'), st, { onPick: id => go('/office/' + id) }));
    const load = () => loadOrders(4);
    page = { kind: 'home', refresh() { totals(); nextBox(); load(); maps[0]?.update(st); } };
    totals(); nextBox(); load();
  }

  const prodStrip = () => `<a class="prod" href="${esc(st.pack.url)}" target="_blank" rel="noopener"><span class="im" style="background-image:url(/img/chips-pack.png)"></span><span class="tx"><span class="k">Planned purchase</span><b>${esc(st.pack.title)}</b><span class="meta">${st.pack.bags} sealed bags · ${st.pack.oz} oz each. Price and shipping are checked at checkout. Packaging shown is a concept.</span></span><span class="go"><img src="${logo('amazon-word.svg')}" alt="">View product${icon('ext')}</span></a>`;

  // the main number first: what the fees collected so far buy; then what already went out
  function totals() {
    const el = $('#totals'); if (!el) return;
    const t = st.totals;

    el.innerHTML = `
      <a class="bank" href="/orders"><div class="top-k">Chip bank · ${st.coin.mint?'Orders':'Pre-launch'}</div><div class="v">${cnt('bank',t.bagsBought + (personalOrder()?.confirmed ? personalOrder().bags : 0))}</div><div class="k">bags in paid orders</div>
        <div class="s">Each sealed multipack contains 40 individual bags.</div></a>

      <div class="minis">
        <div class="mini"><b>${cnt('deliv', t.bagsDelivered)}</b><span>Bags delivered</span></div>
        <div class="mini"><b>${cnt('way', t.bagsOnTheWay)}</b><span>Bags on the way</span></div>
        <div class="mini"><b>${st.coin.launched ? ((t.depositedSol || 0) + (t.claimedSol || 0)).toFixed(5)+' SOL' : cnt('fees', t.feesUsd, 'usd')}</b><span>SOL received</span></div>
      </div>`;
  }

  // The next proposed shipment remains separate from confirmed purchases.
  // Only aggregate purchase data is public. A personal handoff is not an office shipment.
  function personalOrder() {
    return st.personalOrder;
  }
  function handoff() {
    const a = personalOrder();
    if (!a) return '';
    const paid = a.payment && /^[1-9A-HJ-NP-Za-km-z]{85,88}$/.test(a.payment);
    const state = paid ? (a.confirmed ? 'Paid to SP3ND' : 'Payment sent') : 'Awaiting payment';
    return `<div class="l"><div class="no">SP3ND · #001 <span class="state go">${state}</span></div>
      <div class="big">40</div><div class="of">Lay’s Classic · 1 oz bags</div>
      <div class="facts"><div><span>Product</span><span class="num">$19.98</span></div>
      <div><span>Tax · free shipping</span><span class="num">$1.77</span></div>
      <div><span>Total</span><span class="num">21.75 USDC</span></div></div>
      <p class="note">Personal delivery in Santa Clara, CA. This is not a company order.</p></div>
      <div class="r private-pack"><img src="/img/chips-pack.png" alt="CHIPS packaging concept"><div><b>Santa Clara, CA</b><p>Private recipient · One box</p>
      <p>${paid ? (a.confirmed ? 'Paid · 19 Dec 2026, 19:43 UTC. Awaiting fulfillment.' : 'Awaiting merchant confirmation.') : 'Order created. No payment or shipment yet.'}</p>
      ${paid ? ext('https://solscan.io/tx/'+a.payment, 'View payment')+' · <a class="ext" href="/money">All transactions</a>' : ext('https://solscan.io/tx/'+a.deposit, 'View SOL deposit')}</div></div>`;
  }
  function nextBox(sel = '#nb') {
    const el = $(sel); if (!el) return;
    if (personalOrder()) { el.innerHTML = handoff(); return; }
    const x = st.next, open = x.ordering || [];
    if (st.coin.launched && !x.office) {
      el.innerHTML = '<div class="l"><div class="no">NEXT SHIPMENT</div><p>No approved destinations remaining. Funds carry forward.</p></div>';
      return;
    }
    const goes = office(open.length ? open[0].office : x.office);
    const bags = open.length ? open.reduce((a, b) => a + b.bags, 0) : x.bagsNow;
    const then = (x.queue || []).slice(1, 4).map(office);
    const state = x.paused ? ['Review required', ''] : x.review ? ['Checking quote', ''] : open.length ? ['Ordering', 'go'] : !st.coin.launched ? [st.coin.mint?'Awaiting funding':'Waiting for launch', ''] : ['Collecting', 'go'];
    const left = `<div class="l">
        <div class="no">NEXT SHIPMENT<span class="state ${state[1]}">${state[0]}</span></div>
        <div class="big">${cnt('nb' + sel, bags)}</div><div class="of">bags of chips funded</div>
        <div class="clock">${x.at && st.coin.launched ? until(x.at) : ''}</div>
        <div class="facts">
          <div><span>${st.coin.launched?'Unspent USDC':'Funding received'}</span><span class="num">${cnt('nbf' + sel, x.collectedUsd,'usd')}</span></div>
          <div><span>Product</span><span class="num">Lay’s Classic · ${st.pack.bags} bags</span></div>
          <div><span>Checkout currency</span><span class="num">USDC</span></div>
        </div>
        <p class="note">${st.coin.launched?'One box per shipment. If the total exceeds the budget, the balance carries over.':st.coin.mint?'The first shipment requires a funded quote and an office that accepts snacks.':'The first order needs a live token, a funded quote and an office that accepts snacks.'}</p>
      </div>`;

    // the office side keeps its pictures between updates: it is drawn again only when the office changes
    if (el.dataset.office === goes.id && el.querySelector('.l')) { el.querySelector('.l').outerHTML = left; return; }
    el.dataset.office = goes.id;
    el.innerHTML = left + `
      <a class="r dest" href="/office/${goes.id}">
        <div class="dban">${picture(goes)}<span class="tag">FIRST IN LINE</span></div>
        <div class="dbody"><span class="av-sq"><img src="${logo(goes.mark)}" alt=""></span>
          <b>${esc(goes.name)}</b><span class="co">${esc(goes.company)} · ${esc(goes.city)}, ${esc(goes.stateName)}</span>
          <span class="ad">${addr(goes)}</span></div>
        <div class="then"><span>${then.length?"Then":""}</span>${then.map(o => `<span class="t1"><img src="${logo(o.mark)}" alt="">${esc(o.name)}</span>`).join('')}</div>
      </a>`;
  }

  // ---------------- orders ----------------
  const STATUS = { collecting: 'Collecting', planned: 'Ordering', quoted: 'Priced', paid: 'Paid', ordered: 'Bought', shipped: 'In transit', delivered: 'Delivered', carried: 'Carried over', failed: 'Failed' };
  const window_ = o => o.from ? `${date(o.from)}, ${hhmm(o.from)} → ${o.current ? '' : date(o.at) !== date(o.from) ? date(o.at) + ', ' : ''}${hhmm(o.at)} UTC` : `from launch → ${hhmm(o.at)} UTC`;
  function orderRow(o) {
    const of = o.office ? office(o.office) : null;
    return `<a class="orow ${o.current ? 'cur' : ''} st-${o.status}" href="/order/${o.n}">
      <span class="no">#${o.n}</span>
      <span class="w"><b>${o.current ? (st.coin.launched ? 'Now' : 'First order') : date(o.at)}</b><span>${o.current ? (st.coin.launched ? `order in ${until(o.at)}` : 'starts at launch') : window_(o)}</span></span>
      <span class="who">${of && o.status !== 'carried' ? `<span class="m"><img src="${logo(of.mark)}" alt=""></span><span><b>${esc(of.name)}</b><small>${esc(coName(of))}${o.current ? ' · next in line' : ''}</small></span>` : `<span class="m">${chipMark()}</span><span><b>Carried over</b><small>below checkout total</small></span>`}</span>
      <span class="dk"><b>${cnt('or' + o.n, o.bags)}</b><small>${o.current ? 'bags so far' : o.status === 'shipped' && o.shipped < o.bags ? `bags, ${n(o.shipped)} shipped` : 'bags'}</small></span>
      <span class="fee"><b>${cnt('of' + o.n, o.feesUsd, 'usd')}</b><small>converted · ${o.claims} ${o.claims === 1 ? 'deposit' : 'deposits'}</small></span>
      <span class="stp s-${o.status}">${STATUS[o.status] || esc(o.status)}</span>
    </a>`;
  }
  // home: the order collecting now and the last few
  async function loadOrders(limit) {
    let d; try { d = await (await fetch(`/api/orders?status=all&limit=${limit - 1}`, { cache: 'no-cache' })).json(); } catch { return; }
    const el = $('#olist'); if (!el || page?.kind !== 'home') return;
    if (personalOrder() && !d.items.length) {
      el.innerHTML = '<a class="orow cur" href="/orders"><span class="no">#1</span><span class="w"><b>Santa Clara</b><span>Private delivery</span></span><span class="who"><b>Lay’s Classic · 40 bags</b></span><span class="dk">21.75 USDC</span><span class="stp s-planned">'+(personalOrder().confirmed ? 'Paid' : personalOrder().payment ? 'Payment sent' : 'Awaiting payment')+'</span></a>';
      return;
    }
    el.innerHTML = [d.current,...d.items].filter(Boolean).map(orderRow).join('') || `<div class="empty">${chipMark()}<b>No orders yet</b>Our first receipt will appear here after checkout.</div>`;
    animateCounts();
  }

  // the Orders page: status tabs [key, name, what it means], an office, newest or oldest first, 20 a page; all of it in the URL
  const OTABS = [
    ['bags', 'With chips', ''],
    ['delivered', 'Delivered', 'Amazon marked these delivered.'],
    ['shipped', 'In transit', 'Shipped by Amazon. A big order can ship in parts.'],
    ['ordered', 'Bought', 'SP3ND bought these on Amazon. Not shipped yet.'],
    ['paid', 'Paid', 'Paid to SP3ND in USDC. Waiting for SP3ND to buy them on Amazon.'],
    ['ordering', 'Ordering', 'Being ordered right now.'],
    ['carried', 'Carried over', 'The balance did not cover a full multipack and shipping.'],
    ['failed', 'Failed', 'SP3ND could not place these. Nothing was paid.'],
    ['all', 'All', ''],
  ];
  const OPER = 20;
  const ofq = () => {
    const q = new URLSearchParams(location.search);
    return { status: OTABS.some(t => t[0] === q.get('status')) ? q.get('status') : 'bags', office: q.get('office') || '', sort: q.get('sort') === 'old' ? 'old' : 'new', page: Math.max(1, parseInt(q.get('page'), 10) || 1) };
  };
  let of_ = ofq(), oSeq = 0;
  async function ordersList(user) {
    const q = new URLSearchParams();
    if (of_.status !== 'bags') q.set('status', of_.status);
    if (of_.office) q.set('office', of_.office);
    if (of_.sort === 'old') q.set('sort', 'old');
    if (of_.page > 1) q.set('page', of_.page);
    if (user) { history.replaceState(null, '', '/orders' + (q.toString() ? '?' + q : '')); $('#olist')?.classList.add('busy'); }
    const seq = ++oSeq;
    let d; try { d = await (await fetch(`/api/orders?status=${of_.status}&office=${encodeURIComponent(of_.office)}&sort=${of_.sort}&page=${of_.page}&limit=${OPER}`, { cache: 'no-cache' })).json(); } catch { $('#olist')?.classList.remove('busy'); return; }
    if (seq !== oSeq || !$('#olist')) return; // a newer request is on its way, or the page changed
    of_.page = d.page;
    // tabs: the empty ones stay hidden
    $('#otabs').innerHTML = OTABS.filter(([k]) => k === 'bags' || k === 'all' || k === of_.status || d.counts[k])
      .map(([k, t]) => `<button class="${of_.status === k ? 'on' : ''}" data-ost="${k}">${t}<span>${n(d.counts[k])}</span></button>`).join('');
    // the office list is drawn again only when it changes, and never while it is open
    const sel = $('#ooffice');
    if (document.activeElement !== sel) {
      const list = d.offices.map(x => ({ ...x, o: office(x.id) })).filter(x => x.o).sort((a, b) => `${coName(a.o)} ${a.o.name}`.localeCompare(`${coName(b.o)} ${b.o.name}`));
      if (of_.office && !list.some(x => x.id === of_.office) && office(of_.office)) list.push({ id: of_.office, count: 0, o: office(of_.office) });
      const sig = JSON.stringify(list.map(x => [x.id, x.count]));
      if (sel.dataset.sig !== sig) { sel.dataset.sig = sig; sel.innerHTML = '<option value="">All offices</option>' + list.map(x => `<option value="${esc(x.id)}">${esc(coName(x.o))} · ${esc(x.o.name)} (${x.count})</option>`).join(''); }
      sel.value = of_.office;
      sel.classList.toggle('set', !!of_.office);
    }
    $('[data-osort]').innerHTML = of_.sort === 'new' ? '↓ Newest first' : '↑ Oldest first';
    // what this list is, in one line
    const tab = OTABS.find(t => t[0] === of_.status), oc = of_.office ? office(of_.office) : null, s = d.sum;
    const bits = [`${n(d.total)} ${d.total === 1 ? 'order' : 'orders'}`];
    if (s.bags) bits.push(`${n(s.bags)} bags`);
    if (s.shipped && s.shipped < s.bags && ['shipped', 'bags', 'all'].includes(of_.status)) bits.push(`${n(s.shipped)} shipped`);
    if (s.delivered && of_.status !== 'delivered') bits.push(`${n(s.delivered)} delivered`);
    if (s.spentUsd) bits.push(`${usd(s.spentUsd)} paid to SP3ND`);
    $('#osum').innerHTML = `${tab[2] ? `<span class="what">${tab[2]}</span>` : ''}<b>${oc ? `${esc(coName(oc))} · ${esc(oc.name)}: ` : ''}${bits.join(' · ')}</b>`;
    // the order collecting now leads the newest-first list
    const cur = d.current && d.page === 1 && of_.sort === 'new' && ['bags', 'all'].includes(of_.status) && (!of_.office || of_.office === d.current.office);
    const rows = (cur ? [d.current] : []).concat(d.items);
    const el = $('#olist');
    el.classList.remove('busy');
    el.innerHTML = rows.length ? rows.map(orderRow).join('') : `<div class="empty">${chipMark()}<b>No orders here yet</b>${oc || of_.status !== 'all' ? '<button class="ext" data-ost="all" data-oreset>Show all orders</button>' : ''}</div>`;
    // pages: first, last and two around this one (one on a phone)
    const pg = [], near = matchMedia('(max-width: 700px)').matches ? 1 : 2;
    for (let i = 1; i <= d.pages; i++) if (i === 1 || i === d.pages || Math.abs(i - d.page) <= near) pg.push(i); else if (pg.at(-1) !== '…') pg.push('…');
    const [back, fwd] = of_.sort === 'new' ? ['Newer', 'Older'] : ['Older', 'Newer'];
    $('#opages').innerHTML = d.pages > 1 ? `<button data-opg="${d.page - 1}" ${d.page === 1 ? 'disabled' : ''} aria-label="${back}">←<i class="pl"> ${back}</i></button>${pg.map(p => p === '…' ? '<span>…</span>' : `<button data-opg="${p}" class="${p === d.page ? 'on' : ''}">${p}</button>`).join('')}<button data-opg="${d.page + 1}" ${d.page === d.pages ? 'disabled' : ''} aria-label="${fwd}"><i class="pl">${fwd} </i>→</button><span class="of">Page ${d.page} of ${d.pages}</span>` : '';
    animateCounts();
    // after a page change at the bottom, back up to the tabs
    const bar = $('#obar');
    if (user && bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function ordersPage() {
    of_ = ofq();
    $('#view').innerHTML = shell(`<section class="sec first" id="oall">
        ${head('Orders', personalOrder() ? 'Track the first checkout separately from company shipments.' : 'Every purchase will show the office, the number of snack bags and the funds that paid for them.')}
        <div class="nb" id="nb"></div>
        <div class="obar" id="obar">
          <div class="txtabs otabs" id="otabs"></div>
          <div class="otools">
            <select class="osel" id="ooffice" aria-label="Office"><option value="">All offices</option></select>
            <button class="osort" data-osort></button>
            <form class="ogo" id="ogo"><label for="ogon">#</label><input id="ogon" inputmode="numeric" autocomplete="off" placeholder="Order no." aria-label="Go to order number"><button>Go</button></form>
          </div>
        </div>
        <p class="osum" id="osum"></p>
        <div class="olist" id="olist"></div>
        <div class="txpages opages" id="opages"></div>
      </section>
      <section class="sec">${head('What goes in the box', 'We plan to buy sealed, individually labeled bags of potato chips in multipacks. The receipt will show the actual product and price.')}${prodStrip()}</section>`);
    const sec = $('#oall');
    sec.addEventListener('click', e => {
      const b = e.target.closest('[data-ost],[data-opg],[data-osort]');
      if (!b || b.disabled) return;
      if (b.dataset.ost) { of_.status = b.dataset.ost; of_.page = 1; if (b.hasAttribute('data-oreset')) of_.office = ''; }
      else if (b.dataset.opg) of_.page = Number(b.dataset.opg);
      else { of_.sort = of_.sort === 'new' ? 'old' : 'new'; of_.page = 1; }
      ordersList(true);
    });
    $('#ooffice').addEventListener('change', e => { of_.office = e.target.value; of_.page = 1; e.target.blur(); ordersList(true); });
    $('#ogo').addEventListener('submit', e => { e.preventDefault(); const v = parseInt($('#ogon').value.replace(/\D/g, ''), 10); if (v >= 1) go('/order/' + v); });
    page = { kind: 'orders', refresh() { nextBox(); ordersList(); } };
    if (personalOrder() && !of_.office && !st.totals.orders) {
      $('#obar').style.display = 'none';
      $('#osum').textContent = 'Office shipments are listed separately. No office shipments yet.';
      $('#olist').innerHTML = '<div class="empty">'+chipMark()+'<b>Office delivery history</b>Confirmed office deliveries will appear here.</div>';
      nextBox();
      return;
    }
    if (!st.totals.orders && !st.coin.launched) {
      $('#obar').hidden = true;
      $('#obar').style.display='none';
      const filter = office(of_.office);
      $('#osum').innerHTML = filter ? `${esc(filter.company) + " · " + esc(filter.name)} · <a class="ext" href="/orders">All offices</a>` : '';
      $('#olist').innerHTML = `<div class="empty">${chipMark()}<b>No orders${filter?' for '+esc(filter.company) + " · " + esc(filter.name):''} yet</b>Receipts will appear here once a purchase is confirmed.</div>`;
      nextBox();
      return;
    }
    nextBox(); ordersList();
  }

  async function orderPage(num) {
    $('#view').innerHTML = shell('<div id="ord" style="min-height:60vh"></div>');
    let cpage = 1; // the page of fee claims shown (20 a page)
    $('#ord').addEventListener('click', e => { const b = e.target.closest('[data-cp]'); if (b && !b.disabled) { cpage = Number(b.dataset.cp); load(); } });
    const load = async () => {
      const r = await fetch(`/api/order/${num}?page=${cpage}`, { cache: 'no-cache' }).catch(() => null);
      if (!r) return notFound('Unable to load this record', 'Check your connection and try again.');
      if (!r.ok) return notFound(`No published order #${num}`, 'See Orders for all published receipts.');
      const d = await r.json(), o = d.order, of = o.office ? office(o.office) : null;
      const title = o.current ? `${n(o.bags)} bags so far` : o.status === 'carried' ? 'Carried over to the next order' : `${n(o.bags)} bags of chips for ${esc(coName(of))} · ${esc(of.name)}`;
      const cards = o.current
        ? [[n(o.bags), 'bags of chips paid for so far', 'y'], [usd(o.feesUsd), `converted to USDC in this window (${o.claims} ${o.claims === 1 ? 'deposit' : 'deposits'})`], [usd(o.fundUsd), 'available for bags, incl. earlier windows'], [`${esc(of.name)}`, `${esc(coName(of))}, next in line`]]
        : o.status === 'carried'
          ? [['0', 'bags purchased', ''], [usd(o.feesUsd), `converted to USDC in this window (${o.claims})`], [usd(o.leftUsd), `went into order #${o.n + 1}`], ['—', 'no office']]
          : [[n(o.bags), 'bags of chips bought', 'y'], [usd(o.feesUsd), `converted to USDC in this window (${o.claims} ${o.claims === 1 ? 'deposit' : 'deposits'})`], [usd(o.spentUsd || o.fundUsd), o.spentUsd ? 'paid to SP3ND in USDC' : 'set aside for it'], [`${esc(of.name)}`, `${esc(coName(of))}, in turn`]];
      // the window's fee claims, 20 a page, then the receipt's totals
      const c = d.claims, m = d.money, ln = (k, v, cls = '') => `<div class="ln ${cls}"><span>${k}</span><i></i><b>${v}</b></div>`;
      cpage = c.page;
      const claimRows = c.items.map(x => `<div class="pay"><span>${date(x.at)}, ${time(x.at)} · SOL received</span><b>+${(+x.sol).toFixed(4)} SOL</b><span class="why">${x.usd == null ? "SOL claim" : usd(x.usd)}</span><a href="https://solscan.io/tx/${esc(x.sig)}" target="_blank" rel="noopener">Solscan ↗</a></div>`).join('');
      const pager = c.pages > 1 ? `<div class="txpages cpages"><button data-cp="${c.page - 1}" ${c.page === 1 ? 'disabled' : ''}>← Newer</button><span>${c.page} / ${c.pages}</span><button data-cp="${c.page + 1}" ${c.page === c.pages ? 'disabled' : ''}>Older →</button><span class="of">${n(c.total)} claims</span></div>` : '';
      const moneyRows = [
        ln(`Converted to USDC in this window`, usd(m.feesUsd)),
        m.teamPct ? ln(`${m.teamPct}% to the team`, usd(m.teamUsd)) : '',
        ...(o.current ? [ln('Available for bags now', usd(o.fundUsd), 'sum')]
          : o.status === 'carried' ? [ln('Available at order time', usd(o.fundUsd)), ln(`Went into order #${o.n + 1}`, usd(o.leftUsd), 'sum')]
          : [ln('Available at order time', usd(o.fundUsd)), ln(o.spentUsd ? 'Paid to SP3ND' : 'Set aside for SP3ND', usd(o.spentUsd || o.fundUsd - o.leftUsd), 'sum'), ln('Left for the next order', usd(o.leftUsd))]),
      ].join('');
      $('#ord').innerHTML = `<a class="back" href="/orders">${icon('arrow')}All orders</a>
        <div class="ohd"><div class="boxk"><span class="kicker">Order #${o.n}</span></div>
          <h1 class="h2">${title}</h1>
          <div class="ometa"><span class="stp s-${o.status}">${STATUS[o.status]}</span><span>${o.current ? (st.coin.launched ? `Window ${window_(o)} · order in ${until(o.at)}` : 'Starts when $' + T() + ' launches') : `Window ${window_(o)}`}</span>
            <span class="pn">${d.prev ? `<a href="/order/${d.prev}">← #${d.prev}</a>` : ''}${d.next ? `<a href="/order/${d.next}">#${d.next} →</a>` : ''}</span></div></div>
        <div class="totals four">${cards.map(([v2, k, c]) => `<div class="tot ${c || ''}"><div class="v">${v2}</div><div class="k">${k}</div></div>`).join('')}</div>
        <div class="og" style="padding:0;margin-top:28px">
          <div>
            ${o.current ? `<h2 class="sub2">Where they go</h2><div class="nb only-dest" id="nb2"></div>${prodStrip()}`
              : o.status === 'carried' ? `<div class="empty">${chipMark()}<b>No order this time</b>${usd(o.fundUsd)} did not cover a multipack and shipping. It went into <a class="ext" href="/order/${o.n + 1}">order #${o.n + 1}</a>.</div>`
              : `<h2 class="sub2">What we bought</h2><div class="stack-l">${d.boxes.map(b => `<div>${label(b, office(b.office), d.treasury)}<p style="margin-top:12px">${more(`/box/${b.id}`, `SP3ND order #${b.id}, step by step`)}</p></div>`).join('')}</div>`}
          </div>
          <div class="side-r">
            <div class="receipt small-r"><div class="lh2">FUNDING IN THIS WINDOW</div>
              ${claimRows || '<div class="small">No deposits in this window yet.</div>'}
              ${pager}
              <div class="sep"></div>
              ${moneyRows}
              <p class="small" style="margin-top:14px">Available includes what earlier orders did not spend. Swaps and every other transaction: ${more('/money', 'Transactions')}</p>
            </div>
          </div>
        </div>`;
      if (o.current) nextBox('#nb2');
    };
    page = { kind: 'order', refresh: load };
    load();
  }

  // ---------------- offices ----------------
  function officeCard(o) {
    const lead = o.turn === 0;
    return `<a class="oc${lead ? ' lead' : ''}" href="/office/${o.id}">
      <div class="ban">${picture(o)}${lead ? '<span class="tagr">FIRST IN LINE</span>' : ''}${o.photo ? '' : '<span class="kind">Satellite view</span>'}</div>
      <div class="body"><span class="av-sq"><img src="${logo(o.mark)}" alt=""></span>
        <h3>${esc(o.name)}</h3><div class="co">${esc(o.company)}</div>
        <div class="ad">${esc(o.street)}<br>${esc(o.city)}, ${esc(o.state)} ${esc(o.zip)}</div>
        <div class="st"><span><b>${n(o.bagsDelivered + o.bagsOnTheWay)}</b> bags sent</span><span>${o.turn < 0 ? 'Not queued' : lead ? '<b>next</b> in line' : `<b>#${o.turn + 1}</b> in line`}</span></div>
      </div></a>`;
  }
  function officesPage() {
    $('#view').innerHTML = shell(`<section class="sec first">
        ${head('Offices', `${st.offices.length} possible stops. Open an office to see its place in the queue and its shipping history.`)}
        <div class="mapbox" id="map"></div><div class="ogrid" id="ogrid"></div></section>`);
    maps.push(officeMap($('#map'), st, { onPick: id => go('/office/' + id) }));
    const grid = () => { $('#ogrid').innerHTML = st.offices.map(officeCard).join(''); };
    page = { kind: 'offices', refresh() { grid(); maps[0]?.update(st); } };
    grid();
  }

  async function officePage(id) {
    const o = office(id);
    if (!o) return notFound('No such office', 'Pick one on the Offices page.');
    const q = `${o.street}, ${o.city}, ${o.state} ${o.zip}`;
    const others = st.offices.filter(x => x.id !== o.id);
    $('#view').innerHTML = shell(`
      <a class="back" href="/offices">${icon('arrow')}All offices</a>
      <div class="ob">${picture(o, true)}<span class="cred">${o.photo ? `Photo: ${ext(o.photo.url, `${esc(o.photo.by)}, ${esc(o.photo.license)}`)}` : 'Satellite view: Esri, Maxar'}</span></div>
      <div class="oh"><span class="av-sq"><img src="${logo(o.mark)}" alt="${esc(o.company)}"></span>
        <div class="acts"><a class="btn goldb sm" href="/orders?office=${o.id}">${icon('box')}<span>View orders</span></a><a class="btn lineb sm" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}" target="_blank" rel="noopener">${icon('pin')}<span>Open in Maps</span></a></div></div>
      <div class="oi">
        <h1>${esc(o.name)}</h1>
        <div class="cl"><img src="${logo(o.logo)}" alt="${esc(o.company)}"><span>${esc(o.company)} · ${esc(o.city)}, ${esc(o.stateName)}</span></div>
        <div class="adr">${icon('pin')}${addr(o)}</div>
        <div class="olinks">${ext(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`, 'Google Maps')}${o.wiki ? ext(o.wiki, 'Wikipedia') : ''}${o.site ? ext(o.site, o.site.replace(/^https?:\/\/(www\.)?/, '')) : ''}<span>Address source: ${(o.sources || []).map(s => ext(s.url, esc(s.label))).join(', ')}</span></div>
        <p class="about">${esc(o.about)}</p>
        <div class="ostats" id="ostats"></div>
      </div>
      <div class="og">
        <div><h2>Sent here</h2><div class="stack-l" id="obox"></div></div>
        <div class="side-r"><div class="mapbox" id="omap"></div>
          <div class="others">${others.map(x => `<a href="/office/${x.id}"><span class="m"><img src="${logo(x.mark)}" alt=""></span><span><b>${esc(x.name)}</b><small>${esc(x.company)} · ${esc(x.city)}</small></span><span class="n">${n(x.bagsDelivered)}</span></a>`).join('')}</div>
        </div>
      </div>`);
    maps.push(officeMap($('#omap'), st, { focus: o.id, onPick: x => x !== o.id && go('/office/' + x) }));
    const stats = () => {
      const c = office(id);
      $('#ostats').innerHTML = `<span><b>${n(c.bagsDelivered)}</b>bags delivered</span><span><b>${n(c.bagsOnTheWay)}</b>on the way</span><span><b>${n(c.boxes)}</b>${c.boxes===1?'order':'orders'}</span><span><b>#${c.turn+1}</b>on the proposed route</span>`;
    };
    const load = async () => {
      let d; try { d = await (await fetch('/api/office/' + id, { cache: 'no-cache' })).json(); } catch { return; }
      if (!$('#obox') || office(id) !== o || page?.id !== id) return;
      $('#obox').innerHTML = d.boxes.length ? d.boxes.map(b => `<div>${label(b, o, st.treasury)}<p style="margin-top:12px">${b.order ? more(`/order/${b.order}`, `Order #${b.order}`) : ''} ${more(`/box/${b.id}`, `SP3ND order #${b.id}`)}</p></div>`).join('')
        : `<div class="empty">${chipMark()}<b>No shipments here yet</b>We’ll check the office’s food delivery policy before placing an order.</div>`;
    };
    page = { kind: 'office', id, refresh() { stats(); load(); } };
    stats(); load();
  }

  // ---------------- transactions ----------------
  const tx = { type: 'all', page: 1 }; let txRequest = 0;
  const TXT = { fee: ['Funding', 'SOL received by the purchase wallet'], swap: ['Swap', 'SOL swapped to USDC on Jupiter'], team: ['Team', 'Team share'], order: ['Chips', 'Paid to SP3ND for chips'], burn: ['Burn', `$${st.coin.ticker} burned by the treasury`] };
  async function loadTx() {
    const ticket=++txRequest;
    let d; try { d = await (await fetch(`/api/transactions?type=${tx.type}&page=${tx.page}&limit=25`, { cache: 'no-cache' })).json(); } catch { return; }
    if (!$('#txlist') || ticket!==txRequest) return;
    tx.page = d.page;
    $('#txtabs').innerHTML = [['all', 'All'], ['fee', 'Funding'], ['swap', 'Swaps'], ['order', 'Chip orders']].concat(d.counts.burn ? [['burn', 'Burns']] : []).concat(d.counts.team ? [['team', 'Team']] : [])
      .map(([k, t]) => `<button class="${tx.type === k ? 'on' : ''}" data-tx="${k}">${t}<span>${n(d.counts[k])}</span></button>`).join('');
    const row = x => {
      const of = x.office ? office(x.office) : null;
      const what = x.type === 'order' && x.privateDelivery ? '<a href="/orders">40 bags · Personal delivery</a>' : x.type === 'order' ? `${n(x.bags)} bags for ${esc(of.name)} · <a href="/order/${x.order}">order #${x.order}</a> · ${esc(x.orderNumber || '')}` : x.type === 'fee' ? (x.deposit ? 'Manual SOL deposit → purchase wallet' : 'pump.fun creator fees → treasury') : x.type === 'swap' ? `${(+x.sol).toFixed(4)} SOL → USDC on Jupiter` : x.type === 'burn' ? 'sent to the treasury, burned for good' : 'team wallet';
      const amt = x.type === 'fee' ? `+${(+x.sol).toFixed(4)} SOL<small>${x.usd == null ? (x.deposit ? 'Deposited' : 'Claimed') : usd(x.usd)}</small>` : x.type === 'swap' ? `${usd(x.usd)}<small>USDC</small>` : x.type === 'order' ? `−${usd(x.usd)}<small>USDC</small>` : x.type === 'burn' ? `−${n(x.tokens)}<small>${esc(st.coin.ticker)} burned</small>` : `${(+x.sol).toFixed(4)} SOL`;
      return `<div class="txr t-${x.type}"><span class="tm"><b>${date(x.at)}</b>${time(x.at)}</span><span class="ty">${TXT[x.type][0]}</span><span class="wh"><b>${TXT[x.type][1]}</b><small>${what}</small></span><span class="am">${amt}</span><a class="lk" href="https://solscan.io/tx/${esc(x.sig)}" target="_blank" rel="noopener">Solscan${icon('ext')}</a></div>`;
    };
    $('#txlist').innerHTML = d.items.length ? d.items.map(row).join('') : `<div class="empty">${chipMark()}<b>No transactions yet</b>${tx.type==='all'?'The first confirmed deposit will appear here.':'No entries match this filter.'}</div>`;
    const pg = [];
    for (let i = 1; i <= d.pages; i++) if (i === 1 || i === d.pages || Math.abs(i - d.page) <= 2) pg.push(i); else if (pg.at(-1) !== '…') pg.push('…');
    $('#txpages').innerHTML = d.pages > 1 ? `<button data-pg="${d.page - 1}" ${d.page === 1 ? 'disabled' : ''}>← Newer</button>${pg.map(p => p === '…' ? '<span>…</span>' : `<button data-pg="${p}" class="${p === d.page ? 'on' : ''}">${p}</button>`).join('')}<button data-pg="${d.page + 1}" ${d.page === d.pages ? 'disabled' : ''}>Older →</button><span class="of">${n(d.total)} transactions</span>` : '';
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-tx],[data-pg]'); if (!b || b.disabled) return;
    if (b.dataset.tx) { tx.type = b.dataset.tx; tx.page = 1; } else tx.page = Number(b.dataset.pg);
    loadTx(); $('#txtabs')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  async function loadMoney() {
    let d; try { d = await (await fetch('/api/treasury', { cache: 'no-cache' })).json(); } catch { return; }
    if (!$('#flow')) return;
    const t = d.totals || {}, waiting = Math.max(0, (t.usdcIn || 0) - (t.spentUsd || 0));
    $('#txsum').innerHTML = [[st.coin.launched ? ((t.depositedSol || 0) + (t.claimedSol || 0)).toFixed(5)+' SOL' : cnt('tf', t.feesUsd, 'usd'), 'SOL received'], [cnt('ts', t.usdcIn, 'usd'), 'Swapped to USDC'], [cnt('tp', t.spentUsd, 'usd'), 'Spent on chip orders'], [cnt('tw', waiting, 'usd'), 'Waiting for the next order']]
      .map(([v, k], i) => `<div class="tot ${i === 0 ? 'y' : ''}"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('')
      + `<div class="txw">${d.treasury ? `Treasury wallet ${ext('https://solscan.io/account/' + d.treasury, esc(d.treasury))} <button data-copy="${esc(d.treasury)}">copy</button>` : 'Treasury wallet: awaiting verification'}</div>`;
    const tre = d.treasury ? ext('https://solscan.io/account/' + d.treasury, 'Treasury on Solscan') : '<span>treasury address pending verification</span>';
    const F = [
      [`<img src="${logo('pumpfun.svg')}" alt="">`, 'Trading', `Eligible trades in $CHIPS on pump.fun can generate creator fees.`, [st.coin.mint ? ext(st.coin.pumpUrl, `$${T()} on pump.fun`) : ext('https://pump.fun', 'pump.fun')], null],
      [icon('wallet'), 'Treasury', 'The creator collects fees and sends SOL to a separate purchase wallet. Each deposit links to Solscan. The transfer alone does not prove the source of funds.', [tre], [t.feesUsd, 'converted so far']],
      [`<img src="${logo('usdc.svg')}" alt="">`, 'Swap to USDC', 'SOL is exchanged for USDC on Jupiter to pay for snacks.', [ext('https://jup.ag', 'Jupiter')], [t.usdcIn, 'swapped so far']],
      [`<img src="${logo('sp3nd-icon.svg')}" alt="">`, 'SP3ND quote', 'Check the full cost of the multipack, shipping, service fees and tax before checkout.', [ext('https://sp3nd.shop','SP3ND'),'<a class="ext" href="/orders">Orders</a>'],[t.spentUsd,'paid so far']],
      [`<img src="${logo('amazon-word.svg')}" alt="" style="max-width:40px">`, 'Amazon', 'SP3ND handles fulfillment. A payment is not a shipping confirmation.', [ext(st.pack.url, 'Browse multipacks')],null],
      [chipMark(), 'Delivery', 'A shipment counts as delivered when the carrier confirms it reached the address.', ['<a class="ext" href="/offices">Offices</a>'], null],
    ];
    $('#flow').innerHTML = F.map(([lo, h, p, links, amt]) => `<div class="fl"><span class="lo">${lo}</span><div><h4>${h}${amt != null && st.coin.launched ? `<span class="amt">${usd(Array.isArray(amt) ? amt[0] : amt)}${Array.isArray(amt) ? ' ' + amt[1] : ''}</span>` : ''}</h4><p>${p}</p><div class="rec">${links.join(' · ')}</div></div></div>`).join('');
  }
  function moneyPage() {
    $('#view').innerHTML = shell(`<section class="sec first">
      ${head('How the money moves', 'The first checkout used a manual SOL deposit. The transfer verifies funding, not its origin.')}
      <div class="flow" id="flow"></div>
    </section>
    <section class="sec">${head('Transactions', 'Confirmed treasury activity, newest first. Select a transaction to check it on Solscan.')}
      <div class="totals txsum" id="txsum"></div>
      <div class="txtabs" id="txtabs"></div>
      <div class="txlist" id="txlist"></div>
      <div class="txpages" id="txpages"></div>
    </section>`);
    page = { kind: 'money', refresh() { if (tx.page === 1) loadTx(); return loadMoney(); } };
    loadMoney(); loadTx();
  }

  // ---------------- rules ----------------
  function rulesPage() {
    $('#view').innerHTML = shell(`<section class="sec first">
      ${head('Rules', '')}
      <div class="rules">${[
        ['box', 'Real potato chips', 'One box of Lay’s Classic contains 40 individually sealed, 1 oz bags. We count each bag once.'],
        ['pin', 'Company offices only', 'Only public business addresses that accept food deliveries. We skip offices that decline.'],
        ['office', 'Offices take turns', `Our ${st.offices.length} proposed stops rotate, starting with NVIDIA.<span class="rl">${st.offices.map(o => `<a href="/office/${o.id}" title="${esc(o.company)} · ${esc(o.name)}"><img src="${logo(o.mark)}" alt="${esc(o.company)}"></a>`).join('')}</span>`],
        ['truck', 'One office per shipment', 'The checkout budget is reviewed hourly after activation. If it won’t cover checkout, the funds carry over.'],
      ].map(([ic, b, s]) => `<div class="rule">${icon(ic)}<b>${b}</b><span>${s}</span></div>`).join('')}</div>
      <p class="split">The goal is simple. Turn $CHIPS creator fees into bags of chips for AI teams.</p>
      <div class="tp">
        <div class="l"><span class="kicker">Transparency</span><h2 class="h2">Every bag counts.</h2><p>Here’s what you’ll be able to check.</p>${chipMark()}</div>
        <div class="r">
          <div class="ti">${icon('box')}<div><b>What we buy</b><span>Each receipt will identify the actual multipack and bag count. The CHIPS bag on this site is a concept illustration.</span></div></div>
          <div class="ti">${icon('truck')}<div><b>Where it goes</b><span>Track the office and shipment status, including reported returns or delivery issues.</span></div></div>
          <div class="ti">${icon('receipt')}<div><b>What it costs</b><span>Check the price, tax, shipping and service fees against the checkout total.</span></div></div>
          <div class="ti">${icon('trade')}<div><b>How it’s paid</b><span>Follow SOL deposits, USDC swaps and order payments in <a class="ext" href="/money">Transactions</a>.</span></div></div>

        </div>
      </div>
      <div class="faq"><h2 class="h2" style="margin:0;font-size:30px">Questions</h2><div>${[
        ['What kind of chips?', 'The kind you eat. AI teams spend all day thinking about silicon. We’re thinking about their snack drawer.'],
        ['Why is NVIDIA first?', 'They supply chips to AI teams. We thought it would be fun to send some back.'],
        ['Does an office listing mean the company is involved?', 'No. This is an independent project. A listing is a proposed stop, and even a delivery receipt only confirms delivery to that address.'],
        ['What happens if the price changes?', 'We’ll use the checkout quote, including delivery costs. If the budget falls short, the balance carries forward.'],
        ['How can I verify a shipment?', 'Open Orders for purchase and delivery records. The Transactions page links confirmed payments to Solscan. A payment alone does not prove delivery.'],

      ].map(([q, a]) => `<details><summary>${q}<span class="pm">${icon('close')}</span></summary><div class="a">${a}</div></details>`).join('')}</div></div>
    </section>`);
    page = { kind: 'rules', refresh() {} };
  }

  // ================= one SP3ND order (a box) =================
  async function boxPage(id) {
    $('#view').innerHTML = shell('<div id="bx" style="min-height:60vh"></div>');
    const load = async () => {
      const r = await fetch('/api/box/' + id, { cache: 'no-cache' }).catch(() => null);
      if (!r) return notFound('Unable to load this record', 'Check your connection and try again.');
      if (r.status === 404) return notFound(`There is no SP3ND order #${esc(id)}`, 'It has not been placed yet.');
      const { box: b, office: o, treasury } = await r.json();
      const s = b.steps || {}, q = b.quote || {}, pk = st.pack;
      const rows = [
        ['planned', 'Funded by creator fees. Sent to the next office in line.', [b.order ? `<a class="ext" href="/order/${b.order}">order #${b.order}</a>` : '', treasury ? ext('https://solscan.io/account/' + treasury, 'the treasury') : ''].filter(Boolean)],
        ['quoted', q.total ? `SP3ND quote: bags ${usd(q.subtotal)}, tax ${usd(q.tax)}, shipping ${q.shipping ? usd(q.shipping) : 'free'}${q.fee ? `, SP3ND fee ${usd(q.fee)}` : ''}, total ${usd(q.total)}` : 'SP3ND quote', [q.orderNumber ? `order ${esc(q.orderNumber)}` : '', ext('https://sp3nd.shop', 'sp3nd.shop')].filter(Boolean)],
        ['paid', b.totalUsd ? `Paid ${usd(b.totalUsd)} USDC to SP3ND` : 'Paid in USDC', b.paySig ? [ext('https://solscan.io/tx/' + b.paySig, 'the payment on Solscan'), b.payment?.to ? `to ${ext('https://solscan.io/account/' + b.payment.to, 'SP3ND’s wallet')}` : '', b.payment?.memo ? `memo ${esc(b.payment.memo)}` : ''].filter(Boolean) : []],
        ['ordered', 'Ordered on Amazon', [...(b.amazonOrderIds || []).map(x => `order ${esc(x)}`), ext(b.asin ? 'https://www.amazon.com/dp/' + b.asin : pk.url, 'the item')]],
        ['shipped', b.carrier ? `Shipped with ${esc(b.carrier)}` : 'Shipped', b.trackingUrl ? [ext(b.trackingUrl, 'tracking')] : b.tracking ? [esc(b.tracking)] : []],
        ['delivered', 'Delivered', b.trackingUrl ? [ext(b.trackingUrl, 'delivery on the carrier’s page')] : []],
      ];
      $('#bx').innerHTML = `<a class="back" href="${b.order ? `/order/${b.order}` : '/orders'}">${icon('arrow')}${b.order ? `Order #${b.order}` : 'All orders'}</a>
        <div class="boxk"><span class="kicker">SP3ND order #${b.id}</span></div><h1 class="h2" style="margin-bottom:28px">${n(b.bags)} bags of chips for ${esc(o.company)} · ${esc(o.name)}</h1>
        <div class="og" style="padding:0 0 60px;margin:0">
          <div>${label(b, o, treasury)}${b.problem ? `<div class="msg err">${esc(b.problem)}</div>` : ''}</div>
          <div class="side-r">
            <div class="stand" style="position:static"><h3>Step by step</h3><div class="steps2">${rows.map(([k, t, proof]) => `<div class="${s[k] ? 'on' : ''}"><span class="dot"></span><span class="t"><b>${t}</b>${s[k] && proof.length ? `<span class="pf">${proof.join(' · ')}</span>` : ''}</span><span class="w mono">${s[k] ? dateTime(s[k]) : 'waiting'}</span></div>`).join('')}</div></div>
            ${more(`/office/${o.id}`, `${esc(o.company)} · ${esc(o.name)}`)}
          </div>
        </div>`;
    };
    page = { kind: 'box', refresh: load };
    load();
  }

  function notFound(title, text) {
    $('#view').innerHTML = shell(`<div style="padding:90px 0"><div class="empty">${chipMark()}<b>${title}</b><p style="margin:4px 0 20px">${text}</p><a class="btn inkb sm" href="/">Back to the start</a></div></div>`);
    page = { kind: '404', refresh() {} };
  }

  // Contract announcement is independent of the private purchasing worker.
  // Only the repository's release branch may announce a mint. No URL overrides.
  function watchContract() {
    if (st.coin.mint || location.hostname === 'chips.invalid' || !window.ChipsPages) return;
    const endpoint = 'https://api.github.com/repos/cianmanrun/CHIPS/contents/mint.json?ref=launch-config';
    const mirror = 'https://raw.githubusercontent.com/cianmanrun/CHIPS/launch-config/mint.json';
    const budgetKey = 'chips:launch:read-budget';
    const started = Date.now();
    let restUntil = 0, reads = [];
    function useApi(now) {
      if (now < restUntil) return false;
      try {
        const recent = JSON.parse(localStorage.getItem(budgetKey) || '[]');
        if (Array.isArray(recent)) reads = recent;
      } catch {}
      reads = reads.filter(at => Number.isFinite(at) && at > now - 3600000 && at <= now);
      if (reads.length >= 40) return false;
      reads.push(now);
      try { localStorage.setItem(budgetKey, JSON.stringify(reads)); } catch {}
      return true;
    }
    const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let pending = false, timer, delay = 2000;
    function validMint(mint) {
      if (typeof mint !== 'string' || mint.length < 32 || mint.length > 44) return false;
      let x = 0n;
      for (const ch of mint) {
        const i = alphabet.indexOf(ch);
        if (i < 0) return false;
        x = x * 58n + BigInt(i);
      }
      return x > 0n && mint.match(/^1*/)[0].length + Math.ceil(x.toString(2).length / 8) === 32;
    }
    async function poll() {
      clearTimeout(timer);
      if (pending || document.hidden || st.coin.mint) return;
      pending = true;
      const control = new AbortController();
      const timeout = setTimeout(() => control.abort(), 5000);
      const start = Date.now();
      try {
        const get = async (api) => {
          const res = await fetch(api ? endpoint + '&v=' + Math.floor(start / 2000) : mirror, {
            cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
            headers: api ? {Accept: 'application/vnd.github.raw+json'} : {},
            redirect: 'error', signal: control.signal
          });
          if (api && (res.status === 403 || res.status === 429 ||
            Number(res.headers.get('x-ratelimit-remaining') ?? 60) <= 12)) {
            restUntil = Math.max(Date.now() + 60000, Number(res.headers.get('x-ratelimit-reset') || 0) * 1000);
          }
          if (!res.ok) throw Error();
          const record = await res.json();
          if (record.version !== 1 || !Number.isSafeInteger(record.revision) || record.revision < 1) throw Error();
          return record;
        };
        const api = useApi(start);
        const record = await (api ? get(true).catch(() => get(false)) : get(false));
        delay = !api ? 60000 : start - started < 30000 ? 2000 : start - started < 120000 ? 15000 : 210000;
        if (record.mint === null) return;
        if (!validMint(record.mint)) throw Error();
        const pump = 'https://pump.fun/coin/' + record.mint;
        Object.assign(st.coin, { mint: record.mint, pumpUrl: pump });
        chrome();
        markNav();
        document.querySelectorAll('a[href="https://pump.fun/"],a[href="https://pump.fun"]').forEach(a => a.href = pump);
        const lead = document.querySelector('[data-token-intro]');
        if (lead) lead.textContent = 'We plan to use';
        if (page?.kind === 'home') totals();
        if (page?.kind === 'home' || page?.kind === 'orders') nextBox();
        if (page?.kind === 'money') loadMoney();
      } catch {
        delay = Math.min(210000, delay * 2);
      } finally {
        clearTimeout(timeout);
        pending = false;
        if (!st.coin.mint && !document.hidden) timer = setTimeout(poll, Math.max(500, delay - (Date.now() - start)));
      }
    }
    document.addEventListener('visibilitychange', poll);
    let lastFocusRead = Date.now();
    window.addEventListener('focus', () => {
      if (Date.now() - lastFocusRead > 15000) { lastFocusRead = Date.now(); poll(); }
    });
    window.addEventListener('pageshow', event => { if (event.persisted) poll(); });
    poll();
  }

  chrome();
  route();
  animateCounts();
  watchContract();

})();