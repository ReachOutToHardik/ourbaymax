// Volume, screen brightness and media buttons (play, pause, next, previous).
// One small hidden PowerShell process does the work. It starts when first needed, so the
// first request takes a second or two, and closes itself again after a quiet spell.
// Only the fixed words below ever reach it, never text from Baymax or from a web page.
const { spawn } = require("node:child_process");

const IDLE_MS = 90000;
const TIMEOUT_MS = 15000;
/** Never darker than this, so the screen can always be read. */
const MIN_BRIGHTNESS = 5;

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Get-Speaker {
  if (-not ('Baymax.Speaker' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace Baymax {
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevices { [PreserveSig] int Skip1(); [PreserveSig] int GetDefault(int flow, int role, out IDevice device); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevice { [PreserveSig] int Activate(ref Guid id, int context, IntPtr options, [MarshalAs(UnmanagedType.IUnknown)] out object made); }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IVolume {
    [PreserveSig] int Skip1(); [PreserveSig] int Skip2(); [PreserveSig] int Skip3(); [PreserveSig] int Skip4();
    [PreserveSig] int SetLevel(float level, IntPtr why);
    [PreserveSig] int Skip5();
    [PreserveSig] int GetLevel(out float level);
    [PreserveSig] int Skip6(); [PreserveSig] int Skip7(); [PreserveSig] int Skip8(); [PreserveSig] int Skip9();
    [PreserveSig] int SetMute(int on, IntPtr why);
    [PreserveSig] int GetMute(out int on);
  }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Devices { }
  public static class Speaker {
    static IVolume Open() {
      IDevice device; object made; Guid id = typeof(IVolume).GUID;
      Marshal.ThrowExceptionForHR(((IDevices)new Devices()).GetDefault(0, 1, out device));
      Marshal.ThrowExceptionForHR(device.Activate(ref id, 23, IntPtr.Zero, out made));
      return (IVolume)made;
    }
    public static int Level { get { float v; Marshal.ThrowExceptionForHR(Open().GetLevel(out v)); return (int)Math.Round(v * 100); } set { Marshal.ThrowExceptionForHR(Open().SetLevel(value / 100f, IntPtr.Zero)); } }
    public static bool Muted { get { int m; Marshal.ThrowExceptionForHR(Open().GetMute(out m)); return m != 0; } set { Marshal.ThrowExceptionForHR(Open().SetMute(value ? 1 : 0, IntPtr.Zero)); } }
  }
}
'@
  }
}

function Wait-For($op, $type) {
  if (-not $script:asTask) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $script:asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${"`"}1' })[0]
  }
  $task = $script:asTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(5000)) { throw 'timeout' }
  $task.Result
}

function Get-Players {
  $kind = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $script:manager = Wait-For ($kind::RequestAsync()) $kind
  @($script:manager.GetSessions())
}

function Test-Playing($player) { [int]$player.GetPlaybackInfo().PlaybackStatus -eq 4 }

