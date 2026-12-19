// Rubber Duck, page by page: "/" overview, "/orders" every order, "/order/<n>" one order (its fees, what it bought),
// "/offices" + "/office/<id>", "/money" every transaction, "/rules", "/box/<id>" one SP3ND order. No reloads between them.
(function () {
  const { $, esc, n, usd, short, date, time, dateTime, logo, ext, addr, office, picture, label } = U;
  let st = window.__ST;
  let page = null; // { kind, refresh() }
  let maps = [];

  const NAV = [['/', 'Home', 'home'], ['/orders', 'Orders', 'box'], ['/offices', 'Offices', 'office'], ['/money', 'Transactions', 'coin'], ['/rules', 'Rules', 'rules']];
  const T = () => esc(st.coin.ticker);
  const BIG = () => st.audience === 'bigtech';
  const whom = () => (BIG() ? 'the biggest tech companies' : "Elon Musk's companies");
  const coName = o => (o.company === 'The Boring Company' ? 'Boring Co.' : o.company);
  // the order rhythm, as words: "every 6 hours", "00:00, 06:00, 12:00 and 18:00"
  const hourly = () => st.next.hoursUtc.length === 24;
  const every = () => (hourly() ? 'every hour' : `every ${24 / st.next.hoursUtc.length} hours`);
  const Every = () => every()[0].toUpperCase() + every().slice(1);
  const times = () => { if (hourly()) return 'the top of every hour,'; const t = st.next.hoursUtc.map(h => String(h).padStart(2, '0') + ':00'); return t.length > 1 ? t.slice(0, -1).join(', ') + ' and ' + t.at(-1) : t[0]; };
  const hhmm = iso => new Date(iso).toISOString().slice(11, 16);
  const left = iso => { const s = Math.max(0, Math.floor((Date.parse(iso) - 1797014578280) / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(x).padStart(2, '0')}s`; };
  const until = iso => `<b data-until="${iso}">${left(iso)}</b>`;
  const head = (title, lead, more = '') => `<div class="shead"><div><h2 class="h2">${title}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}</div>${more}</div>`;
  const turnAt = o => new Date(Date.parse(st.next.at) + Math.max(0, o.turn) * 24 / st.next.hoursUtc.length * 3600e3).toISOString();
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
    const ca = st.coin.launched
      ? `<button class="cabox" data-copy="${esc(st.coin.mint)}"><span class="k">Contract<span>copy</span></span><span class="v">${esc(short(st.coin.mint))}${icon('copy')}</span></button>`
      : '<div class="cabox"><span class="k">Contract</span><span class="v">Not launched yet</span></div>';
    $('#side').innerHTML = `
      <a class="logo" href="/">${duck()}<span><b>Rubber Duck</b><span>$${T()}</span></span></a>
      <nav>${NAV.map(([h, t, ic]) => `<a href="${h}" data-nav="${h}">${icon(ic)}${t}</a>`).join('')}</nav>
      <div class="foot">${ca}
        <a class="buy" href="${esc(st.coin.pumpUrl)}" target="_blank" rel="noopener"><img src="${logo('pumpfun.svg')}" alt="">Buy $${T()}</a>
        ${st.xUrl ? `<a class="xl" href="${esc(st.xUrl)}" target="_blank" rel="noopener"><img src="${logo('x.svg')}" alt="">Follow on X</a>` : ''}
      </div>`;
    $('#top').innerHTML = `<a class="logo" href="/">${duck()}Rubber Duck</a><a class="buy" href="${esc(st.coin.pumpUrl)}" target="_blank" rel="noopener"><img src="${logo('pumpfun.svg')}" alt="">Buy $${T()}</a>`;
    $('#tabs').innerHTML = NAV.map(([h, t, ic]) => `<a href="${h}" data-nav="${h}">${icon(ic)}${t === 'Transactions' ? 'Money' : t}</a>`).join('');
  }
  function markNav() {
    const p = location.pathname;
    const on = p === '/' ? '/' : p.startsWith('/order') || p.startsWith('/box/') ? '/orders' : p.startsWith('/office') ? '/offices' : p;
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === on));
  }

  // ---------------- routing ----------------
  function go(url) { history.pushState(null, '', url); route(); }
  function route() {
    maps.forEach(m => m.remove()); maps = [];
    const p = location.pathname.replace(/\/$/, '') || '/'; let m;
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
    <div class="wk"><span>Works through</span><a href="${esc(st.coin.pumpUrl)}" target="_blank" rel="noopener"><img src="${logo('pumpfun.svg')}" alt="pump.fun"></a><a href="${esc(st.pack.url)}" target="_blank" rel="noopener"><img src="${logo('amazon-word.svg')}" alt="Amazon"></a><a href="https://sp3nd.shop" target="_blank" rel="noopener"><img class="sm" src="${logo('sp3nd.svg')}" alt="SP3ND"></a><a href="https://www.circle.com/usdc" target="_blank" rel="noopener"><img src="${logo('usdc.svg')}" alt="USDC"></a><a href="https://solana.com" target="_blank" rel="noopener"><img src="${logo('solana.svg')}" alt="Solana"></a></div>
    <p>Photos from Wikimedia Commons: ${st.offices.filter(o => o.photo).map(o => `${esc(o.name)} by ${esc(o.photo.by)} (${esc(o.photo.license)})`).join(', ')}. Satellite imagery © Esri, Maxar, Earthstar Geographics. Map © OpenFreeMap, OpenStreetMap contributors. Logos belong to their companies. ${st.offices.filter(o => o.logoCredit).map(o => esc(o.logoCredit)).join(' ')}</p>
    <p>Not affiliated with or endorsed by Elon Musk, ${[...new Set(st.offices.map(o => (o.company === 'X' ? 'X Corp.' : o.company)).concat('Amazon'))].join(', ')}, SP3ND or pump.fun. $${T()} is a meme coin, not an investment.</p>
  </footer>`;
  const shell = (inner, cls = '') => `<div class="page ${cls}">${inner}${footer()}</div>`;

  // ================= home: the overview =================
  function home() {
    const pack = st.pack;
    const fanOffice = (id, cls) => { const o = office(id); return `<a class="fcard ${cls}" href="/office/${o.id}">${o.photo ? `<div class="ph" style="background-image:url(/img/offices/${o.photo.src})"></div>` : `<div class="ph satph">${picture(o)}</div>`}<div class="cap"><img class="lg" src="${logo(o.logo)}" alt="${esc(o.company)}"><b>${esc(o.name)}</b><span>${esc(o.city)}, ${esc(o.stateName)}</span></div></a>`; };
    // the photo fan: big tech offices first when there are any, then Elon's (those have photos)
    const fan = [...['nvidia', 'apple', 'meta', 'google'].filter(id => BIG() && office(id)).slice(0, 2), 'starbase', 'giga', 'hawthorne', 'boring'].slice(0, 4);
    const who = (BIG() ? [['starbase', 'spacex-word.svg', ''], ['apple', 'apple.svg', 'tall'], ['x', 'x.svg', 'tall'], ['nvidia', 'nvidia-full.svg', ''], ['giga', 'tesla-word.svg', 'tall'], ['google', 'google-word.svg', ''], ['meta', 'meta-word.svg', ''], ['xai', 'xai.svg', 'tall'], ['microsoft', 'microsoft-word.svg', ''], ['openai', 'openai-word.svg', ''], ['anthropic', 'anthropic-word.svg', ''], ['linkedin', 'linkedin-word.svg', ''], ['amc', 'amc.svg', 'tall'], ['amazon', 'amazon-word.svg', ''], ['neuralink', 'neuralink.svg', ''], ['blueorigin', 'blueorigin-word.svg', ''], ['boring', 'boring.svg', 'tall']]
      : [['starbase', 'spacex-word.svg', ''], ['x', 'x.svg', 'tall'], ['giga', 'tesla-word.svg', 'tall'], ['xai', 'xai.svg', 'tall'], ['neuralink', 'neuralink.svg', ''], ['boring', 'boring.svg', 'tall']]).filter(([id]) => office(id));
    // founder-led companies added later: their logo files come from the office list
    for (const o of st.offices) if (!who.some(([id]) => id === o.id) && !['hawthorne'].includes(o.id)) who.push([o.id, o.logo, /ycombinator|replit|figure/.test(o.id) ? 'tall' : '']);
    $('#view').innerHTML = shell(`
      <section class="hero">
        <div>
          <div class="via">Bought on <a href="${esc(pack.url)}" target="_blank" rel="noopener"><img src="${logo('amazon-word.svg')}" alt="Amazon"></a> through <a href="https://sp3nd.shop" target="_blank" rel="noopener"><img class="sp" src="${logo('sp3nd.svg')}" alt="SP3ND"></a><i></i>Paid in <a href="https://www.circle.com/usdc" target="_blank" rel="noopener"><img src="${logo('usdc.svg')}" alt=""> USDC</a> on <a href="https://solana.com" target="_blank" rel="noopener"><img src="${logo('solana.svg')}" alt=""> Solana</a></div>
          <h1 class="${BIG() ? 'long' : ''}">${BIG() ? 'The unofficial <span class="hl">rubber duck</span> supplier for the world’s top tech CEOs.' : '<span class="hl">Rubber ducks</span> for Elon’s companies.'}</h1>
          <p class="lead">Creator fees from $${T()} buy rubber ducks on Amazon. ${Every()} we spend everything collected on ducks and ship them to ${whom()}, one office after another.</p>
          <div class="acts">
            <a class="btn duckb" href="${esc(st.coin.pumpUrl)}" target="_blank" rel="noopener"><img src="${logo('pumpfun.svg')}" alt="">Buy $${T()}</a>
            <a class="btn inkb" href="/orders">${icon('box')}See the orders</a>
          </div>
        </div>
        <div class="fan">
          ${fanOffice(fan[0], 'f1')}${fanOffice(fan[1], 'f2')}
          <a class="fcard f3" href="${esc(pack.url)}" target="_blank" rel="noopener" title="${esc(pack.title)}"><div class="ph pack" style="background-image:url(${esc('/img/pack-amazon.jpg')})"><span class="sticker">${n(st.next.packDucks)} per pack</span></div><div class="cap"><b>${n(st.next.packDucks)} rubber ducks</b><span>${usd(pack.usd)} · View on Amazon ↗</span></div></a>
          ${fanOffice(fan[2], 'f4')}${fanOffice(fan[3], 'f5')}
        </div>
      </section>
      <div class="forwho${who.length > 8 ? " many" : ""}"><span class="k">Ducks go to</span><div class="row">${who.slice(0, 14).map(([id, f, c]) => `<a href="/office/${id}" title="${esc(office(id).company)}"><img class="${c}" src="${logo(f)}" alt="${esc(office(id).company)}"></a>`).join('')}${who.length > 14 ? `<a class="wmore" href="/offices">+${who.length - 14} more</a>` : ''}</div></div>
      <div class="bankrow" id="totals"></div>

      <section class="sec">
        ${head('Next order', `At ${times()} UTC, all fees collected since the last order become ducks for the next office in line.`, more(`/order/${st.next.number}`, 'Open this order'))}
        <div class="nb" id="nb"></div>
        ${prodStrip()}
      </section>

      <section class="sec">
        ${head('Orders', `A new order ${every()}. Each one lists the fees that paid for it and what we bought.`, more('/orders', 'All orders'))}
        <div class="olist" id="olist"></div>
      </section>

      <section class="sec">
        ${head('Offices', `${st.offices.length} offices of ${BIG() ? 'the biggest tech companies' : "Elon Musk's companies"}. They take turns: each order goes to the next one in line.`, more('/offices', 'All offices'))}
        <div class="mapbox" id="map"></div>
      </section>`);
    maps.push(officeMap($('#map'), st, { onPick: id => go('/office/' + id) }));
    const load = () => loadOrders(4);
    page = { kind: 'home', refresh() { totals(); nextBox(); load(); maps[0]?.update(st); } };
    totals(); nextBox(); load();
  }

  const prodStrip = () => { const pack = st.pack; return `<a class="prod" href="${esc(pack.url)}" target="_blank" rel="noopener"><span class="im" style="background-image:url(${esc('/img/pack-amazon.jpg')})"></span><span class="tx"><span class="k">What we buy</span><b>${esc(pack.title)}</b><span class="meta">${pack.brand ? esc(pack.brand) + ' · ' : ''}ASIN ${esc(pack.asin)} · ${usd(pack.usd)} a pack (SP3ND price, ${date(pack.quotedAt)})</span></span><span class="go"><img src="${logo('amazon-word.svg')}" alt="">View on Amazon${icon('ext')}</span></a>`; };

  // the main number first: what the fees collected so far buy; then what already went out
  function totals() {
    const el = $('#totals'); if (!el) return;
    // ducks already ordered (at the price each order actually paid) + what the money collecting now buys at today's price;
    // fees ÷ today's price undercounts, because the first orders were bought cheaper
    const t = st.totals, x = st.next, share = 1 - st.rules.teamPct / 100;
    const open = x.ordering || [], nextDucks = open.length ? open.reduce((a, b) => a + b.ducks, 0) : x.ducksNow;
    el.innerHTML = `
      <a class="bank" href="/orders"><div class="top-k"><i class="live"></i>Duck bank · snapshot</div><div class="v">${cnt('bank', t.ducksBought + nextDucks)}</div><div class="k">rubber ducks paid for by creator fees so far</div>
        <div class="s">${n(t.ducksBought)} already ordered + ${n(nextDucks)} collecting for the next order · ${Math.round(share * 100)}% of ${cnt('bankfees', t.feesUsd, 'usd')} in fees goes to ducks${st.coin.launched ? ` · next order in ${until(x.at)}` : ''}</div></a>
      <div class="minis">
        <div class="mini"><b>${cnt('deliv', t.ducksDelivered)}</b><span>Ducks delivered</span></div>
        <div class="mini"><b>${cnt('way', t.ducksOnTheWay)}</b><span>Ducks on the way</span></div>
        <div class="mini"><b>${cnt('fees', t.feesUsd, 'usd')}</b><span>Creator fees collected</span></div>
      </div>`;
  }

  // the order collecting now: how many ducks the fees buy, when it goes out, and where to
  function nextBox(sel = '#nb') {
    const el = $(sel); if (!el) return;
    const x = st.next, open = x.ordering || [];
    const goes = office(open.length ? open[0].office : x.office);
    const ducks = open.length ? open.reduce((a, b) => a + b.ducks, 0) : x.ducksNow;
    const then = (x.queue || []).slice(1, 4).map(office);
    const state = open.length ? ['Ordering now', 'go'] : !st.coin.launched ? ['Waiting for launch', ''] : ['Collecting', 'go'];
    const left = `<div class="l">
        <div class="no">ORDER #${x.number}<span class="state ${state[1]}">${state[0]}</span></div>
        <div class="big">${cnt('nb' + sel, ducks)}</div><div class="of">${open.length ? 'rubber ducks being ordered now' : 'rubber ducks paid for so far'}</div>
        <div class="clock">${open.length || !st.coin.launched ? '' : `<span>Order in</span>${until(x.at)}<span>at ${hhmm(x.at)} UTC (${time(x.at)} your time)</span>`}</div>
        <div class="facts">
          <div><span>Fees collected</span><span class="num">${cnt('nbf' + sel, x.collectedUsd, 'usd')}</span></div>
          <div><span>One duck</span><span class="num">≈ ${usd(x.packCostUsd / x.packDucks)} with tax</span></div>
          <div><span>Next 100 ducks</span><span class="num">${open.length ? '—' : usd(x.toNextPackUsd) + ' more in fees'}</span></div>
        </div>
        <p class="note">${open.length ? `Being ordered now: ${open.map(b => `<a class="ext" href="/box/${b.id}">SP3ND order #${b.id}</a>`).join(', ')}.` : st.coin.launched ? 'Paid only from creator fees.' : `Starts after $${T()} launches.`}</p>
      </div>`;
    // the office side keeps its pictures between updates: it is drawn again only when the office changes
    if (el.dataset.office === goes.id && el.querySelector('.l')) { el.querySelector('.l').outerHTML = left; return; }
    el.dataset.office = goes.id;
    el.innerHTML = left + `
      <a class="r dest" href="/office/${goes.id}">
        <div class="dban">${picture(goes)}<span class="tag">GOES TO</span></div>
        <div class="dbody"><span class="av-sq"><img src="${logo(goes.mark)}" alt=""></span>
          <b>${esc(goes.name)}</b><span class="co">${esc(goes.company)} · ${esc(goes.city)}, ${esc(goes.stateName)}</span>
          <span class="ad">${addr(goes)}</span></div>
        <div class="then"><span>Then</span>${then.map(o => `<span class="t1"><img src="${logo(o.mark)}" alt="">${esc(o.name)}</span>`).join('')}</div>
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
      <span class="who">${of && o.status !== 'carried' ? `<span class="m"><img src="${logo(of.mark)}" alt=""></span><span><b>${esc(of.name)}</b><small>${esc(coName(of))}${o.current ? ' · next in line' : ''}</small></span>` : `<span class="m">${duck()}</span><span><b>Carried over</b><small>less than 100 ducks</small></span>`}</span>
      <span class="dk"><b>${cnt('or' + o.n, o.ducks)}</b><small>${o.current ? 'ducks so far' : o.status === 'shipped' && o.shipped < o.ducks ? `ducks, ${n(o.shipped)} shipped` : 'ducks'}</small></span>
      <span class="fee"><b>${cnt('of' + o.n, o.feesUsd, 'usd')}</b><small>fees in ${o.claims} ${o.claims === 1 ? 'claim' : 'claims'}</small></span>
      <span class="stp s-${o.status}">${STATUS[o.status] || esc(o.status)}</span>
    </a>`;
  }
  // home: the order collecting now and the last few
  async function loadOrders(limit) {
    let d; try { d = await (await fetch(`/api/orders?status=all&limit=${limit - 1}`, { cache: 'no-cache' })).json(); } catch { return; }
    const el = $('#olist'); if (!el) return;
    el.innerHTML = [d.current, ...d.items].map(orderRow).join('') + (d.total ? '' : `<p class="ohint">Past orders show up here, one ${every().replace('every ', '')}.</p>`);
    animateCounts();
  }

  // the Orders page: status tabs [key, name, what it means], an office, newest or oldest first, 20 a page; all of it in the URL
  const OTABS = [
    ['ducks', 'With ducks', ''],
    ['delivered', 'Delivered', 'Amazon marked these delivered.'],
    ['shipped', 'In transit', 'Shipped by Amazon. A big order can ship in parts.'],
    ['ordered', 'Bought', 'SP3ND bought these on Amazon. Not shipped yet.'],
    ['paid', 'Paid', 'Paid to SP3ND in USDC. Waiting for SP3ND to buy them on Amazon.'],
    ['ordering', 'Ordering', 'Being ordered right now.'],
    ['carried', 'Carried over', 'Less than 100 ducks collected. The money went into the next order.'],
    ['failed', 'Failed', 'SP3ND could not place these. Nothing was paid.'],
    ['all', 'All', ''],
  ];
  const OPER = 20;
  const ofq = () => {
    const q = new URLSearchParams(location.search);
    return { status: OTABS.some(t => t[0] === q.get('status')) ? q.get('status') : 'ducks', office: q.get('office') || '', sort: q.get('sort') === 'old' ? 'old' : 'new', page: Math.max(1, parseInt(q.get('page'), 10) || 1) };
  };
  let of_ = ofq(), oSeq = 0;
  async function ordersList(user) {
    const q = new URLSearchParams();
    if (of_.status !== 'ducks') q.set('status', of_.status);
    if (of_.office) q.set('office', of_.office);
    if (of_.sort === 'old') q.set('sort', 'old');
    if (of_.page > 1) q.set('page', of_.page);
    if (user) { history.replaceState(null, '', '/orders' + (q.toString() ? '?' + q : '')); $('#olist')?.classList.add('busy'); }
    const seq = ++oSeq;
    let d; try { d = await (await fetch(`/api/orders?status=${of_.status}&office=${encodeURIComponent(of_.office)}&sort=${of_.sort}&page=${of_.page}&limit=${OPER}`, { cache: 'no-cache' })).json(); } catch { $('#olist')?.classList.remove('busy'); return; }
    if (seq !== oSeq || !$('#olist')) return; // a newer request is on its way, or the page changed
    of_.page = d.page;
    // tabs: the empty ones stay hidden
    $('#otabs').innerHTML = OTABS.filter(([k]) => k === 'ducks' || k === 'all' || k === of_.status || d.counts[k])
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
    if (s.ducks) bits.push(`${n(s.ducks)} ducks`);
    if (s.shipped && s.shipped < s.ducks && ['shipped', 'ducks', 'all'].includes(of_.status)) bits.push(`${n(s.shipped)} shipped`);
    if (s.delivered && of_.status !== 'delivered') bits.push(`${n(s.delivered)} delivered`);
    if (s.spentUsd) bits.push(`${usd(s.spentUsd)} paid to SP3ND`);
    $('#osum').innerHTML = `${tab[2] ? `<span class="what">${tab[2]}</span>` : ''}<b>${oc ? `${esc(coName(oc))} · ${esc(oc.name)}: ` : ''}${bits.join(' · ')}</b>`;
    // the order collecting now leads the newest-first list
    const cur = d.page === 1 && of_.sort === 'new' && ['ducks', 'all'].includes(of_.status) && (!of_.office || of_.office === d.current.office);
    const rows = (cur ? [d.current] : []).concat(d.items);
    const el = $('#olist');
    el.classList.remove('busy');
    el.innerHTML = rows.length ? rows.map(orderRow).join('') : `<div class="empty">${duck()}<b>No orders here yet</b>${oc || of_.status !== 'all' ? '<button class="ext" data-ost="all" data-oreset>Show all orders</button>' : ''}</div>`;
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
        ${head('Orders', `A new order ${hourly() ? "at the top of every hour (UTC)" : `${every()}, at ${times()} UTC`}. Open any order to see the fees that paid for it, with a Solscan link for each, and everything it bought.`)}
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
      <section class="sec">${head('Before launch', '')}<div class="story" id="storyl"></div></section>`);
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
    nextBox(); ordersList(); loadSeeds();
  }

  async function orderPage(num) {
    $('#view').innerHTML = shell('<div id="ord" style="min-height:60vh"></div>');
    let cpage = 1; // the page of fee claims shown (20 a page)
    $('#ord').addEventListener('click', e => { const b = e.target.closest('[data-cp]'); if (b && !b.disabled) { cpage = Number(b.dataset.cp); load(); } });
    const load = async () => {
      const r = await fetch(`/api/order/${num}?page=${cpage}`, { cache: 'no-cache' }).catch(() => null);
      if (!r) return;
      if (r.status === 404) return notFound(`There is no order #${num} yet`, `A new order starts ${every()}.`);
      const d = await r.json(), o = d.order, of = o.office ? office(o.office) : null;
      const title = o.current ? `${n(o.ducks)} ducks so far` : o.status === 'carried' ? 'Carried over to the next order' : `${n(o.ducks)} rubber ducks for ${esc(coName(of))} · ${esc(of.name)}`;
      const cards = o.current
        ? [[n(o.ducks), 'rubber ducks paid for so far', 'y'], [usd(o.feesUsd), `fees in this window (${o.claims} ${o.claims === 1 ? 'claim' : 'claims'})`], [usd(o.fundUsd), 'available for ducks, incl. earlier windows'], [`${esc(of.name)}`, `${esc(coName(of))}, next in line`]]
        : o.status === 'carried'
          ? [['0', 'ducks: less than 100 collected', ''], [usd(o.feesUsd), `fees in this window (${o.claims})`], [usd(o.leftUsd), `went into order #${o.n + 1}`], ['—', 'no office']]
          : [[n(o.ducks), 'rubber ducks bought', 'y'], [usd(o.feesUsd), `fees in this window (${o.claims} ${o.claims === 1 ? 'claim' : 'claims'})`], [usd(o.spentUsd || o.fundUsd), o.spentUsd ? 'paid to SP3ND in USDC' : 'set aside for it'], [`${esc(of.name)}`, `${esc(coName(of))}, in turn`]];
      // the window's fee claims, 20 a page, then the receipt's totals
      const c = d.claims, m = d.money, ln = (k, v, cls = '') => `<div class="ln ${cls}"><span>${k}</span><i></i><b>${v}</b></div>`;
      cpage = c.page;
      const claimRows = c.items.map(x => `<div class="pay"><span>${date(x.at)}, ${time(x.at)} · Fees claimed</span><b>+${(+x.sol).toFixed(4)} SOL</b><span class="why">${usd(x.usd)} then</span><a href="https://solscan.io/tx/${esc(x.sig)}" target="_blank" rel="noopener">Solscan ↗</a></div>`).join('');
      const pager = c.pages > 1 ? `<div class="txpages cpages"><button data-cp="${c.page - 1}" ${c.page === 1 ? 'disabled' : ''}>← Newer</button><span>${c.page} / ${c.pages}</span><button data-cp="${c.page + 1}" ${c.page === c.pages ? 'disabled' : ''}>Older →</button><span class="of">${n(c.total)} claims</span></div>` : '';
      const moneyRows = [
        ln(`Fees in this window`, usd(m.feesUsd)),
        m.teamPct ? ln(`${m.teamPct}% to the team`, usd(m.teamUsd)) : '',
        ...(o.current ? [ln('Available for ducks now', usd(o.fundUsd), 'sum')]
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
              : o.status === 'carried' ? `<div class="empty">${duck()}<b>No order this time</b>${usd(o.fundUsd)} was less than 100 ducks (${usd(st.next.packCostUsd)} with tax). It went into <a class="ext" href="/order/${o.n + 1}">order #${o.n + 1}</a>.</div>`
              : `<h2 class="sub2">What we bought</h2><div class="stack-l">${d.boxes.map(b => `<div>${label(b, office(b.office), d.treasury)}<p style="margin-top:12px">${more(`/box/${b.id}`, `SP3ND order #${b.id}, step by step`)}</p></div>`).join('')}</div>`}
          </div>
          <div class="side-r">
            <div class="receipt small-r"><div class="lh2">FEES IN THIS WINDOW</div>
              ${claimRows || '<div class="small">No fee claims in this window yet.</div>'}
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
      <div class="ban">${picture(o)}${lead ? '<span class="tagr">NEXT ORDER</span>' : ''}${o.photo ? '' : '<span class="kind">Satellite view</span>'}</div>
      <div class="body"><span class="av-sq"><img src="${logo(o.mark)}" alt=""></span>
        <h3>${esc(o.name)}</h3><div class="co">${esc(o.company)}</div>
        <div class="ad">${esc(o.street)}<br>${esc(o.city)}, ${esc(o.state)} ${esc(o.zip)}</div>
        <div class="st"><span><b>${n(o.ducksDelivered + o.ducksOnTheWay)}</b> ducks sent</span><span>${lead ? '<b>next</b> in line' : `<b>#${o.turn + 1}</b> in line`}</span></div>
      </div></a>`;
  }
  function officesPage() {
    $('#view').innerHTML = shell(`<section class="sec first">
        ${head('Offices', `${st.offices.length} offices of ${BIG() ? 'the biggest tech companies' : "Elon Musk's companies"}. They take turns: each order goes to the next one in line.`)}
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
        <div class="acts"><a class="btn duckb sm" href="/order/${st.next.number + Math.max(0, o.turn)}">${icon('box')}<span>${o.turn === 0 ? 'Next order goes here' : `Its next order: #${st.next.number + o.turn}`}</span></a><a class="btn lineb sm" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}" target="_blank" rel="noopener">${icon('pin')}<span>Open in Maps</span></a></div></div>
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
          <div class="others">${others.map(x => `<a href="/office/${x.id}"><span class="m"><img src="${logo(x.mark)}" alt=""></span><span><b>${esc(x.name)}</b><small>${esc(x.company)} · ${esc(x.city)}</small></span><span class="n">${n(x.ducksDelivered)}</span></a>`).join('')}</div>
        </div>
      </div>`);
    maps.push(officeMap($('#omap'), st, { focus: o.id, onPick: x => x !== o.id && go('/office/' + x) }));
    const stats = () => {
      const c = office(id);
      $('#ostats').innerHTML = `<span><b>${n(c.ducksDelivered)}</b>ducks delivered</span><span><b>${n(c.ducksOnTheWay)}</b>on the way</span><span><b>${n(c.boxes)}</b>SP3ND ${c.boxes === 1 ? 'order' : 'orders'}</span><span>${c.turn === 0 ? '<b style="background:var(--duck);padding:2px 8px;border-radius:7px;font-size:13px">Next order</b>' : `next order here in <b data-until="${turnAt(c)}">${left(turnAt(c))}</b>`}</span>`;
    };
    const load = async () => {
      let d; try { d = await (await fetch('/api/office/' + id, { cache: 'no-cache' })).json(); } catch { return; }
      if (!$('#obox')) return;
      $('#obox').innerHTML = d.boxes.length ? d.boxes.map(b => `<div>${label(b, o, st.treasury)}<p style="margin-top:12px">${b.order ? more(`/order/${b.order}`, `Order #${b.order}`) : ''} ${more(`/box/${b.id}`, `SP3ND order #${b.id}`)}</p></div>`).join('')
        : `<div class="empty">${duck()}<b>Nothing sent here yet</b>${o.turn === 0 ? 'The next order goes here.' : `Its turn comes in ${o.turn} ${o.turn === 1 ? 'order' : 'orders'}.`}</div>`;
    };
    page = { kind: 'office', refresh() { stats(); load(); } };
    stats(); load();
  }

  // ---------------- transactions ----------------
  const tx = { type: 'all', page: 1 };
  const TXT = { fee: ['Fees in', 'Creator fees claimed from pump.fun'], swap: ['Swap', 'SOL swapped to USDC on Jupiter'], team: ['Team', 'Team share'], order: ['Ducks', 'Paid to SP3ND for ducks'], burn: ['Burn', `$${st.coin.ticker} burned by the treasury`] };
  async function loadTx() {
    let d; try { d = await (await fetch(`/api/transactions?type=${tx.type}&page=${tx.page}&limit=25`, { cache: 'no-cache' })).json(); } catch { return; }
    if (!$('#txlist')) return;
    tx.page = d.page;
    $('#txtabs').innerHTML = [['all', 'All'], ['fee', 'Fees in'], ['swap', 'Swaps'], ['order', 'Paid for ducks']].concat(d.counts.burn ? [['burn', 'Burns']] : []).concat(d.counts.team ? [['team', 'Team']] : [])
      .map(([k, t]) => `<button class="${tx.type === k ? 'on' : ''}" data-tx="${k}">${t}<span>${n(d.counts[k])}</span></button>`).join('');
    const row = x => {
      const of = x.office ? office(x.office) : null;
      const what = x.type === 'order' ? `${n(x.ducks)} ducks for ${esc(of.name)} · <a href="/order/${x.order}">order #${x.order}</a> · ${esc(x.orderNumber || '')}` : x.type === 'fee' ? 'pump.fun fee sharing → treasury' : x.type === 'swap' ? `${(+x.sol).toFixed(4)} SOL → USDC on Jupiter` : x.type === 'burn' ? 'sent to the treasury, burned for good' : 'team wallet';
      const amt = x.type === 'fee' ? `+${(+x.sol).toFixed(4)} SOL<small>${usd(x.usd)}</small>` : x.type === 'swap' ? `${usd(x.usd)}<small>USDC</small>` : x.type === 'order' ? `−${usd(x.usd)}<small>USDC</small>` : x.type === 'burn' ? `−${n(x.tokens)}<small>${esc(st.coin.ticker)} burned</small>` : `${(+x.sol).toFixed(4)} SOL`;
      return `<div class="txr t-${x.type}"><span class="tm"><b>${date(x.at)}</b>${time(x.at)}</span><span class="ty">${TXT[x.type][0]}</span><span class="wh"><b>${TXT[x.type][1]}</b><small>${what}</small></span><span class="am">${amt}</span><a class="lk" href="https://solscan.io/tx/${esc(x.sig)}" target="_blank" rel="noopener">Solscan${icon('ext')}</a></div>`;
    };
    $('#txlist').innerHTML = d.items.length ? d.items.map(row).join('') : `<div class="empty">${duck()}<b>No transactions yet</b>They show up here from the first creator fee claim after launch.</div>`;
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
    $('#txsum').innerHTML = [[cnt('tf', t.feesUsd, 'usd'), 'Creator fees collected'], [cnt('ts', t.usdcIn, 'usd'), 'Swapped to USDC'], [cnt('tp', t.spentUsd, 'usd'), 'Paid to SP3ND for ducks'], [cnt('tw', waiting, 'usd'), 'Waiting for the next order']]
      .map(([v, k], i) => `<div class="tot ${i === 0 ? 'y' : ''}"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('')
      + `<div class="txw">${d.treasury ? `Treasury wallet ${ext('https://solscan.io/account/' + d.treasury, esc(d.treasury))} <button data-copy="${esc(d.treasury)}">copy</button>` : 'Treasury wallet: published at launch'}</div>`;
    const tre = d.treasury ? ext('https://solscan.io/account/' + d.treasury, 'Treasury on Solscan') : '<span>treasury address at launch</span>';
    const F = [
      [`<img src="${logo('pumpfun.svg')}" alt="">`, 'Trading', `Each $${T()} trade on pump.fun pays a creator fee.`, [st.coin.launched ? ext(st.coin.pumpUrl, `$${T()} on pump.fun`) : ext('https://pump.fun', 'pump.fun')], null],
      [icon('wallet'), 'Treasury', 'pump.fun sends 100% of the creator fees to our treasury wallet. We claim them every 20 seconds.', [tre], [t.feesUsd, 'received so far']],
      [`<img src="${logo('usdc.svg')}" alt="">`, 'Swap to USDC', `We swap the SOL to USDC on Jupiter. ${d.teamPct}% goes to the team.`, [ext('https://jup.ag', 'Jupiter'), ext('https://solscan.io/token/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'USDC on Solscan')], [t.usdcIn, 'swapped so far']],
      [`<img src="${logo('sp3nd-icon.svg')}" alt="">`, 'SP3ND order', `${Every()} SP3ND quotes as many ducks as the USDC covers, to the next office's address (ducks, tax, shipping). We pay that amount in USDC. The memo has the order number.`, [ext('https://sp3nd.shop', 'sp3nd.shop'), '<a class="ext" href="/orders">Orders</a>'], [t.spentUsd, 'paid so far']],
      [`<img src="${logo('amazon-word.svg')}" alt="" style="max-width:40px">`, 'Amazon', 'SP3ND buys the packs on Amazon. Amazon gives an order number and tracking.', [ext(st.pack.url, 'The pack on Amazon')], null],
      [duck(), 'Delivery', 'Amazon delivers the box. The date and tracking link go on the order page.', ['<a class="ext" href="/offices">Offices</a>'], null],
    ];
    $('#flow').innerHTML = F.map(([lo, h, p, links, amt]) => `<div class="fl"><span class="lo">${lo}</span><div><h4>${h}${amt != null && st.coin.launched ? `<span class="amt">${usd(Array.isArray(amt) ? amt[0] : amt)}${Array.isArray(amt) ? ' ' + amt[1] : ''}</span>` : ''}</h4><p>${p}</p><div class="rec">${links.join(' · ')}</div></div></div>`).join('');
  }
  function moneyPage() {
    $('#view').innerHTML = shell(`<section class="sec first">
      ${head('How the money moves', 'From a trade on pump.fun to a box of ducks at the office. Each step links to where you can check it.')}
      <div class="flow" id="flow"></div>
    </section>
    <section class="sec">${head('Transactions', 'Every transaction of the treasury wallet, newest first. Each one opens on Solscan.')}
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
        ['box', 'Only rubber ducks', 'Packs of 100 from one Amazon listing.'],
        ['pin', 'Only company addresses', 'Public office addresses. No home addresses.'],
        ['office', 'Offices take turns', `Each order goes to the next of our ${st.offices.length} offices.<span class="rl">${st.offices.map(o => `<a href="/office/${o.id}" title="${esc(o.company)} · ${esc(o.name)}"><img src="${logo(o.mark)}" alt="${esc(o.company)}"></a>`).join('')}</span>`],
        ['truck', `One order ${every()}`, `At ${times()} UTC. Everything collected goes in.`],
      ].map(([ic, b, s]) => `<div class="rule">${icon(ic)}<b>${b}</b><span>${s}</span></div>`).join('')}</div>
      <p class="split">${100 - st.rules.teamPct}% of the creator fees buy ducks, ${st.rules.teamPct}% go to the team.</p>
      <div class="tp">
        <div class="l"><span class="kicker">Transparency</span><h2 class="h2">This is an experiment.</h2><p>A meme we want to make real.</p>${duck('', true)}</div>
        <div class="r">
          <div class="ti">${icon('box')}<div><b>Real ducks</b><span>Bought on Amazon with creator fees, paid in USDC through ${ext('https://sp3nd.shop', 'sp3nd.shop')}.</span></div></div>
          <div class="ti">${icon('truck')}<div><b>They arrive</b><span>The same setup already delivered dozens of Amazon orders. If a box ever comes back, we post it.</span></div></div>
          <div class="ti">${icon('receipt')}<div><b>All public</b><span>Every order, payment and delivery is on this site.</span></div></div>
          <div class="ti">${icon('trade')}<div><b>Updates on X</b><span>We post every order${st.xUrl ? ' on ' + ext(st.xUrl, 'X') : ' on X'}.</span></div></div>
        </div>
      </div>
      <div class="faq"><h2 class="h2" style="margin:0;font-size:30px">Questions</h2><div>${[
        BIG() ? ['Will they see the ducks?', 'We hope so. The boxes go to the companies’ main offices. We’ll post everything that happens.'] : ['Will Elon see the ducks?', 'We hope so. The boxes go to his companies’ offices. We’ll post everything that happens.'],
        ['Who decides where the ducks go?', 'Nobody. The offices take turns, one per order, round and round.'],
        ['What if an office sends a box back?', 'Then Amazon takes it back, and we post it on the order page.'],
        ['Why these offices?', `They are the public addresses of ${BIG() ? 'big tech companies' : 'Elon Musk’s companies'}: ${[...new Set(st.offices.map(o => o.company))].join(', ')}.`],
        ['Who places the orders?', 'Our server. It claims the fees, swaps them to USDC, orders on sp3nd.shop and pays.'],
      ].map(([q, a]) => `<details><summary>${q}<span class="pm">${icon('close')}</span></summary><div class="a">${a}</div></details>`).join('')}</div></div>
    </section>`);
    page = { kind: 'rules', refresh() {} };
  }

  // ---------------- before launch: our first two posts (orders page) ----------------
  const linkify = t => esc(t).replace(/sp3nd\.shop/g, ext('https://sp3nd.shop', 'sp3nd.shop')).replace(/\bAmazon\b/, `<a class="ext" href="${esc(st.pack.url)}" target="_blank" rel="noopener">Amazon${icon('ext')}</a>`);
  async function loadSeeds() {
    let items; try { items = (await (await fetch('/api/story', { cache: 'no-cache' })).json()).items.filter(x => x.kind !== 'box'); } catch { return; }
    const el = $('#storyl'); if (!el) return;
    const by = at => `<div class="by">${duck()}<b>Rubber Duck</b><span>${date(at)}, ${time(at)}</span></div>`;
    el.innerHTML = items.map(it => {
      let body;
      if (it.kind === 'priced') body = `<div class="card">${by(it.at)}<div class="priced"><div class="im" style="background-image:url(/img/pack.jpg)"></div><div><h3>${esc(it.title)}</h3><p>${linkify(it.text)}</p>
          <p class="ptitle">${ext(st.pack.url, esc(st.pack.title))}</p>
          <div class="chips"><a class="chip" href="${esc(st.pack.url)}" target="_blank" rel="noopener"><img src="${logo('amazon-word.svg')}" alt="">ASIN ${esc(st.pack.asin)} ↗</a><a class="chip" href="https://sp3nd.shop" target="_blank" rel="noopener"><img src="${logo('sp3nd-icon.svg')}" alt="">Priced by SP3ND ↗</a><span class="chip y">${usd(st.pack.usd)} a pack</span><span class="chip">≈ ${usd(st.next.packCostUsd / st.next.packDucks)} a duck with tax</span></div></div></div></div>`;
      else if (it.kind === 'launch') body = `<div class="card">${by(it.at)}<h3>${esc(it.title)}</h3><p>${esc(it.text)}</p><div class="chips"><a class="chip" href="${esc(st.coin.pumpUrl)}" target="_blank" rel="noopener"><img src="${logo('pumpfun.svg')}" alt="">pump.fun ↗</a></div></div>`;
      else body = `<div class="card quote">${by(it.at)}<p>${linkify(it.text)}</p></div>`;
      return `<div class="si"><div class="when"><b>${date(it.at)}</b><span>${time(it.at)}</span></div><div>${body}</div></div>`;
    }).join('');
  }

  // ================= one SP3ND order (a box) =================
  async function boxPage(id) {
    $('#view').innerHTML = shell('<div id="bx" style="min-height:60vh"></div>');
    const load = async () => {
      const r = await fetch('/api/box/' + id, { cache: 'no-cache' }).catch(() => null);
      if (!r) return;
      if (r.status === 404) return notFound(`There is no SP3ND order #${esc(id)}`, 'It has not been placed yet.');
      const { box: b, office: o, treasury } = await r.json();
      const s = b.steps || {}, q = b.quote || {}, pk = st.pack;
      const rows = [
        ['planned', 'Funded by creator fees. Sent to the next office in line.', [b.order ? `<a class="ext" href="/order/${b.order}">order #${b.order}</a>` : '', treasury ? ext('https://solscan.io/account/' + treasury, 'the treasury') : ''].filter(Boolean)],
        ['quoted', q.total ? `SP3ND quote: ducks ${usd(q.subtotal)}, tax ${usd(q.tax)}, shipping ${q.shipping ? usd(q.shipping) : 'free'}${q.fee ? `, SP3ND fee ${usd(q.fee)}` : ''}, total ${usd(q.total)}` : 'SP3ND quote', [q.orderNumber ? `order ${esc(q.orderNumber)}` : '', ext('https://sp3nd.shop', 'sp3nd.shop')].filter(Boolean)],
        ['paid', b.totalUsd ? `Paid ${usd(b.totalUsd)} USDC to SP3ND` : 'Paid in USDC', b.paySig ? [ext('https://solscan.io/tx/' + b.paySig, 'the payment on Solscan'), b.payment?.to ? `to ${ext('https://solscan.io/account/' + b.payment.to, 'SP3ND’s wallet')}` : '', b.payment?.memo ? `memo ${esc(b.payment.memo)}` : ''].filter(Boolean) : []],
        ['ordered', 'Ordered on Amazon', [...(b.amazonOrderIds || []).map(x => `order ${esc(x)}`), ext(pk.url, 'the item')]],
        ['shipped', b.carrier ? `Shipped with ${esc(b.carrier)}` : 'Shipped', b.trackingUrl ? [ext(b.trackingUrl, 'tracking')] : b.tracking ? [esc(b.tracking)] : []],
        ['delivered', 'Delivered', b.trackingUrl ? [ext(b.trackingUrl, 'delivery on the carrier’s page')] : []],
      ];
      $('#bx').innerHTML = `<a class="back" href="${b.order ? `/order/${b.order}` : '/orders'}">${icon('arrow')}${b.order ? `Order #${b.order}` : 'All orders'}</a>
        <div class="boxk"><span class="kicker">SP3ND order #${b.id}</span></div><h1 class="h2" style="margin-bottom:28px">${n(b.ducks)} rubber ducks for ${esc(o.company)} · ${esc(o.name)}</h1>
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
    $('#view').innerHTML = shell(`<div style="padding:90px 0"><div class="empty">${duck()}<b>${title}</b><p style="margin:4px 0 20px">${text}</p><a class="btn inkb sm" href="/">Back to the start</a></div></div>`);
    page = { kind: '404', refresh() {} };
  }

  // ---------------- live: the state every 10 s, countdowns every second ----------------
  let lastSig = '';
  async function poll() {
    try {
      const was = st.coin.launched;
      if (document.hidden) return;
      const fresh = await (await fetch('/api/state', { cache: 'no-cache' })).json();
      const sig = JSON.stringify({ ...fresh, at: 0 });
      st = window.__ST = fresh;
      if (st.coin.launched !== was) chrome();
      if (sig !== lastSig) { lastSig = sig; await page?.refresh(); }
      animateCounts();
    } catch { /* next time */ }
  }
  setInterval(poll, 2000);
  setInterval(() => document.querySelectorAll('[data-until]').forEach(el => { el.textContent = left(el.dataset.until); }), 1000);
  setInterval(() => { if (page?.kind === 'money') loadMoney(); }, 30_000);

  chrome();
  route();
  animateCounts();
  lastSig = JSON.stringify({ ...st, at: 0 });
})();
