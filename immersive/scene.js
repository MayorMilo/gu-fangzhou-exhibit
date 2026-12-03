/* Shared by the immersive pages: builds a layered (backdrop + extruded cutout) scene from one image and poses it. */
window.Depth = (function(){
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var pointer = {x:0, y:0, tx:0, ty:0};        // -1..1, eased
  window.addEventListener('pointermove', function(e){
    if(reduce || e.pointerType === 'touch') return;
    pointer.tx = e.clientX / innerWidth * 2 - 1; pointer.ty = e.clientY / innerHeight * 2 - 1;
  });

  function img(cls){ var i = document.createElement('img'); i.alt = ''; i.draggable = false; if(cls) i.className = cls; return i; }

  /* focusX: where across the screen the subject should sit (0..1) */
  function create(src, alt, focusX){
    var info = (window.LAYERS || {})[src.length + ':' + src.slice(-48)];   // same fingerprint as tools/make_layers.mjs
    var s = {el: document.createElement('section'), info: info, src: src, focusX: focusX, lift: 0, loaded: false, sides: []};
    s.el.className = 'scene';
    s.back = document.createElement('div'); s.back.className = 'layer back'; s.backImg = img(); s.back.appendChild(s.backImg);
    s.subject = document.createElement('div'); s.subject.className = 'layer subject';
    if(info && info.fg) for(var k = 6; k > 0; k--){ var side = img('side'); s.subject.appendChild(side); s.sides.push({el: side, k: k}); }
    s.face = img('face'); s.face.alt = alt; s.subject.appendChild(s.face);
    var shade = document.createElement('div'); shade.className = 'shade';
    s.el.appendChild(s.back); s.el.appendChild(s.subject); s.el.appendChild(shade);
    return s;
  }

  function load(s){
    if(s.loaded) return; s.loaded = true;
    var i = s.info, base = i ? 'layers/' + i.id : null;
    // images changed since the layers were built (or SVG placeholders) fall back to the flat picture
    var still = i ? base + '.jpg' : (/^(data:|https?:)/.test(s.src) ? s.src : '../' + s.src);
    s.backImg.src = i && i.fg ? base + '-bg.jpg' : still;
    s.face.src = i && i.fg ? base + '-fg.png' : still;
    s.sides.forEach(function(o){ o.el.src = base + '-fg.png'; });
    if(!i){ s.face.onload = function(){ s.size = [s.face.naturalWidth, s.face.naturalHeight]; place(s); }; }
  }

  function box(el, x, y, w, h){ el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.width = w + 'px'; el.style.height = h + 'px'; }

  /* Fill the screen with the picture when that crops little; otherwise float it large over a blurred copy of itself. */
  function place(s){
    var W = innerWidth, H = innerHeight, phone = W <= 760;
    var size = s.info ? [s.info.w, s.info.h] : s.size || [4, 3];
    var iw = size[0], ih = size[1], ratio = (iw / ih) / (W / H);
    var b = s.info && s.info.box, fx = b ? b[0] + b[2] / 2 : 0.5, target = phone ? 0.5 : s.focusX;
    var full = s.fill || ratio > 0.68 && ratio < 1.5;   // s.fill: the title still always covers the screen
    s.el.classList.toggle('backdrop', !full);
    s.el.classList.toggle('framed', !full && !(s.info && s.info.fg));
    var cover = Math.max(W / iw, H / ih);
    if(full){
      var sc = Math.max(cover, target * W / (fx * iw), (1 - target) * W / ((1 - fx) * iw));
      sc = Math.min(sc, cover * 1.35);
      var w = iw * sc, h = ih * sc;
      var x = Math.min(0, Math.max(W - w, target * W - fx * w));
      var y = b ? Math.min(0, Math.max(H - h, H * 0.1 - b[1] * h)) : (H - h) / 2;
      box(s.back, x, y, w, h); box(s.subject, x, y, w, h);
    } else {
      var rx = phone ? 0 : W * 0.4, rw = phone ? W : W * 0.58, rh = phone ? H * 0.56 : H * 0.9;
      var fit = Math.min(rw / iw, rh / ih), fw = iw * fit, fh = ih * fit;
      var bw = iw * cover, bh = ih * cover;
      box(s.back, (W - bw) / 2, (H - bh) / 2, bw, bh);
      // cutouts stand on the bottom edge; flat pictures hang centred
      var cut = s.info && s.info.fg;
      var low = cut && fh > H * 0.65;                       // short, wide cutouts are raised clear of the year and faded out
      s.el.classList.toggle('raised', !!cut && !low && !phone);
      var y = phone ? H * 0.1 + (rh - fh) / 2 : low ? H - fh : cut ? (H - fh) / 2 : Math.max(H * 0.08, (H - 150 - fh) / 2);
      if(!cut && !phone && y + fh > H - 150){ var k = (H - 150 - y) / fh; fw *= k; fh *= k; }
      box(s.subject, rx + (rw - fw) / 2, y, fw, fh);
    }
  }

  /* d: distance in cards from the camera (0 = here, >0 still ahead, <0 already passed) */
  function pose(s, d, dt){
    var here = Math.abs(d) < 0.12 ? 1 : 0;
    s.lift = reduce ? here : s.lift + (here - s.lift) * (1 - Math.exp(-dt * 3.2));
    var ahead = Math.max(d, 0), past = Math.max(-d, 0), L = s.lift, mx = pointer.x, my = pointer.y;
    s.el.style.visibility = Math.abs(d) < 1 ? 'visible' : 'hidden';
    if(Math.abs(d) >= 1) return;
    s.el.style.opacity = Math.max(0, 1 - Math.abs(d)).toFixed(3);
    s.el.style.zIndex = d <= 0 ? 2 : 1;
    var move = reduce ? 0 : 1;
    s.back.style.transform = 'translate3d(' + (-mx * 16) + 'px,' + (-my * 10) + 'px,0) scale(' + (1.07 + move * (past * 0.3 - ahead * 0.05)).toFixed(4) + ')';
    s.backImg.style.opacity = (1 - 0.22 * L).toFixed(3);       // backdrop recedes as the subject lifts off
    var scale = 1 + move * (past * 1.1 - ahead * 0.35 + 0.045 * L);
    // only ever shift downwards, so a cutout cropped at the waist never shows its bottom edge
    s.subject.style.transform = 'translate3d(' + (mx * (10 + 20 * L)) + 'px,' + ((my + 1) * (3 + 5 * L)) + 'px,0) scale(' + scale.toFixed(4) + ')';
    s.sides.forEach(function(o){
      o.el.style.transform = 'translate3d(' + (-(mx * 2.4 + 0.8) * o.k * L).toFixed(2) + 'px,' + (o.k * 0.5 * L).toFixed(2) + 'px,0)';
    });
  }

  function ease(dt){
    var a = 1 - Math.exp(-dt * 5);
    pointer.x += (pointer.tx - pointer.x) * a; pointer.y += (pointer.ty - pointer.y) * a;
  }

  function phoneClass(){ document.body.classList.toggle('phone', innerWidth <= 760); }
  return {create: create, load: load, place: place, pose: pose, ease: ease, pointer: pointer, reduce: reduce, phoneClass: phoneClass};
})();
