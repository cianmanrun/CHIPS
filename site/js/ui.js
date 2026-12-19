// Small shared pieces: formats, logos, satellite tiles, the Code 39 barcode and the shipping label of a box.
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = v => Math.round(Number(v) || 0).toLocaleString('en-US');
  const usd = (v, d) => { const x = Number(v) || 0; const dd = d ?? 2; return '$' + x.toLocaleString('en-US', { minimumFractionDigits: dd, maximumFractionDigits: dd }); };
  const short = a => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
  const date = iso => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
  const year = iso => (iso ? new Date(iso).getFullYear() : '');
  const time = iso => (iso ? new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '');
  const dateTime = iso => (iso ? `${date(iso)}, ${time(iso)}` : '');
  const logo = f => `/img/logos/${f}`;
  const ext = (href, text) => `<a class="ext" href="${esc(href)}" target="_blank" rel="noopener">${text}${icon('ext')}</a>`;
  const addr = o => `${esc(o.street)}, ${esc(o.city)}, ${esc(o.state)} ${esc(o.zip)}`;
  const office = id => (window.__ST.offices || []).find(o => o.id === id);

  // satellite imagery (Esri World Imagery tiles), centred on a point, filling its container
  function sat(lat, lon, z = 17, cols = 7, rows = 4) {
    const N = 2 ** z;
    const xf = ((lon + 180) / 360) * N;
    const r = (lat * Math.PI) / 180;
    const yf = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N;
    const tx = Math.floor(xf), ty = Math.floor(yf), ox = (xf - tx) * 256, oy = (yf - ty) * 256;
    let h = '';
    for (let j = -Math.floor(rows / 2); j < rows - Math.floor(rows / 2); j++) {
      for (let i = -Math.floor(cols / 2); i < cols - Math.floor(cols / 2); i++) {
        h += `<img alt="" loading="lazy" src="/maps/esri/${z}/${ty + j}/${tx + i}.jpg" style="left:calc(50% + ${Math.round(i * 256 - ox)}px);top:calc(50% + ${Math.round(j * 256 - oy)}px)">`;
      }
    }
    return `<div class="sat">${h}</div>`;
  }
  // an office's picture: its photo, or the satellite view of the site
  const picture = (o, big) => (o.photo ? `<div class="img" style="background-image:url(/img/offices/${o.photo.src})"></div>` : sat(o.lat, o.lon, big ? 17 : 17, big ? 7 : 3, big ? 4 : 3));

  // Code 39: 9 elements per character (bar space bar …), 1 = wide
  const C39 = { 0: '000110100', 1: '100100001', 2: '001100001', 3: '101100000', 4: '000110001', 5: '100110000', 6: '001110000', 7: '000100101', 8: '100100100', 9: '001100100',
    A: '100001001', B: '001001001', C: '101001000', D: '000011001', E: '100011000', F: '001011000', G: '000001101', H: '100001100', I: '001001100', J: '000011100',
    K: '100000011', L: '001000011', M: '101000010', N: '000010011', O: '100010010', P: '001010010', Q: '000000111', R: '100000110', S: '001000110', T: '000010110',
    U: '110000001', V: '011000001', W: '111000000', X: '010010001', Y: '110010000', Z: '011010000', '-': '010000101', '.': '110000100', ' ': '011000100', '*': '010010100' };
  function barcode(text) {
    const s = '*' + String(text).toUpperCase().replace(/[^0-9A-Z. -]/g, '') + '*';
    let x = 0, d = '';
    for (const ch of s) {
      const p = C39[ch];
      for (let i = 0; i < 9; i++) { const w = p[i] === '1' ? 5 : 2; if (i % 2 === 0) d += `M${x} 0h${w}v40h-${w}z`; x += w; }
      x += 2;
    }
    return `<svg viewBox="0 0 ${x - 2} 40" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="#0b0b0a"/></svg>`;
  }

  const STEPS = [['planned', 'Paid for'], ['quoted', 'Priced'], ['paid', 'Paid'], ['ordered', 'Bought'], ['shipped', 'Shipped'], ['delivered', 'Delivered']];
  const STAMP = { planned: 'Ordering', quoted: 'Priced', paid: 'Paid', ordered: 'Bought', shipped: 'In transit', delivered: 'Delivered' };
  function track(b) {
    const k = STEPS.findIndex(([s]) => s === b.status);
    return `<div class="track">${STEPS.map(([s, t], i) => `<div class="${i <= k ? 'on' : ''}${i === k && s !== 'delivered' ? ' cur' : ''}">${t}</div>`).join('')}</div>`;
  }

  // a box, drawn as the shipping label it really is: from the treasury to the office, with every record on it
  function label(b, o, treasury) {
    const q = b.quote || {}, pack = window.__ST.pack;
    const maps = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${o.street}, ${o.city}, ${o.state} ${o.zip}`);
    const code = q.orderNumber || `DUCK-${String(b.id).padStart(4, '0')}`;
    const ln = (k, v) => `<div class="ln"><span class="k">${k}</span><span>${v}</span></div>`;
    return `<div class="label">
      <div class="lh"><span class="l">${duck()}<b>Rubber Duck</b></span><span class="no">BOX ${String(b.id).padStart(3, '0')}</span><img src="${logo(o.logo)}" alt="${esc(o.company)}"></div>
      <div class="addr">
        <div><div class="k">From</div><div class="v">Rubber Duck treasury<br>${treasury ? ext('https://solscan.io/account/' + treasury, esc(short(treasury))) : 'Solana wallet, published at launch'}<br>via ${ext('https://sp3nd.shop', 'sp3nd.shop')}</div></div>
        <div><div class="k">To</div><a class="to" href="/office/${o.id}">${esc(o.company)} · ${esc(o.name)}</a><div class="v"><a class="ext" href="${maps}" target="_blank" rel="noopener">${esc(o.street)}, ${esc(o.city)}, ${esc(o.state)} ${esc(o.zip)}${icon('ext')}</a></div></div>
      </div>
      <div class="lines">
        ${ln('Contents', `${n(b.ducks)} rubber ducks: ${n(b.packs)} × ${ext(b.asin ? `https://www.amazon.com/dp/${b.asin}` : pack.url, `${n(b.ducks / b.packs)}-pack on Amazon`)}`)}
        ${ln('Paid', b.paySig ? `${ext('https://solscan.io/tx/' + b.paySig, `${usd(b.totalUsd)} USDC`)}${b.payment?.to ? ` to SP3ND ${ext('https://solscan.io/account/' + b.payment.to, esc(short(b.payment.to)))}` : ''}` : q.total ? `${usd(q.total)} priced, not paid yet` : '—')}
        ${b.payment?.memo ? ln('Memo', `${esc(b.payment.memo)} <span class="mut">(on chain, same as the SP3ND order)</span>`) : ''}
        ${ln('SP3ND', q.orderNumber ? `${esc(q.orderNumber)} · ${ext('https://sp3nd.shop', 'sp3nd.shop')}` : '—')}
        ${q.total ? ln('Price', `ducks ${usd(q.subtotal)} + tax ${usd(q.tax)} + shipping ${q.shipping ? usd(q.shipping) : 'free'}${q.fee ? ` + SP3ND fee ${usd(q.fee)}` : ''} = ${usd(q.total)}`) : ''}
        ${ln('Amazon', b.amazonOrderIds?.length ? b.amazonOrderIds.map(esc).join(', ') : '—')}
        ${ln('Tracking', b.trackingUrl ? ext(b.trackingUrl, esc(b.tracking || 'Track')) : b.tracking ? esc(b.tracking) : '—')}
      </div>
      <div class="bc">${barcode(code)}<span class="n">${esc(code)}</span></div>
      <span class="stamp ${b.status === 'delivered' ? 'done' : b.status === 'planned' || b.status === 'quoted' ? 'wait' : ''}">${STAMP[b.status] || esc(b.status)}</span>
    </div>${track(b)}`;
  }

  let toastT;
  function toast(t) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.append(el); }
    el.textContent = t; el.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 1600);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-copy]');
    if (b) navigator.clipboard?.writeText(b.dataset.copy).then(() => toast('Copied'), () => toast(b.dataset.copy));
  });

  window.U = { $, esc, n, usd, short, date, year, time, dateTime, logo, ext, addr, office, sat, picture, barcode, label, track, toast, STEPS };
})();
