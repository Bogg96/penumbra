// node tools/fullscreen-test.mjs <Penumbra.exe> <video> <folder for pictures>: on a real Windows desktop, checks that the
// taskbar stays behind Penumbra in full screen after switching to another program and back, and that it returns afterwards.
import { spawn, execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'
const [exe, film, out] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true }); const wait = s => new Promise(r => setTimeout(r, s * 1000)); let bad = 0
const say = t => { console.log(t); fs.appendFileSync(path.join(out, 'result.txt'), t + '\n') }; const done = c => { try { execFileSync('taskkill', ['/F', '/IM', 'Penumbra.exe'], { timeout: 10000 }) } catch {} process.exit(c) }; setTimeout(() => { say('stopped: took too long'); done(2) }, 420000)
const PS = path.join(out, 'win.ps1'); fs.writeFileSync(PS, String.raw`param($op, $arg)
$dll = Join-Path $PSScriptRoot 'w.dll'
if ($op -eq 'make') { Add-Type -OutputAssembly $dll -ReferencedAssemblies System.Drawing,System.Windows.Forms @'
using System; using System.Text; using System.Drawing; using System.Runtime.InteropServices; using System.Threading;
public class W {
  public struct R { public int l, t, r, b; }
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr h); [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r); [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i); [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] static extern void SwitchToThisWindow(IntPtr h, bool alt); [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  static string C(IntPtr h) { var s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); } static string T(IntPtr h) { var s = new StringBuilder(200); GetWindowText(h, s, 200); return s.ToString(); }
  public static string List() { SetProcessDPIAware(); var o = new StringBuilder(); o.Append("screen " + GetSystemMetrics(0) + "x" + GetSystemMetrics(1) + "\n"); for (var h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = GetWindow(h, 2)) { if (!IsWindowVisible(h)) continue; R r; GetWindowRect(h, out r); if (r.r - r.l < 40 || r.b - r.t < 20) continue; int ex = GetWindowLong(h, -20); o.Append((h == GetForegroundWindow() ? "* " : "  ") + C(h) + " | " + T(h) + " | " + r.l + "," + r.t + " " + (r.r - r.l) + "x" + (r.b - r.t) + ((ex & 8) != 0 ? " topmost" : "") + ((ex & 0x80) != 0 ? " tool" : "") + "\n"); } return o.ToString(); }
  public static void To(string what) { for (var h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = GetWindow(h, 2)) if (IsWindowVisible(h) && (GetWindowLong(h, -20) & 0x80) == 0 && T(h).Contains(what) && C(h) != "Shell_TrayWnd") { SwitchToThisWindow(h, true); return; } Console.WriteLine("not found " + what); }
  public static void AltTab() { keybd_event(0x12, 0, 0, UIntPtr.Zero); Thread.Sleep(80); keybd_event(9, 0, 0, UIntPtr.Zero); Thread.Sleep(60); keybd_event(9, 0, 2, UIntPtr.Zero); Thread.Sleep(400); keybd_event(0x12, 0, 2, UIntPtr.Zero); }
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint c, uint t); [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, int d, UIntPtr e); [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  public struct CI { public int size, flags; public IntPtr cur; public int x, y; } [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CI c);
  public static void Key(byte k) { byte s = (byte)MapVirtualKey(k, 0); keybd_event(k, s, 0, UIntPtr.Zero); Thread.Sleep(50); keybd_event(k, s, 2, UIntPtr.Zero); }
  public static void Mouse(string p) { var a = p.Split(','); SetProcessDPIAware(); SetCursorPos(int.Parse(a[0]) - 6, int.Parse(a[1])); Thread.Sleep(60); for (int i = 0; i < 3; i++) { mouse_event(1, 2, 0, 0, UIntPtr.Zero); Thread.Sleep(60); } }
  public struct P { public int x, y; } [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(P p); [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f); [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h); [DllImport("user32.dll")] static extern IntPtr SetCursor(IntPtr h);
  public static string Under() { SetProcessDPIAware(); var c = new CI(); c.size = Marshal.SizeOf(typeof(CI)); GetCursorInfo(ref c); P p; p.x = c.x; p.y = c.y; var o = new StringBuilder(); for (var h = WindowFromPoint(p); h != IntPtr.Zero && o.Length < 900; h = GetAncestor(h, 1)) o.Append(C(h) + " enabled=" + IsWindowEnabled(h) + " style=" + GetWindowLong(h, -16).ToString("x") + " ex=" + GetWindowLong(h, -20).ToString("x") + " < ");
    for (var h = GetWindow(GetAncestor(WindowFromPoint(p), 2), 5); h != IntPtr.Zero; h = GetWindow(h, 2)) o.Append("\n   child " + C(h) + " enabled=" + IsWindowEnabled(h));
    int[] m = { 0, 1, -1, 2, -2 }; foreach (int d in m) { mouse_event(1, d, 0, 0, UIntPtr.Zero); Thread.Sleep(40); o.Append("\n   move " + d + ": " + Cursor()); } return o.ToString(); }
  public static string Cursor() { var c = new CI(); c.size = Marshal.SizeOf(typeof(CI)); GetCursorInfo(ref c); return (c.flags == 1 && c.cur != IntPtr.Zero ? "shown" : "hidden") + " " + c.flags + " " + c.cur + " " + c.x + "," + c.y; }
  public static void Shot(string f) { SetProcessDPIAware(); using (var b = new Bitmap(GetSystemMetrics(0), GetSystemMetrics(1))) { using (var g = Graphics.FromImage(b)) g.CopyFromScreen(0, 0, 0, 0, b.Size); b.Save(f); } }
}
'@
exit }
Add-Type -Path $dll
if ($op -eq 'list') { [W]::List() } elseif ($op -eq 'to') { [W]::To($arg) } elseif ($op -eq 'alttab') { [W]::AltTab() } elseif ($op -eq 'key') { [W]::Key([byte]$arg) } elseif ($op -eq 'mouse') { [W]::Mouse($arg) } elseif ($op -eq 'under') { [W]::Under() } elseif ($op -eq 'cursor') { [W]::Cursor() } elseif ($op -eq 'shot') { [W]::Shot($arg) }`)
const win = (op, arg = '') => { try { return execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS, op, String(arg)], { encoding: 'utf8', timeout: 30000 }) } catch (e) { return 'ERR ' + e.message } }
const made = win('make'); if (made.trim()) say(made); let n = 0
async function look (name, want) { // want: 'behind' or 'front'
  const t = win('list'); const f = String(++n).padStart(2, '0') + '-' + name.replace(/\W+/g, '-'); win('shot', path.resolve(out, f + '.png')); fs.writeFileSync(path.join(out, f + '.txt'), t); const l = t.split(/\r?\n/)
  const tray = l.findIndex(x => /Shell_TrayWnd/.test(x)); const mine = l.map((x, i) => /Chrome_WidgetWin.*\| .*Penumbra/.test(x) ? i : -1).filter(i => i > 0); const [, W, H] = /screen (\d+)x(\d+)/.exec(t) || []; const whole = mine.filter(i => l[i].includes(`| 0,0 ${W}x${H}`)).length
  const state = tray < 0 ? 'hidden' : tray > Math.min(...mine) ? 'behind' : 'front'; const ok = !want || (want === 'behind' ? state !== 'front' && whole >= 1 : state === 'front'); if (!ok) bad++
  say(`${ok ? 'ok   ' : 'WRONG'} ${name}: taskbar ${state}, ${whole} of ${mine.length} Penumbra windows fill the screen`); if (!ok) say(l.slice(0, 9).map(x => '        ' + x).join('\n'))
}
spawn('notepad.exe', { detached: true, stdio: 'ignore' }).unref(); await wait(4)
const p = spawn(exe, ['--remote-debugging-port=9444', '--disable-gpu', film], { detached: true, stdio: 'ignore', env: { ...process.env, PENUMBRA_LOG: path.resolve(out, 'penumbra.log'), PENUMBRA_ARGS: '--ao=null --speed=0.1 --profile=fast' } }); p.unref(); await wait(20)
const page = (await (await fetch('http://127.0.0.1:9444/json')).json()).find(x => x.type === 'page'); const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no }); let id = 0
const js = e => new Promise(ok => { setTimeout(ok, 8000); const i = ++id; const h = m => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener('message', h); ok(d.result?.result?.value) } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, returnByValue: true } })) })
await js("api.call('cmd', 'set', 'speed', '0.1')"); // no graphics card there: at full speed the picture takes the whole processor
 await js("api.call('cmd', 'set', 'pause', 'no')"); await look('in a window', null)
