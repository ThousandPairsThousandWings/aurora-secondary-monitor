using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;

public static class AuroraSensor
{
    private static bool _hasGpu;
    private static bool _hasThermal;
    private static bool _hasNet;
    private static bool _hasDisk;
    private static PerformanceCounter _diskRead;
    private static PerformanceCounter _diskWrite;
    private static readonly Dictionary<string, PerformanceCounter> GpuCounters = new Dictionary<string, PerformanceCounter>(StringComparer.OrdinalIgnoreCase);
    private static readonly Dictionary<string, NetworkCounter> NetCounters = new Dictionary<string, NetworkCounter>(StringComparer.OrdinalIgnoreCase);
    private static long _lastRefresh = 0;
    private static string _error = null;

    private sealed class NetworkCounter
    {
        public PerformanceCounter Rx;
        public PerformanceCounter Tx;
        public string Name;
    }

    private static bool CategoryExists(string name)
    {
        try { return PerformanceCounterCategory.Exists(name); }
        catch { return false; }
    }

    private static void Init()
    {
        _hasGpu = CategoryExists("GPU Engine");
        _hasThermal = CategoryExists("Thermal Zone Information");
        _hasNet = CategoryExists("Network Interface");
        _hasDisk = CategoryExists("PhysicalDisk");
        if (_hasDisk)
        {
            try
            {
                _diskRead = new PerformanceCounter("PhysicalDisk", "Disk Read Bytes/sec", "_Total", true);
                _diskWrite = new PerformanceCounter("PhysicalDisk", "Disk Write Bytes/sec", "_Total", true);
                _diskRead.NextValue();
                _diskWrite.NextValue();
            }
            catch (Exception ex)
            {
                _hasDisk = false;
                _error = ex.GetType().Name + ": " + ex.Message;
            }
        }
        RefreshDynamicCounters();
        if (!_hasGpu && !_hasThermal && !_hasNet && !_hasDisk)
        {
            Console.Error.WriteLine("No performance counter categories available.");
            Environment.Exit(2);
        }
    }

    private static bool IsIgnoredNetwork(string instance)
    {
        string value = (instance ?? "").ToLowerInvariant();
        return value.Contains("isatap") || value.Contains("loopback") || value.Contains("teredo")
            || value.Contains("pseudo") || value.Contains("bluetooth");
    }