function Invoke-Request($r) {
  switch ($r.what) {
    'volume' {
      Get-Speaker
      $was = [Baymax.Speaker]::Level
      if ($r.how -eq 'mute') { [Baymax.Speaker]::Muted = $true }
      elseif ($r.how -eq 'unmute') { [Baymax.Speaker]::Muted = $false }
      elseif ($r.how -ne 'check') {
        $to = if ($r.how -eq 'up') { $was + $r.percent } elseif ($r.how -eq 'down') { $was - $r.percent } else { $r.percent }
        $to = [Math]::Max(0, [Math]::Min(100, $to))
        [Baymax.Speaker]::Level = $to
        if ($to -gt 0 -and $r.how -ne 'down') { [Baymax.Speaker]::Muted = $false }
      }
      @{ was = $was; now = [Baymax.Speaker]::Level; muted = [Baymax.Speaker]::Muted }
    }
    'brightness' {
      $was = [int]@(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness)[0].CurrentBrightness
      $to = $was
      if ($r.how -ne 'check') {
        $to = if ($r.how -eq 'up') { $was + $r.percent } elseif ($r.how -eq 'down') { $was - $r.percent } else { $r.percent }
        $to = [Math]::Max($r.lowest, [Math]::Min(100, $to))
        $m = @(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods)[0]
        [void](Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte]$to })
      }
      @{ was = $was; now = $to }
    }
    'media' {
      $players = @(Get-Players)
      if (-not $players.Count) { return @{ none = $true } }
      $playing = @($players | Where-Object { Test-Playing $_ })
      if ($r.how -eq 'pause') {
        if (-not $playing.Count) { return @{ already = $true } }
        $done = $false
        foreach ($p in $playing) { if (Wait-For ($p.TryPauseAsync()) ([bool])) { $done = $true } }
        return @{ done = $done }
      }
      if ($r.how -eq 'play' -and $playing.Count) { return @{ already = $true } }
      $one = if ($playing.Count) { $playing[0] } else { $script:manager.GetCurrentSession() }
      if (-not $one) { $one = $players[0] }
      # A player may say yes to a button it does not have, so look first.
      $can = $one.GetPlaybackInfo().Controls
      if (($r.how -eq 'next' -and -not $can.IsNextEnabled) -or ($r.how -eq 'previous' -and -not $can.IsPreviousEnabled)) { return @{ done = $false } }
      $op = switch ($r.how) { 'play' { $one.TryPlayAsync() } 'next' { $one.TrySkipNextAsync() } 'previous' { $one.TrySkipPreviousAsync() } }
      @{ done = [bool](Wait-For $op ([bool])) }
    }
  }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  try { $answer = Invoke-Request (ConvertFrom-Json $line) } catch { $answer = @{ error = $_.Exception.Message } }
  [Console]::Out.WriteLine((ConvertTo-Json $answer -Compress))
}
`;

let helper = null;
let idle = null;
let waiting = null; // the request being worked on
let turn = Promise.resolve();

function stopHelper() {
  clearTimeout(idle);
  helper?.kill();
  helper = null;
}

function startHelper() {
  const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", SCRIPT], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  let text = "";
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (d) => {
    if (helper !== p) return;
    text += d;
    const end = text.indexOf("\n");
    if (end < 0) return;
    const line = text.slice(0, end);
    text = text.slice(end + 1);
    waiting?.(line);
  });
  const gone = () => {
    if (helper !== p) return; // an old one that was stopped
    helper = null;
    waiting?.("");
  };
  p.on("error", gone);
  p.on("exit", gone);
  p.stdin.on("error", () => {});
  helper = p;
}

/** Sends one request and waits for its answer. Requests run one at a time. */
function ask(request) {
  const run = () =>
    new Promise((resolve) => {
      clearTimeout(idle);
      if (!helper) startHelper();
      const late = setTimeout(() => {
        stopHelper();
        finish("");
      }, TIMEOUT_MS);
      const finish = (line) => {
        clearTimeout(late);
        waiting = null;
        idle = setTimeout(stopHelper, IDLE_MS);
        idle.unref?.();
        try {
          resolve(JSON.parse(line));
        } catch {
          resolve({ error: "no answer" });
        }
      };
      waiting = finish;
      helper.stdin.write(JSON.stringify(request) + "\n");
    });
  turn = turn.then(run, run);
  return turn;
}

const HOWS = ["set", "up", "down", "mute", "unmute", "check"];

/** Volume or brightness. Returns a sentence for Baymax. */
async function setLevel(what, how, percent) {
  if (what !== "volume" && what !== "brightness") return 'Give what as "volume" or "brightness".';
  if (!HOWS.includes(how)) return `Give how as one of: ${HOWS.join(", ")}.`;
  if (what === "brightness" && (how === "mute" || how === "unmute")) return "Only the volume can be muted.";
  let n = Number(percent);
  if (percent === undefined || percent === null || !Number.isFinite(n)) {
    if (how === "set") return "Say which percent to set, from 0 to 100.";
    n = 10;
  }
  n = Math.round(Math.max(0, Math.min(100, Math.abs(n))));
  const r = await ask({ what, how, percent: n, lowest: MIN_BRIGHTNESS });
  if (r.error) return what === "brightness" ? "Could not change the brightness. It only works for the laptop's own screen, not an outside monitor." : "Could not reach the volume control. Tell the user it did not work.";
  if (what === "brightness") {
    if (how === "check") return `The brightness is ${r.now} percent.`;
    const end = r.now <= MIN_BRIGHTNESS ? " That is the darkest you go, so the screen can still be read." : r.now === 100 ? " That is the brightest." : "";
    return `Brightness was ${r.was} percent and is now ${r.now} percent.${end}`;
  }
  const silent = r.muted || r.now === 0 ? " The sound is off, so the user cannot hear you either: they can only read your words." : "";
  if (how === "check") return `The volume is ${r.now} percent.${silent}`;
  if (how === "mute") return `The sound is muted.${silent}`;
  if (how === "unmute") return `The sound is on again, at ${r.now} percent.${silent}`;
  return `Volume was ${r.was} percent and is now ${r.now} percent.${silent || (r.now === 100 ? " That is the loudest." : "")}`;
}

/** The media buttons. Returns a sentence for Baymax, without the name of what is playing. */
async function media(action) {
  if (!["play", "pause", "next", "previous"].includes(action)) return 'Give action as "play", "pause", "next" or "previous".';
  const r = await ask({ what: "media", how: action });
  if (r.error) return "Could not reach the media controls. Tell the user it did not work.";
  if (r.none) return "No video or music is open on the computer, so there is nothing to control.";
  if (r.already) return action === "pause" ? "Nothing is playing right now, so there was nothing to pause." : "It is already playing.";
  if (!r.done) return action === "next" || action === "previous" ? `The player has no ${action} button for this. Tell the user.` : `The player did not accept ${action}. Tell the user.`;
  return { play: "It is playing again.", pause: "Paused.", next: "Skipped to the next one.", previous: "Went back to the previous one." }[action];
}

module.exports = { setLevel, media, stopHelper, SCRIPT };
