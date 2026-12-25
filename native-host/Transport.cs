using Microsoft.Win32.SafeHandles;
using System.Runtime.InteropServices;
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;

internal static partial class Transport
{
    private const int MaxFrame = 524288;
    private const string Prefix = "TtsReader_v1_";
    private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);


    internal static int Run(string[] args)
    {
        string scope;
        try { scope = Prefix + CurrentUser() + "_" + Process.GetCurrentProcess().SessionId + Program.Suffix; }
        catch { return 1; }

        if (args != null && args.Length > 0 && args[0] == "--broker")
            return Broker(scope);
        return Proxy(scope);
    }

    private static string CurrentUser()
    {
        using (WindowsIdentity id = WindowsIdentity.GetCurrent())
            return id.User.Value;
    }


    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool GetNamedPipeClientSessionId(SafePipeHandle pipe, out int session);
    [DllImport("kernel32.dll", SetLastError=true)]
    private static extern bool GetNamedPipeServerSessionId(SafePipeHandle pipe, out int session);

    private static byte[] ReadFrame(Stream input)
    {
        var r = new BinaryReader(input, Utf8, true);
        byte[] head = Exact(r,4);
        if (head == null) return null;
        int len = BitConverter.ToInt32(head,0);
        if (len < 1 || len > MaxFrame) throw new InvalidDataException();
        return Exact(r,len);
    }

    private static void WriteFrame(Stream output, byte[] body)
    {
        if (body.Length < 1 || body.Length > MaxFrame) throw new InvalidDataException();
        output.Write(BitConverter.GetBytes(body.Length),0,4);
        output.Write(body,0,body.Length);
        output.Flush();
    }

    private static void Serve(NamedPipeServerStream pipe, string scope, Action closed)
    {
        // A non-reading client must not stall arbitration for the rest.
        var queue = new System.Collections.Concurrent.BlockingCollection<byte[]>(64);
        Action<string> send = message => {
            if (!queue.TryAdd(Utf8.GetBytes(message))) pipe.Dispose();
        };
        try {
            int session;
            if (!GetNamedPipeClientSessionId(pipe.SafePipeHandle,out session) ||
                session != Process.GetCurrentProcess().SessionId) return;
            new Thread(() => {
                try {
                    foreach (var body in queue.GetConsumingEnumerable()) WriteFrame(pipe,body);
                } catch (IOException) { pipe.Dispose(); }
                  catch (ObjectDisposedException) {}
            }) {IsBackground=true}.Start();
            byte[] msg;
            while ((msg=ReadFrame(pipe))!=null) Hub.Input(send,Utf8.GetString(msg));
        } catch (IOException) { }
          catch (ObjectDisposedException) { }
          catch (DecoderFallbackException) { }
          catch (InvalidDataException) { }
        finally {
            try { Hub.Drop(send); }
            finally { queue.CompleteAdding(); pipe.Dispose(); closed(); }
        }
    }

    private static byte[] Exact(BinaryReader r, int count)
    {
        byte[] buf = new byte[count];
        int got = 0;
        while (got < count)
        {
            int n = r.Read(buf, got, count - got);
            if (n <= 0) return null;
            got += n;
        }
        return buf;
    }


    private static int Proxy(string scope)
    {
        using (var pipe = new NamedPipeClientStream(".",scope,PipeDirection.InOut,
                PipeOptions.Asynchronous, TokenImpersonationLevel.Identification)) {
            try { pipe.Connect(150); }
            catch (TimeoutException) {
                var psi = new ProcessStartInfo(typeof(Transport).Assembly.Location,"--broker") {
                    UseShellExecute=false, CreateNoWindow=true, WindowStyle=ProcessWindowStyle.Hidden,
                    RedirectStandardInput=true, RedirectStandardOutput=true, RedirectStandardError=true
                };
                using (var child = Process.Start(psi)) {
                    child.StandardInput.Close();
                    child.StandardOutput.Close();
                    child.StandardError.Close();
                }
                pipe.Connect(5000);
            }
            int session;
            if (!GetNamedPipeServerSessionId(pipe.SafePipeHandle,out session) ||
                session != Process.GetCurrentProcess().SessionId) return 3;
            // Independent read and write pumps. EOF on either side ends this proxy only.
            var done = new ManualResetEvent(false);
            Action<Stream,Stream> pump = (src,dst) => {
                try {
                    byte[] body;
                    while ((body=ReadFrame(src))!=null) WriteFrame(dst,body);
                } catch (IOException) { }
                  catch (ObjectDisposedException) { }
                  catch (InvalidDataException) { }
                finally { done.Set(); }
            };
            new Thread(()=>pump(Console.OpenStandardInput(),pipe)){IsBackground=true}.Start();
            new Thread(()=>pump(pipe,Console.OpenStandardOutput())){IsBackground=true}.Start();
            done.WaitOne();
            return 0;
        }
    }
}
