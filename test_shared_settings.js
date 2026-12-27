'use strict';
const fs = require('fs');
const assert = require('assert');
const { JSDOM } = require('../driftwatch/node_modules/jsdom');

const dom = new JSDOM('<!doctype html><html><body><main></main></body></html>', { runScripts: 'outside-only' });
const { window } = dom;
const doc = window.document;

let onMessage = null, onDisconnect = null;
const posts = [];
window.chrome = { runtime: {
  id: 'test-panel-id',
  connect: (port) => {
    assert.deepStrictEqual({...port}, { name: 'tts-panel' });
    return {
      onMessage: { addListener: fn => { onMessage = fn; } },
      onDisconnect: { addListener: fn => { onDisconnect = fn; } },
      postMessage: m => posts.push(m),
    };
  },
} };

window.eval(fs.readFileSync('edge-extension/panel.js', 'utf8'));

assert.strictEqual(posts.length, 1, 'panel must post {op:get} on load');
assert.deepStrictEqual({...posts[0]}, { op: 'get' });
assert.strictEqual(typeof onMessage, 'function', 'onMessage listener not registered');
assert.strictEqual(typeof onDisconnect, 'function', 'onDisconnect listener not registered');

const state = { mode: 'continue', alert: 'chime', words: 20, resume: true, mute: false,
  quietEnabled: false, quietFrom: 1320, quietUntil: 420, items: [] };
const render = s => onMessage({ op: 'state', health: 'online', profile: 'demo', state: s });
render(state);

const $ = id => doc.getElementById(id);
for (const id of ['ttsp-mode','ttsp-alert','ttsp-words','ttsp-mute','ttsp-quiet','ttsp-from','ttsp-until'])
  assert.ok($(id), 'missing control #' + id);
assert.strictEqual($('ttsp-mode').value, 'continue');
assert.strictEqual($('ttsp-words').value, '20');
assert.strictEqual($('ttsp-from').value, '22:00');   // 1320 minutes
assert.strictEqual($('ttsp-until').value, '07:00');  // 420 minutes
assert.strictEqual($('ttsp-mute').checked, false);

// change on mode select posts settings immediately, without items
$('ttsp-mode').value = 'queue';
$('ttsp-mode').dispatchEvent(new window.Event('change', { bubbles: true }));
assert.strictEqual(posts.length, 2, 'change should post settings immediately');
assert.strictEqual(posts[1].op, 'settings');
assert.strictEqual(posts[1].mode, 'queue');
assert.ok(!('items' in posts[1]), 'settings message must omit items');

// stale echo (old mode) must not undo the pending change before a matching ack
render({ ...state, mode: 'continue' });
assert.strictEqual($('ttsp-mode').value, 'queue', 'stale echo undid the change');

// matching ack arrives: UI stays queue, no duplicate settings post
render({ ...state, mode: 'queue' });
assert.strictEqual($('ttsp-mode').value, 'queue');
assert.strictEqual(posts.length, 2, 'duplicate settings post on matching echo');

// input event is debounced 300ms; invalid values (decimal words, empty time) never post
$('ttsp-words').value = '30';
$('ttsp-words').dispatchEvent(new window.Event('input', { bubbles: true }));
assert.strictEqual(posts.length, 2, 'input posted before debounce elapsed');
setTimeout(() => {
  assert.strictEqual(posts.length, 3, 'debounced input did not post');
  assert.strictEqual(posts[2].words, 30);
  assert.ok(!('items' in posts[2]));
  render({...state, mode:'queue', words:30});
  $('ttsp-words').value = '10.5';
  $('ttsp-words').dispatchEvent(new window.Event('change'));
  assert.strictEqual(posts.length, 3, 'decimal words should not post');
  $('ttsp-words').value = '30';
  $('ttsp-quiet').checked = true;
  $('ttsp-from').value = '07:00';
  $('ttsp-from').dispatchEvent(new window.Event('change'));
  assert.strictEqual(posts.length, 3, 'equal quiet times should not post');
  $('ttsp-from').value = '21:15';
  $('ttsp-from').dispatchEvent(new window.Event('change'));
  assert.strictEqual(posts.length, 4);
  assert.strictEqual(posts[3].quietFrom, 1275);
  assert.strictEqual(posts[3].quietEnabled, true);
  assert.match($('ttsp-save-state').textContent, /Saving/);
  render({...state, ...posts[3]});
  const independent = doc.querySelector('#ttsp input[type=checkbox]');
  independent.click();
  assert.strictEqual(posts[4].op, 'independent');
  onMessage({op:'independentSaved',ok:false});
  render(state);
  assert.strictEqual(independent.checked,true);
  assert.match($('ttsp-save-state').textContent,/failed/);
  doc.dispatchEvent(new window.Event('tts-retry-shared'));
  assert.strictEqual(posts[5].enabled,true);
  onMessage({op:'independentSaved',ok:true});
  assert.strictEqual($('ttsp-save-state').textContent,'');
  $('ttsp-words').value='35';
  $('ttsp-words').dispatchEvent(new window.Event('change'));
  const hint = () => $('ttsp-hint').textContent;
  render({...state,paused:true});
  assert.match(hint(), /paused.*Resume/);
  const item = {id:'a',profile:'other',label:'Fixture',tab:3,status:'interrupted',online:true};
  render({...state,active:item,items:[item]});
  assert.match(hint(),/Another profile/);
  render({...state,active:{...item,online:false},blocked:true});
  assert.match(hint(),/only after checking/);
  render({...state,items:[{...item,failed:true}]});
  assert.match(hint(),/retry the same sentence/);
  render({...state,items:[{...item,online:false}]});
  assert.match(hint(),/Reopen/);
  assert.equal([...doc.querySelectorAll('#ttsp li button')].find(b=>b.textContent==='Focus').disabled,true);
  onMessage({op:'state',health:'Host missing'});
  assert.match(hint(),/Windows helper.*Retry/);
  assert.ok(!hint().includes('Fixture'));
  onDisconnect();
  assert.match($('ttsp-save-state').textContent,/failed/);
  assert.strictEqual($('ttsp-words').value,'35');
  window.close();
  console.log('PASS shared settings autosave, stale reply, validation and debounce');
}, 400);
