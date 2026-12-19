// The offices on a real map (MapLibre + OpenFreeMap vector tiles, Esri imagery for the satellite view).
// Each office is its company's logo; offices that would overlap at this zoom become one stack that zooms in on click.
(function () {
  const STYLE_MAP = 'https://tiles.openfreemap.org/styles/positron';
  const STYLE_SAT = {
    version: 8,
    sources: { sat: { type: 'raster', tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'] } },
    layers: [{ id: 'sat', type: 'raster', source: 'sat' }],
  };

  // MapLibre (~800 KB) is fetched only when a page has a map, once, from our own server
  let lib = null;
  const loadLib = () => lib || (lib = new Promise((ok, no) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/maplibre-gl.css'; document.head.append(css);
    const js = document.createElement('script'); js.src = '/vendor/maplibre-gl.js'; js.onload = ok; js.onerror = no; document.head.append(js);
  }));

  // el: the .mapbox; focus: an office id (its profile page) → starts on the building, in satellite
  window.officeMap = function (el, st, opts = {}) {
    const ctl = { cur: st, real: null, gone: false, update(s2) { this.cur = s2; this.real?.update(s2); }, remove() { this.gone = true; this.real?.map.remove(); } };
    loadLib().then(() => { if (!ctl.gone && el.isConnected) { ctl.real = makeMap(el, ctl.cur, opts); } }).catch(() => { el.innerHTML = '<div class="empty" style="margin:20px"><b>The map did not load</b>Reload the page to try again.</div>'; });
    return ctl;
  };
  function makeMap(el, st, { focus, onPick } = {}) {
    const f = focus && st.offices.find(o => o.id === focus);
    el.innerHTML = '<div class="mapctl"><button data-s="map">Map</button><button data-s="sat">Satellite</button></div><div class="mapc" style="position:absolute;inset:0"></div>';
    let mode = f ? 'sat' : 'map';
    const lons = st.offices.map(o => o.lon), lats = st.offices.map(o => o.lat);
    const map = new maplibregl.Map({
      container: el.querySelector('.mapc'),
      transformRequest: (url) => {
        if (url.startsWith('https://tiles.openfreemap.org/'))
          return {url: location.origin + '/maps/ofm/' + url.slice('https://tiles.openfreemap.org/'.length)};
        const imagery = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/';
        if (url.startsWith(imagery)) return {url: location.origin + '/maps/esri/' + url.slice(imagery.length) + '.jpg'};
        return {url};
      }, style: mode === 'sat' ? STYLE_SAT : STYLE_MAP,
      ...(f ? { center: [f.lon, f.lat], zoom: 16.4 } : { bounds: [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], fitBoundsOptions: { padding: { top: 70, bottom: 120, left: 90, right: 90 } } }),
      attributionControl: { compact: true }, cooperativeGestures: true, dragRotate: false, pitchWithRotate: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    const setBtns = () => el.querySelectorAll('.mapctl button').forEach(b => b.classList.toggle('on', b.dataset.s === mode));
    setBtns();
    el.querySelector('.mapctl').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.dataset.s === mode) return;
      mode = b.dataset.s; setBtns(); map.setStyle(mode === 'sat' ? STYLE_SAT : STYLE_MAP);
    });

    let markers = [], cur = st;
    function draw() {
      markers.forEach(m => m.remove()); markers = [];
      const near = f ? 36 : 64;
      const groups = [];
      for (const o of cur.offices) {
        const p = map.project([o.lon, o.lat]);
        const g = groups.find(x => Math.hypot(x.p.x - p.x, x.p.y - p.y) < near);
        if (g) g.items.push(o); else groups.push({ p, items: [o] });
      }
      for (const g of groups) {
        const node = document.createElement('div');
        if (g.items.length === 1) {
          const o = g.items[0];
          node.className = `mk${cur.next.leading === o.id ? ' lead' : ''}${cur.next.sitsOut === o.id ? ' out' : ''}`;
          node.innerHTML = `<span class="av"><img src="${U.logo(o.mark)}" alt=""></span><span class="nm">${U.esc(o.company === 'The Boring Company' ? 'Boring Co.' : o.company)} · ${U.esc(o.name)}</span>`;
          node.title = `${o.company} · ${o.name}, ${o.city}`;
          if (onPick) node.addEventListener('click', () => onPick(o.id));
        } else {
          node.className = 'mk-group';
          node.innerHTML = `<span class="stack">${g.items.slice(0, 4).map(o => `<span><img src="${U.logo(o.mark)}" alt=""></span>`).join('')}</span><span class="nm">${g.items.length} offices · ${U.esc([...new Set(g.items.map(o => o.city))].join(' & '))}</span>`;
          node.addEventListener('click', () => {
            const ln = g.items.map(o => o.lon), la = g.items.map(o => o.lat);
            map.fitBounds([[Math.min(...ln), Math.min(...la)], [Math.max(...ln), Math.max(...la)]], { padding: 140, maxZoom: 17, duration: 1400 });
          });
        }
        const lon = g.items.reduce((a, o) => a + o.lon, 0) / g.items.length, lat = g.items.reduce((a, o) => a + o.lat, 0) / g.items.length;
        markers.push(new maplibregl.Marker({ element: node, anchor: 'top', offset: [0, -26] }).setLngLat([lon, lat]).addTo(map));
      }
    }
    // the container can still be settling when the map starts: fit again once it has its real size
    const home = () => {
      map.resize();
      if (f) map.jumpTo({ center: [f.lon, f.lat], zoom: 16.4 });
      else map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { top: 70, bottom: 120, left: 90, right: 90 }, duration: 0 });
    };
    map.once('load', () => { home(); draw(); });
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(el);
    map.on('remove', () => ro.disconnect());
    map.on('zoomend', draw);
    return {
      update(st2) { cur = st2; if (map.loaded()) draw(); },
      map,
    };
  }
})();
