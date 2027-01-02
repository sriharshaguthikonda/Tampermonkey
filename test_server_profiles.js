'use strict';
const assert = require('node:assert/strict');
require('./edge-extension/server-profiles.js');
const S = globalThis.TTSServers;

for (const url of ['https://u:p@localhost/tts','https://localhost/tts#f','https://localhost/tts?a=1',
    'https://*/tts','file:///test','ftp://localhost/tts','http://example.com/tts','localhost/tts',
    'http://localhost.test/tts','https://*.example.com/','https://%2A.example.com/']) {
    assert.throws(() => S.endpoint(url), undefined, url);
}
assert.equal(S.endpoint('https://EXAMPLE.org:443/tts'),'https://example.org/tts');
assert.equal(S.endpoint('http://127.0.0.1:5000/tts'),'http://127.0.0.1:5000/tts');
assert.deepEqual(S.permission('https://example.org:8333/tts'), {origins:['https://example.org/*']});
const tpl = '{"input":{"text":"$text"},"opts":{"voice":"$voice","model":"$model","sp":"$speed","ls":"$lengthScale"},"literals":["$text ","x$text","$TEXT"]}';
const r = S.body(tpl, {text:'$model $speed', model:'m1', voice:'v1', speed:0.5});
assert.deepEqual(r.input,{text:'$model $speed'});
assert.deepEqual(r.opts,{voice:'v1',model:'m1',sp:0.5,ls:2});
assert.deepEqual(r.literals,['$text ','x$text','$TEXT']);
const text = '"}, "add":true, "x":"$voice\n\\';
assert.deepEqual(S.body('{"t":"$text"}',{text}),{t:text});
assert.throws(() => S.body('{"t":"$text"}',{}));
for (const bad of ['{}','[]','["$text"]','{"t":"prefix $text"}','{bad json']) {
    assert.throws(() => S.body(bad,{text:'x'}));
}
assert.deepEqual(S.voices(['a','b','a']),['a','b']);
assert.deepEqual(S.voices([{id:'a'},{voice_id:'v2'},{voice_id:'a'}]),['a','v2']);
assert.deepEqual(S.voices({voices:['x','y']}),['x','y']);
assert.deepEqual(S.voices({data:[{id:'d1'},{voice_id:'d2'}]}),['d1','d2']);
assert.deepEqual(S.voices({'en_US-lessac-medium':{quality:'HIGH'},'en_US-ryan':{}}),['en_US-lessac-medium','en_US-ryan']);
assert.deepEqual(S.voices(['a',5,null,{id:'b'},{name:'c'}]),['a','b','c']);
for (const invalid of ['a,b',{voices:'a'},{},null]) assert.deepEqual(S.voices(invalid),[]);

const calls = [];
global.chrome = {permissions:{contains:async spec => spec.origins[0] === 'https://speech.example/*'}};
global.fetch = async (url, config) => {
    calls.push({url, ...config, body:JSON.parse(config.body)});
    if (url.includes('bad-reply')) return Response.json({audioUrl:'https://untrusted.example'});
    if (url.endsWith('/truncated')) return new Response(new Uint8Array(4),{headers:{'X-Audio-Length':'6'}});
    if (url.endsWith('/wav')) return new Response(Buffer.from('RIFF0000WAVE'));
    if (url.includes('text:synthesize')) return Response.json({audioContent:'AQID'});
    return new Response(new Uint8Array([1,2,3,4]));
};
function make(preset, overrides = {}) {
    const p = S.presets[preset];
    return {preset, name:'Fixture', url:'https://speech.example:8443'+p.path, voices:['voice'],
        auth:p.auth || 'none', key:'fake', model:p.model, format:p.format || 'audio',
        list:p.list,template:JSON.stringify(p.body),...overrides};
}
async function contracts() {
    const signal = new AbortController().signal;
    const say = (record, voice='voice') => S.speak(record, voice, text, 2, signal);
    await assert.rejects(say(make('openai',{url:'https://other.example/'})),/Allow access/);
    await assert.rejects(say(make('eleven'),'..'));
    await assert.rejects(say(make('eleven'),'a/b'));
    await assert.rejects(say(make('google',{list:'https://other.example/voices'})));
    assert.equal(calls.length,0);
    assert.throws(() => S.validate(make('google',{key:undefined})),/API key/);
    assert.throws(() => S.validate(make('eleven',{voices:['ok','a/b']})),/one path segment/);
    await say(make('eleven'),'a b#?');
    assert.equal(calls[0].url,'https://speech.example:8443/v1/text-to-speech/a%20b%23%3F');
    assert.equal(calls[0].headers['xi-api-key'],'fake');
    assert.deepEqual(calls[0].body,{text,model_id:'eleven_multilingual_v2'});
    assert.equal(calls[0].credentials,'omit');
    assert.equal(calls[0].redirect,'error');
    assert.equal(calls[0].signal,signal);
    const json = await say(make('google'));
    assert.deepEqual([...json.bytes],[1,2,3]);
    assert.deepEqual(calls[1].body,{input:{text},voice:{languageCode:'en-US',name:'voice'},
        audioConfig:{audioEncoding:'MP3',speakingRate:2}});
    await assert.rejects(say(make('google',{url:'https://speech.example/bad-reply'})),/base64/);
    assert.equal(calls.length,3,'never follow an audio URL');
    await say(make('phonon'));
    assert.deepEqual(calls.at(-1).body,{input:text,voice:'voice',response_format:'wav'});
    const reverb = make('reverb', {url:S.presets.reverb.defaultUrl, auth:'none', key:'',
        voices:['en_female_narrator','en_male_narrator_1']});
    assert.equal(reverb.list, '');
    S.validate(reverb);
    const body = S.body(reverb.template, {text, model:reverb.model, voice:reverb.voices[0], speed:3});
    assert.deepEqual(body, {model:'reverb', input:text, voice:'en_female_narrator', speed:1, response_format:'wav'});
    for (const overrides of [
        {url:'https://speech.example/v1/audio/speech'}, {url:'http://localhost.test/v1/audio/speech'},
        {url:'http://user:pass@localhost/v1/audio/speech'}, {auth:'bearer',key:'secret'},
        {template:JSON.stringify({...S.presets.reverb.body,speed:'$speed'})},
        {template:JSON.stringify({...S.presets.reverb.body,response_format:'mp3'})}, {format:'pcm'}
    ]) assert.throws(() => S.validate({...reverb,...overrides}));
    assert.throws(() => S.validate(reverb, true), /voice path/);
    await say(make('kokoro'));
    assert.deepEqual(calls.at(-1).body,{input:text,model:'kokoro',voice:'voice',speed:2,response_format:'wav'});
    await say(make('piper'));
    assert.deepEqual(calls.at(-1).body,{text,voice:'voice',length_scale:.5});
    const raw = await say(make('reader',{format:'pcm',rate:22050}));
    assert.equal(raw.sampleRate,22050);
    assert.equal(raw.encoded,false);
    assert.deepEqual(calls.at(-1).body,{text,voice:'voice',speed:2,format:'pcm_24k_16bit'});
    for (const path of ['/truncated','/wav']) {
        await assert.rejects(say(make('reader',{url:'https://speech.example'+path,format:'pcm',rate:24000})),/Invalid PCM/);
    }
    console.log('PASS TTS server URL, placeholder, voice list, permission, preset and response contracts');
}
contracts().catch(error => {console.error(error);process.exitCode=1;});
