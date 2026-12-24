// Session-only diagnostics. Never spread messages, URLs or user content into a row.
const SPEECH_OPS = new Set(["connected","disconnected","manual","ready","duplicate","queued","interrupted","grant","yield","heartbeat","stopped","start","end","cancel"]);
const SPEECH_KINDS = new Set(["alert","read"]);
const SPEECH_BACKENDS = new Set(["server","browser","chime"]);
const SPEECH_ROW_CAP = 100;        // retained diagnostic rows
const SPEECH_ALIAS_CAP = 64;       // entries per alias map
const speechRows = [];
const speechAliasMaps = [new Map(), new Map(), new Map()]; // profile, grant, tab
const speechOrdinals = [0, 0, 0];

function speechAlias(slot, key) {
  const m = speechAliasMaps[slot];
  if (m.has(key)) return m.get(key);
  if (m.size >= SPEECH_ALIAS_CAP) m.delete(m.keys().next().value); // evict oldest insertion
  const v = ["p","g","t"][slot] + speechOrdinals[slot]++;
  m.set(key, v);
  return v;
}

export function recordSpeechEvent(op, peer, grant, backend) {
  if (typeof op !== "string" || !SPEECH_OPS.has(op)) return null; // discard invalid event names
  const p = peer && typeof peer === "object" ? peer : {};
  const g = grant && typeof grant === "object" ? grant : {};
  const profile = typeof p.profile === "string" && p.profile !== "" ? speechAlias(0, p.profile) : null;
  const tab = profile && Number.isInteger(p.tab) ? speechAlias(2, profile+'-'+p.tab) : null;
  const rawTok = typeof g.token === "string" && g.token !== "" ? g.token : null;
  const token = rawTok === null ? null : speechAlias(1, rawTok);
  const kind = SPEECH_KINDS.has(g.kind) ? g.kind : null;
  const be = SPEECH_BACKENDS.has(backend) ? backend : null;
  const rec = { ts: Date.now(), op, profile, tab, token, kind, backend: be };
  speechRows.push(rec);
  if (speechRows.length > SPEECH_ROW_CAP) speechRows.shift();
  return { ...rec }; // caller-safe copy; stored row is never exposed
}

export function speechEvents() {
  return speechRows.map(r => ({ ...r }));
}

export function clearSpeechEvents() {
  speechRows.length = 0;
  for (const aliases of speechAliasMaps) aliases.clear();
  speechOrdinals.fill(0);
}
