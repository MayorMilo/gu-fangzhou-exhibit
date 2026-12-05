/* Accessibility settings shared by every page: motion off, larger text, a dyslexia-friendly font.
   They are saved in this browser. Load this file in <head> so pages never flash in the wrong style;
   the title pages call A11y.menu() to show the menu that changes them. */
window.A11y = (function(){
  var KEY = 'gu-a11y', root = document.documentElement, s = {};
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch(e) {}
  var FONT = 'https://cdn.jsdelivr.net/npm/@fontsource/opendyslexic@5.2.5/';
  var OPTIONS = [
    ['still', 'Turn off motion', 'No parallax or moving animations'],
    ['large', 'Larger text', 'Makes all text bigger'],
    ['dyslexic', 'Dyslexia-friendly font', 'Switches to OpenDyslexic']
  ];
  var fonts = false;

  function apply(){
    OPTIONS.forEach(function(o){ root.classList.toggle('a11y-' + o[0], !!s[o[0]]); });
    if(s.dyslexic && !fonts){
      fonts = true;
      ['400.css', '700.css'].forEach(function(f){
        var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = FONT + f; document.head.appendChild(l);
      });
    }
  }
  apply();

  function get(k){ return !!s[k]; }
  function set(k, v){
    s[k] = !!v;
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch(e) {}
    apply();
    window.dispatchEvent(new Event('a11ychange'));
  }
  /* motion is off when the visitor asks here or in their device settings */
  function still(){
    return !!s.still || !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* the menu: a button in the top corner that opens three switches */
  function menu(){
    var wrap = document.createElement('div'); wrap.className = 'a11y-menu';
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'a11y-open'; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'a11yPanel');
    btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">' +
      '<circle cx="12" cy="4.5" r="1.8"/><path d="M5 8.5l7 1.5 7-1.5M12 10v5M12 15l-3.5 6M12 15l3.5 6"/></svg><span>Accessibility</span>';
    var panel = document.createElement('div');
    panel.id = 'a11yPanel'; panel.className = 'a11y-panel'; panel.hidden = true;
    panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', 'Accessibility settings');
    OPTIONS.forEach(function(o){
      var row = document.createElement('label'); row.className = 'a11y-row';
      var box = document.createElement('input'); box.type = 'checkbox'; box.setAttribute('role', 'switch'); box.checked = get(o[0]);
      box.addEventListener('change', function(){ set(o[0], box.checked); });
      var txt = document.createElement('span'); txt.className = 'a11y-txt';
      txt.innerHTML = '<b></b><small></small>'; txt.firstChild.textContent = o[1]; txt.lastChild.textContent = o[2];
      var sw = document.createElement('span'); sw.className = 'a11y-switch'; sw.setAttribute('aria-hidden', 'true');
      row.appendChild(txt); row.appendChild(box); row.appendChild(sw);
      panel.appendChild(row);
    });
    function show(open){
      panel.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if(open) panel.querySelector('input').focus();
    }
    btn.addEventListener('click', function(e){ e.stopPropagation(); show(panel.hidden); });
    document.addEventListener('click', function(e){ if(!wrap.contains(e.target)) show(false); });
    wrap.addEventListener('keydown', function(e){ if(e.key === 'Escape' && !panel.hidden){ show(false); btn.focus(); } });
    wrap.appendChild(btn); wrap.appendChild(panel);
    document.body.appendChild(wrap);
    return wrap;
  }

  return {get: get, set: set, still: still, menu: menu};
})();
