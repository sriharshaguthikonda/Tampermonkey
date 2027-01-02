'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const tick = () => new Promise(resolve => setImmediate(resolve));
const noop = () => {};
const reverb = { ok: true, reverb: true, encoded: true, submittedSpeed: 1, pcmBase64: 'UklGRg==' };

function fixture(precache = true) {
    const r = {};
    const requests = [], audio = [], highlights = [], revoked = [], events = [];
    const frames = new Map();
    let id = 0;
    class Audio {
        constructor() {
            this.paused = true;
            this.duration = 4;
            this.currentTime = 0;
            audio.push(this);
        }
        set src(url) {
            this.url = url;
            this.playbackRate = this.defaultPlaybackRate ?? 1;
        }
        async play() {
            if (r.rejectPlayback) throw Error('Playback blocked');
            this.paused = false;
            if (r.pendingStart) return new Promise((resolve, reject) => {
                this.abort = () => reject(new DOMException('Paused', 'AbortError'));
            });
            this.onplaying?.();
        }
        pause() {
            this.paused = true;
            this.abort?.();
        }
        removeAttribute(name) {
            assert.equal(name, 'src');
            this.url = null;
        }
        load() {}
    }
    const env = {
        window: { __TTSNS: { helpers: {}, TTSReader: r } },
        location: { pathname: '/test' }, performance, atob, Blob, Audio,
        console: { ...console, warn: noop }, setTimeout, clearTimeout,
        URL: {
            createObjectURL(blob) {
                assert.equal(blob.type, 'audio/wav');
                return 'blob:' + ++id;
            },
            revokeObjectURL: url => revoked.push(url)
        },
        requestAnimationFrame(callback) {
            frames.set(++id, callback);
            return id;
        },
        cancelAnimationFrame: key => frames.delete(key)
    };
    for (const file of ['30-media-boost', '35-server-tts', '70-auto-read', '80-flow']) {
        vm.runInNewContext(fs.readFileSync('edge-extension/modules/' + file + '.js', 'utf8'), env);
    }
    const voiceURI = 'server:custom/fixture/0';
    const sentences = ['One two three.', 'Four five.', 'Six.'].map((text, i) => ({
        text, startOffset: [7, 22, 33][i]
    }));
    const state = { playbackSessionId: 1, paragraphIndex: 0, sentences };
    Object.assign(r, {
        CONFIG: { VOICE_URI: voiceURI, SPEECH_RATE: 5, SERVER_PRECACHE_MODE: precache },
        serverVoices: [{ voiceURI, reverb: true }],
        playbackSessionId: 1, continuousReadingActive: true, serverPlaybackState: state,
        paragraphsList: [{ element: { isConnected: true }, text: 'Start. One two three. Four five. Six.' }],
        currentParagraphIndex: 0, speechSynthesis: {}, audioContexts: new Map(),
        queuedParagraphs: new Set(), queuedStartOffsets: new Map(), chunkedParagraphState: new Map(),
        interruptedRetryAttempts: new Set(), serverSentenceRequestIds: new Map(),
        serverSentenceAudioCache: new Map(), serverSentenceAudioInflight: new Map(),
        serverPreparedAudioElements: new Map(),
        advancePlaybackSession() { this.playbackSessionId++; },
        getSelectedServerVoiceId: () => 'custom/fixture/0', normalizeServerBaseUrl: () => '/local',
        getSafeServerSpeed: () => 2, normalizeTextForServerTts: text => text,
        coordinated: () => false,
        async sendRuntimeMessageAsync(message) {
            requests.push(message);
            return reverb;
        },
        updateDiagnosticsPanel: noop, clearPrewrappedParagraphs: noop, flushPendingReverts: noop,
        revertParagraph: noop, hidePointerArrow: noop, stopAutoScroll: noop, updateProgressPanel: noop,
        releasePlaybackLock: noop, showNotification: noop, logPlaybackGuardEvent: noop,
        handleMediaElements: noop,
        highlightWordByCharIndex: index => highlights.push(index),
        onServerParagraphComplete: () => events.push('done'),
        ensureServerAudioGraph: assert.fail, scheduleNextSentence: assert.fail,
        scheduleServerWordHighlights: assert.fail
    });
    return { r, state, requests, audio, highlights, frames, revoked, events };
}

async function progression() {
    const { r, state, requests, audio, highlights, frames, revoked, events } = fixture();
    await r.playServerSentence(state, 0);
    await tick();
    assert.deepEqual(requests.map(m => m.text), ['One two three.', 'Four five.']);
    assert.equal(requests[0].speed, 2);
    assert.equal(audio.length, 1);
    const first = audio[0];
    assert.equal(first.playbackRate, 2.25);
    assert.equal(first.preservesPitch, true);
    assert.match(r.lastRateLabel, /5× requested · 2.25× playback · 1× synthesis/);
    assert.equal(first.volume, 0.9);
    r.setVolumeBoostLevel(0.4, true);
    r.setVolumeBoostEnabled(true, true);
    assert.equal(first.volume, 0.4);
    r.setVolumeBoostLevel(0.6, true);
    assert.equal(first.volume, 0.6);
    first.currentTime = 1.3;
    first.ontimeupdate();
    assert.deepEqual(highlights, [7, 11]);
    r.pauseResumeTTS();
    await tick();
    assert.equal(r.isServerAudioPaused(), true);
    assert.equal(r.isPaused, true);
    first.currentTime = 2.6;
    first.ontimeupdate();
    assert.deepEqual(highlights, [7, 11]);
    r.pauseResumeTTS();
    await tick();
    assert.equal(r.isServerAudioPlaying(), true);
    assert.equal(r.isPaused, false);
    first.ontimeupdate();
    assert.deepEqual(highlights, [7, 11, 15]);
    const ended = first.onended;
    ended();
    ended();
    await tick();
    assert.equal(audio.length, 2);
    assert.equal(requests.length, 3);
    assert.equal(first.url, null);
    assert.equal(revoked.length, 1);
    assert.equal(r.serverSentenceAudioCache.size, 1);
    audio[1].onended();
    await tick();
    audio[2].onended();
    assert.deepEqual(events, ['done']);
    assert.equal(frames.size, 0);
    assert.equal(revoked.length, 3);
    assert.equal(r.serverSentenceAudioCache.size, 0);
}

