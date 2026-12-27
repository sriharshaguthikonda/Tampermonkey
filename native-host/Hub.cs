using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Linq;
using System.Diagnostics;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

// One actor for this Windows user/session. Only opaque references reach disk.
public class Item {
    public string id, profile, doc, status;
    public int tab, paragraph, offset;
    public bool auto, notify, again, loop, manual, failed;
    [ScriptIgnore] public string title;
}

public class State {
    public string mode = "continue", alert = "chime", token, kind, pendingId, yieldReason;
    public int quietFrom = 1320, quietUntil = 420;
    public bool quietEnabled, mute;
    public bool paused, blocked, resume = true;
    public int words = 20;
    public Item active;
    public List<Item> items = new List<Item>();
    public List<string> seen = new List<string>();
    public List<string> commands = new List<string>();
}

public class Message {
    public int quietFrom = 1320, quietUntil = 420;
    public bool quietEnabled, mute;
    public string op, id, token, profile, doc, title, mode, alert, connection, request;
    public int v, tab, words, paragraph, offset;
    public bool auto, natural, loop, resume, unstarted, failed, partial, follow;
}

static partial class Hub {
    static readonly object gate = new object();
    static readonly Dictionary<Action<string>, string> clients = new Dictionary<Action<string>, string>();
    static readonly Dictionary<string,string> documents = new Dictionary<string,string>();
    static readonly List<Action> outbound = new List<Action>();
    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 524288, RecursionLimit = 12 };
    static readonly string epoch = Id();
    static readonly Stopwatch lease = new Stopwatch();
    static int seq;
#if TEST
    static readonly string file = Path.Combine(Path.GetDirectoryName(typeof(Program).Assembly.Location),"session.json");
#else
    static readonly string file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "TTSReader", "session-" + Process.GetCurrentProcess().SessionId + Program.Suffix + ".json");
