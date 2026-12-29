# Copies the current selection for Zen Strike. Reads "copy" lines on stdin, answers "ok" or "none".
# Uses Ctrl+Insert, not Ctrl+C: in a terminal with nothing selected, Ctrl+C would stop the running program.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;
public static class ZenCapture {
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
  static readonly byte[] Mods = { 0x10, 0x11, 0x12, 0x5B, 0x5C };
  static bool Down(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
  static bool AnyMod() { foreach (byte m in Mods) if (Down(m)) return true; return false; }
  public static bool Copy() {
    for (int i = 0; i < 80 && AnyMod(); i++) Thread.Sleep(10);
    foreach (byte m in Mods) if (Down(m)) keybd_event(m, 0, 2, UIntPtr.Zero);
    uint before = GetClipboardSequenceNumber();
    keybd_event(0x11, 0x1D, 0, UIntPtr.Zero);
    keybd_event(0x2D, 0x52, 1, UIntPtr.Zero);
    keybd_event(0x2D, 0x52, 3, UIntPtr.Zero);
    keybd_event(0x11, 0x1D, 2, UIntPtr.Zero);
    for (int i = 0; i < 90; i++) {
      Thread.Sleep(10);
      if (GetClipboardSequenceNumber() != before) { Thread.Sleep(40); return true; }
    }
    return false;
  }
}
'@
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ($line -eq 'copy') { if ([ZenCapture]::Copy()) { [Console]::Out.WriteLine('ok') } else { [Console]::Out.WriteLine('none') } }
}