async function interruption() {
    const { r, state, requests, audio, frames, highlights, revoked } = fixture(false);
    await r.playServerSentence(state, 0);
    assert.equal(requests.length, 1);
    const { onended, ontimeupdate } = audio[0];
    r.pauseResumeTTS();
    await tick();
    r.stopTTS(false);
    onended();
    ontimeupdate();
    await tick();
    assert.equal(r.isServerAudioPlaybackAvailable(), false);
    assert.equal(frames.size, 0);
    assert.equal(revoked.length, 1);
    assert.equal(requests.length, 1);
    assert.deepEqual(highlights, [7]);
    assert.equal(audio[0].paused, true);
    assert.equal(audio[0].url, null);
}

async function loading() {
    const { r, state, requests, audio, revoked } = fixture();
    r.serverVoices = [];
    r.pendingStart = true;
    const pending = r.playServerSentence(state, 0);
    await tick();
    assert.equal(requests.length, 1, 'wait for a trusted response before lookahead');
    r.pauseResumeTTS();
    await pending;
    assert.equal(r.isPaused, true);
    assert.equal(r.serverRetry, undefined);
    r.pendingStart = false;
    r.pauseResumeTTS();
    await tick();
    assert.equal(requests.length, 2);
    assert.equal(r.isServerAudioPlaying(), true);
    r.stopTTS(false);
    assert.equal(revoked.length, 1);

    const stale = fixture();
    let finish;
    stale.r.sendRuntimeMessageAsync = message => {
        stale.requests.push(message);
        return new Promise(resolve => { finish = resolve; });
    };
    const loading = stale.r.playServerSentence(stale.state, 0);
    const complete = finish;
    stale.r.stopTTS(false);
    assert.equal(stale.requests[1].action, 'cancelServerTtsRequest');
    assert.equal(stale.requests[1].requestId, stale.requests[0].requestId);
    complete(reverb);
    await loading;
    assert.equal(stale.audio.length, 0);
    assert.equal(stale.r.serverSentenceAudioCache.size, 0);
}

async function coordination() {
    const { r, state, audio, events, revoked } = fixture();
    r.coordinated = () => true;
    r.channel = {
        allowed: () => true,
        audio: event => events.push(event),
        boundary: (paragraph, offset) => {
            events.push([paragraph, offset]);
            return true;
        },
        send: message => events.push(message.op),
        release: saved => events.push(saved.startCharIndex)
    };
    await r.playServerSentence(state, 0);
    audio[0].currentTime = 1.4;
    audio[0].ontimeupdate();
    assert.equal(r.channel.wordOffset, 11);
    r.pauseResumeTTS();
    r.stopTTS(false);
    assert.deepEqual(events, ['start', 'pause', 11]);
    assert.equal(revoked.length, 1);

    const another = fixture(false);
    another.r.coordinated = () => true;
    another.r.channel = r.channel;
    await another.r.playServerSentence(another.state, 0);
    another.audio[0].onended();
    assert.deepEqual(events.slice(-3), ['start', 'end', [0, 22]]);
    assert.equal(another.audio.length, 1);
}

async function failuresAndSingle() {
    const { r, state, audio, revoked } = fixture(false);
    r.rejectPlayback = true;
    await r.playServerSentence(state, 0);
    assert.equal(r.serverRetry.startCharIndex, 7);
    assert.equal(revoked.length, 1);
    assert.equal(audio[0].paused, true);
    const single = fixture(false);
    single.r.CONFIG.SPEECH_RATE = 0.2;
    let completed = 0;
    await single.r.playServerSingleUtterance('Hello.', () => completed++);
    assert.equal(single.audio[0].playbackRate, 0.5);
    const ended = single.audio[0].onended;
    ended();
    ended();
    assert.equal(completed, 1);
    assert.equal(single.revoked.length, 1);
    const bad = fixture(false);
    await bad.r.playServerSentence(bad.state, 0);
    bad.audio[0].onerror();
    assert.equal(bad.r.serverRetry.startCharIndex, 7);
    assert.equal(bad.revoked.length, 1);
    for (const response of [
        { ...reverb, reverb: false }, { ...reverb, encoded: false }, { ...reverb, submittedSpeed: 2 }
    ]) assert.equal(bad.r.isReverbServerResponse(response), false);
}

async function main() {
    await progression();
    await interruption();
    await loading();
    await coordination();
    await failuresAndSingle();
    console.log('PASS Reverb playback rate, media clock, lookahead, pause, stop, coordination and cleanup');
}
main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