#endif
    static readonly State s = Restore();

    static State Restore() {
        if (!File.Exists(file)) return new State();
        var state = json.Deserialize<State>(File.ReadAllText(file));
        if (state.active != null) {
            state.active = state.items.Single(i => i.id == state.active.id);
            state.blocked = true;
        }
        // A fresh process has no confirmed document for a suspended loop.
        foreach (var i in state.items.Where(x => x.status=="parked")) i.status="interrupted";
        return state;
    }

    static void Save() {
        Directory.CreateDirectory(Path.GetDirectoryName(file));
        string tmp = file + ".tmp";
        File.WriteAllText(tmp, json.Serialize(s), new UTF8Encoding(false));
        if (File.Exists(file)) File.Replace(tmp, file, null);
        else File.Move(tmp, file);
    }

    static string Id() { return Guid.NewGuid().ToString("N"); }
    static bool Valid(string x) { return x != null && Regex.IsMatch(x, @"\A[a-zA-Z0-9_-]{8,96}\z"); }
    static string Address(string profile, int tab) { return profile + ":" + tab; }
    static bool Online(Item i) {
        string doc;
        return i != null && documents.TryGetValue(Address(i.profile,i.tab),out doc) && doc == i.doc;
    }

    // Commit ownership before publishing commands. Never grant on a failed write.
    static void Send(Item i, string op, string when) {
        var target = clients.FirstOrDefault(p => p.Value == i.profile).Key;
        if (target == null) return;
        string body = json.Serialize(new {v=1, epoch, seq=++seq, op, when, s.token, s.kind, item=i, s.alert, s.words, leaseMs=90000});
        outbound.Add(() => target(body));
    }

    static object View(Item i) {
        if (i == null) return null;
        return new {i.id, i.profile, i.tab, i.status, i.failed, online=Online(i), label=i.title ?? ("Tab " + i.tab)};
    }

    static void Publish() {
        Save();
        var packet = json.Serialize(new {v=1, op="state", epoch, seq=++seq,
            state=new {s.mode, s.alert, s.words, s.resume, s.paused, s.blocked, s.kind,
            s.quietFrom, s.quietUntil, s.quietEnabled, s.mute,
            active=View(s.active), items=s.items.Select(View).ToArray()}});
        var work = outbound.ToArray();
        outbound.Clear();
        foreach (var send in work) send();
        foreach (var send in clients.Keys.ToArray()) send(packet);
    }

    // A suspended tab cannot prove it has stopped. Expiration asks for a
    // cancellation and fences the grant until the exact token comes back.
    internal static void CheckLease() {
        lock (gate) {
#if SHORT_LEASE
            const double maxSilence = 2;
#else
            const double maxSilence = 90;
#endif
            if (s.active == null || s.blocked || lease.Elapsed.TotalSeconds < maxSilence) return;
            s.blocked = true;
            Send(s.active,"yield","now");
            Publish();
        }
    }

    static void Lost(string profile, int tab) {
        if (tab > 0) documents.Remove(Address(profile,tab));
        else foreach (var key in documents.Keys.Where(k => k.StartsWith(profile+":")).ToArray()) documents.Remove(key);
        if (s.active != null && !Online(s.active)) s.blocked = true;
        if (s.items.Any(x=>x.status=="parked" && !Online(x))) CancelReturn();
    }

    internal static void Drop(Action<string> send) {
        lock (gate) {
            string profile;
            if (!clients.TryGetValue(send,out profile)) return;
            clients.Remove(send);
            Lost(profile,0);
            Publish();
        }
    }

    internal static void Input(Action<string> send, string data) {
        lock (gate) {
            Message m;
            try { m=json.Deserialize<Message>(data); } catch { return; }
            if (m == null || m.v != 1) { send("{\"op\":\"version\"}"); return; }
            string p;
            if (!clients.TryGetValue(send,out p)) {
                if (m.op != "hello" || !Valid(m.profile) || !Valid(m.connection)) return;
                if (clients.ContainsValue(m.profile)) { send("{\"op\":\"duplicate\"}"); return; }
                clients.Add(send,m.profile);
                Publish();
                return;
            }
            string addr=Address(p,m.tab);
            bool tab = m.tab>0 && Valid(m.doc);
            bool known = tab && documents.ContainsKey(addr) && documents[addr]==m.doc;
            var item=s.items.FirstOrDefault(i => i.id==m.id);
            if (m.request!=null) {
                if (!Valid(m.request)) return;
                string key=p+":"+m.request;
                if (s.commands.Contains(key)) return;
                s.commands.Add(key);
                if (s.commands.Count>256) s.commands.RemoveAt(0);
            }
            switch (m.op) {
                case "online":
                    if (!tab) return;
                    documents[addr]=m.doc;
                    if (s.items.Any(x=>x.status=="parked" && !Online(x))) CancelReturn();
                    if (s.active!=null && !Online(s.active)) s.blocked=true;
                    if (s.blocked && Online(s.active)) Send(s.active,"yield","now");
                    break;
                case "offline":
                    if (!known) return;
                    Lost(p,m.tab);
                    break;
                case "bind":
                    if (!known || item==null || item.profile!=p || item==s.active || Online(item)) return;
                    item.tab=m.tab; item.doc=m.doc; item.title=Title(m); break;
                case "manual":
                case "ready":
                    if (!known || !Valid(m.id)) return;
                    if (item!=null || s.seen.Contains(m.id)) {
                        send(json.Serialize(new {v=1,epoch,seq=++seq,op="alreadySeen",m.tab,m.doc,m.id}));
                        return;
                    }
                    bool follow = m.op=="ready" && m.auto && m.follow && !s.paused && !s.blocked &&
                        s.kind=="read" && s.active!=null && s.active.profile==p && s.active.tab==m.tab &&
                        s.active.doc==m.doc && s.pendingId==null && !s.items.Any(i=>i.status=="parked");
                    // Only start a growing answer when it can play here immediately.
                    // Other profiles get a single ready event once the reply is complete.
                    if (m.partial && (!m.auto || m.op!="ready" || s.blocked || s.paused ||
                        s.pendingId!=null || (s.active!=null && !follow))) return;
                    if (s.items.Count>=100) {
                        var old=s.items.FirstOrDefault(i=>i!=s.active && i.id!=s.pendingId && !i.again && i.status=="unread");
                        if (old==null) old=s.items.FirstOrDefault(i=>i!=s.active && i.id!=s.pendingId && i.status!="parked");
                        if (old==null) return;
                        s.items.Remove(old);
                    }
                    item=new Item {id=m.id,tab=m.tab,profile=p,doc=m.doc,title=Title(m),auto=m.auto,
                        manual=m.op=="manual",status="unread"};
                    s.items.Add(item); s.seen.Add(m.id);
                    if (s.seen.Count>512) s.seen.RemoveAt(0);
                    if (follow) {
                        s.pendingId=item.id;
                        Yield("follow","sentence");
                    } else if (m.op=="manual") Manual(item); else Ready(item);
                    break;
                case "heartbeat":
                    if (!known || s.active==null || m.token!=s.token || s.active.profile!=p ||
                        s.active.doc!=m.doc || s.active.tab!=m.tab || s.blocked) return;
                    lease.Restart();
                    send(json.Serialize(new {v=1,epoch,seq=++seq,op="renewed",m.tab,m.doc,m.token}));
                    return;
                case "stopped":
                    if (s.active==null || m.token!=s.token || s.active.profile!=p || s.active.doc!=m.doc || s.active.tab!=m.tab) return;
                    // The original document reconnected without ever seeing a
                    // persisted grant. It may acknowledge silence for itself only.
                    if (m.unstarted && (!known || !s.blocked || m.natural)) return;
                    var retry = m.unstarted && !m.failed && s.kind=="read" && s.yieldReason==null &&
                        s.pendingId==null && !s.paused ? s.active : null;
                    if (!m.unstarted) {
                        s.active.offset=Math.Max(0,m.offset);
                        s.active.paragraph=Math.Max(0,m.paragraph);
                        s.active.loop=m.loop;
                        if (s.kind=="read") s.active.failed=m.failed && !m.natural;
                    }
                    s.blocked=false;
                    // A failed read keeps its bookmark even if an alert or follow-up
                    // requested a handoff. Only explicit playback may retry it.
                    if (m.failed && !m.natural && s.kind=="read" && s.yieldReason!="skip")
                        s.yieldReason=null;
                    Finish(m.natural);
                    if (retry!=null) retry.again=true;
                    break;
                case "focus":
                    if (Online(item)) Send(item,"focus",null);
                    break;
                case "play": if (Online(item)) Manual(item); break;
                case "pause": Pause(false); break;
                case "stop": Pause(true); break;
                case "resume": s.paused=false; break;
                case "skip": Skip(); break;
                case "dismiss":
                    if (item==null || item==s.active) return;
                    if (item.id==s.pendingId) s.pendingId=null;
                    s.items.Remove(item);
                    break;
                case "settings":
                    if (!new[]{"continue","queue","interrupt"}.Contains(m.mode) ||
                        !new[]{"none","chime","name","preview","summary"}.Contains(m.alert)) return;
                    if (!ApplyQuiet(m)) return;
                    if (s.mode!=m.mode) CancelReturn();
                    s.mode=m.mode; s.alert=m.alert; s.resume=m.resume;
                    if (s.kind=="alert" && (s.alert=="none" || AlertsMuted())) Yield("mute","now");
                    foreach (var pending in s.items) {
                        if (m.alert=="none") pending.notify=false;
                        if ((m.mode!="queue" && pending.status=="queued") ||
                            (m.mode!="interrupt" && pending.status=="urgent")) pending.status="unread";
                    }
                    s.words=Math.Min(100,Math.Max(10,m.words)); break;
                case "confirmSilent":
                    // Explicit human recovery after a tab or browser died without an ACK.
                    if (!s.blocked || Online(s.active)) return;
                    s.blocked=false; s.paused=true; s.pendingId=null;
                    Finish(false); break;
                default: return;
            }
            Pump();
            Publish();
        }
    }

    static string Title(Message m) {
        return String.IsNullOrWhiteSpace(m.title) ? null : m.title.Substring(0,Math.Min(100,m.title.Length));
    }
}
