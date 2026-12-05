/* Audio narration for both timelines: reads each card (and an intro with instructions) aloud.
   Recorded clips come from tools/make_audio.mjs (js/narration-audio.js lists them). If a card's text has changed since
   the clips were made, that card falls back to the browser's own voice until make_audio is run again. */
window.Narration = (function(){
  /* ---- the script: shared with tools/make_audio.mjs, so the recordings always match the page ---- */
  function hash(s){                       // FNV-1a, 32-bit, as hex
    var h = 0x811c9dc5;
    for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function spokenYear(y){
    return String(y || '').replace(/^c\.\s*/i, 'circa ')
      .replace(/(\d{4})\s*[-–—]\s*(\d{4})s\b/g, '$1 to the $2s')
      .replace(/(\d{4})\s*[-–—]\s*(\d{4})/g, '$1 to $2');
  }
  function clean(t){ return String(t || '').replace(/\s+/g, ' ').trim(); }
  /* parts are read with a short pause between them */
  function cardParts(c, isLast){
    var p = [spokenYear(c.year) + '.', clean(c.title) + '.', clean(c.body)];
    if(clean(c.describe)) p.push('Image: ' + clean(c.describe));
    if(isLast) p.push('Scroll once more to continue to the citations.');
    return p.filter(Boolean);
  }
  function introParts(site){ return clean(site && site.narrationIntro) ? [clean(site.narrationIntro)] : []; }
  function text(parts){ return parts.join(' '); }

  var api = {hash: hash, cardParts: cardParts, introParts: introParts, text: text};
  if(typeof document === 'undefined') return api;

  /* ---- the player ---- */
  var KEY = 'gu-narration', INTRO = 'gu-narration-intro';
  function create(o){
    var base = o.base || '', cards = o.cards, site = o.site || {}, btn = o.button;
    var clips = window.NARRATION_AUDIO || {};
    var on = localStorage.getItem(KEY) === 'on';          // off until the visitor turns it on
    var audio = new Audio(); audio.preload = 'auto';
    var queue = [], current = -1, timer = null, playing = false, blocked = false, synth = window.speechSynthesis;
    var pill = document.createElement('button');
    pill.className = 'narr-pill'; pill.type = 'button'; pill.hidden = true;
    pill.innerHTML = '<span aria-hidden="true">▶</span> Play narration';
    document.body.appendChild(pill);

    function itemFor(idx){ return text(cardParts(cards[idx], idx === cards.length - 1)); }
    function setUI(){
      if(!btn) return;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', on ? 'Narration on (N to mute)' : 'Play narration (N)');
      btn.title = btn.getAttribute('aria-label');
      btn.classList.toggle('off', !on);
      btn.classList.toggle('speaking', on && playing);
    }
    function stopAll(){
      clearTimeout(timer); queue = []; playing = false;
      audio.pause(); audio.removeAttribute('src');
      if(synth) synth.cancel();
      setUI();
    }
    function next(){
      if(!queue.length){ playing = false; setUI(); return; }
      var t = queue.shift(), file = clips[hash(t)];
      function started(){ if(t === text(introParts(site))) sessionStorage.setItem(INTRO, '1'); }
      playing = true; setUI();
      if(file){
        audio.src = base + file;
        var p = audio.play();
        if(p && p.then) p.then(started, function(){ queue.unshift(t); playing = false; wait(); }); else started();
      } else if(synth && window.SpeechSynthesisUtterance){
        var u = new SpeechSynthesisUtterance(t); u.rate = 1; u.lang = 'en-US';
        u.onstart = started; u.onend = function(){ if(playing) next(); };
        synth.speak(u);
      } else { next(); }
    }
    audio.addEventListener('ended', function(){ if(playing) next(); });

    // browsers only allow sound after the visitor has clicked, tapped or pressed a key on the site
    function wait(){
      blocked = true; pill.hidden = !on; setUI();
    }
    function unblock(){
      if(!blocked) return;
      blocked = false; pill.hidden = true;
      if(on && queue.length) next();
    }
    pill.addEventListener('click', function(e){ e.stopPropagation(); unblock(); });
    ['pointerdown', 'keydown', 'touchend'].forEach(function(ev){ window.addEventListener(ev, unblock, true); });

    /* a new card is in view: narrate it once the scrolling settles */
    function cue(idx){
      if(idx === current && (playing || blocked)) return;
      current = idx;
      stopAll();
      if(!on) return;
      timer = setTimeout(function(){
        queue = [];
        var intro = text(introParts(site));
        if(intro && !sessionStorage.getItem(INTRO)) queue.push(intro);   // instructions, once per visit
        queue.push(itemFor(idx));
        if(blocked){ playing = false; return; }
        next();
      }, 450);
    }
    function toggle(){
      on = !on; localStorage.setItem(KEY, on ? 'on' : 'off');
      if(!on){ stopAll(); pill.hidden = true; blocked = false; }
      else { var i = current; current = -1; if(i >= 0) cue(i); }
      setUI();
    }
    if(btn) btn.addEventListener('click', function(e){ e.stopPropagation(); toggle(); });
    window.addEventListener('keydown', function(e){
      if((e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey && !e.altKey){ e.preventDefault(); toggle(); }
    });
    window.addEventListener('pagehide', stopAll);
    setUI();
    return {cue: cue, stop: stopAll, toggle: toggle};
  }
  /* the title pages: a button that turns narration on (or off) for the exhibit ahead */
  function prompt(btn){
    function setUI(){
      var on = localStorage.getItem(KEY) === 'on';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('off', !on);
      btn.querySelector('span').textContent = on ? 'Audio narration on' : 'Turn on audio narration';
    }
    btn.addEventListener('click', function(e){
      e.stopPropagation();
      var on = localStorage.getItem(KEY) !== 'on';
      localStorage.setItem(KEY, on ? 'on' : 'off');
      if(on) sessionStorage.removeItem(INTRO);       // the instructions play when the exhibit starts
      setUI();
    });
    setUI();
  }
  api.create = create; api.prompt = prompt;
  return api;
})();
