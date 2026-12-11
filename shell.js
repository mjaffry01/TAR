'use strict';

/* =========================================================
 * The installable TAR app's shell: works out who this is, loads TAR Manager or TAR Employee,
 * carries calls to the server, and offers to install.
 * The personal key comes after the "#" in the link, which browsers never send to the website.
 * ========================================================= */

var BOOT = { key: '', task: '', open: '', home: null, url: '' };

(function () {
  var SERVER = document.querySelector('meta[name="tar-server"]').content;
  var IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  var STANDALONE = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var NAMES = { manager: 'TAR Manager', employee: 'TAR Employee' };
  var COLORS = { manager: '#19348f', employee: '#084f37' };

  function get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }

  /* ---------- Calls to the server ---------- */

  function call(fn, args) {
    return fetch(SERVER, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // a "simple" request, which Google's server accepts
      body: JSON.stringify({ fn: fn, args: args })
    }).then(function (r) { return r.text(); }, function () {
      throw new Error('No connection. Check your internet and try again.');
    }).then(function (text) {
      var d;
      try { d = JSON.parse(text); } catch (e) { throw new Error('The server did not answer. Please try again.'); }
      if (!d.ok) throw new Error(d.error || 'Something went wrong.');
      return d.result;
    });
  }

  // TAR's screens call google.script.run; here that goes through call().
  function runner(ok, fail) {
    return new Proxy({}, {
      get: function (_, name) {
        if (name === 'withSuccessHandler') return function (f) { return runner(f, fail); };
        if (name === 'withFailureHandler') return function (f) { return runner(ok, f); };
        return function () {
          call(name, Array.prototype.slice.call(arguments)).then(function (r) { if (ok) ok(r); }, function (e) { if (fail) fail(e); });
        };
      }
    });
  }
  window.google = { script: { run: runner(null, null) } };

  /* ---------- Simple screens before TAR is loaded ---------- */

  function el(tag, text, cls) {
    var x = document.createElement(tag);
    if (text) x.textContent = text;
    if (cls) x.className = cls;
    return x;
  }

  function show() {
    var app = document.getElementById('app');
    app.textContent = '';
    var main = el('main', '', 'center');
    Array.prototype.forEach.call(arguments, function (n) { main.appendChild(n); });
    app.appendChild(main);
  }

  /** "https://…/TAR/#key=abc" (or an older link with ?key=) -> abc */
  function keyFrom(text) {
    var m = /[#?&]key=([0-9a-f]{32,128})/i.exec(text || '');
    return m ? m[1] : '';
  }

  function askForLink(message) {
    document.title = 'TAR';
    var box = el('input');
    box.type = 'text';
    box.placeholder = 'Paste your TAR link here';
    box.setAttribute('aria-label', 'Your TAR link');
    var go = el('button', 'Open TAR', 'primary block');
    var problem = el('p', '', 'sub');
    go.addEventListener('click', function () {
      var key = keyFrom(box.value);
      if (!key) { problem.textContent = 'That is not a complete TAR link. Please copy it again.'; return; }
      set('tar.key', key);
      location.hash = '';
      location.reload();
    });
    show(el('h2', 'TAR'), el('p', message || 'Please open TAR with the personal link your manager gave you, or paste it here.'), box, go, problem);
  }

  /* ---------- Start ---------- */

  function load(tag, attrs) {
    return new Promise(function (resolve, reject) {
      var x = document.createElement(tag);
      Object.keys(attrs).forEach(function (k) { x[k] = attrs[k]; });
      x.onload = resolve;
      x.onerror = function () { reject(new Error('No connection. Check your internet and try again.')); };
      document.head.appendChild(x);
    });
  }

  function begin() {
    var hash = location.hash;
    var open = (/[#&]open=([0-9a-f]{32,128})/i.exec(hash) || [])[1] || '';
    var linkKey = keyFrom(hash);
    var stored = get('tar.key');
    // An iPhone icon keeps its first link for ever. If that link was already used here, the key saved since then wins.
    var key = linkKey && !(stored && get('tar.linkkey') === linkKey) ? linkKey : (stored || linkKey);
    if (!key && !open) return askForLink();

    call('apiHello', [key, open]).then(function (d) {
      set('tar.key', d.key);
      if (linkKey) set('tar.linkkey', linkKey);
      BOOT.key = d.key;
      BOOT.task = d.task || '';
      BOOT.home = d.home;
      if (IOS && !STANDALONE) {
        // iPhone: "Add to Home Screen" saves this address, so it must hold the key.
        history.replaceState(null, '', location.pathname + '#key=' + d.key);
        set('tar.linkkey', d.key);
      } else if (!IOS) {
        history.replaceState(null, '', location.pathname); // don't leave the key in the address bar
      }
      dress(d.app);
      return load('link', { rel: 'stylesheet', href: d.app + '.css' })
        .then(function () { return load('script', { src: 'app.js' }); })
        .then(function () { return load('script', { src: d.app + '.js' }); })
        .then(function () {
          window.showNoAccess = askForLink; // TAR's "no access" screen, with a place to paste the link
          start();
          offerInstall(d.app);
        });
    }).catch(function (e) {
      if (/ACCESS_DENIED/.test(e.message)) {
        set('tar.key', '');
        return askForLink(open && !key ? 'This notification is too old to open TAR. Please open TAR from your home screen, or paste your link here.'
          : 'Your link is not valid any more. Please ask your manager for a new one and paste it here.');
      }
      var again = el('button', 'Try again', 'primary block');
      again.addEventListener('click', function () { location.reload(); });
      show(el('h2', 'TAR'), el('p', e.message), again);
    });
  }

  /** Name, colour and icon for this app. */
  function dress(app) {
    document.body.className = app;
    document.title = NAMES[app];
    document.querySelector('meta[name="theme-color"]').content = COLORS[app];
    document.querySelector('meta[name="apple-mobile-web-app-title"]').content = NAMES[app];
    document.querySelector('link[rel="apple-touch-icon"]').href = 'icons/' + app + '-180.png';
    document.querySelector('link[rel="icon"]').href = 'icons/' + app + '-192.png';
    // On iPhone a manifest would save the address without the key, so it is left out there.
    if (!IOS) {
      var m = document.createElement('link');
      m.rel = 'manifest';
      m.href = app + '.webmanifest';
      document.head.appendChild(m);
    }
  }

  /* ---------- Install ---------- */

  var prompt = null;
  var ready = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    prompt = e;
    if (ready) offerInstall(ready);
  });
  window.addEventListener('appinstalled', function () { document.getElementById('install').hidden = true; });

  function offerInstall(app) {
    ready = app;
    if (STANDALONE || get('tar.noinstall') || !(prompt || IOS)) return;
    var bar = document.getElementById('install');
    bar.textContent = '';
    bar.appendChild(el('span', prompt ? 'Install ' + NAMES[app] + ' on this device' : 'To install: tap Share, then "Add to Home Screen"'));
    if (prompt) {
      var yes = el('button', 'Install', 'primary');
      yes.addEventListener('click', function () {
        prompt.prompt();
        prompt = null;
        bar.hidden = true;
      });
      bar.appendChild(yes);
    }
    var no = el('button', '✕', 'icon');
    no.setAttribute('aria-label', 'Not now');
    no.addEventListener('click', function () { bar.hidden = true; set('tar.noinstall', '1'); });
    bar.appendChild(no);
    bar.hidden = false;
  }

  // A notification or a new link tapped while TAR is already open
  window.addEventListener('hashchange', function () {
    if (/[#&](key|open)=/.test(location.hash)) location.reload();
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  begin();
})();
