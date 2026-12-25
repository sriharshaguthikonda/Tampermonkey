using System;
using System.Diagnostics;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;

internal static partial class Transport
{
    static PipeSecurity PipeSecurity()
    {
        var sec = new PipeSecurity();
        sec.SetAccessRuleProtection(true, false);
        using (var current = WindowsIdentity.GetCurrent()) {
            sec.AddAccessRule(new PipeAccessRule(current.User, PipeAccessRights.FullControl, AccessControlType.Allow));
        }
        sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid,null),
            PipeAccessRights.FullControl, AccessControlType.Deny));
        return sec;
    }

    private static int Broker(string scope)
    {
        bool created;
        using (var mutex = new Mutex(true, "Local\\" + scope, out created)) {
            if (!created) return 0;
            int active = 0;
            object gate = new object();
#if TEST
            const int idleMs = 1200;
#else
            const int idleMs = 30000;
#endif
#if SHORT_LEASE
            const int checkMs = 200;
#else
            const int checkMs = 15000;
#endif
            // Only this accept loop may retire the broker. A wakeup from the
            // previous idle period cannot terminate a newly connected client.
            var clock = Stopwatch.StartNew();
            long deadline = idleMs;
            Action closed = () => {
                lock (gate) {
                    if (--active == 0) deadline = clock.ElapsedMilliseconds + idleMs;
                    Monitor.Pulse(gate);
                }
            };
            using (var watchdog = new Timer(_ => Hub.CheckLease(),null,checkMs,checkMs)) {
                while (true) {
                    var pipe = new NamedPipeServerStream(scope,PipeDirection.InOut,
                        NamedPipeServerStream.MaxAllowedServerInstances,PipeTransmissionMode.Byte,
                        PipeOptions.Asynchronous,4096,4096,PipeSecurity());
                    var accept = pipe.BeginWaitForConnection(_ => {
                        lock (gate) Monitor.Pulse(gate);
                    },null);
                    lock (gate) {
                        while (!accept.IsCompleted) {
                            if (active > 0) Monitor.Wait(gate);
                            else {
                                long remaining = deadline - clock.ElapsedMilliseconds;
                                if (remaining <= 0) {
                                    pipe.Dispose();
                                    return 0;
                                }
                                Monitor.Wait(gate,(int)remaining);
                            }
                        }
                        pipe.EndWaitForConnection(accept);
                        active++;
                    }
                    new Thread(()=>Serve(pipe,scope,closed)) {IsBackground=true}.Start();
                }
            }
        }
    }
}
