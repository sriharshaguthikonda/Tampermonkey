const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('../driftwatch/node_modules/jsdom');

const repoRoot = __dirname;
const html = fs.readFileSync(path.join(repoRoot, 'edge-extension', 'options.html'), 'utf8');
const profileSource = fs.readFileSync(path.join(repoRoot, 'edge-extension', 'profile.js'), 'utf8');
const optionsSource = fs.readFileSync(path.join(repoRoot, 'edge-extension', 'options.js'), 'utf8');

function getWithDefaults(store, query) {
    if (query === null) return { ...store };
    const result = { ...query };
    Object.keys(query || {}).forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(store, key)) result[key] = store[key];
    });
    return result;
}

function makeRuntime(initialSync = {}) {
    const dom = new JSDOM(html, {
        runScripts: 'outside-only',
        url: 'chrome-extension://test/options.html'
    });
    const { window } = dom;
    const syncStore = { ...initialSync };
    const localStore = {};
    const syncSets = [];
    let exportedBlob = null;
    let exportedFilename = '';

    window.Blob = Blob;
    window.URL.createObjectURL = (blob) => {
        exportedBlob = blob;
        return 'blob:test';
    };
    window.URL.revokeObjectURL = () => {};
    window.HTMLAnchorElement.prototype.click = function () {
        exportedFilename = this.download;
    };
    let broadcast;
    window.chrome = {
        storage: {
            onChanged: { addListener(fn) { broadcast = fn; } },
            sync: {
                get(query, callback) {
                    callback(getWithDefaults(syncStore, query));
                },
                set(items, callback) {
                    Object.assign(syncStore, items);
                    syncSets.push(items);
                    if (callback) callback();
                }
            },
            local: {
                get(query, callback) {
                    callback(getWithDefaults(localStore, query));
                },
                set(items, callback) {
                    Object.assign(localStore, items);
                    if (callback) callback();
                }
            }
        }
    };

    window.eval(profileSource);
    window.chrome.runtime = {
        sendMessage(request, callback) {
            if (request.action !== 'saveProfiles') return callback({});
            window.__TTSProfile.writeProfiles(request.patches, ok => callback({ok}));
        }
    };
    window.eval(optionsSource);
    window.document.dispatchEvent(new window.Event('DOMContentLoaded'));

    return {
        dom,
        window,
        syncStore,
        broadcast: () => broadcast({settingsByProfile:{}}, "sync"),
        syncSets,
        getExportedBlob: () => exportedBlob,
        getExportedFilename: () => exportedFilename
    };
}

function importText(runtime, text) {
    const input = runtime.window.document.getElementById('importSettingsFile');
    Object.defineProperty(input, 'files', {
        configurable: true,
        value: [{ text: async () => text }]
    });
    input.dispatchEvent(new runtime.window.Event('change'));
    return new Promise(resolve => setTimeout(resolve, 0));
}

async function testExportPayloadShape() {
    const settingsByProfile = {
        chatgpt: { autoRead: true, speechRate: 2, ignored: () => true },
        local: { hotkeys: { activate: 'G' } }
    };
    const runtime = makeRuntime({ settingsByProfile });
    runtime.window.document.getElementById('exportSettingsBtn').click();

    const exported = JSON.parse(await runtime.getExportedBlob().text());
    assert.strictEqual(exported.format, 'tts-settings');
    assert.strictEqual(exported.version, 1);
    assert.strictEqual(exported.settingsByProfile.chatgpt.autoRead, true);
    assert.strictEqual(exported.settingsByProfile.chatgpt.speechRate, 2);
    assert.ok(!Object.prototype.hasOwnProperty.call(exported.settingsByProfile.chatgpt, 'ignored'));
    assert.match(runtime.getExportedFilename(), /^tts-settings-.*\.json$/);
    runtime.dom.window.close();
}

