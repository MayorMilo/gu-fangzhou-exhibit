/* Shared by the immersive pages: builds a layered scene (extended backdrop plate + depth layers) from one picture and poses it.
   The layers come from tools/make_layers.mjs (immersive/layers/manifest.js); a picture without layers is shown flat. */
window.Depth = (function(){
  function still(){ return window.A11y ? A11y.still() : !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  var reduce = still();
  window.addEventListener('a11ychange', function(){ reduce = api.reduce = still(); });
  var pointer = {x:0, y:0, tx:0, ty:0, moved:-1e9};        // -1..1, eased
  window.addEventListener('pointermove', function(e){
    if(reduce || e.pointerType === 'touch') return;
    pointer.tx = e.clientX / innerWidth * 2 - 1; pointer.ty = e.clientY / innerHeight * 2 - 1; pointer.moved = performance.now();
  });

  var OVER = 1.07;           // the picture is drawn a little larger than the screen so parallax never shows an edge

  function img(cls){ var i = document.createElement('img'); i.alt = ''; i.draggable = false; i.decoding = 'async'; if(cls) i.className = cls; return i; }
  function pct(v){ return (v * 100).toFixed(4) + '%'; }

  /* key: card title (or 'portrait'); focusX: where across the screen the subject should sit (0..1) */
  function create(src, alt, key, focusX){
    var info = (window.LAYERS || {})[key];
    if(info && info.fp !== src.length + ':' + src.slice(-48)) info = null;   // picture changed since the layers were built
    var s = {el: document.createElement('section'), info: info, src: src, focusX: focusX, lift: 0, loaded: false, layers: []};
    s.el.className = 'scene';
    s.stage = document.createElement('div'); s.stage.className = 'stage';
    s.plateWrap = document.createElement('div'); s.plateWrap.className = 'lay plate';
    s.plate = img(); s.plateWrap.appendChild(s.plate); s.stage.appendChild(s.plateWrap);
    if(info) info.layers.forEach(function(l, i){
      var d = document.createElement('div'); d.className = 'lay';
      d.style.left = pct(l.r[0]); d.style.top = pct(l.r[1]); d.style.width = pct(l.r[2]); d.style.height = pct(l.r[3]);
      var im = img(); if(i === info.layers.length - 1) im.alt = alt;
      d.appendChild(im); s.stage.appendChild(d);
      s.layers.push({el: d, img: im, l: l});
    });
    if(!info) s.plate.alt = alt;
    var shade = document.createElement('div'); shade.className = 'shade';
    s.el.appendChild(s.stage); s.el.appendChild(shade);
    return s;
  }

  function load(s){
    if(s.loaded) return; s.loaded = true;
    var i = s.info;
    if(i){
      s.plate.src = 'layers/' + i.plate;
      s.layers.forEach(function(o){ o.img.src = 'layers/' + o.l.f; });
    } else {
      s.plate.src = /^(data:|https?:)/.test(s.src) ? s.src : '../' + s.src;
      s.plate.onload = function(){ s.size = [s.plate.naturalWidth, s.plate.naturalHeight]; place(s); };
    }
  }

  /* the point the framing is built around, in stage fractions */
  function focusOf(s){
    var i = s.info;
    if(!i) return {x: 0.5, y: 0.45, top: null};
    var subj = null;
    i.layers.forEach(function(l){ if(l.subject) subj = l.box; });
    var f = i.focus ? {x: i.focus[0], y: i.focus[1]} : subj ? {x: subj[0] + subj[2] / 2, y: subj[1] + subj[3] * 0.4}
          : {x: i.photo[0] + i.photo[2] / 2, y: i.photo[1] + i.photo[3] / 2};
    f.top = subj ? subj[1] : null;
    return f;
  }

  function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }

  /* cover the screen, put the subject where the copy leaves room, and keep heads clear of the top edge */
  function place(s){
    var W = innerWidth, H = innerHeight, phone = W <= 760;
    var size = s.info ? [s.info.w, s.info.h] : s.size || [16, 9];
    var cw = size[0], ch = size[1];
    var sc = Math.max(W / cw, H / ch) * OVER, sw = cw * sc, sh = ch * sc;
    var f = focusOf(s);
    if(phone && s.info && s.info.phoneFocus) f = {x: s.info.phoneFocus[0], y: s.info.phoneFocus[1], top: f.top};
    var tx = phone ? 0.5 : (s.info && s.info.screenX) || s.focusX, ty = phone ? 0.3 : 0.48;
    var mx = Math.min(18, (sw - W) / 2), my = Math.min(14, (sh - H) / 2);     // keep some picture beyond each edge for parallax
    var x = clamp(tx * W - f.x * sw, W - sw + mx, -mx);
    var y = clamp(ty * H - f.y * sh, H - sh + my, -my);
    if(f.top !== null){                                                     // heads stay below the top bar
      var top = y + f.top * sh, want = H * (phone ? 0.16 : 0.07);
      if(top < want) y = clamp(y + want - top, H - sh + my, -my);
    }
    var st = s.stage.style;
    st.left = x + 'px'; st.top = y + 'px'; st.width = sw + 'px'; st.height = sh + 'px';
    // every layer zooms about the subject, so the subject stays put while the scene opens up around it
    var ox = f.x * 100, oy = f.y * 100;
    st.transformOrigin = ox + '% ' + oy + '%';
    s.plateWrap.style.transformOrigin = ox + '% ' + oy + '%';
    s.layers.forEach(function(o){
      var r = o.l.r;
      o.el.style.transformOrigin = ((f.x - r[0]) / r[2] * 100).toFixed(2) + '% ' + ((f.y - r[1]) / r[3] * 100).toFixed(2) + '%';
    });
  }

  /* d: distance in cards from the camera (0 = here, >0 still ahead, <0 already passed) */
  function pose(s, d, dt){
    var here = Math.abs(d) < 0.12 ? 1 : 0;
    s.lift = reduce ? here : s.lift + (here - s.lift) * (1 - Math.exp(-dt * 2.6));
    var on = Math.abs(d) < 1;
    s.el.style.display = on ? 'block' : 'none';     // scenes out of view are dropped entirely, so the GPU only holds two
    if(!on) return;
    var ahead = Math.max(d, 0), past = Math.max(-d, 0), L = s.lift, move = reduce ? 0 : 1;
    var mx = pointer.x * move, my = pointer.y * move;
    s.el.style.opacity = (1 - Math.abs(d)).toFixed(3);
    s.el.style.zIndex = d <= 0 ? 2 : 1;
    // camera: passing a scene flies into it; an arriving scene settles back from slightly close
    s.stage.style.transform = 'scale(' + (1 + move * (past * 0.16 + ahead * 0.05)).toFixed(4) + ')';
    s.plateWrap.style.transform = 'translate3d(' + (-mx * 7).toFixed(2) + 'px,' + (-my * 5).toFixed(2) + 'px,0)';
    var sep = 0.55 + 0.45 * L;                 // layers separate a little more once the scene has settled
    s.layers.forEach(function(o){
      var k = o.l.d;
      var px = mx * (3 + 17 * k) * sep, py = my * (2 + 9 * k) * sep;
      var z = 1 + move * (past * 0.22 * k + ahead * 0.06 * k + 0.02 * k * L);
      o.el.style.transform = 'translate3d(' + px.toFixed(2) + 'px,' + py.toFixed(2) + 'px,0) scale(' + z.toFixed(4) + ')';
    });
  }

  function ease(dt){
    var now = performance.now();
    if(reduce){ pointer.x = pointer.y = pointer.tx = pointer.ty = 0; return; }
    if(!reduce && now - pointer.moved > 3000){              // no mouse (phones, or resting): drift slowly so the depth still reads
      var t = now / 1000;
      pointer.tx = Math.sin(t * 0.33) * 0.45; pointer.ty = Math.sin(t * 0.21 + 1) * 0.3;
    }
    var a = 1 - Math.exp(-dt * (now - pointer.moved > 3000 ? 1.5 : 5));
    pointer.x += (pointer.tx - pointer.x) * a; pointer.y += (pointer.ty - pointer.y) * a;
  }

  function phoneClass(){ document.body.classList.toggle('phone', innerWidth <= 760); }

  /* a fine film grain over everything, so the extended backdrops and the photographs share one texture */
  function grain(){
    var c = document.createElement('canvas'); c.width = c.height = 160;
    var g = c.getContext('2d'), d = g.createImageData(160, 160);
    for(var i = 0; i < d.data.length; i += 4){ var v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0);
    var el = document.createElement('div'); el.className = 'grain'; el.style.backgroundImage = 'url(' + c.toDataURL() + ')';
    document.body.appendChild(el);
  }
  if(document.body) grain(); else document.addEventListener('DOMContentLoaded', grain);

  var api = {create: create, load: load, place: place, pose: pose, ease: ease, pointer: pointer, reduce: reduce, phoneClass: phoneClass};
  return api;
})();
