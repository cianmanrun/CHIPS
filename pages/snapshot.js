// Static counterpart to server.py. All snapshot requests stay under the Pages project.
window.ChipsPages = (() => {
  const base = document.currentScript.dataset.base ?? new URL('../', document.currentScript.src).pathname.replace(/\/$/, '');
  const cache = new Map();

  function path(value) {
    if (!value.startsWith('/') || value.startsWith('//') || value === base || value.startsWith(base + '/')) return value;
    return base + value;
  }

  function routePath(pathname) {
    return pathname.slice(base.length).replace(/\/index\.html$/, '/').replace(/\/$/, '') || '/';
  }

  function json(name) {
    if (!cache.has(name)) {
      cache.set(name, fetch(path('/data/' + name + '.json')).then(response => {
        if (!response.ok) throw new Error('Snapshot request failed: ' + response.status);
        return response.json();
      }).catch(error => { cache.delete(name); throw error; }));
    }
    return cache.get(name);
  }

  function integer(value, fallback, max) {
    if (value === null || !/^[+-]?\d+$/.test(value.trim())) return fallback;
    return Math.min(max, Math.max(1, Number(value)));
  }

  function listing(rows, query, defaultLimit) {
    const limit = integer(query.get('limit'), defaultLimit, 50);
    const pages = Math.max(1, Math.ceil(rows.length / limit));
    const page = integer(query.get('page'), 1, pages);
    return { items: rows.slice((page - 1) * limit, page * limit), page, pages, total: rows.length, limit };
  }

  async function orders(query) {
    const [all, metadata] = await Promise.all([json('orders-all'), json('orders')]);
    const office = query.get('office') || null;
    let rows = office ? all.filter(order => order.office === office) : all;
    const counts = Object.fromEntries(Object.keys(metadata.counts).map(key => [key, 0]));
    counts.all = rows.length;
    for (const order of rows) {
      counts[order.status]++;
      if (order.bags > 0) counts.bags++;
    }
    let status = query.get('status') || 'all';
    if (status === 'bags') rows = rows.filter(order => order.bags > 0);
    else if (status !== 'all' && Object.hasOwn(counts, status)) rows = rows.filter(order => order.status === status);
    else status = 'all';
    const sort = query.get('sort') === 'old' ? 'old' : 'new';
    if (sort === 'old') rows = [...rows].reverse();
    const sum = Object.fromEntries(Object.keys(metadata.sum).map(key => [
      key, Number(rows.reduce((total, row) => total + (row[key] || 0), 0).toFixed(2))
    ]));
    return { ...metadata, ...listing(rows, query, 20), status, sort, office, counts, sum };
  }

  async function api(request, options) {
    const { pathname, searchParams } = new URL(request, location.origin);
    const name = pathname.replace(/^\/api\//, '');
    if (name === 'orders') return Response.json(await orders(searchParams));
    if (name === 'transactions') {
      const [all, metadata] = await Promise.all([json('transactions-all'), json('transactions')]);
      const type = searchParams.get('type') || 'all';
      const rows = type === 'all' ? all : all.filter(row => row.type === type);
      return Response.json({ ...metadata, ...listing(rows, searchParams, 25), type });
    }
    if (/^order\/\d+$/.test(name)) {
      const first = await fetch(path('/data/' + name + '/1.json'), options);
      if (!first.ok) return first;
      const detail = await first.json();
      const page = integer(searchParams.get('page'), 1, Math.max(1, detail.claims.pages));
      return page === 1 ? Response.json(detail) : fetch(path('/data/' + name + '/' + page + '.json'), options);
    }
    return fetch(path('/data/' + name + '.json'), options);
  }

  return { base, path, routePath, api };
})();
