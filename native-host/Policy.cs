using System;
using System.Linq;

// All methods run under Hub.gate. Only Finish can retire a live grant.
static partial class Hub
{
    // Half-open local time interval. A later start crosses midnight.
    static bool QuietAt(int minutes)
    {
        if (!s.quietEnabled || s.quietFrom == s.quietUntil) return false;
        return s.quietFrom < s.quietUntil
            ? minutes >= s.quietFrom && minutes < s.quietUntil
            : minutes >= s.quietFrom || minutes < s.quietUntil;
    }

    static bool AlertsMuted()
    {
        DateTime now = DateTime.Now;
        return s.mute || QuietAt(now.Hour * 60 + now.Minute);
    }

    static bool ApplyQuiet(Message m)
    {
        if (m.quietFrom < 0 || m.quietFrom > 1439 || m.quietUntil < 0 || m.quietUntil > 1439) return false;
        if (m.quietEnabled && m.quietFrom == m.quietUntil) return false;
        s.quietEnabled = m.quietEnabled;
        s.quietFrom = m.quietFrom;
        s.quietUntil = m.quietUntil;
        s.mute = m.mute;
        return true;
    }

    static void Yield(string reason, string when)
    {
        if (s.active == null || s.blocked) return;
        if (s.yieldReason == reason || (s.yieldReason == "manual" && when != "now")) return;
        s.yieldReason = reason;
        Send(s.active, "yield", when);
    }

    static void Ready(Item i)
    {
        if (s.paused) return;
        // Choosing queue or interrupt explicitly opts into automatic reading.
        if (s.active == null && (i.auto || s.mode != "continue")) {
            i.status = "queued";
            return;
        }
        if (s.mode == "interrupt" && s.pendingId == null) {
            foreach (var waiting in s.items.Where(x => x.status == "urgent")) waiting.status = "unread";
            i.status = "urgent";
            if (s.kind == "read") Yield("interrupt", "sentence");
            return;
        }
        if (s.mode == "queue") i.status = "queued";

        // Several completions during the same sentence need just one chime.
        i.notify = !AlertsMuted() && s.alert != "none" && !(s.alert == "chime" &&
            (s.kind == "alert" || s.items.Any(x => x.notify)));
        if (s.kind != "read" || s.pendingId != null) return;
        if (i.notify && s.yieldReason != "interrupt") Yield("alert","sentence");
        else if (i.status == "queued" && s.yieldReason == null) Yield("loop","loop");
    }

    static void CancelReturn()
    {
        foreach (var i in s.items.Where(x => x.status == "parked")) {
            i.status = "interrupted";
            i.again = false;
        }
    }

    static void Manual(Item i)
    {
        CancelReturn();
        if (i == s.active && s.kind == "read") return;
        s.paused = false;
        s.pendingId = i.id;
        i.notify = false;
        foreach (var entry in s.items) {
            entry.again = false;
            if (entry.status == "urgent") entry.status = "unread";
        }
        if (s.active != null) Yield("manual","now");
    }

    static void Finish(bool natural)
    {
        Item old = s.active;
        string reason = s.yieldReason;
        s.active = null;
        s.token = s.kind = s.yieldReason = null;
        if (old.status != "playing") return; // An alert does not consume the reply.
        // The reader supplied the start position of its next pass. A parked
        // loop ranks behind the entire queue, including later arrivals.
        if (natural && old.loop && reason == "loop" && s.mode == "queue" && Online(old)
            && !s.items.Any(x => x.status == "parked")
            && s.items.Any(x => x.status == "queued" && Online(x))) {
            old.again = false;
            old.status = "parked";
            return;
        }
        if (natural || reason == "skip" || reason == "follow") {
            s.items.Remove(old);
            return;
        }
        old.status = "interrupted";
        old.again = reason == "alert" || reason == "pause" || (reason == "interrupt" && s.resume);
    }

    static void Pause(bool stop)
    {
        if (stop) CancelReturn();
        s.paused = true;
        s.pendingId = null;
        foreach (var i in s.items) {
            i.notify = false;
            if (stop) {
                i.again = false;
                if (i.status == "queued" || i.status == "urgent") i.status = "unread";
            }
        }
        Yield(stop ? "stop" : "pause","now");
    }

    static void Skip()
    {
        CancelReturn();
        if (s.active != null) Yield("skip","now");
    }

    static void Grant(Item i, string kind)
    {
        if (s.active != null || !Online(i) || s.paused || s.blocked) return;
        s.token = Id();
        lease.Restart();
        s.active = i;
        s.kind = kind;
        i.notify = false;
        if (kind == "read") {
            // A new seek replaces this document's manual bookmark only. Replies
            // from that same tab keep their own identity and unread status.
            if (i.manual) s.items.RemoveAll(x => x != i && x.manual &&
                x.profile==i.profile && x.doc==i.doc && x.tab==i.tab);
            i.again = false;
            i.failed = false;
            i.status = "playing";
        }
        Send(i,"grant",null);
        if (kind != "read") return;
        if (s.items.Any(x => x.notify && Online(x))) Yield("alert","sentence");
        else if (s.items.Any(x => (x.status=="queued" || x.status=="parked") && Online(x))) Yield("loop","loop");
    }

    static void Pump()
    {
        // Do not replay a backlog of alerts when quiet hours end.
        if (AlertsMuted()) foreach (var item in s.items) item.notify=false;
        if (s.paused || s.blocked || s.active != null) return;
        Item next = s.items.FirstOrDefault(x => x.id == s.pendingId && Online(x));
        s.pendingId = null;
        next = next ?? s.items.LastOrDefault(x => x.status == "urgent" && Online(x));
        var read = s.items.LastOrDefault(x => x.again && Online(x))
            ?? s.items.FirstOrDefault(x => x.status == "queued" && Online(x))
            ?? s.items.FirstOrDefault(x => x.status == "parked" && Online(x));
        var alert = s.items.FirstOrDefault(x => x.notify && x != read && Online(x));
        if (next == null && alert != null) Grant(alert, "alert");
        else if (next != null || read != null) Grant(next ?? read, "read");
    }
}
