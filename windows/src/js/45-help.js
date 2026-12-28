// ---------- "COMMAND /?" help texts (cmd and PowerShell), and "HELP command" ----------
const CMD_USAGE = {
  whoami: `
WhoAmI has three ways of working:

Syntax 1:
    WHOAMI [/UPN | /FQDN]

Syntax 2:
    WHOAMI { [/USER] [/GROUPS] [/PRIV] }

Syntax 3:
    WHOAMI /ALL

Description:
    Shows who is signed in on this computer: the user name, its
    security identifier (SID), the groups in the access token and the
    privileges. With no switch it prints the user as domain\\username.

Parameter List:
    /USER       Shows the current user and its SID.

    /GROUPS     Shows the groups of the current user, their type,
                SID and attributes (for example "Group used for deny
                only" when not running as administrator).

    /PRIV       Shows the privileges of the current access token.

    /ALL        Shows user, groups and privileges together.

    /?          Displays this help message.

Examples:
    WHOAMI
    WHOAMI /USER
    WHOAMI /GROUPS
    WHOAMI /PRIV
    WHOAMI /ALL`,
  ping: `
Usage: ping [-t] [-a] [-n count] [-4] target_name

Options:
    -t             Ping the specified host until stopped.
                   To stop - type Control-C.
    -a             Resolve addresses to hostnames.
    -n count       Number of echo requests to send.
    -4             Force using IPv4.

Examples:
    ping 8.8.8.8
    ping -n 2 google.com
    ping -a 192.168.1.1`,
  tracert: `
Usage: tracert [-d] [-h maximum_hops] target_name

Options:
    -d                 Do not resolve addresses to hostnames.
    -h maximum_hops    Maximum number of hops to search for target.

Example:
    tracert -d 8.8.8.8`,
  nslookup: `
Usage:
   nslookup [-SubCommand ...] [{ComputerToFind| [-Server]}]
   nslookup [ - [Server]]

   nslookup name           Looks up the name with the default DNS server.
   nslookup                Starts interactive mode ("> " prompt), type
                           exit to leave it.

   Note: nslookup asks the DNS server directly; it does not read the
   hosts file (ping does).`,
  netstat: `
Displays protocol statistics and current TCP/IP network connections.

NETSTAT [-a] [-b] [-n] [-o] [-r]

  -a            Displays all connections and listening ports.
  -b            Displays the executable involved in creating each connection
                or listening port (needs administrator rights).
  -n            Displays addresses and port numbers in numerical form.
  -o            Displays the owning process ID associated with each connection.
  -r            Displays the routing table.

Examples:
    netstat -ano
    netstat -an | findstr 3389`,
  arp: `
Displays and modifies the IP-to-Physical address translation tables used by
address resolution protocol (ARP).

ARP -a [inet_addr]
ARP -g [inet_addr]

  -a            Displays current ARP entries.
  -g            Same as -a.

Example:
  > arp -a`,
  route: `
Manipulates network routing tables.

ROUTE PRINT

  PRINT         Prints the IPv4 and IPv6 route tables.`,
  getmac: `
GETMAC [/V] [/FO format]

Description:
    Shows the MAC (physical) address of each network adapter.

Parameter List:
    /V          Verbose output.

Examples:
    GETMAC
    GETMAC /V`,
  hostname: `
Prints the name of the current host.

hostname`,
  tasklist: `
TASKLIST [/SVC | /V] [/FI filter]

Description:
    Lists the processes that are running on the computer.

Parameter List:
   /SVC          Shows the services hosted in each process.

   /V            Shows more details (user name, status, window title).

   /FI filter    Shows only the processes that match the filter.

Filters:
    IMAGENAME   eq, ne    Image name
    PID         eq, ne    Process ID
    USERNAME    eq, ne    User name
    STATUS      eq, ne    RUNNING
    SERVICES    eq, ne    Service name

Examples:
    TASKLIST
    TASKLIST /SVC
    TASKLIST /V /FI "USERNAME eq Master"
    TASKLIST /FI "IMAGENAME eq svchost.exe"`,
  taskkill: `
TASKKILL [/F] { [/PID processid | /IM imagename] }

Description:
    Ends one or more processes by process ID (PID) or image name.

Parameter List:
    /PID processid   The PID of the process to end (see TASKLIST).

    /IM imagename    The image name of the process to end.

    /F               Ends the process forcefully.

Examples:
    TASKKILL /IM notepad.exe
    TASKKILL /PID 1230 /F`,
  systeminfo: `
SYSTEMINFO

Description:
    Shows the operating system, hardware, hotfixes and network
    configuration of this computer.

Examples:
    SYSTEMINFO
    SYSTEMINFO | findstr /C:"OS Name" /C:"Boot Time"`,
  shutdown: `
Usage: shutdown [/s | /r | /l | /a] [/t xxx] [/f]

    /s         Shut down the computer.
    /r         Full shutdown and restart the computer.
    /l         Log off (sign out).
    /a         Abort a system shutdown that is waiting (/t).
    /t xxx     Wait xxx seconds before shutting down.
    /f         Force running applications to close without warning.

Examples:
    shutdown /r /t 0
    shutdown /s /t 60
    shutdown /a`,
  schtasks: `
SCHTASKS /parameter [arguments]

Description:
    Creates, deletes, queries, changes and runs scheduled tasks.

Parameter List:
    /Create         Creates a new scheduled task.
    /Delete         Deletes the scheduled task(s).
    /Query          Displays all scheduled tasks.
    /Change         Changes the properties of a scheduled task.
    /Run            Runs the scheduled task on demand.

Examples:
    SCHTASKS /Query
    SCHTASKS /Create /SC DAILY /TN "Backup" /TR notepad.exe /ST 09:00
    SCHTASKS /Run /TN "Backup"
    SCHTASKS /Delete /TN "Backup" /F`,
  reg: `
REG Operation [Parameter List]

  Operation  [ QUERY | ADD | DELETE ]

  REG QUERY KeyName [/v ValueName | /ve] [/s]
  REG ADD KeyName [/v ValueName | /ve] [/t Type] [/d Data] [/f]
  REG DELETE KeyName [/v ValueName | /ve] [/f]

  KeyName   ROOTKEY\\SubKey   (HKLM, HKCU, HKCR, HKU, HKCC)
  /s        Queries all subkeys and values recursively.
  /t        REG_SZ, REG_EXPAND_SZ, REG_DWORD, REG_QWORD, REG_MULTI_SZ, REG_BINARY
  /f        Forces the change without asking.

Examples:
  REG QUERY HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run
  REG ADD HKCU\\Software\\Test /v Name /t REG_SZ /d "value" /f
  REG DELETE HKCU\\Software\\Test /f`,
  sc: `
DESCRIPTION:
        SC is a command line program used for communicating with the
        Service Control Manager and services.
USAGE:
        sc <command> [service name] <option1> <option2>...

        Commands:
          query-----------Queries the status for a service, or
                          enumerates the status for types of services.
          queryex---------Queries the extended status for a service
                          (includes the PID).
          start-----------Starts a service.
          stop------------Sends a STOP request to a service.
          qc--------------Queries the configuration of a service.
          config----------Changes the configuration of a service
                          (for example start= auto | demand | disabled).
          create----------Creates a service. (adds it to the registry, event 7045)
          delete----------Deletes a service (from the registry).

Examples:
        sc query Spooler
        sc queryex TermService
        sc config Spooler start= disabled
        sc create Updater binPath= "C:\\Users\\Public\\updater.exe" start= auto
        sc delete Updater`,
  wevtutil: `
Windows Events Command Line Utility.

Usage:
wevtutil COMMAND [ARGUMENT [ARGUMENT] ...] [/OPTION:VALUE ...]

Common commands:

el | enum-logs          List log names.
gl | get-log            Get log configuration information.
gli | get-log-info      Get log status information.
qe | query-events       Query events from a log.
cl | clear-log          Clear a log.

Examples:
  wevtutil el
  wevtutil gli Security
  wevtutil qe Security /c:5 /rd:true /f:text
  wevtutil cl Application`,
  net: `
The syntax of this command is:

NET
    [ ACCOUNTS | HELPMSG | LOCALGROUP | SESSION | SHARE | START | STOP | USE | USER | VIEW ]

Examples:
    NET USER
    NET USER Master
    NET USER ayse Pass123 /ADD
    NET LOCALGROUP Administrators
    NET ACCOUNTS
    NET START`,
  gpupdate: `
Updates Group Policy settings.

Syntax: GPUpdate [/Force]

Parameters:
    /Force     Reapplies all policy settings.`,
  timeout: `
TIMEOUT /T timeout [/NOBREAK]

Description:
    Waits for the given number of seconds (or until a key is pressed).

Parameter List:
    /T        timeout       Number of seconds to wait (-1 to 99999).
    /NOBREAK                Ignore key presses.

Examples:
    TIMEOUT /T 10`,
  attrib: `
Displays or changes file attributes.

ATTRIB [+R | -R] [+H | -H] [+S | -S] [+A | -A] [drive:][path][filename]

  +   Sets an attribute.
  -   Clears an attribute.
  R   Read-only file attribute.
  A   Archive file attribute.
  S   System file attribute.
  H   Hidden file attribute.

Examples:
  ATTRIB secret.txt
  ATTRIB +H +S secret.txt`,
  icacls: `
ICACLS name
    Displays the ACLs (permissions) of the file or folder.

Permissions in the output:
    F  - full access        M - modify access
    RX - read and execute   R - read-only access
    W  - write-only access
    (OI) object inherit     (CI) container inherit
    (I)  inherited from the parent folder

Examples:
    icacls C:\\Windows\\System32\\config
    icacls %USERPROFILE%\\Desktop`,
  findstr: `
Searches for strings in files or in command output.

FINDSTR [/I] [/V] [/N] [/C:string] strings [[drive:][path]filename]

  /I         Specifies that the search is not to be case-sensitive.
  /V         Prints only lines that do not contain a match.
  /N         Prints the line number before each line that matches.
  /C:string  Uses specified string as a literal search string.
  strings    Text to be searched for (space-separated words = OR).

Examples:
  ipconfig | findstr IPv4
  netstat -ano | findstr LISTENING
  findstr /I password C:\\Users\\Master\\Desktop\\notes.txt`,
  find: `
Searches for a text string in a file or files.

FIND [/V] [/C] [/N] [/I] "string" [[drive:][path]filename]

  /V        Displays all lines NOT containing the specified string.
  /C        Displays only the count of lines containing the string.
  /N        Displays line numbers with the displayed lines.
  /I        Ignores the case of characters when searching for the string.
  "string"  Specifies the text string to find (in double quotes).

Examples:
  ipconfig | find "Gateway"
  tasklist | find /C "svchost"`,
  more: `
Displays output one screen at a time.

MORE [drive:][path]filename
command-name | MORE`,
  sort: `
SORT [/R] [[drive:][path]filename]

  /R    Reverses the sort order (Z to A, then 9 to 0).

Example:
  tasklist | sort`,
  tree: `
Graphically displays the folder structure of a drive or path.

TREE [drive:][path] [/F]

   /F   Display the names of the files in each folder.`,
  clip: `
CLIP

Description:
    Copies the output of a command to the clipboard.

Examples:
    whoami | CLIP
    CLIP < notes.txt`,
  quser: `
Display information about users logged on to the system.

QUERY USER

  (QUSER is the same command.) The STATE column shows Active or Disc
  (disconnected); SESSIONNAME shows console or rdp-tcp#N.`,
  qwinsta: `
Display information about Remote Desktop Services sessions.

QUERY SESSION

  (QWINSTA is the same command.) rdp-tcp with state Listen means the
  Remote Desktop listener is waiting for connections.`,
  query: `
QUERY { SESSION | USER }

    QUERY SESSION       Display information about sessions.
    QUERY USER          Display information about users on the system.`,
  tsdiscon: `
Disconnects a session from a Remote Desktop Session Host server.

TSDISCON

  Disconnects your own session. The programs keep running; sign in
  again to continue where you left off.`,
  certutil: `
Usage:
  CertUtil [Options] -hashfile InFile [HashAlgorithm]
  Generate and display a cryptographic hash over a file

  HashAlgorithm: MD5 SHA1 SHA256 (default: SHA1)

Examples:
  certutil -hashfile C:\\Windows\\System32\\notepad.exe SHA256
  certutil -hashfile notes.txt MD5`,
  diskpart: `
Microsoft DiskPart version 10.0.${OS.build}.1150

DISKPART [/s script]

  Starts the DiskPart command interpreter (needs administrator rights).
  At the DISKPART> prompt use LIST DISK, LIST VOLUME, SELECT VOLUME C,
  DETAIL VOLUME, HELP and EXIT.`,
  auditpol: `
Usage: AuditPol command [<sub-command><options>]

Commands (only one command permitted per execution)
  /?               Help (context-sensitive)
  /get             Displays the current audit policy.
  /set             Sets the audit policy.
  /list            Displays selectable policy elements.

Needs an elevated (Run as administrator) command prompt.

Examples:
  auditpol /get /category:*
  auditpol /get /subcategory:"Process Creation"
  auditpol /set /subcategory:"Process Creation" /success:enable
  auditpol /set /category:"Logon/Logoff" /success:enable /failure:enable
  auditpol /list /subcategory:*

Note: in Windows Lab a category has one setting, so setting a
subcategory changes its whole category (Detailed Tracking, ...).`,
  netsh: `
Usage: netsh [context] [command]

The following commands are available:

Contexts:
advfirewall    - Changes to the 'netsh advfirewall' context.
interface      - Changes to the 'netsh interface' context.
wlan           - Changes to the 'netsh wlan' context.

Examples:
  netsh advfirewall show allprofiles
  netsh advfirewall show currentprofile
  netsh advfirewall set allprofiles state off
  netsh advfirewall firewall show rule name="Remote Desktop"
  netsh advfirewall firewall show rule name=all
  netsh advfirewall firewall set rule group="Remote Desktop" new enable=yes
  netsh advfirewall firewall add rule name="Web 8080" dir=in action=allow protocol=TCP localport=8080
  netsh advfirewall firewall delete rule name="Web 8080"
  netsh interface show interface
  netsh interface ip show config
  netsh interface ip set address "Ethernet" static 192.168.1.50 255.255.255.0 192.168.1.1
  netsh interface ip set address "Ethernet" dhcp
  netsh interface ip set dns "Ethernet" static 8.8.8.8
  netsh wlan show profiles

Commands that change settings need an elevated command prompt.`,
  // commands built into cmd.exe
  dir: `
Displays a list of files and subdirectories in a directory.

DIR [drive:][path][filename] [/A[[:]attributes]] [/B] [/R]

  /A          Displays files with specified attributes (H = hidden,
              S = system, D = directories, R = read-only).
  /B          Uses bare format (no heading information or summary).
  /R          Display alternate data streams of the file
              (for example file.exe:Zone.Identifier:$DATA).

Examples:
  DIR
  DIR /A C:\\
  DIR C:\\Windows\\System32\\*.exe`,
  cd: `
Displays the name of or changes the current directory.

CHDIR [/D] [drive:][path]
CHDIR [..]
CD [/D] [drive:][path]
CD [..]

  ..   Specifies that you want to change to the parent directory.

Type CD drive: to display the current directory in the specified drive.
Type CD without parameters to display the current drive and directory.`,
  md: `
Creates a directory.

MKDIR [drive:]path
MD [drive:]path`,
  rd: `
Removes (deletes) a directory.

RMDIR [/S] [/Q] [drive:]path
RD [/S] [/Q] [drive:]path

    /S      Removes all directories and files in the specified directory
            in addition to the directory itself.
    /Q      Quiet mode, do not ask if ok to remove a directory tree with /S`,
  del: `
Deletes one or more files.

DEL [/F] [/Q] names
ERASE [/F] [/Q] names

  names     Specifies a list of one or more files or directories.
            Wildcards may be used to delete multiple files.
  /F        Force deleting of read-only files.
  /Q        Quiet mode, do not ask if ok to delete on global wildcard`,
  type: `
Displays the contents of a text file or files.

TYPE [drive:][path]filename`,
  copy: `
Copies one or more files to another location.

COPY source destination`,
  move: `
Moves files and renames files and directories.

MOVE [drive:][path]filename1 destination`,
  ren: `
Renames a file or files.

RENAME [drive:][path]filename1 filename2.
REN [drive:][path]filename1 filename2.`,
  echo: `
Displays messages, or turns command-echoing on or off.

  ECHO [ON | OFF]
  ECHO [message]

Type ECHO without parameters to display the current echo setting.`,
  set: `
Displays, sets, or removes cmd.exe environment variables.

SET [variable=[string]]

  variable  Specifies the environment-variable name.
  string    Specifies a series of characters to assign to the variable.

Type SET without parameters to display the current environment variables.
Examples:
  SET
  SET USERNAME
  echo %windir%`,
  start: `
Starts a separate window to run a specified program or command.

START ["title"] [command/program] [parameters]

Examples:
  START notepad
  START ms-settings:
  START C:\\Windows`,
  cls: `
Clears the screen.

CLS`,
  ver: `
Displays the Windows version.

VER`,
  title: `
Sets the window title for the command prompt window.

TITLE [string]

  string       Specifies the title for the command prompt window.`,
  date: `
Displays or sets the date.

DATE [/T | date]

Type DATE without parameters to display the current date setting.`,
  time: `
Displays or sets the system time.

TIME [/T | time]

Type TIME with no parameters to display the current time setting.`,
  exit: `
Quits the CMD.EXE program (command interpreter) or the current batch
script.

EXIT`,
  cmd: `
Starts a new instance of the Windows command interpreter

CMD [/C | /K] [string]

/C      Carries out the command specified by string and then terminates
/K      Carries out the command specified by string but remains`,
  pause: `
Suspends processing of a batch program and displays the message
    Press any key to continue . . .`,
};
// sub-commands of NET have their own syntax
const NET_USAGE = {
  user: `
The syntax of this command is:

NET USER
[username [password | *] [options]]
        username {password | *} /ADD [options]
        username [/DELETE]

    NET USER                 Lists the user accounts on this computer.
    NET USER name            Shows the details of one account (last logon,
                             password last set, group memberships ...).
    NET USER name pw /ADD    Creates an account.
    NET USER name /DELETE    Deletes an account.
    NET USER name /ACTIVE:NO Disables an account.`,
  localgroup: `
The syntax of this command is:

NET LOCALGROUP
[groupname [/COMMENT:"text"]]
groupname name [...] {/ADD | /DELETE}

    NET LOCALGROUP                        Lists the local groups.
    NET LOCALGROUP Administrators         Shows the members of a group.
    NET LOCALGROUP "Remote Desktop Users" ayse /ADD`,
  accounts: `
The syntax of this command is:

NET ACCOUNTS
[/MINPWLEN:length] [/MAXPWAGE:{days | UNLIMITED}] [/UNIQUEPW:number]

    NET ACCOUNTS shows the password and account lockout policy
    (lockout threshold, duration and observation window).`,
  start: `
The syntax of this command is:

NET START
[service]

    NET START            Lists the services that are running.
    NET START Spooler    Starts a service (needs administrator rights).`,
  stop: `
The syntax of this command is:

NET STOP
service

    NET STOP Spooler     Stops a service (needs administrator rights).`,
  share: `
The syntax of this command is:

NET SHARE
sharename
          sharename=drive:path [/GRANT:user,[READ | CHANGE | FULL]]
                               [/REMARK:"text"]
          sharename /DELETE

    NET SHARE                       Lists the shares of this computer (C$, ADMIN$, IPC$ ...).
    NET SHARE Data                  Shows one share (path, permissions, users).
    NET SHARE Data=C:\\Data /GRANT:Everyone,READ
                                    Shares a folder (needs administrator rights, event 5142).
    NET SHARE Data /DELETE          Stops sharing (event 5144).`,
  use: `
The syntax of this command is:

NET USE
[devicename | *] [\\\\computername\\sharename] [password | *]
        [/USER:username]
[devicename | *] /DELETE

    NET USE                              Lists your network connections.
    NET USE Z: \\\\NAS\\Public             Maps the share as drive Z:.
    NET USE * \\\\NAS\\Public              Uses the next free drive letter.
    NET USE Y: \\\\NAS\\Backup Pass /USER:name
                                         Connects with another account (event 4648).
    NET USE Z: /DELETE                   Disconnects the drive.`,
  view: `
The syntax of this command is:

NET VIEW
[\\\\computername] [/ALL]

    NET VIEW                 Lists the computers of the workgroup.
    NET VIEW \\\\NAS           Lists the shares of a computer.
    NET VIEW \\\\NAS /ALL      Also lists hidden shares (names ending with $).`,
  session: `
The syntax of this command is:

NET SESSION

    Lists the computers connected to this computer's shares
    (needs administrator rights).`,
};
// wrap every command so that "COMMAND /?" prints its help instead of running
for (const k of Object.keys(CMD_USAGE)) {
  const run = CMDS[k];
  if (!run) continue;
  CMDS[k] = (T, a, io, ...rest) => {
    if (a && (a.includes('/?') || a.includes('-?'))) {
      if (k === 'net') { const sub = lc(a[0] || ''); return io.print(NET_USAGE[sub === 'users' ? 'user' : sub] || CMD_USAGE.net); }
      return io.print(CMD_USAGE[k]);
    }
    return run(T, a, io, ...rest);
  };
}
// HELP command: help for the commands built into cmd.exe, like Windows
const HELP_RUN = CMDS.help;
CMDS.help = (T, a, io, ...rest) => {
  const k = lc((a && a[0]) || '').replace(/^(chdir)$/, 'cd').replace(/^(mkdir)$/, 'md').replace(/^(rmdir)$/, 'rd').replace(/^(erase)$/, 'del').replace(/^(rename)$/, 'ren');
  if (!k || k === '/?') return HELP_RUN(T, a, io, ...rest);
  // like Windows, HELP only knows the commands built into cmd.exe; programs (ipconfig.exe ...) have their own /?
  if (CMD_USAGE[k] && !CMD_FILE_KEYS.has(k)) return io.print(CMD_USAGE[k]);
  io.print(`This command is not supported by the help utility.  Try "${k} /?".`);
};
