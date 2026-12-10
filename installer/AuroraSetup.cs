using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.CSharp;

[assembly: AssemblyTitle("AURORA 副屏监控 安装程序")]
[assembly: AssemblyProduct("AURORA 副屏监控")]
[assembly: AssemblyCompany("AURORA Studio")]
[assembly: AssemblyDescription("AURORA 副屏监控安装程序")]
[assembly: AssemblyVersion("1.10.2.0")]
[assembly: AssemblyFileVersion("1.10.2.0")]

internal static class AuroraSetup
{
    private const string ProductName = "AURORA 副屏监控";
    private const string ProductVersion = "1.10.2";
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\AuroraMonitor";
    private const string AppKey = @"Software\AURORA\AuroraMonitor";

    [STAThread]
    private static void Main(string[] args)
    {
        bool silent = args.Any(a => string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase));
        string installDir = DefaultInstallDir();
        string requested = args.FirstOrDefault(a =>
            a.StartsWith("/D=", StringComparison.OrdinalIgnoreCase) ||
            a.StartsWith("/DIR=", StringComparison.OrdinalIgnoreCase));
        if (!string.IsNullOrEmpty(requested))
        {
            installDir = requested.Substring(requested.IndexOf('=') + 1).Trim('"');
        }
        installDir = Path.GetFullPath(installDir);

