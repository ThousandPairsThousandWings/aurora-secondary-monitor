using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Collections.Concurrent;
using System.Threading;
using System.Diagnostics;
using Windows.Media.Control;
using Windows.Storage.Streams;

public static class AuroraMediaCli
{
    private static GlobalSystemMediaTransportControlsSessionManager _manager;
    private static string _lastCoverKey = "";
    private static string _lastCoverPath = "";
    private static readonly ConcurrentQueue<string> _commands = new ConcurrentQueue<string>();

    private static GlobalSystemMediaTransportControlsSessionManager Manager()
    {
        if (_manager == null)
            _manager = GlobalSystemMediaTransportControlsSessionManager.RequestAsync().AsTask().GetAwaiter().GetResult();
        return _manager;
    }

    private static string Hash(string value)
    {
        using (var md5 = MD5.Create())
        {
            var bytes = md5.ComputeHash(Encoding.UTF8.GetBytes(value ?? ""));
            var builder = new StringBuilder();
            for (int i = 0; i < bytes.Length; i++) builder.Append(bytes[i].ToString("x2"));
            return builder.ToString();
        }
    }

    private static string SaveCover(IRandomAccessStreamReference reference, string coverDir, string key)
    {
        if (reference == null || String.IsNullOrEmpty(coverDir)) return null;
        if (key == _lastCoverKey && !String.IsNullOrEmpty(_lastCoverPath) && File.Exists(_lastCoverPath)) return _lastCoverPath;
        Directory.CreateDirectory(coverDir);
        var stream = reference.OpenReadAsync().AsTask().GetAwaiter().GetResult();
        var extension = ".jpg";
        var typed = stream as IRandomAccessStreamWithContentType;
        if (typed != null && !String.IsNullOrEmpty(typed.ContentType))
        {
            if (typed.ContentType.IndexOf("png", StringComparison.OrdinalIgnoreCase) >= 0) extension = ".png";
            else if (typed.ContentType.IndexOf("webp", StringComparison.OrdinalIgnoreCase) >= 0) extension = ".webp";
            else if (typed.ContentType.IndexOf("bmp", StringComparison.OrdinalIgnoreCase) >= 0) extension = ".bmp";
        }
        var path = Path.Combine(coverDir, "cover-" + Hash(key) + extension);
        try
        {
            using (var input = stream.AsStreamForRead())
            using (var output = File.Create(path))
            {
                input.CopyTo(output);
            }
        }
        catch
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { }
            throw;
        }
        _lastCoverKey = key;
        _lastCoverPath = path;
        return path;
    }

    private static string Clean(string value)
    {
        if (value == null) return "";
        return value.Replace("\r", " ").Replace("\n", " ").Replace("\t", " ");
    }

    private static bool IsPlaying(GlobalSystemMediaTransportControlsSession session)
    {
        if (session == null) return false;
        try { return session.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing; }
        catch { return false; }
    }

    private static GlobalSystemMediaTransportControlsSession SelectSession()
    {
        var manager = Manager();
        var current = manager.GetCurrentSession();
        if (IsPlaying(current)) return current;
        var sessions = manager.GetSessions();
        if (sessions != null)
        {
            for (int i = 0; i < sessions.Count; i++)
            {
                try
                {
                    if (IsPlaying(sessions[i])) return sessions[i];
                }
                catch { }
            }
        }
        if (current != null) return current;
        if (sessions != null && sessions.Count > 0) return sessions[0];
        return null;
    }

    private static void ExecuteCommand(string command)
    {
        try
        {
            var session = SelectSession();
            if (session == null) return;
            if (command == "playpause")
                session.TryTogglePlayPauseAsync().AsTask().GetAwaiter().GetResult();
            else if (command == "next")
                session.TrySkipNextAsync().AsTask().GetAwaiter().GetResult();
            else if (command == "previous")
                session.TrySkipPreviousAsync().AsTask().GetAwaiter().GetResult();
        }
        catch { }
    }

    private static void ProcessCommands()
    {
        string command;
        while (_commands.TryDequeue(out command)) ExecuteCommand(command);
    }

    private static void CommandLoop()
    {
        try
        {
            string line;
            while ((line = Console.In.ReadLine()) != null)
            {
                line = line.Trim().ToLowerInvariant();
                if (line == "playpause" || line == "next" || line == "previous")
                    _commands.Enqueue(line);
            }
        }
        catch { }
    }

    private static void Emit(string coverDir)
    {
        string available = "1";
        string active = "0";
        string title = "", artist = "", album = "", status = "", source = "", cover = "", error = "";
        double position = 0, duration = 0;
        try
        {
            var session = SelectSession();
            if (session != null)
            {
                var props = session.TryGetMediaPropertiesAsync().AsTask().GetAwaiter().GetResult();
                var playback = session.GetPlaybackInfo();
                var timeline = session.GetTimelineProperties();
                title = props.Title ?? "";
                artist = props.Artist ?? "";
                album = props.AlbumTitle ?? "";
                status = playback.PlaybackStatus.ToString();
                source = session.SourceAppUserModelId ?? "";
                position = timeline.Position.TotalSeconds;
                duration = timeline.EndTime.TotalSeconds - timeline.StartTime.TotalSeconds;
                if (duration <= 0 || duration > 86400) duration = 0;
                if (position < 0) position = 0;
                active = String.IsNullOrWhiteSpace(title) ? "0" : "1";
                if (props.Thumbnail != null)
                {
                    try { cover = SaveCover(props.Thumbnail, coverDir, title + "|" + artist + "|" + album) ?? ""; }
                    catch (Exception ex) { error = "cover: " + ex.Message; }
                }
            }
        }
        catch (Exception ex)
        {
            available = "0";
            active = "0";
            error = ex.GetType().Name + ": " + ex.Message;
        }
        var output = new StringBuilder();
        output.AppendLine("available=" + available);
        output.AppendLine("active=" + active);
        output.AppendLine("title=" + Clean(title));
        output.AppendLine("artist=" + Clean(artist));
        output.AppendLine("album=" + Clean(album));
        output.AppendLine("status=" + Clean(status));
        output.AppendLine("position=" + position.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture));
        output.AppendLine("duration=" + duration.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture));
        output.AppendLine("source=" + Clean(source));
        output.AppendLine("cover=" + Clean(cover));
        output.AppendLine("error=" + Clean(error));
        Console.Out.Write(output.ToString());
        Console.Out.Flush();
    }

    [STAThread]
    public static void Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        var coverDir = args.Length > 0 ? args[0] : Path.Combine(Path.GetTempPath(), "aurora-media");
        int interval = 1200;
        if (args.Length > 1) int.TryParse(args[1], out interval);
        if (interval < 500) interval = 500;
        int parentPid = 0;
        if (args.Length > 2) int.TryParse(args[2], out parentPid);
        var commandThread = new Thread(CommandLoop);
        commandThread.IsBackground = true;
        commandThread.Start();
        while (true)
        {
            ProcessCommands();
            Emit(coverDir);
            Thread.Sleep(interval);
            if (parentPid > 0)
            {
                try { Process.GetProcessById(parentPid); }
                catch { Environment.Exit(0); }
            }
        }
    }
}
