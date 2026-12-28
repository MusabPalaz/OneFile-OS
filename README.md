# OneFileOS

**Zero-install, single-file HTML desktop OS, networking & SOC training labs right in your browser.**

OneFileOS packs an entire interactive workstation—complete with a simulated OS kernel, virtual filesystem, registry/config store, multi-pane terminals, network topology simulator, packet analyzer, and blue-team forensics tools—into a standalone HTML file with **zero backend, zero VMs, and zero runtime dependencies**.

The OneFileOS project spans both **Windows-style** and **Linux** standalone single-file editions designed for hands-on IT, networking, cybersecurity, and blue-team training.

---

## Editions

- **OneFileOS — Windows Lab** (`dist/Windows.html`): Full Windows 11-style desktop environment featuring PowerShell/CMD, Windows Terminal, Registry, Event Viewer, Sysmon, Sysinternals-style utilities, Packet Tracer-style network topology builder, and Wireshark-style packet analysis.
- **OneFileOS — Linux Lab** (`dist/Linux-Lab.html`): Companion standalone single-file Ubuntu 24.04 LTS workstation edition for shell, networking, and system administration practice. See [`linux/README.md`](linux/README.md) for the student guide.

---

## Key Features (Windows Lab Edition)

### Desktop Shell & Productivity
- **Window Manager & Snap Layouts:** Multi-window desktop with 2-pane (`2v`, `2h`), 3-pane (`3t`, `3b`, `3r`), and 4-pane (`4q`) Snap Layouts, top Snap Bar drop zones, and Maximize button hover flyout.
- **Customizable Taskbar:** Drag-and-drop reordering of open taskbar apps, pinned apps, Start Search, system tray, and notifications.
- **File Explorer:** Multi-tab browsing (`Ctrl+T`, `Ctrl+W`, `Ctrl+Tab`), host OS file drag-and-drop import into the lab VM, Preview Pane (images, text, ZIP contents), right-click **Copy as path** and **Calculate SHA-256**, and NTFS permissions/ADS dialogs.
- **Advanced Search (Explorer & Taskbar Search):** Wildcard matching (`*.txt`, `img?.jpg` even when file extensions are hidden), recursive subfolder search, cross-drive search from `This PC` / `Home`, and query operators (`ext:`, `kind:`, `size:>2MB`, `content:"..."`).
- **Built-in Apps:** Photos (JPEG/PNG/EXIF metadata viewer), Snipping Tool (`Win+Shift+S`, region/window/full-screen capture, annotations, Save PNG to `Pictures`, Open in Photos), Notepad, Notepad++, 7-Zip, VLC, Edge / Intranet, and Remote Desktop (RDP).

### Terminals & System Administration
- **Windows Terminal (`wt.exe`):** Multi-tab terminal with vertical/horizontal split panes (`Alt+Shift+D`, `Alt+Shift+-`), profile selector (`Windows PowerShell`, `Command Prompt`, Admin profiles), and in-pane text search (`Ctrl+Shift+F`).
- **Command Prompt & PowerShell:** Authentic command-line utilities (`ipconfig`, `ping`, `tracert`, `nslookup`, `netstat`, `arp`, `route`, `wevtutil`, `certutil`, `vssadmin`, `reg`, `sc`, `schtasks`, `diskpart`, `icacls`, `Get-WinEvent`, etc.). PowerShell also evaluates expressions, variables, `if`/`foreach`/`for`/`while`, script blocks, `.ps1` scripts with execution policies, and `-EncodedCommand`.
- **MMC & Admin Tools:** Task Manager, Resource Monitor, Registry Editor (`regedit`), Task Scheduler, Services (`services.msc`), Local Users & Groups, Local Security Policy, Group Policy Editor, Device Manager, Disk Management, Windows Defender Firewall (`wf.msc`), IIS Manager, and Shared Folders (SMB).
- **Active Directory (RSAT):** Active Directory Users and Computers (`dsa.msc`), Group Policy Management (`gpmc.msc`) with a GPO editor, and `ActiveDirectory` cmdlets (`Get-ADUser`, `Get-ADGroupMember`, `Search-ADAccount`, `Unlock-ADAccount`, `Get-GPO`, ...) for a simulated `example.com` domain.