    private static void RefreshDynamicCounters()
    {
        long now = DateTime.UtcNow.Ticks / TimeSpan.TicksPerMillisecond;
        if (now - _lastRefresh < 30000 && (GpuCounters.Count > 0 || !_hasGpu) && (NetCounters.Count > 0 || !_hasNet))
            return;
        _lastRefresh = now;

        if (_hasGpu)
        {
            try
            {
                var category = new PerformanceCounterCategory("GPU Engine");
                foreach (string instance in category.GetInstanceNames())
                {
                    if (instance.IndexOf("engtype_3d", StringComparison.OrdinalIgnoreCase) < 0) continue;
                    if (!GpuCounters.ContainsKey(instance))
                    {
                        try
                        {
                            var counter = new PerformanceCounter("GPU Engine", "Utilization Percentage", instance, true);
                            counter.NextValue();
                            GpuCounters[instance] = counter;
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        if (_hasNet)
        {
            try
            {
                var category = new PerformanceCounterCategory("Network Interface");
                var current = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (string instance in category.GetInstanceNames())
                {
                    if (IsIgnoredNetwork(instance)) continue;
                    current.Add(instance);
                    if (!NetCounters.ContainsKey(instance))
                    {
                        try
                        {
                            var rx = new PerformanceCounter("Network Interface", "Bytes Received/sec", instance, true);
                            var tx = new PerformanceCounter("Network Interface", "Bytes Sent/sec", instance, true);
                            rx.NextValue();
                            tx.NextValue();
                            NetCounters[instance] = new NetworkCounter { Rx = rx, Tx = tx, Name = instance };
                        }
                        catch { }
                    }
                }
                foreach (string stale in NetCounters.Keys.Where(key => !current.Contains(key)).ToArray())
                {
                    try { NetCounters[stale].Rx.Dispose(); NetCounters[stale].Tx.Dispose(); } catch { }
                    NetCounters.Remove(stale);
                }
            }
            catch { }
            if (NetCounters.Count == 0) _hasNet = false;
        }
    }

    private static string JsonString(string value)
    {
        if (value == null) return "";
        var builder = new StringBuilder(value.Length + 8);
        foreach (char ch in value)
        {
            switch (ch)
            {
                case '\\': builder.Append("\\\\"); break;
                case '"': builder.Append("\\\""); break;
                case '\r': builder.Append("\\r"); break;
                case '\n': builder.Append("\\n"); break;
                case '\t': builder.Append("\\t"); break;
                default:
                    if (ch < 32) builder.Append("\\u").Append(((int)ch).ToString("x4"));
                    else builder.Append(ch);
                    break;
            }
        }
        return builder.ToString();
    }

    private static string Num(double value)
    {
        if (double.IsNaN(value) || double.IsInfinity(value)) return "0";
        return Math.Round(value, 2).ToString("0.##", CultureInfo.InvariantCulture);
    }

    private static string Sample(long seq)
    {
        RefreshDynamicCounters();
        double gpu = 0;
        double thermalMax = -1;
        double diskRead = 0;
        double diskWrite = 0;
        double netRx = 0;
        double netTx = 0;
        var adapters = new List<string>();
        string error = _error;

        if (_hasGpu)
        {
            foreach (var pair in GpuCounters)
            {
                try { gpu += pair.Value.NextValue(); }
                catch { }
            }
            if (gpu <= 0) { /* keep zero; a later sample will populate */ }
            gpu = Math.Min(100, Math.Max(0, gpu));
        }

        if (_hasThermal)
        {
            try
            {
                var category = new PerformanceCounterCategory("Thermal Zone Information");
                foreach (string instance in category.GetInstanceNames())
                {
                    try
                    {
                        using (var counter = new PerformanceCounter("Thermal Zone Information", "Temperature", instance, true))
                        {
                            double value = counter.NextValue();
                            if (value > thermalMax) thermalMax = value;
                        }
                    }
                    catch { }
                }
            }
            catch { }
        }

        if (_hasDisk)
        {
            try { diskRead = Math.Max(0, _diskRead.NextValue()); } catch { }
            try { diskWrite = Math.Max(0, _diskWrite.NextValue()); } catch { }
        }

        if (_hasNet)
        {
            foreach (var pair in NetCounters)
            {
                try
                {
                    double rx = Math.Max(0, pair.Value.Rx.NextValue());
                    double tx = Math.Max(0, pair.Value.Tx.NextValue());
                    if (rx <= 0 && tx <= 0) continue;
                    netRx += rx;
                    netTx += tx;
                    adapters.Add("{\"name\":\"" + JsonString(pair.Value.Name) + "\",\"rx\":" + Num(rx) + ",\"tx\":" + Num(tx) + "}");
                }
                catch { }
            }
        }

        double? cpuTemp = null;
        double? cpuTempRaw = null;
        if (thermalMax > 0)
        {
            cpuTempRaw = thermalMax;
            double celsius = thermalMax > 200 ? thermalMax - 273.15 : thermalMax;
            if (celsius > 0 && celsius < 130) cpuTemp = celsius;
        }

        var output = new StringBuilder();
        output.Append("{\"seq\":").Append(seq);
        output.Append(",\"ts\":").Append(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        output.Append(",\"gpu3d\":").Append(_hasGpu ? Num(gpu) : "null");
        output.Append(",\"cpuTemp\":").Append(cpuTemp.HasValue ? Num(cpuTemp.Value) : "null");
        output.Append(",\"cpuTempRaw\":").Append(cpuTempRaw.HasValue ? Num(cpuTempRaw.Value) : "null");
        output.Append(",\"diskRead\":").Append(Num(diskRead));
        output.Append(",\"diskWrite\":").Append(Num(diskWrite));
        output.Append(",\"netRx\":").Append(Num(netRx));
        output.Append(",\"netTx\":").Append(Num(netTx));
        output.Append(",\"adapters\":[").Append(string.Join(",", adapters)).Append("]");
        output.Append(",\"available\":{\"gpu\":").Append(_hasGpu ? "true" : "false");
        output.Append(",\"thermal\":").Append(_hasThermal ? "true" : "false");
        output.Append(",\"network\":").Append(_hasNet ? "true" : "false");
        output.Append(",\"disk\":").Append(_hasDisk ? "true" : "false").Append("}");
        output.Append(",\"error\":").Append(error == null ? "null" : "\"" + JsonString(error) + "\"").Append("}");
        return output.ToString();
    }

    public static void Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;
        int interval = 900;
        if (args.Length > 0) int.TryParse(args[0], out interval);
        if (interval < 500) interval = 500;
        int parentPid = 0;
        if (args.Length > 1) int.TryParse(args[1], out parentPid);
        Init();
        long seq = 0;
        while (true)
        {
            var started = Stopwatch.StartNew();
            seq++;
            try
            {
                Console.Out.WriteLine(Sample(seq));
                Console.Out.Flush();
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex.GetType().Name + ": " + ex.Message);
            }
            int elapsed = (int)started.ElapsedMilliseconds;
            int wait = Math.Max(100, interval - elapsed);
            Thread.Sleep(wait);
            if (parentPid > 0)
            {
                try { Process.GetProcessById(parentPid); }
                catch { return; }
            }
        }
    }
}
