using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: System.Reflection.AssemblyTitle("AURORA 卸载程序")]
[assembly: System.Reflection.AssemblyProduct("AURORA 副屏监控")]
[assembly: System.Reflection.AssemblyCompany("AURORA Studio")]
[assembly: System.Reflection.AssemblyVersion("1.10.1.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.10.1.0")]

internal static class AuroraUninstaller
{
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\AuroraMonitor";
    private const string AppKey = @"Software\AURORA\AuroraMonitor";

    [STAThread]
    private static void Main(string[] args)
    {
        bool silent = args.Any(a => string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase));
        string installDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
        if (!silent)
        {
            var answer = MessageBox.Show(
                "确定要卸载 AURORA 副屏监控吗？\r\n\r\n配置、壁纸和音乐封面缓存会保留，重新安装后可继续使用。",
                "卸载 AURORA",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Question);
            if (answer != DialogResult.Yes) return;
        }
        try
        {
            KillRunningApp();
            RemoveShortcuts();
            DeleteRegistry();
            ScheduleDirectoryDelete(installDir);
        }
        catch (Exception ex)
        {
            if (!silent)
                MessageBox.Show("卸载未完全完成：\r\n" + ex.Message, "卸载 AURORA", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    private static void KillRunningApp()
    {
        foreach (var process in Process.GetProcessesByName("AuroraMonitor"))
        {
            try
            {
                process.Kill();
                process.WaitForExit(2500);
            }
            catch { }
        }
    }

    private static void RemoveShortcuts()
    {
        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        TryDelete(Path.Combine(desktop, "AURORA 副屏监控.lnk"));
        string programs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "AURORA");
        TryDelete(Path.Combine(programs, "AURORA 副屏监控.lnk"));
        TryDelete(Path.Combine(programs, "卸载 AURORA.lnk"));
        try { if (Directory.Exists(programs) && !Directory.EnumerateFileSystemEntries(programs).Any()) Directory.Delete(programs); }
        catch { }
    }

    private static void DeleteRegistry()
    {
        try { Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false); } catch { }
        try { Registry.CurrentUser.DeleteSubKeyTree(AppKey, false); } catch { }
    }

    private static void ScheduleDirectoryDelete(string installDir)
    {
        string root = Path.GetPathRoot(installDir);
        if (string.IsNullOrWhiteSpace(installDir) ||
            string.Equals(installDir.TrimEnd(Path.DirectorySeparatorChar), root.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase))
            return;
        string command = "/c ping 127.0.0.1 -n 3 >nul & rmdir /s /q \"" + installDir + "\"";
        Process.Start(new ProcessStartInfo("cmd.exe", command)
        {
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden,
            UseShellExecute = false
        });
    }

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { }
    }
}
