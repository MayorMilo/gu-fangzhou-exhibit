(function(){
  var cards = DATA.timeline.cards, n = cards.length;
  var $ = function(id){ return document.getElementById(id); };
  if(!n){
    document.body.innerHTML = '<p style="padding:3rem;font-family:sans-serif;color:#555">This exhibit has no cards yet. Add some in <a href="admin.html">admin.html</a>.</p>';
    return;
  }
  var track = $('track'), info = $('info'), stage = $('stage');
  var reduce = window.A11y ? A11y.still() : window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('heading').textContent = DATA.timeline.heading;
  $('dates').textContent = DATA.site.dates;
  $('home').href = 'index.html' + draftSuffix;
  $('cites').href = 'citations.html' + draftSuffix;

  var narr = window.Narration ? Narration.create({base: '', cards: cards, site: DATA.site, button: $('narr')}) : null;
  var els = [], ticks = [];
  var S, BIG, GAP, CX, mobile;
  cards.forEach(function(c, i){
    var b = document.createElement('button');
    b.className = 'card'; b.setAttribute('aria-label', c.year + ' — ' + c.title);
    var im = document.createElement('img');
    im.onerror = function(){ im.onerror = null; im.src = 'assets/reflection.svg'; };
    im.src = c.image; im.alt = c.caption || c.title; im.draggable = false;
    b.appendChild(im);
    b.addEventListener('click', function(){ goTo(i); });
    track.appendChild(b); els.push(b);
    var t = document.createElement('span'); t.className = 'tick'; t.textContent = c.year; track.appendChild(t); ticks.push(t);
  });

  /* pos = where the camera is (fractional card index); target = where it is heading */
  var pos = 0, target = 0, shown = -1, last = 0, running = false;

  var infoMax = 200;
  function layout(){
    var w = window.innerWidth, h = window.innerHeight; mobile = w <= 760 && h >= 640; stage.classList.toggle('mobile', mobile);
    var row = Math.round(h * (mobile ? 0.3 : 0.58));
    S = mobile ? 70 : Math.max(80, Math.min(150, w * 0.1, h * 0.17));
    BIG = mobile ? 2.6 : Math.min(3.2, (h * 0.41) / S);
    GAP = S * (mobile ? 1.5 : 1.7);
    CX = mobile ? w / 2 : Math.max(w * 0.27, S * BIG / 2 + 48);
    stage.style.setProperty('--s', S + 'px');
    stage.style.setProperty('--big', BIG);
    stage.style.setProperty('--cx', CX + 'px');
    stage.style.setProperty('--row', row + 'px');
    // room for the text block: above the card row on desktop, between the year and the HUD on phones
    var topGap = Math.max(100, document.querySelector('.topbar').offsetHeight + 24);   // the top bar grows with larger text
    infoMax = mobile ? h - 104 - (row + S * BIG / 2 + 52) - 8 : row - S / 2 - 26 - topGap;
    if(shown >= 0) fitInfo();
    draw();
  }
  function fitInfo(){
    var b = $('iBody'), inner = info.firstElementChild;
    info.classList.toggle('compact', infoMax < 175);
    if(info.classList.contains('expanded')) return;
    $('iMore').hidden = true; b.style.webkitLineClamp = 'none';
    var cut = inner.offsetHeight > infoMax;
    for(var l = 16; l >= 1; l--){ b.style.webkitLineClamp = l; if(inner.offsetHeight <= infoMax) break; }
    $('iMore').hidden = !(cut || b.scrollHeight > b.clientHeight + 1);   // the text was shortened: offer all of it
  }
  /* "Read full text": the whole card in a panel that scrolls (wheel and swipes inside it scroll the text, not the timeline) */
  function expand(open){
    info.classList.toggle('expanded', open);
    $('iMore').textContent = open ? 'Close full text' : 'Read full text';
    $('iMore').setAttribute('aria-expanded', open ? 'true' : 'false');
    if(open){ $('iBody').style.webkitLineClamp = 'none'; info.scrollTop = 0; } else fitInfo();
  }
  $('iMore').addEventListener('click', function(e){ e.stopPropagation(); expand(!info.classList.contains('expanded')); });
  function inPanel(e){ return info.classList.contains('expanded') && info.contains(e.target); }

  function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }

  function draw(){
    track.style.transform = 'translateX(' + (CX - pos * GAP) + 'px)';
    for(var i = 0; i < n; i++){
      var d = Math.abs(i - pos), t = clamp(1 - d, 0, 1);           // t: 1 = fully focused
      var e = t * t * (3 - 2 * t), sc = 1 + (BIG - 1) * e, x = i * GAP;
      var el = els[i];
      el.style.transform = 'translateX(' + x + 'px) scale(' + sc.toFixed(3) + ')';
      el.style.filter = 'blur(' + ((1 - e) * 2.5).toFixed(2) + 'px) saturate(' + (0.6 + 0.4 * e).toFixed(2) + ')';
      el.style.opacity = (0.55 + 0.45 * e).toFixed(2);
      el.style.zIndex = Math.round(e * 10);
      // every date sits on one row beneath the enlarged card, so nothing covers a neighbour's label
      var tk = ticks[i], row = S * BIG / 2 + 18;
      tk.style.transform = 'translate(' + x + 'px,' + row + 'px) translateX(-50%)';
      tk.style.opacity = (1 - e).toFixed(2);   // the focused card's date is shown by #bigYear, above the haze
    }
    var idx = clamp(Math.round(pos), 0, n - 1);
    if(idx !== shown) setActive(idx);
    $('prog').style.width = (n > 1 ? clamp(pos / (n - 1), 0, 1) * 100 : 100) + '%';
  }

  var swapTimer;
  function setActive(idx){
    var first = shown < 0; shown = idx;
    els.forEach(function(e, i){ e.classList.toggle('active', i === idx); });
    $('count').textContent = String(idx + 1).padStart(2, '0') + ' / ' + String(n).padStart(2, '0');
    $('prev').disabled = false; $('next').disabled = false;
    var c = cards[idx];
    if(narr) narr.cue(idx);
    var by = $('bigYear'); by.classList.add('swap');
    setTimeout(function(){ by.textContent = c.year; by.classList.remove('swap'); }, first ? 0 : 120);
    function fill(){
      if(info.classList.contains('expanded')) expand(false);
      $('iTitle').textContent = c.title; $('iBody').textContent = c.body;
      $('iCap').textContent = c.caption || '';
      $('iSrc').textContent = c.source ? 'Source: ' + c.source : '';
      $('iDraft').hidden = !!(c.source && c.source.trim());
      $('iBack').hidden = idx !== n - 1; $('iBack').href = 'index.html' + draftSuffix;
      $('iCite').hidden = idx !== n - 1; $('iCite').href = 'citations.html' + draftSuffix;
      fitInfo();
      info.classList.remove('swap');
    }
    clearTimeout(swapTimer);
    if(first || reduce) fill(); else { info.classList.add('swap'); swapTimer = setTimeout(fill, 140); }
  }

  /* animation loop: exponential ease toward target, frame-rate independent */
  function tick(now){
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    var diff = target - pos;
    if(reduce || Math.abs(diff) < 0.0005){ pos = target; draw(); running = false; return; }
    pos += diff * (1 - Math.exp(-dt * 9));
    draw();
    requestAnimationFrame(tick);
  }
  function run(){ if(!running){ running = true; last = performance.now(); requestAnimationFrame(tick); } }

  /* leaving: pushing past card 1 twice returns to the title page; past the last card twice opens the citations */
  var armed = null, armTimer, over = 0, overCool = 0;
  var HINTS = {start: 'Scroll up again to return to the title', end: 'Scroll again to continue to the citations'};
  function tryExit(kind){
    if(armed === kind){ exitTo(kind); return; }
    armed = kind; $('leaveHint').textContent = HINTS[kind]; $('leaveHint').classList.add('on');
    clearTimeout(armTimer); armTimer = setTimeout(disarm, 2200);
  }
  function exitTo(kind){
    document.body.classList.add('leaving'); if(narr) narr.stop();
    setTimeout(function(){ location.href = (kind === 'end' ? 'citations.html' : 'index.html') + draftSuffix; }, 450);
  }
  function disarm(){ armed = null; $('leaveHint').classList.remove('on'); }

  function move(delta){            // free movement, in cards
    if(g0 === null) g0 = Math.round(target);
    var t = target + delta, now = Date.now();
    if(t < 0 || t > n - 1){
      var kind = t < 0 ? 'start' : 'end';
      if(now > overCool){ over += Math.abs(delta); if(over > 0.25){ over = 0; overCool = now + 900; tryExit(kind); } }
    } else { over = 0; if(t > 0.1 && t < n - 1.1) disarm(); }
    target = clamp(t, 0, n - 1);
    run();
  }
  function goTo(i){ target = clamp(i, 0, n - 1); if(i > 0 && i < n - 1) disarm(); run(); }
  var g0 = null;                   // card the current gesture started on
  function snap(){
    var r = Math.round(target);
    if(g0 !== null && r === g0 && Math.abs(target - g0) > 0.12) r = g0 + (target > g0 ? 1 : -1);   // a single wheel notch still advances one card
    target = clamp(r, 0, n - 1); g0 = null; run();
  }

  var snapTimer;
  function snapSoon(ms){ clearTimeout(snapTimer); snapTimer = setTimeout(snap, ms); }

  window.addEventListener('wheel', function(e){
    if(inPanel(e)) return;
    e.preventDefault();
    var d = e.deltaY + e.deltaX;
    if(e.deltaMode === 1) d *= 32; else if(e.deltaMode === 2) d *= 400;
    move(d / 320);
    snapSoon(130);
  }, {passive:false});

  var ty = null, tx = null, horiz = false;
  window.addEventListener('touchstart', function(e){ if(inPanel(e)){ ty = null; return; } ty = e.touches[0].clientY; tx = e.touches[0].clientX; horiz = false; clearTimeout(snapTimer); }, {passive:true});
  window.addEventListener('touchmove', function(e){
    if(ty === null) return;
    var y = e.touches[0].clientY, x = e.touches[0].clientX, dy = ty - y, dx = tx - x;
    ty = y; tx = x;
    move((Math.abs(dy) >= Math.abs(dx) ? dy : dx) / 220);
  }, {passive:true});
  window.addEventListener('touchend', function(){ ty = null; snapSoon(30); }, {passive:true});

  window.addEventListener('keydown', function(e){
    var t = e.target && e.target.tagName, onCtl = t === 'BUTTON' || t === 'A';
    if(onCtl && (e.key === ' ' || e.key === 'Enter')) return;
    if(e.key === 'Escape' && info.classList.contains('expanded')){ expand(false); return; }
    var cur = Math.round(target);
    if(['ArrowDown','ArrowRight','PageDown',' '].indexOf(e.key) > -1){ e.preventDefault(); if(cur === n - 1) tryExit('end'); else goTo(cur + 1); }
    if(['ArrowUp','ArrowLeft','PageUp'].indexOf(e.key) > -1){ e.preventDefault(); if(cur === 0) tryExit('start'); else goTo(cur - 1); }
    if(e.key === 'Home') goTo(0);
    if(e.key === 'End') goTo(n - 1);
  });
  $('next').addEventListener('click', function(){ var c = Math.round(target); if(c === n - 1) exitTo('end'); else goTo(c + 1); });
  $('prev').addEventListener('click', function(){ var c = Math.round(target); if(c === 0) tryExit('start'); else goTo(c - 1); });
  window.addEventListener('resize', layout);
  if(document.fonts) document.fonts.addEventListener('loadingdone', layout);   // a web font (the dyslexia-friendly one) changes how much text fits
  window.addEventListener('pageshow', function(){ document.body.classList.remove('leaving'); });
  var hm = /^#(\d+|end)$/.exec(location.hash);
  if(hm){ pos = target = hm[1] === 'end' ? n - 1 : clamp(parseInt(hm[1], 10) - 1, 0, n - 1); }
  layout();
})();