        if (silent)
        {
            try
            {
                InstallCore(installDir, false, false, null);
                Environment.Exit(0);
            }
            catch (Exception error)
            {
                LogInstallError(error);
                Environment.Exit(1);
            }
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SetupForm(installDir));
    }

    private static string DefaultInstallDir()
    {
        string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        if (string.IsNullOrWhiteSpace(programFiles))
        {
            programFiles = @"C:\Program Files";
        }
        return Path.Combine(programFiles, "AURORA");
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
        Thread.Sleep(250);
    }

    private static void ExtractPayload(string installDir, Action<int, string> progress)
    {
        using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("Payload.zip"))
        {
            if (resource == null) throw new InvalidOperationException("安装包缺少应用数据。");
            using (var memory = new MemoryStream())
            {
                resource.CopyTo(memory);
                memory.Position = 0;
                using (var archive = new ZipArchive(memory, ZipArchiveMode.Read))
                {
                    string root = installDir.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                    int total = Math.Max(1, archive.Entries.Count);
                    int done = 0;
                    foreach (var entry in archive.Entries)
                    {
                        string target = Path.GetFullPath(Path.Combine(
                            installDir,
                            entry.FullName.Replace('/', Path.DirectorySeparatorChar)));
                        if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                            throw new InvalidOperationException("安装包包含非法路径。");
                        if (string.IsNullOrEmpty(entry.Name))
                        {
                            Directory.CreateDirectory(target);
                        }
                        else
                        {
                            Directory.CreateDirectory(Path.GetDirectoryName(target));
                            entry.ExtractToFile(target, true);
                        }
                        done++;
                        if (progress != null && (done % 24 == 0 || done == total))
                            progress((int)(done * 82.0 / total), "正在释放程序文件…");
                    }
                }
            }
        }
    }

    private static void WriteUninstaller(string installDir, Action<int, string> progress)
    {
        if (progress != null) progress(86, "正在写入卸载程序…");
        using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("Uninstaller.exe"))
        {
            if (resource == null) throw new InvalidOperationException("安装包缺少卸载程序。");
            using (var file = File.Create(Path.Combine(installDir, "Uninstall.exe")))
            {
                resource.CopyTo(file);
            }
        }
    }

    private static void CreateShortcut(string linkPath, string targetPath)
    {
        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        if (shellType == null) return;
        dynamic shell = Activator.CreateInstance(shellType);
        dynamic shortcut = shell.CreateShortcut(linkPath);
        shortcut.TargetPath = targetPath;
        shortcut.WorkingDirectory = Path.GetDirectoryName(targetPath);
        shortcut.IconLocation = targetPath + ",0";
        shortcut.Save();
        try { System.Runtime.InteropServices.Marshal.ReleaseComObject(shortcut); } catch { }
        try { System.Runtime.InteropServices.Marshal.ReleaseComObject(shell); } catch { }
    }

    private static void LogInstallError(Exception error)
    {
        try
        {
            string log = Path.Combine(
                Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location) ?? ".",
                "aurora-install-error.log");
            File.WriteAllText(log, error.ToString());
        }
        catch { }
    }

    private static void WriteRegistry(string installDir, int estimatedSizeKb)
    {
        using (var app = Registry.CurrentUser.CreateSubKey(AppKey))
        {
            app.SetValue("InstallDir", installDir);
        }
        using (var key = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            string exe = Path.Combine(installDir, "AuroraMonitor.exe");
            string uninstall = Path.Combine(installDir, "Uninstall.exe");
            key.SetValue("DisplayName", ProductName);
            key.SetValue("DisplayVersion", ProductVersion);
            key.SetValue("Publisher", "AURORA Studio");
            key.SetValue("DisplayIcon", exe + ",0");
            key.SetValue("InstallLocation", installDir);
            key.SetValue("UninstallString", "\"" + uninstall + "\"");
            key.SetValue("QuietUninstallString", "\"" + uninstall + "\" /S");
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            key.SetValue("EstimatedSize", Math.Max(1, estimatedSizeKb), RegistryValueKind.DWord);
        }
    }

    private static void EnsureSafeTarget(string installDir)
    {
        if (!Directory.Exists(installDir)) return;
        bool hasEntries;
        try { hasEntries = Directory.EnumerateFileSystemEntries(installDir).Any(); }
        catch (Exception error)
        {
            throw new InvalidOperationException("无法读取安装目录，请选择其他文件夹。\r\n" + installDir, error);
        }
        if (!hasEntries) return;
        bool looksLikeInstall =
            File.Exists(Path.Combine(installDir, "AuroraMonitor.exe")) ||
            Directory.Exists(Path.Combine(installDir, "resources"));
        if (!looksLikeInstall)
        {
            throw new InvalidOperationException(
                "目标文件夹不是空的，并且不像已有的 AURORA 安装目录。\r\n\r\n" +
                "请选择一个空文件夹，或选择已有的 AURORA 安装目录进行覆盖安装。\r\n" +
                installDir);
        }
    }

    private static void EnsureWritable(string installDir)
    {
        try
        {
            Directory.CreateDirectory(installDir);
            string probe = Path.Combine(installDir, ".aurora-write-test");
            File.WriteAllText(probe, "aurora");
            File.Delete(probe);
        }
        catch (Exception error)
        {
            throw new InvalidOperationException(
                "安装位置不可写：\r\n" + installDir +
                "\r\n\r\n请点击路径右侧的「更改」，选择一个有写入权限的文件夹（例如 D:\\AURORA）。\\r\\n" +
                "如果是通过聊天窗口直接启动安装器，请先从资源管理器双击安装包再试。",
                error);
        }
    }

    private static void InstallCore(string installDir, bool desktopShortcut, bool launchAfter, Action<int, string> progress)
    {
        if (string.IsNullOrWhiteSpace(installDir)) throw new InvalidOperationException("安装路径无效。");
        string root = Path.GetPathRoot(installDir);
        if (string.Equals(installDir.TrimEnd(Path.DirectorySeparatorChar), root.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("不能直接安装到磁盘根目录。");

        EnsureSafeTarget(installDir);
        EnsureWritable(installDir);
        if (progress != null) progress(2, "正在关闭正在运行的 AURORA…");
        KillRunningApp();
        if (Directory.Exists(installDir)) Directory.Delete(installDir, true);
        Directory.CreateDirectory(installDir);

        ExtractPayload(installDir, progress);

        using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("Payload.zip"))
        {
            int sizeKb = resource == null ? 0 : (int)Math.Min(int.MaxValue, resource.Length / 1024);
            WriteUninstaller(installDir, progress);
            if (progress != null) progress(90, "正在创建快捷方式…");
            string exe = Path.Combine(installDir, "AuroraMonitor.exe");
            string uninstall = Path.Combine(installDir, "Uninstall.exe");
            try
            {
                if (desktopShortcut)
                {
                    string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                    CreateShortcut(Path.Combine(desktop, "AURORA 副屏监控.lnk"), exe);
                }
                string programs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "AURORA");
                Directory.CreateDirectory(programs);
                CreateShortcut(Path.Combine(programs, "AURORA 副屏监控.lnk"), exe);
                CreateShortcut(Path.Combine(programs, "卸载 AURORA.lnk"), uninstall);
            }
            catch (Exception error)
            {
                try
                {
                    string log = Path.Combine(installDir, "aurora-shortcut-error.log");
                    File.WriteAllText(log, error.ToString());
                }
                catch { }
            }
            if (progress != null) progress(96, "正在注册安装信息…");
            try
            {
                WriteRegistry(installDir, sizeKb);
            }
            catch (Exception error)
            {
                try { File.WriteAllText(Path.Combine(installDir, "aurora-registry-error.log"), error.ToString()); }
                catch { }
            }
            if (progress != null) progress(100, "安装完成");
            if (launchAfter)
            {
                // The installer is elevated. Launch through Explorer so the
                // dashboard starts at the normal user integrity level.
                try { Process.Start(new ProcessStartInfo("explorer.exe", "\"" + exe + "\"") { UseShellExecute = true }); }
                catch { }
            }
        }
    }

    private sealed class SetupForm : Form
    {
        private string installDir;
        private readonly TextBox pathBox;
        private readonly Button browseButton;
        private readonly CheckBox desktopShortcut;
        private readonly CheckBox launchAfter;
        private readonly ProgressBar progress;
        private readonly Label status;
        private readonly Button installButton;
        private readonly Button cancelButton;

        public SetupForm(string installDir)
        {
            this.installDir = installDir;
            Text = "AURORA 副屏监控 · 安装";
            ClientSize = new Size(640, 390);
            MinimumSize = new Size(640, 390);
            MaximumSize = new Size(640, 390);
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            BackColor = Color.FromArgb(8, 14, 23);
            ForeColor = Color.FromArgb(232, 243, 255);
            Font = new Font("Microsoft YaHei UI", 9F);

            var title = new Label
            {
                Text = "AURORA",
                Font = new Font("Segoe UI", 23F, FontStyle.Bold),
                ForeColor = Color.FromArgb(126, 238, 255),
                AutoSize = true,
                Location = new Point(26, 20)
            };
            var subtitle = new Label
            {
                Text = "副屏监控 · 安装向导",
                Font = new Font("Microsoft YaHei UI", 10F),
                ForeColor = Color.FromArgb(170, 207, 230),
                AutoSize = true,
                Location = new Point(29, 62)
            };
            var version = new Label
            {
                Text = "v" + ProductVersion + "   ·   安装到本机，需要管理员权限",
                ForeColor = Color.FromArgb(126, 156, 180),
                AutoSize = true,
                Location = new Point(29, 84)
            };
            var pathLabel = new Label
            {
                Text = "安装位置",
                ForeColor = Color.FromArgb(186, 216, 236),
                AutoSize = true,
                Location = new Point(29, 124)
            };
            pathBox = new TextBox
            {
                Text = installDir,
                ReadOnly = true,
                BackColor = Color.FromArgb(15, 27, 40),
                ForeColor = Color.FromArgb(218, 236, 250),
                BorderStyle = BorderStyle.FixedSingle,
                Location = new Point(29, 145),
                Width = 492
            };
            browseButton = new Button
            {
                Text = "更改",
                Location = new Point(529, 143),
                Size = new Size(80, 27),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(18, 32, 46),
                ForeColor = Color.FromArgb(190, 216, 235)
            };
            browseButton.FlatAppearance.BorderColor = Color.FromArgb(42, 68, 88);
            browseButton.FlatAppearance.BorderSize = 1;
            var line = new Label
            {
                BorderStyle = BorderStyle.Fixed3D,
                Location = new Point(29, 187),
                Width = 580,
                Height = 1
            };
            desktopShortcut = new CheckBox
            {
                Text = "创建桌面快捷方式",
                Checked = true,
                ForeColor = Color.FromArgb(220, 238, 250),
                AutoSize = true,
                Location = new Point(29, 204)
            };
            launchAfter = new CheckBox
            {
                Text = "安装完成后启动 AURORA",
                Checked = true,
                ForeColor = Color.FromArgb(220, 238, 250),
                AutoSize = true,
                Location = new Point(29, 228)
            };
            progress = new ProgressBar
            {
                Location = new Point(29, 266),
                Width = 580,
                Height = 8,
                Style = ProgressBarStyle.Continuous
            };
            status = new Label
            {
                Text = "准备安装",
                ForeColor = Color.FromArgb(154, 193, 217),
                AutoSize = true,
                Location = new Point(29, 281)
            };
            installButton = new Button
            {
                Text = "开始安装",
                Location = new Point(427, 320),
                Size = new Size(182, 38),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(102, 227, 255),
                ForeColor = Color.FromArgb(5, 18, 28),
                Font = new Font("Microsoft YaHei UI", 9F, FontStyle.Bold)
            };
            installButton.FlatAppearance.BorderSize = 0;
            cancelButton = new Button
            {
                Text = "退出",
                Location = new Point(327, 320),
                Size = new Size(88, 38),
                FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(18, 32, 46),
                ForeColor = Color.FromArgb(190, 216, 235)
            };
            cancelButton.FlatAppearance.BorderColor = Color.FromArgb(42, 68, 88);
            cancelButton.FlatAppearance.BorderSize = 1;

            Controls.AddRange(new Control[] {
                title, subtitle, version, pathLabel, pathBox, browseButton, line,
                desktopShortcut, launchAfter, progress, status,
                installButton, cancelButton
            });

            installButton.Click += (s, e) => StartInstall();
            cancelButton.Click += (s, e) => Close();
            browseButton.Click += (s, e) =>
            {
                using (var dialog = new FolderBrowserDialog())
                {
                    dialog.Description = "选择 AURORA 安装目录";
                    dialog.SelectedPath = installDir;
                    if (dialog.ShowDialog(this) == DialogResult.OK && !string.IsNullOrWhiteSpace(dialog.SelectedPath))
                    {
                        installDir = dialog.SelectedPath.TrimEnd(Path.DirectorySeparatorChar);
                        pathBox.Text = installDir;
                    }
                }
            };
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        }

        private void StartInstall()
        {
            installButton.Enabled = false;
            cancelButton.Enabled = false;
            browseButton.Enabled = false;
            progress.Value = 0;
            status.Text = "正在准备安装…";
            var desktop = desktopShortcut.Checked;
            var launch = launchAfter.Checked;
            var thread = new Thread(() =>
            {
                try
                {
                    InstallCore(installDir, desktop, launch, Report);
                    BeginInvoke(new Action(() =>
                    {
                        MessageBox.Show(this, "AURORA 已安装完成。", ProductName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                        Close();
                    }));
                }
                catch (Exception ex)
                {
                    LogInstallError(ex);
                    BeginInvoke(new Action(() =>
                    {
                        MessageBox.Show(this, "安装失败：\r\n" + ex.Message, ProductName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                        installButton.Enabled = true;
                        cancelButton.Enabled = true;
                        browseButton.Enabled = true;
                        status.Text = "安装失败";
                    }));
                }
            });
            thread.IsBackground = true;
            thread.Start();
        }

        private void Report(int value, string message)
        {
            if (IsDisposed) return;
            try
            {
                BeginInvoke(new Action(() =>
                {
                    progress.Value = Math.Max(0, Math.Min(100, value));
                    status.Text = message;
                }));
            }
            catch { }
        }
    }
}