async function testImportFiltersAndMerges() {
    const runtime = makeRuntime({
        settingsByProfile: {
            chatgpt: {
                speechRate: 2,
                loopOnEnd: false,
                voiceUri: 'existing-voice',
                hotkeys: { activate: 'Q', pauseResume: 'X' }
            }
        }
    });
    await importText(runtime, JSON.stringify({
        format: 'tts-settings',
        version: 1,
        settingsByProfile: {
            chatgpt: {
                autoRead: true,
                speechRate: 'fast',
                bogusKey: 'discard me',
                hotkeys: { activate: 'Z', pauseResume: 12, bogus: 'B' }
            },
            unknown: { autoRead: false }
        }
    }));

    const profiles = runtime.syncStore.settingsByProfile;
    assert.strictEqual(profiles.chatgpt.autoRead, true);
    assert.strictEqual(profiles.chatgpt.speechRate, 2);
    assert.strictEqual(profiles.chatgpt.loopOnEnd, false);
    assert.strictEqual(profiles.chatgpt.voiceUri, 'existing-voice');
    assert.ok(!Object.prototype.hasOwnProperty.call(profiles.chatgpt, 'bogusKey'));
    assert.strictEqual(profiles.chatgpt.hotkeys.activate, 'Z');
    assert.strictEqual(profiles.chatgpt.hotkeys.pauseResume, 'X');
    assert.strictEqual(profiles.chatgpt.hotkeys.navNext, 'ArrowRight');
    assert.ok(!Object.prototype.hasOwnProperty.call(profiles.chatgpt.hotkeys, 'bogus'));
    assert.ok(!Object.prototype.hasOwnProperty.call(profiles, 'unknown'));
    assert.strictEqual(runtime.syncSets.length, 1);
    assert.strictEqual(runtime.window.document.getElementById('saveBtn').textContent, 'Imported');
    assert.strictEqual(runtime.window.document.getElementById('importSettingsFile').value, '');
    runtime.dom.window.close();
}

async function testMalformedImportLeavesStorageUntouched() {
    const initial = { chatgpt: { autoRead: false, speechRate: 3 } };
    const runtime = makeRuntime({ settingsByProfile: initial });
    await importText(runtime, '{bad json');

    assert.deepStrictEqual(runtime.syncStore.settingsByProfile, initial);
    assert.strictEqual(runtime.syncSets.length, 0);
    assert.strictEqual(runtime.window.document.getElementById('saveBtn').textContent, 'Import failed');
    assert.strictEqual(runtime.window.document.getElementById('importSettingsFile').value, '');
    runtime.dom.window.close();
}

function testSaveTargetsOriginalProfileAndReportsFailure() {
    const runtime = makeRuntime({settingsByProfile:{chatgpt:{speechRate:1,extra:'keep'},local:{speechRate:2}}});
    const {window,syncStore} = runtime;
    const sync = window.chrome.storage.sync;
    const field = name => window.document.getElementById(name);
    let pending;
    const get = sync.get;
    sync.get = (query,done) => {
        if (query) pending=()=>get(query,done);
        else get(query,done);
    };
    field('speechRate').value='3';
    field('speechRate').dispatchEvent(new window.Event('input'));
    field('settingsProfile').value='local';
    field('settingsProfile').dispatchEvent(new window.Event('change'));
    field('speechRate').value='2.5';
    field('saveBtn').click();
    pending();
    pending();
    assert.strictEqual(syncStore.settingsByProfile.chatgpt.speechRate,3);
    assert.strictEqual(syncStore.settingsByProfile.chatgpt.extra,'keep');
    assert.strictEqual(syncStore.settingsByProfile.local.speechRate,2.5);
    sync.get = get;
    sync.set = (_,done) => {
        window.chrome.runtime.lastError={message:'synthetic write failure'};
        done();
        delete window.chrome.runtime.lastError;
    };
    field('speechRate').value='3.5';
    field('saveBtn').click();
    assert.match(field('saveBtn').textContent,/fail|error|retry/i);
    runtime.dom.window.close();
}

function testNewerEditBeforeOlderWriteCompletionNeverFlashesSaved() {
    const runtime = makeRuntime({settingsByProfile:{chatgpt:{speechRate:1}}});
    const {window,syncStore} = runtime;
    const field = n => window.document.getElementById(n);
    const btn = field('saveBtn');
    const held = [];
    window.chrome.storage.sync.set = (items,done) => held.push({items,done});
    const edit = v => { field('speechRate').value = v;
        field('speechRate').dispatchEvent(new window.Event('input')); btn.click(); };
    edit('2'); edit('3');
    assert.strictEqual(held.length,1);
    assert.doesNotMatch(btn.textContent,/saved/i);
    Object.assign(syncStore.settingsByProfile.chatgpt,held[0].items.settingsByProfile.chatgpt);
    held[0].done();
    assert.strictEqual(held.length,2);
    assert.doesNotMatch(btn.textContent,/saved/i);
    Object.assign(syncStore.settingsByProfile.chatgpt,held[1].items.settingsByProfile.chatgpt);
    held[1].done();
    assert.strictEqual(syncStore.settingsByProfile.chatgpt.speechRate,3);
    assert.strictEqual(btn.textContent,'Saved');
    runtime.dom.window.close();
}

