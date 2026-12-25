// Binary stdin/stdout only. Tokens never appear in arguments, the registry or Chrome.
using System;
using System.IO;
using System.Security.Cryptography;

static class Vault {
    static int Main(string[] args) {
        try {
            using (var input = new MemoryStream()) {
                Console.OpenStandardInput().CopyTo(input);
                var scope = DataProtectionScope.CurrentUser;
                var bytes = input.ToArray();
                byte[] output;
                if (args.Length == 1 && args[0] == "seal")
                    output = ProtectedData.Protect(bytes, null, scope);
                else if (args.Length == 1 && args[0] == "open")
                    output = ProtectedData.Unprotect(bytes, null, scope);
                else return 1;
                Console.OpenStandardOutput().Write(output, 0, output.Length);
            }
            return 0;
        } catch { return 1; }
    }
}
