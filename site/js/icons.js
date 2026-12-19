// Our own icons (20×20, 1.6 stroke) and the duck. icon('box') → an <svg> string.
(function () {
  const P = {
    box: '<path d="M3 6.4 10 3l7 3.4v7.2L10 17l-7-3.4z"/><path d="m3 6.4 7 3.4 7-3.4M10 9.8V17"/>',
    truck: '<path d="M2.5 5.5h9v8h-9zM11.5 8.5h3.2l2.8 2.8v2.2h-6"/><circle cx="6" cy="14.5" r="1.6"/><circle cx="14.5" cy="14.5" r="1.6"/>',
    check: '<path d="m4.5 10.4 3.6 3.6 7.4-8"/>',
    vote: '<path d="M3.5 11.5h13v5h-13z"/><path d="M6.5 11.5V3.5h7v8"/><path d="m8.4 7.4 1.3 1.3 2.1-2.5"/>',
    wallet: '<path d="M3.5 6.5h12a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z"/><path d="M3.5 6.5 13 3.6v2.9"/><path d="M12.5 11h4"/>',
    ext: '<path d="M7 13 13.2 6.8M8.2 6.5h5.3v5.3"/>',
    copy: '<rect x="7" y="7" width="9" height="9" rx="1.5"/><path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7"/>',
    menu: '<path d="M3.5 7h13M3.5 13h8"/>',
    close: '<path d="m5 5 10 10M15 5 5 15"/>',
    coin: '<circle cx="10" cy="10" r="6.5"/><path d="M10 6.8v6.4M8 8.6c0-1 .9-1.4 2-1.4s2 .5 2 1.3c0 1.9-4 1-4 3 0 .8.9 1.3 2 1.3s2-.4 2-1.4"/>',
    trade: '<path d="M3 14.5 7.5 10l3 3L17 6.5"/><path d="M12.5 6.5H17V11"/>',
    cart: '<path d="M2.5 4h2l1.8 8.2h8.4l1.7-6H6"/><circle cx="7.5" cy="15.5" r="1.2"/><circle cx="13.5" cy="15.5" r="1.2"/>',
    receipt: '<path d="M5 3h10v14l-2.5-1.5L10 17l-2.5-1.5L5 17z"/><path d="M7.5 7h5M7.5 10h5"/>',
    office: '<path d="M4 17V4.5h8V17M12 8.5h4V17M2.5 17h15"/><path d="M6.5 7.5h3M6.5 10.5h3M6.5 13.5h3"/>',
    arrow: '<path d="M4 10h11.5M11 5.5l4.5 4.5-4.5 4.5"/>',
    sign: '<path d="M4 15.5c2.5-.2 3.4-4.6 5.3-4.6 1.4 0 .4 3 1.8 3 1.2 0 1.7-1.5 2.8-1.5.8 0 1 .8 2.1.8"/><path d="M3.5 17.5h13"/>',
    tag: '<path d="M3.5 3.5h6.2l7 7-6.2 6.2-7-7z"/><circle cx="7" cy="7" r="1.1"/>',
    story: '<circle cx="5" cy="5" r="1.6"/><circle cx="5" cy="10" r="1.6"/><circle cx="5" cy="15" r="1.6"/><path d="M9 5h7.5M9 10h7.5M9 15h5"/>',
    rules: '<path d="M10 2.8 16 5v4.6c0 3.7-2.6 6.4-6 7.6-3.4-1.2-6-3.9-6-7.6V5z"/><path d="m7.3 9.8 1.9 1.9 3.6-3.9"/>',
    pin: '<path d="M10 17.5s5.5-5 5.5-9.2a5.5 5.5 0 1 0-11 0c0 4.2 5.5 9.2 5.5 9.2z"/><circle cx="10" cy="8.3" r="2"/>',
    home: '<path d="M3.5 9 10 3.5 16.5 9v7.5h-4.2v-4.6H7.7v4.6H3.5z"/>',
  };
  window.icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

  // the duck, side view, facing right. Flat: body, wing, head, beak, eye.
  const DUCK = '<path class="d-body" d="M5.2 19.6c-.6 4.8.4 11.9 5.2 15.9 4.6 3.9 12.6 4.6 19 3.2 6.9-1.5 11.3-6 11.3-11.1 0-3.4-2.2-5.6-5.6-6.3-2.4-.5-4.7-.2-6.7.6-1.9.8-4.4 1.2-7.2.6-4.6-1-7.7-3.7-11-3.6-2.4.1-4.7.5-5 .7z"/>'
    + '<path class="d-wing" d="M14.6 25.4c3.7-1.2 8.8-.9 12.1 1.6 1.2.9.9 2.6-.6 3-4 1.3-8.8.9-11.7-1.1-1.4-1-1.3-3 .2-3.5z"/>'
    + '<circle class="d-body" cx="30.4" cy="12.6" r="8.6"/>'
    + '<path class="d-beak" d="M37.6 11.1c2.8-.6 5.6-.2 6.9 1.3.6.7.3 1.6-.5 2-1.3.6-1.4 1.6-2.6 2.2-1.6.8-3.7.4-5.2-.4z"/>'
    + '<circle class="d-eye" cx="32.4" cy="10.4" r="1.45"/><circle class="d-shine" cx="32.9" cy="9.9" r=".45"/>';
  // the logo: a photo of a rubber duck, background cut out (public/img/duck-512.png; duck-160.png for small places)
  window.duck = (cls = '', big = false) => `<img class="duck ${cls}" src="/img/${big ? 'duck-512' : 'duck-160'}.png" alt="" aria-hidden="true">`;
  window.DUCK_PATHS = DUCK;
})();