async function pointer (name, at, before) { // the pointer shows when it moves and goes after three seconds
  if (before) await before(); win('mouse', at); const a = win('cursor').trim(); await wait(5); const b = win('cursor').trim(); const ok = a.startsWith('shown') && b.startsWith('hidden'); if (!ok) bad++; say(`${ok ? 'ok   ' : 'WRONG'} pointer ${name}: ${a} -> ${b}`); if (!ok) say('   ' + win('under').trim() + '\n   helper running: ' + /hdrctl/.test(execFileSync('tasklist', { encoding: 'utf8' })))
}
const pause = v => () => js(`api.call('cmd', 'set', 'pause', '${v}')`); const box = win('list').match(/film - Penumbra \| (-?\d+),(-?\d+) (\d+)x(\d+)/).slice(1).map(Number)
await pointer('over the picture, in a window', [box[0] + box[2] / 2 | 0, box[1] + box[3] / 2 | 0].join()); await pointer('over the buttons, in a window', [box[0] + 60, box[1] + box[3] - 30].join())
win('key', 0x46); await wait(3); await look('full screen with F', 'behind')
for (const how of ['alttab', 'switch', 'alttab again after hiding the buttons']) {
  if (how === 'switch') win('to', 'Notepad'); else win('alttab'); await wait(2); await look(how + ', in the other program', 'front')
  if (how === 'switch') win('to', 'Penumbra'); else win('alttab'); await wait(0.3); await look(how + ', back at once', 'behind'); await wait(2); await look(how + ', back', 'behind'); if (how === 'switch') { await wait(8); await look('buttons hidden', 'behind') }
}
await pointer('over the picture, full screen', '500,400'); await wait(3); await look('pointer hidden', 'behind'); await pointer('again after ten more seconds', '520,420', () => wait(10)); await pointer('over the buttons, full screen', '300,740'); await pointer('over the title, full screen', '300,40'); await pointer('paused, full screen', '500,400', pause('yes')); await pause('no')()
win('mouse', '500,380'); await wait(1); win('key', 0x46); await wait(3); await look('left full screen', 'front')
say(bad ? bad + ' wrong' : 'all right'); done(bad ? 1 : 0)