async function testFailedDraftSurvivesProfileSwitch() {
    const runtime = makeRuntime({settingsByProfile:{chatgpt:{speechRate:1},local:{speechRate:2}}});
    const {window, syncStore} = runtime;
    const sync = window.chrome.storage.sync;
    const set = sync.set;
    const field = id => window.document.getElementById(id);
    const choose = value => {
        field('settingsProfile').value = value;
        field('settingsProfile').dispatchEvent(new window.Event('change'));
    };
    sync.set = (_,done) => {
        window.chrome.runtime.lastError = {message:'QUOTA_BYTES synthetic'};
        done();
        delete window.chrome.runtime.lastError;
    };
    field('speechRate').value = '3';
    field('speechRate').dispatchEvent(new window.Event('input'));
    choose('local');
    assert.equal(field('speechRate').value, '2');
    choose('chatgpt');
    assert.equal(field('speechRate').value, '3', 'quota failure discarded the unsaved rate');
    assert.match(field('saveBtn').textContent,/retry/i);
    assert.equal(syncStore.settingsByProfile.chatgpt.speechRate,1);
    sync.set = set;
    field('saveBtn').click();
    assert.equal(syncStore.settingsByProfile.chatgpt.speechRate,3);
    assert.equal(syncStore.settingsByProfile.local.speechRate,2);
    window.close();
}

function testOptionsInventory() {
    const {runInNewContext} = require('node:vm');
    const doc = new JSDOM(html).window.document;
    const inventory = fs.readFileSync(path.join(repoRoot, 'docs/plans/tts-options-inventory.md'), 'utf8');
    const tables = inventory.split('## Browser and helper')[0].split('\n')
        .filter(line => /^\| [a-z]/.test(line)).map(line => line.split('|').slice(1,-1).map(s => s.trim()));
    assert.equal(new Set(tables.map(row => row[0])).size, 85);
    const worker = fs.readFileSync(path.join(repoRoot, 'edge-extension/background.js'),'utf8');
    const sites = ['chatgpt','local','file'];
    function defaults(source, end) {
        const start = source.indexOf('const BASE_DEFAULT_SETTINGS');
        const declarations = source.slice(start, source.indexOf(end, start));
        return runInNewContext(declarations + '\nPROFILE_DEFAULT_SETTINGS', {
            PROFILE_CHATGPT: sites[0], PROFILE_LOCAL: sites[1], PROFILE_FILE: sites[2], PROFILE_OTHER: 'other'
        });
    }
    const install = defaults(worker, 'function getProfileFromUrl');
    const reset = defaults(optionsSource,'const elements =');
    const actions = runInNewContext(optionsSource.slice(optionsSource.indexOf('const hotkeyFields'),
        optionsSource.indexOf('let availableVoices')) + '\nhotkeyFields');
    function describe(source, key) {
        const [chat, local, file] = sites.map(site => JSON.stringify(key.split('.')
            .reduce((v,k) => v?.[k], source[site])) ?? '—');
        assert.equal(local,file);
        return chat === local ? chat : chat + ' / ' + local;
    }
    for (const [id, key, initial, fallback] of tables) {
        assert.equal(doc.querySelectorAll('#'+id).length,1,id);
        if (!initial) continue;
        assert.equal(describe(install,key),initial,id);
        assert.equal(describe(reset,key),fallback,id);
        if (key.startsWith('hotkeys.')) assert.equal(actions[key.slice(8)],id);
    }
    for (const box of doc.querySelectorAll('input[type=checkbox]')) {
        assert.ok(box.parentElement === box.labels[0] && box.nextElementSibling?.textContent, box.id);
    }
}

