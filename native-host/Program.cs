using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static class Program {
#if TEST
    internal static readonly string Suffix = "_test_" + TestFolderName();
    static string TestFolderName() {
        var dir = new DirectoryInfo(Path.GetDirectoryName(typeof(Program).Assembly.Location));
        return dir.Name == "Native" ? dir.Parent.Name : dir.Name;
    }
#else
    internal const string Suffix = "";
#endif
    private class Registration {
        public string name {get;set;}
        public string path {get;set;}
        public string[] allowed_origins {get;set;}
    }

    internal static int Main(string[] args) {
        try {
            if (args.Length == 1 && args[0]=="--broker") return Transport.Run(args);
            if (args.Length==0 || !Regex.IsMatch(args[0],@"\Achrome-extension://[a-p]{32}/\z")) return 2;
            string exe = typeof(Program).Assembly.Location;
            foreach (string name in new[]{"Edge.json","Chrome.json"}) {
                string path = Path.Combine(Path.GetDirectoryName(exe),name);
                if (!File.Exists(path)) continue;
                var manifest = new JavaScriptSerializer().Deserialize<Registration>(File.ReadAllText(path));
                if (manifest.name=="com.chatgptttsreader.coordinator" &&
                    String.Equals(manifest.path,exe,StringComparison.OrdinalIgnoreCase) &&
                    manifest.allowed_origins.Contains(args[0])) return Transport.Run(args);
            }
            return 2;
        } catch (Exception e) {
            Console.Error.WriteLine("TTS host stopped: " + e.GetType().Name);
            return 1;
        }
    }
}
