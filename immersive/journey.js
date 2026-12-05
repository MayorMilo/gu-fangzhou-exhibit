(function(){
  var cards = DATA.timeline.cards, n = cards.length;
  var $ = function(id){ return document.getElementById(id); };
  if(!n) return;
  var citeUrl = '../citations.html' + (draftSuffix ? draftSuffix + '&' : '?') + 'from=immersive';
  $('home').href = 'index.html' + draftSuffix; $('cites').href = citeUrl;

  var scenes = cards.map(function(c){
    var s = Depth.create(c.image, c.caption || c.title, c.title, 0.68);
    $('world').appendChild(s.el); return s;
  });

  var narr = window.Narration ? Narration.create({base: '../', cards: cards, site: DATA.site, button: $('narr')}) : null;
  var pos = 0, target = 0, shown = -1;
  function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }

  function fit(){      // trim the body only if the text block would collide with the top bar or the controls
    var b = $('iBody'), phone = innerWidth <= 760;
    var bar = document.querySelector('.top').offsetHeight + 24;          // the bars grow with larger text
    var max = phone ? innerHeight * 0.56 : innerHeight - 2 * Math.max(85, bar);
    if($('copy').classList.contains('expanded')) return;
    $('iMore').hidden = true; b.style.webkitLineClamp = 'none';
    var cut = $('copy').offsetHeight > max;
    for(var l = 18; l >= 2; l--){ b.style.webkitLineClamp = l; if($('copy').offsetHeight <= max) break; }
    $('iMore').hidden = !(cut || b.scrollHeight > b.clientHeight + 1);   // the text was shortened: offer all of it
  }
  /* "Read full text": the whole card in a panel that scrolls (wheel and swipes inside it scroll the text, not the journey) */
  function expand(open){
    var c = $('copy'); c.classList.toggle('expanded', open);
    $('iMore').textContent = open ? 'Close full text' : 'Read full text';
    $('iMore').setAttribute('aria-expanded', open ? 'true' : 'false');
    if(open){ $('iBody').style.webkitLineClamp = 'none'; c.scrollTop = 0; } else fit();
  }
  $('iMore').addEventListener('click', function(e){ e.stopPropagation(); expand(!$('copy').classList.contains('expanded')); });
  function inPanel(e){ return $('copy').classList.contains('expanded') && $('copy').contains(e.target); }
  var swapTimer;
  function setActive(idx){
    var first = shown < 0; shown = idx;
    var c = cards[idx];
    if(narr) narr.cue(idx);
    $('count').textContent = String(idx + 1).padStart(2, '0') + ' / ' + String(n).padStart(2, '0');
    $('copy').classList.add('swap'); $('year').classList.add('swap');
    clearTimeout(swapTimer);
    swapTimer = setTimeout(function(){
      if($('copy').classList.contains('expanded')) expand(false);
      $('iTitle').textContent = c.title; $('iBody').textContent = c.body; $('iCap').textContent = c.caption || '';
      $('iSrc').textContent = c.source ? 'Source: ' + c.source : '';
      $('year').textContent = c.year; fit();
      $('copy').classList.remove('swap'); $('year').classList.remove('swap');
    }, first ? 0 : 180);
  }

  function layout(){ Depth.phoneClass(); scenes.forEach(Depth.place); if(shown >= 0) fit(); }

  var last = performance.now();
  function frame(now){
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
    Depth.ease(dt);
    pos = Depth.reduce || Math.abs(target - pos) < 0.0005 ? target : pos + (target - pos) * (1 - Math.exp(-dt * 6));
    scenes.forEach(function(s, i){ if(Math.abs(i - pos) < 2.5) Depth.load(s); Depth.pose(s, i - pos, dt); });
    var idx = clamp(Math.round(pos), 0, n - 1); if(idx !== shown) setActive(idx);
    var p = Depth.pointer, base = innerWidth <= 760 ? '' : 'translateY(-50%) ';
    $('copy').style.transform = base + 'translate3d(' + (p.x * 8) + 'px,' + (p.y * 5) + 'px,0)';
    $('prog').style.width = (n > 1 ? pos / (n - 1) * 100 : 100) + '%';
    requestAnimationFrame(frame);
  }

  /* same navigation feel as the classic timeline: continuous scroll, snaps to a card, two pushes to leave either end */
  var HINTS = {start: 'Scroll up again to return to the title', end: 'Scroll again to continue to the citations'};
  var armed = null, armTimer, over = 0, overCool = 0, g0 = null, snapTimer;
  function disarm(){ armed = null; $('hint').classList.remove('on'); }
  function exitTo(kind){
    document.body.classList.add('leaving'); if(narr) narr.stop();
    setTimeout(function(){ location.href = kind === 'end' ? citeUrl : 'index.html' + draftSuffix; }, 450);
  }
  function tryExit(kind){
    if(armed === kind){ exitTo(kind); return; }
    armed = kind; $('hint').textContent = HINTS[kind]; $('hint').classList.add('on');
    clearTimeout(armTimer); armTimer = setTimeout(disarm, 2200);
  }
  function move(delta){
    if(g0 === null) g0 = Math.round(target);
    var t = target + delta, now = Date.now();
    if(t < 0 || t > n - 1){
      if(now > overCool){ over += Math.abs(delta); if(over > 0.25){ over = 0; overCool = now + 900; tryExit(t < 0 ? 'start' : 'end'); } }
    } else { over = 0; if(t > 0.1 && t < n - 1.1) disarm(); }
    target = clamp(t, 0, n - 1);
  }
  function snap(){
    var r = Math.round(target);
    if(g0 !== null && r === g0 && Math.abs(target - g0) > 0.12) r = g0 + (target > g0 ? 1 : -1);
    target = clamp(r, 0, n - 1); g0 = null;
  }
  function snapSoon(ms){ clearTimeout(snapTimer); snapTimer = setTimeout(snap, ms); }
  function step(dir){
    var c = Math.round(target), t = c + dir;
    if(t < 0) tryExit('start'); else if(t > n - 1) tryExit('end'); else { disarm(); target = t; }
  }

  window.addEventListener('wheel', function(e){
    if(inPanel(e)) return;
    e.preventDefault();
    var d = e.deltaY + e.deltaX;
    if(e.deltaMode === 1) d *= 32; else if(e.deltaMode === 2) d *= 400;
    move(d / 420); snapSoon(130);
  }, {passive:false});
  var ty = null, tx = null;
  window.addEventListener('touchstart', function(e){ if(inPanel(e)){ ty = null; return; } ty = e.touches[0].clientY; tx = e.touches[0].clientX; clearTimeout(snapTimer); }, {passive:true});
  window.addEventListener('touchmove', function(e){
    if(ty === null) return;
    var y = e.touches[0].clientY, x = e.touches[0].clientX, dy = ty - y, dx = tx - x;
    ty = y; tx = x; move((Math.abs(dy) >= Math.abs(dx) ? dy : dx) / 260);
  }, {passive:true});
  window.addEventListener('touchend', function(){ ty = null; snapSoon(30); }, {passive:true});
  window.addEventListener('keydown', function(e){
    var tag = e.target && e.target.tagName;
    if((tag === 'BUTTON' || tag === 'A') && (e.key === ' ' || e.key === 'Enter')) return;
    if(e.key === 'Escape' && $('copy').classList.contains('expanded')){ expand(false); return; }
    if(['ArrowDown','ArrowRight','PageDown',' '].indexOf(e.key) > -1){ e.preventDefault(); step(1); }
    if(['ArrowUp','ArrowLeft','PageUp'].indexOf(e.key) > -1){ e.preventDefault(); step(-1); }
    if(e.key === 'Home') target = 0;
    if(e.key === 'End') target = n - 1;
  });
  $('next').addEventListener('click', function(){ if(Math.round(target) === n - 1) exitTo('end'); else step(1); });
  $('prev').addEventListener('click', function(){ step(-1); });
  window.addEventListener('resize', layout);
  if(document.fonts) document.fonts.addEventListener('loadingdone', layout);   // a web font (the dyslexia-friendly one) changes how much text fits
  window.addEventListener('pageshow', function(){ document.body.classList.remove('leaving'); });

  var hm = /^#(\d+|end)$/.exec(location.hash);
  if(hm) pos = target = hm[1] === 'end' ? n - 1 : clamp(parseInt(hm[1], 10) - 1, 0, n - 1);
  layout(); requestAnimationFrame(frame);
})();