function testExpandedSettingsSearch() {
    const {window} = makeRuntime();
    const el = id => window.document.getElementById(id);
    const search = term => {
        el('settingsSearch').value = term;
        el('settingsSearch').dispatchEvent(new window.Event('input'));
    };
    assert.equal(window.document.querySelectorAll('details').length,0);
    const key = (opts) => {
        const e = new window.KeyboardEvent('keydown',{key:'f',bubbles:true,cancelable:true,...opts});
        el('speechRate').dispatchEvent(e);
        return e.defaultPrevented;
    };
    search('loop');
    assert.equal(key({ctrlKey:true,shiftKey:true}),false);
    assert.equal(key({ctrlKey:true}),true);
    assert.equal(window.document.activeElement,el('settingsSearch'));
    assert.equal(el('settingsSearch').selectionEnd,4);
    assert.equal(el('loopOnEnd').closest('.field').hidden,false);
    search('keyboard speed');
    assert.equal(el('hotkeySpeedUp').closest('.field').hidden,false);
    search('no such option');
    assert.equal(el('noResults').hidden,false);
    el('noResults').querySelector('button').click();
    assert.equal(el('hotkeyLoopToggle').closest('.more').hidden,false);
    assert.equal(el('autoReadStableMs').closest('.more').hidden,false);
    assert.equal(window.__TTSProfile.getProfileFromUrl('https://reader.example/c/1'),'other');
    assert.equal(window.__TTSProfile.getProfileDefaults('other').globalPasteEnabled,false);
    assert.equal(window.__TTSProfile.getProfileDefaults('other').regularAutoSend,false);
    assert.equal(window.document.activeElement,el('settingsSearch'));
    assert.equal(window.document.querySelectorAll('.card[hidden]').length,0);
    window.close();
}

async function testFailuresAndStaleCallbacks() {
    const r = makeRuntime({settingsByProfile:{chatgpt:{speechRate:1}}});
    const {window, syncStore} = r;
    const field = key => window.document.getElementById(key);
    const btn = field('saveBtn');
    const {checked} = window.__TTSProfile;
    for (const fail of [
        () => { throw new Error('unavailable'); },
        () => Promise.reject(new Error('quota')),
        cb => {
            window.chrome.runtime.lastError = {message:'quota'};
            cb();
            delete window.chrome.runtime.lastError;
            return Promise.reject(new Error('secondary'));
        }
    ]) {
        const calls = [];
        checked(fail, ok => calls.push(ok));
        await new Promise(resolve => setImmediate(resolve));
        assert.deepStrictEqual(calls,[false]);
    }
    const send = window.chrome.runtime.sendMessage;
    const held = [];
    window.chrome.runtime.sendMessage = (request, done) => held.push({request, done});
    for (const value of ['2','3']) {
        field('speechRate').value = value;
        field('speechRate').dispatchEvent(new window.Event('input'));
        btn.click();
    }
    held[1].done({ok:false});
    held[0].done({ok:true});
    r.broadcast();
    assert.equal(field('speechRate').value,'3');
    assert.match(btn.textContent,/failed/);
    const auto = field('autoRead');
    auto.checked = !auto.checked;
    btn.click();
    assert.deepStrictEqual(Object.keys(held[2].request.patches.chatgpt),['autoRead']);
    held[2].done({ok:true});
    assert.doesNotMatch(btn.textContent,/Saved/);
    held[3].done({ok:false});
    window.chrome.runtime.sendMessage = send;
    btn.click();
    assert.equal(syncStore.settingsByProfile.chatgpt.speechRate,3);
    const sync = window.chrome.storage.sync;
    const set = sync.set;
    sync.set = () => Promise.reject(new Error('quota'));
    await importText(r, JSON.stringify({format:'tts-settings',settingsByProfile:{chatgpt:{speechRate:4}}}));
    assert.match(btn.textContent,/Import failed.*Retry/);
    assert.equal(syncStore.settingsByProfile.chatgpt.speechRate,3);
    sync.set = set;
    btn.click();
    assert.equal(syncStore.settingsByProfile.chatgpt.speechRate,4);
    window.close();
}

(async () => {
    testOptionsInventory();
    testExpandedSettingsSearch();
    await testFailuresAndStaleCallbacks();
    testNewerEditBeforeOlderWriteCompletionNeverFlashesSaved();
    await testFailedDraftSurvivesProfileSwitch();
    testSaveTargetsOriginalProfileAndReportsFailure();
    await testExportPayloadShape();
    await testImportFiltersAndMerges();
    await testMalformedImportLeavesStorageUntouched();
    console.log('options settings transfer tests passed');
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
