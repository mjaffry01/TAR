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
  var APP = window.TARApp; // the Android app (android/), or undefined in a browser
  var STANDALONE = !!APP || (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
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

  /** Paradise Farms leaves and name, for the first screens. */
  function brand() {
    var box = el('div', '', 'brand');
    var img = el('img', '', 'brand-leaves');
    img.src = 'icons/leaves-96.png';
    img.alt = '';
    var words = el('div');
    words.appendChild(el('div', 'Paradise Farms', 'brand-name'));
    words.appendChild(el('div', 'Completely Organic', 'brand-motto'));
    box.appendChild(img);
    box.appendChild(words);
    return box;
  }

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
    show(brand(), el('h2', 'TAR'), el('p', message || 'Please open TAR with the personal link your manager gave you, or paste it here.'), box, go, problem);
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
      BOOT.task = d.task || taskId((/[#&]task=([\w-]+)/.exec(hash) || [])[1] || '');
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
          if (linkKey && !STANDALONE && !get('tar.welcomed')) {
            welcome = d.app;
            drawWelcome();
          } else {
            enter(d.app);
          }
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

  function enter(app) {
    welcome = '';
    start();
    ready = app;
    offer();
    keepPush();
    if (APP) call('apiNtfy', [KEY]).then(function (d) { APP.connect(d.server, d.channel); }).catch(function () {});
  }

  /** Name, colour and icon for this app. */
  function dress(app) {
    document.body.className = app;
    document.title = NAMES[app];
    document.querySelector('meta[name="theme-color"]').content = COLORS[app];
    document.querySelector('meta[name="apple-mobile-web-app-title"]').content = NAMES[app];
    document.querySelector('link[rel="apple-touch-icon"]').href = 'icons/' + app + '-180.png';
    document.querySelector('link[rel="icon"]').href = 'icons/' + app + '-192.png';
    // The iPhone one has no start address: the icon then keeps this page's own address, which holds the key.
    var m = document.createElement('link');
    m.rel = 'manifest';
    m.href = app + (IOS ? '-ios' : '') + '.webmanifest';
    document.head.appendChild(m);
  }

  /* ---------- The bar at the top: install, then notifications ---------- */

  var prompt = null;
  var ready = null;
  var welcome = ''; // the app being set up on this device
  var installed = false;
  var pushFailed = false;
  var pushWhy = ''; // the reason, kept on screen
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    prompt = e;
    offer();
  });
  window.addEventListener('appinstalled', function () { prompt = null; installed = true; offer(); });

  function showBar(text, yesText, onYes, onNo) {
    var bar = document.getElementById('install');
    bar.textContent = '';
    bar.appendChild(el('span', text));
    if (yesText) {
      var yes = el('button', yesText, 'primary');
      yes.addEventListener('click', function () { onYes(yes); });
      bar.appendChild(yes);
    }
    var no = el('button', '✕', 'icon');
    no.setAttribute('aria-label', 'Not now');
    no.addEventListener('click', function () { onNo(); offer(); });
    bar.appendChild(no);
    bar.hidden = false;
  }

  function offer() {
    var bar = document.getElementById('install');
    bar.hidden = true;
    if (welcome) return drawWelcome();
    if (!ready) return;
    // Notifications first; if they can't be turned on here, say why.
    if (Date.now() > Number(get('tar.bellsnooze') || 0)) {
      var snooze = function () { set('tar.bellsnooze', String(Date.now() + 86400000)); }; // ask again tomorrow
      if (APP) {
        return APP.notificationsOn() ? undefined : showBar('🔔 Get told about ' + (ready === 'manager' ? 'finished work' : 'new tasks'), 'Turn on',
          function () { APP.askNotifications(); }, snooze);
      }
      if (IOS && !STANDALONE) {
        return showBar('To get notifications: tap Share, then "Add to Home Screen", and open TAR from its new icon', '', null, snooze);
      }
      if (!canNotify()) {
        return showBar(IOS ? 'Notifications need iOS 16.4 or newer. Please update this iPhone.'
          : 'Notifications don’t work in this browser. Please open your TAR link in Chrome.', '', null, snooze);
      }
      if (Notification.permission === 'denied') {
        return showBar('🔕 Notifications are blocked. Allow them for TAR in this phone’s settings.', '', null, snooze);
      }
      if (Notification.permission === 'default' || pushFailed) {
        return showBar(pushWhy || '🔔 Get told about ' + (ready === 'manager' ? 'finished work' : 'new tasks'), pushWhy ? 'Try again' : 'Turn on', turnOn, snooze);
      }
    }
    if (!STANDALONE && prompt && !get('tar.noinstall')) {
      showBar('Install ' + NAMES[ready] + ' on this device', 'Install', function () {
        var p = prompt;
        prompt = null;
        bar.hidden = true;
        p.prompt();
      }, function () { set('tar.noinstall', '1'); });
    }
  }

  /* ---------- Setting up a device: the first time a personal link is opened ---------- */

  function drawWelcome() {
    var app = document.getElementById('app');
    app.textContent = '';
    var main = el('main');
    var me = BOOT.home && BOOT.home.start && BOOT.home.start.me;
    main.appendChild(brand());
    main.appendChild(el('h2', NAMES[welcome]));
    main.appendChild(el('p', 'Hello' + (me ? ' ' + me.name : '') + '. Two quick steps and you are ready.'));

    function step(title, text, label, action) {
      var box = el('section', '', 'panel');
      box.appendChild(el('h3', title));
      box.appendChild(el('p', text));
      if (label) {
        var b = el('button', label, 'primary block');
        b.addEventListener('click', function () { action(b); });
        box.appendChild(b);
      }
      main.appendChild(box);
    }

    var phone = /Android/i.test(navigator.userAgent);
    if (installed) step('1. Install', '✅ Installed. Next time, open TAR from its icon.');
    else if (IOS) step('1. Install', 'In Safari, tap the Share button (a square with an arrow), then "Add to Home Screen", then "Add".');
    else if (prompt) {
      step('1. Install', 'Puts TAR on this ' + (phone ? 'phone' : 'device') + ' like any other app.', 'Install', function () {
        var p = prompt;
        prompt = null;
        p.prompt();
        if (p.userChoice) p.userChoice.then(offer, offer); else offer();
      });
    } else {
      step('1. Install', phone ? 'Tap ⋮ at the top of Chrome, then "Add to Home screen" or "Install app".'
        : 'In Chrome or Edge, click the install icon at the right of the address bar.');
    }

    if (IOS) step('2. Notifications', 'Open TAR from its new icon, then tap "Turn on" at the top.');
    else if (!canNotify()) step('2. Notifications', 'They don’t work in this browser. Please open your link in Chrome.');
    else if (Notification.permission === 'denied') step('2. Notifications', '🔕 They are blocked. Allow them for TAR in this device’s settings.');
    else if (Notification.permission === 'granted' && get('tar.pushed') === pushMark() && !pushFailed) step('2. Notifications', '✅ On.');
    else step('2. Notifications', pushWhy || 'So you know when there is ' + (welcome === 'manager' ? 'finished work to check.' : 'a new task.'), pushWhy ? 'Try again' : 'Turn on', turnOn);

    var go = el('button', 'Open TAR', 'secondary block');
    go.addEventListener('click', function () {
      set('tar.welcomed', '1');
      enter(welcome);
    });
    main.appendChild(go);
    app.appendChild(main);
  }

  /* ---------- Notifications ---------- */

  function canNotify() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && (!IOS || STANDALONE);
  }

  function turnOn(btn) {
    btn.disabled = true;
    btn.textContent = 'Please wait…';
    new Promise(function (resolve, reject) {
      var p = Notification.requestPermission(resolve); // older phones answer through the function
      if (p && p.then) p.then(resolve, reject);
    }).then(function (answer) {
      if (answer === 'denied') throw new Error('Notifications are blocked. Allow them for TAR in this device’s settings.');
      if (answer !== 'granted') return null;
      return subscribe(true).then(function (r) {
        if (!r.sent) throw new Error('The test notification could not be sent. TAR will try again next time you open it.');
        toast('Notifications are on 🔔');
      });
    }).then(offer, function (e) {
      pushFailed = true;
      pushWhy = e.message || 'Notifications could not be turned on.';
      offer();
    });
  }

  function keyBytes(b64) {
    var s = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, function (c) { return c.charCodeAt(0); });
  }

  /** Signs this device up (or refreshes it) and tells the server. */
  function subscribe(test) {
    var reg, pub;
    return Promise.race([navigator.serviceWorker.ready, new Promise(function (_, reject) {
      setTimeout(function () { reject(new Error('TAR is not ready yet. Please close it, open it again and try once more.')); }, 15000);
    })]).then(function (r) {
      reg = r;
      return call('apiPushKey', [KEY]);
    }).then(function (d) {
      pub = d.publicKey;
      return reg.pushManager.getSubscription();
    }).then(function (sub) {
      if (sub && get('tar.pushkey') !== pub) return sub.unsubscribe().then(function () { return null; });
      return sub;
    }).then(function (sub) {
      return sub || signUp(reg, pub);
    }).then(function (sub) {
      set('tar.pushkey', pub);
      return call('apiPushSave', [KEY, sub.toJSON(), test]);
    }).then(function (r) {
      // After a failed test, sign up again next time
      pushFailed = test && !r.sent;
      if (!pushFailed) pushWhy = '';
      set('tar.pushed', pushFailed ? '' : pushMark());
      return r;
    });
  }

  /** Registers with the phone's notification service; a second try after a pause often works. */
  function signUp(reg, pub) {
    function attempt() {
      return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pub) });
    }
    return attempt().catch(function () {
      return new Promise(function (r) { setTimeout(r, 2500); })
        .then(function () { return reg.pushManager.getSubscription(); })
        .then(function (old) { return old ? old.unsubscribe() : null; })
        .then(attempt);
    }).catch(function (e) {
      throw new Error(navigator.brave
        ? 'Brave blocks notifications. Open Brave’s Settings → Privacy, turn on "Use Google services for push messaging", then try again. Or use Chrome.'
        : 'This phone could not reach its notification service. Use Chrome (not a private tab), turn off any VPN or ad blocker, update Google Play services, then try again. (' + ((e && e.name) || 'error') + ': ' + ((e && e.message) || '') + ')');
    });
  }

  function pushMark() { return new Date().toISOString().slice(0, 10) + KEY.slice(0, 12); }

  /** Already allowed: make sure the server still knows this device (once a day, or after a new link). */
  function keepPush() {
    if (APP || !canNotify() || Notification.permission !== 'granted' || get('tar.pushed') === pushMark()) return;
    subscribe(false).catch(function (e) {
      console.warn('Notifications: ' + e.message);
      pushFailed = true;
      pushWhy = e.message;
      offer();
    });
  }

  // A notification was tapped while TAR is open
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', function (e) {
      var task = e.data && e.data.tarTask;
      if (task && ready && taskId(task)) showTask(task);
      if (e.data && e.data.tarRing) ringOut(Math.min(3, Number(e.data.tarRing) || 1), String(e.data.text || ''));
    });
  }

  function taskId(t) { return /^[\w-]{1,64}$/.test(t) ? t : ''; }

  /** A farm watch alarm while TAR is open: ring (times) and show it. */
  function ringOut(times, text) {
    try {
      var A = window.AudioContext || window.webkitAudioContext;
      var ac = new A();
      for (var i = 0; i < times; i++) {
        for (var j = 0; j < 3; j++) { // ring: three short double-tones
          var t0 = ac.currentTime + i * 2.6 + j * 0.6;
          [880, 1175].forEach(function (f, k) {
            var o = ac.createOscillator(), g = ac.createGain();
            o.frequency.value = f;
            o.connect(g); g.connect(ac.destination);
            g.gain.setValueAtTime(0.0001, t0 + k * 0.2);
            g.gain.exponentialRampToValueAtTime(0.4, t0 + k * 0.2 + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + k * 0.2 + 0.19);
            o.start(t0 + k * 0.2);
            o.stop(t0 + k * 0.2 + 0.2);
          });
        }
      }
    } catch (e) { /* no sound here; the notification still shows */ }
    if (text && typeof toast === 'function') toast(text, true);
  }

  window.addEventListener('tarapp', function () { offer(); }); // the Android app: something changed

  // A notification or a new link tapped while TAR is already open
  window.addEventListener('hashchange', function () {
    if (/[#&](key|open|task)=/.test(location.hash)) location.reload();
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  begin();
})();
