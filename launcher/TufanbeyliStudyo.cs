// Tufanbeyli Video Stüdyosu başlatıcısı (taşınabilir).
// Panel 3333'te zaten açıksa yalnızca tarayıcıda açar; değilse kendi klasöründeki BASLAT.cmd'yi yeni bir konsol
// penceresinde başlatır (BASLAT ses sunucularını açar, paneli başlatır ve tarayıcıyı kendisi açar).
// Derleme: launcher\derle.cmd
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Reflection;
using System.Runtime.InteropServices;

[assembly: AssemblyTitle("Tufanbeyli Video Stüdyosu")]
[assembly: AssemblyDescription("Tufanbeyli Video Stüdyosu başlatıcısı")]
[assembly: AssemblyCompany("Emre Tufanbeyli")]
[assembly: AssemblyProduct("Tufanbeyli Video Stüdyosu")]
[assembly: AssemblyCopyright("© Emre Tufanbeyli")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

internal static class TufanbeyliStudyo
{
    private const string AppName = "Tufanbeyli Video Stüdyosu";
    private const uint MB_OK = 0x0;
    private const uint MB_ICONERROR = 0x10;

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

    [STAThread]
    private static int Main()
    {
        try
        {
            string dir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            int port = PanelPort();
            string url = "http://localhost:" + port;

            if (IsListening(port))
            {
                OpenUrl(url);
                return 0;
            }

            string bat = Path.Combine(dir, "BASLAT.cmd");
            if (!File.Exists(bat))
            {
                ShowError(
                    "BASLAT.cmd bulunamadı.\n\n" +
                    "Bu program, Tufanbeyli Video Stüdyosu klasörünün içinde (BASLAT.cmd ile aynı yerde) durmalı.\n\n" +
                    "Aranan yer:\n" + bat);
                return 1;
            }

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = Path.Combine(Environment.SystemDirectory, "cmd.exe");
            // cmd /c ""yol\BASLAT.cmd"" : dış tırnaklar cmd'nin tırnak kuralı için, boşluklu yollar güvenli
            psi.Arguments = "/c \"\"" + bat + "\"\"";
            psi.WorkingDirectory = dir;
            psi.UseShellExecute = true; // yeni konsol penceresi
            psi.WindowStyle = ProcessWindowStyle.Normal;
            Process.Start(psi);
            return 0;
        }
        catch (Exception ex)
        {
            ShowError("Program başlatılamadı:\n\n" + ex.Message);
            return 1;
        }
    }

    // BASLAT.cmd ile aynı kural: PORT ortam değişkeni varsa o, yoksa 3333.
    private static int PanelPort()
    {
        string env = Environment.GetEnvironmentVariable("PORT");
        int p;
        if (!string.IsNullOrEmpty(env) && int.TryParse(env.Trim(), out p) && p > 0 && p < 65536) return p;
        return 3333;
    }

    private static bool IsListening(int port)
    {
        try
        {
            IPEndPoint[] listeners = IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners();
            foreach (IPEndPoint ep in listeners)
            {
                if (ep.Port == port) return true;
            }
        }
        catch (Exception)
        {
            // Liste okunamazsa BASLAT.cmd zaten "program açık mı" kontrolünü kendisi yapar.
        }
        return false;
    }

    private static void OpenUrl(string url)
    {
        ProcessStartInfo psi = new ProcessStartInfo(url);
        psi.UseShellExecute = true;
        Process.Start(psi);
    }

    private static void ShowError(string message)
    {
        MessageBoxW(IntPtr.Zero, message, AppName, MB_OK | MB_ICONERROR);
    }
}