### Blue-Team / SOC & Forensics
- **Event Viewer & Sysmon:** `Security`, `System`, `Application`, PowerShell Script Block Logging, Defender, and `Microsoft-Windows-Sysmon/Operational` (`Event ID 1` Process Create with SHA-256 hash, `3` Network Connection, `11` File Create, `13` Registry Value Set, `22` DNS Query), plus `.evtx` export/import and `wevtutil` / `Get-WinEvent` querying.
- **Sysinternals-Style Tools:**
  - **Process Explorer (`procexp.exe`):** Parent-child process tree, signature verification highlighting, live **SHA-256 / SHA-1 / MD5** image hashing, kill process/tree, hosted services, and per-PID network connections.
  - **Autoruns (`autoruns.exe`):** Unified persistence inspector across `Logon` (`Run`/`RunOnce`/Startup folders), `Winlogon`, `Scheduled Tasks`, and `Services` with **Hide Microsoft entries**, live enable/disable toggles, deletion, and SHA-256 verification.

### Networking & Packet Analysis
- **Network Topology Simulator:** Interactive canvas with routers, Layer 2 switches, PCs, laptops, and servers; VLANs, OSPF, RIP, DHCP, ARP, static routing, auto subnet mask calculation, Telnet/SSH router CLI, `.pkt` topology import, and PuTTY client.
- **Packet Analyzer (Wireshark-style):** Live & snapshot capture, display filters (`icmp`, `dns`, `ip.addr == ...`, `tcp.port != ...`), **Follow TCP / UDP / HTTP Stream**, hex/protocol dissection, **Libpcap binary `.pcap` export/import/save**, and Statistics dialogs (**Protocol Hierarchy**, **Conversations**, **Endpoints**, **I/O Graphs**).

---

## Key Features (Linux Lab Edition)

- **Real Bash behavior:** pipes, redirection, here-documents, variables, arrays, `$(...)`, `$((...))`, globbing, `if`/`for`/`while`/`case`, functions, jobs, and shell scripts.
- **220+ commands:** `grep`, `awk`, `sed`, `find`, `jq`, `journalctl`, `systemctl`, `ss`, `dig`, `tcpdump`, `nmap`, `openssl`, `ssh-keygen`, `ufw`, `auditctl`, `faillock`, and more, with colored output and command-line editing.
- **GNOME-style desktop:** Files, Text Editor, System Monitor, Logs, Disks, Settings, firewall (GUFW), and an external **Student Laptop** for SSH/SFTP tests.

---

## Quick Start

1. Download [`dist/Windows.html`](dist/Windows.html) (or clone this repository).
2. Double-click the file to open it in any modern desktop browser (`Chrome`, `Edge`, `Firefox`).
3. Sign in with the default administrator account:
   - **Username:** `Master`
   - **Password:** `1234`
4. Everything runs **100% locally** inside that single HTML file—no server, no VMs, and no installation needed. Session changes are persisted in your browser's `localStorage` and can be wiped anytime via **Settings → System → Recovery → Reset this PC**.

---

## Building from Source

Both editions are built with plain Node.js (no `npm install` or external dependencies required):

```bash
node windows/build.js   # -> dist/Windows.html
node linux/build.js     # -> dist/Linux-Lab.html
```

---

## Repository Contents

```text
.
├── dist/
│   ├── Windows.html          # Standalone single-file OneFileOS Windows Lab
│   └── Linux-Lab.html        # Standalone single-file OneFileOS Linux Lab
├── windows/
│   ├── build.js              # Builds dist/Windows.html
│   └── src/                  # Windows Lab HTML/CSS/JS sources
├── linux/
│   ├── build.js              # Builds dist/Linux-Lab.html
│   ├── README.md             # Linux Lab student guide (TR)
│   └── src/                  # Linux Lab HTML/CSS/JS sources
├── LICENSE                   # MIT License
└── README.md
```

---

## License

Released under the [MIT License](LICENSE).

## Educational & Trademark Disclaimer

OneFileOS is an independent, educational simulator intended for cybersecurity, networking, and system administration learning. All third-party product names, interface conventions, and trademarks belong to their respective owners and are referenced solely for educational simulation purposes without affiliation or endorsement.
