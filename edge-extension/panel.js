/* panel.js - TTS control panel for options/popup pages */
(function () {
  'use strict';
  if (!window.chrome || !chrome.runtime || !chrome.runtime.id) return;
  if (document.getElementById('ttsp')) return;
  var $ = function (tag, txt, cls) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  var css = $('style',
    '#ttsp{font:13px/1.5 system-ui;border:1px solid #8795a755;border-radius:12px;margin:8px 0 16px;padding:12px;overflow-wrap:anywhere;text-align:left}' +
    '#ttsp .ttsp-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:4px 0}' +
    '#ttsp h2,#ttsp h3{font-size:1.1em;margin:0}#ttsp summary{cursor:pointer;font-weight:600;padding:5px 0}' +
    '#ttsp button,#ttsp select,#ttsp input[type=number]{font:inherit;border:1px solid #8795a799;border-radius:6px;background:transparent;color:inherit;max-width:100%;padding:4px 8px}' +
    '#ttsp button:enabled{cursor:pointer}#ttsp button:enabled:hover{background:#7089c326}#ttsp button:disabled{opacity:.5}#ttsp li span{flex:1 1 160px}#ttsp ul{max-height:190px;overflow:auto}#ttsp option{background:Canvas;color:CanvasText}#ttsp ul{list-style:none;margin:4px 0;padding:0}' +
    '#ttsp .ttsp-warn{color:light-dark(#9b321b,#ffa38f)}#ttsp .ttsp-dim{opacity:.6}');
  document.head.appendChild(css);

  var sec = $('section', null); sec.id = 'ttsp';
  var main = document.querySelector('main') || document.body;
  var shared = document.getElementById('sharedPanel');
  if (shared) shared.append(sec);
  else {
    main.insertBefore(sec, main.querySelector('.page-header, .header')?.nextSibling || main.firstChild);
    sec.append($('h2', 'Shared reading'));
  }

  var conn = $('div', 'Connecting...', 'ttsp-row'); conn.setAttribute('role', 'status'); sec.append(conn);
  var setup = $('details');
  setup.append($('summary','Set up the Windows helper'),
    $('p','Run this in PowerShell from the repository folder, then choose Retry. Each distinct extension ID needs setup once. Close other readers before updating the helper.'));
  var browser = navigator.userAgent.includes('Edg/') ? 'Edge' : 'Chrome';
  var command = 'powershell.exe -NoProfile -File .\\native-host\\install.ps1 -Browser ' + browser + ' -ExtensionId ' + chrome.runtime.id;
  var copy = mk('Copy setup command', async function () {
    try { await navigator.clipboard.writeText(command); copy.textContent = 'Copied'; }
    catch { copy.textContent = 'Select and copy the command above'; }
  });
  setup.append($('code',command), $('br'), copy);
  sec.append(setup);

  var port = null;
  var send = function (msg) { if (port) port.postMessage(msg); };
  function mk(label, fn) {
    var b = $('button', label); b.type = 'button';
    b.addEventListener('click', fn); return b;
  };

  var g = $('div', null, 'ttsp-row');
  var bPause = mk('Pause', function () { send({ op: 'pause' }); });
  var bResume = mk('Resume', function () { send({ op: 'resume' }); });
  var bStop = mk('Stop', function () { send({ op: 'stop' }); });
  var bSkip = mk('Skip', function () { send({ op: 'skip' }); });
  var bRetry = mk('Retry', function () { send({ op: 'retry' }); });
  var recover = mk('Confirm lost reader is silent', function () {
    if (confirm('Only recover if the lost reader has stopped making sound. Playback will stay paused until you resume or play an item.')) {
      send({op:'confirmSilent'});
    }
  });
  recover.hidden = true;
  g.append(bPause, bResume, bStop, bSkip, bRetry, recover);
  sec.append(g);

  var profLine = $('div');
  var indRow = $('label', null, 'ttsp-row');
  var ind = $('input'); ind.type = 'checkbox';
  var indLabel = $('span', 'Independent mode for this profile');
  indRow.append(ind, indLabel);
  var warn = $('div', '', 'ttsp-warn');
  var modeSaving = false, modeFailed = false, invalid = false;
  ind.addEventListener('change', function () {
    modeSaving = true;
    modeFailed = false;
    ind.disabled = true;
    reportSave();
    send({ op: 'independent', enabled: ind.checked });
    warn.textContent = ind.checked ? 'Warning: independent profiles may play audio over each other.' : '';
  });
  sec.append(indRow, warn);

  var det = $('details'); det.append($('summary', 'Playback & notifications'), profLine, indRow, warn); sec.append(det);
  var dirty = false, online = false, saveTimer = null, pending = null;
  var selMode = document.createElement('select'), selAlert = document.createElement('select');
  ['continue', 'queue', 'interrupt'].forEach(function (m) { selMode.add(new Option({continue:'Keep reading · leave others unread',queue:'Queue in completion order',interrupt:'Switch at the next sentence'}[m], m)); });
  ['none', 'chime', 'name', 'preview', 'summary'].forEach(function (a) { selAlert.add(new Option({none:'None',chime:'Short chime',name:'Speak chat name',preview:'Chat name and preview',summary:'Chat name and local summary'}[a], a)); });
  selMode.id = 'ttsp-mode'; selAlert.id = 'ttsp-alert';
  var numWords = $('input'); numWords.type = 'number'; numWords.min = '10'; numWords.max = '100'; numWords.step = '1'; numWords.id = 'ttsp-words';
  var chkResume = $('input'); chkResume.type = 'checkbox'; chkResume.id = 'ttsp-resume';
  var mute = $('input'); mute.type = 'checkbox'; mute.id = 'ttsp-mute';
  var quiet = $('input'); quiet.type = 'checkbox'; quiet.id = 'ttsp-quiet';
  var from = $('input'); from.type = 'time'; from.id = 'ttsp-from'; from.value = '22:00';
  var until = $('input'); until.type = 'time'; until.id = 'ttsp-until'; until.value = '07:00';
  function timeString(minutes) {
    return [Math.floor(minutes / 60),minutes % 60].map(n=>String(n).padStart(2,'0')).join(':');
  }
  function minutes(input) {
    var parts = input.value.split(':').map(Number);
    return parts[0] * 60 + parts[1];
  }
  var mkRow = function (lab, ctrl) {
    var l = $('label', null, 'ttsp-row');
    var s = $('span', lab);
    if (ctrl.type === 'checkbox') l.append(ctrl, s);
    else l.append(s, ctrl);
    return l;
  };
  det.append(mkRow('Mode', selMode), mkRow('Alert', selAlert), mkRow('Words (10-100)', numWords), mkRow('Return after an interruption', chkResume),
    $('p', 'Queue and switch modes read new replies automatically. A waiting reply takes priority over another loop. In keep-reading mode, Auto-read controls idle starts.'),
    $('p', 'Summary shares up to 4,000 characters with an already loaded LM Studio model on this PC (port 1234). If unavailable, the reader uses the preview.'));
  det.append(mkRow('Mute notifications', mute), mkRow('Use quiet hours', quiet),
    mkRow('From', from), mkRow('Until', until),
    $('p','Quiet hours use local time. Muting only affects alerts. Replies still appear and your playback policy still applies.'));
  det.dataset.aliases = 'shared queue notifications';
  selAlert.closest('label').dataset.aliases = 'sound chime notification bell preview';
  selMode.closest('label').dataset.aliases = 'policy queue interrupt';
  indRow.dataset.aliases = 'independent browser opt out';
  numWords.closest('label').dataset.aliases = 'preview length';
  function saveSettings(report) {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!online || !port) return reportSave();
    until.setCustomValidity(quiet.checked && (!from.value || !until.value || from.value === until.value)
      ? 'Choose different start and end times for quiet hours.' : '');
    invalid = !numWords.value || !numWords.validity.valid || !until.validity.valid;
    if (invalid) {
      reportSave();
      if (report) {
        if (numWords.value && numWords.validity.valid) until.reportValidity();
        else numWords.reportValidity();
      }
      return;
    }
    var next = { mode: selMode.value, alert: selAlert.value, words: Number(numWords.value),
      resume: chkResume.checked, mute: mute.checked, quietEnabled: quiet.checked,
      quietFrom: from.value ? minutes(from) : 1320, quietUntil: until.value ? minutes(until) : 420 };
    dirty = false;
    if (pending && matches(next, pending)) return;
    pending = next;
    reportSave();
    send({ op: 'settings', ...next });
  }
  function matches(state, settings) {
    return Object.keys(settings).every(key => state[key] === settings[key]);
  }
  [selMode, selAlert, numWords, chkResume, mute, quiet, from, until].forEach(function (control) {
    control.addEventListener('input', function () {
      dirty = true;
      invalid = false;
      reportSave();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () { saveSettings(false); }, 300);
    });
    control.addEventListener('change', function () {
      dirty = true;
      saveSettings(false);
    });
  });
  window.addEventListener('pagehide', function () { if (dirty) saveSettings(false); });
  function retrySave() {
    if (modeFailed && !ind.disabled && port) ind.dispatchEvent(new Event('change'));
    if (dirty) saveSettings(true);
  }
  var bSave = mk('Retry save', retrySave);
  var saveState = $('span');
  saveState.id = 'ttsp-save-state';
  saveState.setAttribute('role', 'status');
  bSave.hidden = true;
  det.append(saveState, bSave);
  document.addEventListener('tts-retry-shared', retrySave);
  function reportSave() {
    var text = modeFailed || (dirty && !online) ? 'Shared save failed · Retry' :
      invalid ? 'Check shared settings' : pending || dirty || modeSaving ? 'Saving…' : '';
    if (saveState.textContent === text) return;
    saveState.textContent = text;
    bSave.hidden = !modeFailed && !(dirty && !online);
    document.dispatchEvent(new CustomEvent('tts-shared-status', {detail:text}));
  }
  var diagnostics = $('details');
  var clear = mk('Clear events', function () {
    send({op:'clearEvents'});
    clear.textContent = 'Cleared';
  });
  diagnostics.append($('summary','Playback diagnostics'),
    $('p','The last 100 events from this browser profile stay in memory. The export uses temporary labels for profiles, tabs and readings and excludes chat names, text and URLs.'),
    mk('Download events', function () { send({op:'events'}); }), clear);
  det.append(diagnostics);

  var activeLine = $('div'); sec.append(activeLine);
  var hint = $('div');
  hint.id = 'ttsp-hint';
  hint.setAttribute('role','status');
  sec.append(hint);

  function playbackHint(msg) {
    var state = msg.state;
    if (msg.independent) return 'Independent mode is on. Turn it off under Playback & notifications to rejoin the shared reader.';
    if (msg.health === 'Connecting') return 'Connecting to the Windows helper…';
    if (msg.health !== 'online') return 'Shared reader unavailable. Check the Windows helper setup, then choose Retry.';
    if (!state) return 'Waiting for the shared reader to report its state.';
    if (state.blocked) return state.active?.online ? 'Waiting for the previous reader to stop.' :
      'The previous reader is offline. Confirm it is silent only after checking that playback stopped.';
    if (state.paused) return 'Shared reading is paused. Choose Resume to continue.';
    if (state.active && state.active.profile !== msg.profile) {
      return 'Another profile has the reader. Wait for it or choose Play on a reply to switch.';
    }
    if (state.active) return 'Choose Focus in the list to open the source tab.';
    if (state.items?.some(item => item.online && item.failed)) return 'Server speech stopped. Choose Resume on the failed reply to retry the same sentence.';
    if (state.items?.some(item => item.online)) return 'Choose Play or Resume on a reply. Focus opens its source tab.';
    if (state.items?.length) return 'Reading sources are offline. Reopen the chat in its original profile.';
    return 'No shared replies are queued.';
  }
  var listTitle = $('h3', 'Reading list'); sec.append(listTitle);
  var list = $('ul'); sec.append(list);

  var setIfBlur = function (el, v, prop) {
    if (document.activeElement !== el) el[prop || 'value'] = v;
  };

  function render(msg) {
    if (msg?.op === 'events') {
      var a = $('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(msg.rows,null,2)],{type:'application/json'}));
      a.download = 'tts-playback-events.json';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); },1000);
      return;
    }
    if (msg?.op === 'independentSaved') {
      modeSaving = false;
      modeFailed = !msg.ok;
      ind.disabled = false;
      reportSave();
      return;
    }
    if (!msg || msg.op !== 'state') return;
    online = msg.health === 'online';
    conn.textContent = online ? 'Connected across profiles' : msg.health;
    conn.className = online ? 'ttsp-row' : 'ttsp-row ttsp-warn';
    profLine.textContent = 'This profile · ' + (msg.profile || '').slice(0,8);
    if (!modeSaving && !modeFailed) ind.checked = !!msg.independent;
    warn.textContent = ind.checked ? 'Independent profiles may speak at the same time. Shared notifications and controls are off.' : '';
    var s = msg.state || {};
    if (s.mute) conn.textContent += ' · alerts muted';
    else if (s.quietEnabled) conn.textContent += ' · quiet hours ' + timeString(s.quietFrom) + '–' + timeString(s.quietUntil);
    // An older broadcast from the helper must not undo a newer local edit.
    if (pending && online && matches(s, pending)) pending = null;
    if (!online && pending) { pending = null; dirty = true; }
    if (online && dirty && !saveTimer) saveSettings(false);
    reportSave();
    if (!dirty && !pending && online) {
      setIfBlur(selMode, s.mode); setIfBlur(selAlert, s.alert);
      setIfBlur(numWords, s.words); setIfBlur(chkResume, s.resume, 'checked');
      setIfBlur(mute, !!s.mute, 'checked'); setIfBlur(quiet, !!s.quietEnabled, 'checked');
      setIfBlur(from, timeString(s.quietFrom ?? 1320)); setIfBlur(until, timeString(s.quietUntil ?? 420));
    }
    [selMode,selAlert,numWords,chkResume,mute,quiet,from,until].forEach(function (c) { c.disabled = !online; });
    var blocked = !online || s.blocked;
    bPause.disabled = blocked || s.paused;
    bResume.disabled = blocked || !s.paused;
    bStop.disabled = !online; bSkip.disabled = blocked || !s.active;
    bRetry.hidden = online || ind.checked;
    setup.hidden = online || ind.checked;
    recover.disabled = !online;
    recover.hidden = !s.blocked || !!s.active?.online;
    ind.disabled = modeSaving || !!s.blocked || s.active?.profile === msg.profile;
    if (ind.disabled && !modeSaving) warn.textContent = 'Stop the current reader before changing profiles.';
    var describe = function (it) {
      return it.label + ' · ' + (it.profile === msg.profile ? 'here' : it.profile.slice(0,8)) +
        ' · tab ' + it.tab + (it.online ? '' : ' · offline');
    };
    const message = playbackHint(msg);
    if (hint.textContent !== message) hint.textContent = message;
    activeLine.textContent = online && s.active ?
      (s.blocked ? 'Last reader · ' : s.paused ? 'Paused · ' : s.kind === 'alert' ? 'Announcing · ' : 'Reading · ') +
      describe(s.active) : '';
    list.replaceChildren();
    (s.items || []).forEach(function (it) {
      var li = $('li', null, 'ttsp-row');
      const reason = !it.online ? 'Reopen this source' :
        it.failed ? 'Server speech failed. Resume retries this sentence.' : it.status;
      li.append($('span', describe(it) + ' · ' + reason));
      var p = mk(it.status === 'interrupted' ? 'Resume' : 'Play', function () { send({ op: 'play', id: it.id }); }); p.disabled = blocked || !it.online || it.status === 'playing';
      var f = mk('Focus', function () { send({ op: 'focus', id: it.id }); }); f.disabled = !it.online;
      var d = mk('Dismiss', function () { send({ op: 'dismiss', id: it.id }); }); d.disabled = !online || it.id === s.active?.id;
      li.append(p, f, d);
      list.append(li);
    });
    if (!s.items || !s.items.length) list.append($('li', 'No replies waiting.'));
  }

  function connect() {
    port = chrome.runtime.connect({ name: 'tts-panel' });
    port.onMessage.addListener(render);
    port.onDisconnect.addListener(function () {
      port = null;
      online = false;
      if (pending) { pending = null; dirty = true; }
      if (modeSaving) { modeSaving = false; modeFailed = true; }
      reportSave();
      conn.textContent = 'Disconnected - retrying...';
      activeLine.textContent = '';
      hint.textContent = 'Reader status unavailable. Waiting to reconnect.';
      [bPause,bResume,bStop,bSkip,recover,ind,...list.querySelectorAll('button')].forEach(control => control.disabled = true);
      setTimeout(connect, 2000);
    });
    send({ op: 'get' });
  }
  connect();
})();
