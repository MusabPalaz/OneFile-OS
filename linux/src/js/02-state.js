// ---------- machine state ----------
// ST = persistent state saved in localStorage.
// RT = volatile runtime state while the machine is powered on.
const STORE_KEY = 'linux-lab-machine-v1';
const MASTER = 'master', MASTER_PW = '1234';
const HW = {
  cpu: '12th Gen Intel(R) Core(TM) i5-12400', mhz: '2500.000', cores: 6, logical: 12,
  ramMB: 16384, ramBytes: 17179869184, swapBytes: 2147483648,
  maker: 'LinuxLab Systems', model: 'Ubuntu-WS 24', bios: 'SeaBIOS 1.16.3 / QEMU',
  disk: 'Samsung SSD 980 500GB', diskDev: '/dev/nvme0n1', diskBytes: 500107862016,
  nic: 'enp0s3', nicDesc: 'Intel Corporation Ethernet Connection I219-V', mac: '52:54:00:4f:1a:7e',
  ll6: 'fe80::5054:ff:fe4f:1a7e', gpu: 'Intel(R) UHD Graphics 770',
};
const OS = {
  name: 'Ubuntu 24.04.1 LTS', pretty: 'Ubuntu 24.04.1 LTS', version: '24.04.1 LTS (Noble Numbat)',
  codename: 'noble', kernel: '6.8.0-48-generic', arch: 'x86_64',
};
let ST = null;
const RT = {
  on: false, session: null, procs: [], nextPid: 0, svc: {}, bootTime: 0, dnsCache: [],
  locked: false, lastInput: Date.now(), wins: [], clip: null, sshSessions: [], arp: {},
  ports: {}, httpServers: {},
};

// ---------- filesystem node builders (POSIX case-sensitive) ----------
const SYS_DATE = Date.UTC(2024, 7, 29, 10, 15, 0);
function D(n, kids = [], o = {}) {
  const c = {};
  for (const k of kids) c[k.n] = k;
  return Object.assign({ n, t: 'd', c, mode: o.mode !== undefined ? o.mode : 0o755, uid: o.uid || 0, gid: o.gid || 0, ct: o.ct || SYS_DATE, mt: o.mt || SYS_DATE }, o);
}
function F(n, s, o = {}) {
  return Object.assign({ n, t: 'f', s: s || 0, mode: o.mode !== undefined ? o.mode : 0o644, uid: o.uid || 0, gid: o.gid || 0, ct: o.ct || SYS_DATE, mt: o.mt || SYS_DATE }, o);
}
function L(n, target, o = {}) {
  return Object.assign({ n, t: 'l', target, mode: 0o777, uid: o.uid || 0, gid: o.gid || 0, ct: o.ct || SYS_DATE, mt: o.mt || SYS_DATE }, o);
}
function B(n, s, desc, o = {}) {
  return F(n, s, Object.assign({ mode: 0o755, bin: true, desc }, o));
}

const HOSTS_DEFAULT = `127.0.0.1\tlocalhost
127.0.1.1\tlinuxlab

# The following lines are desirable for IPv6 capable hosts
::1     ip6-localhost ip6-loopback
fe00::0 ip6-localnet
ff00::0 ip6-mcastprefix
ff02::1 ip6-allnodes
ff02::2 ip6-allrouters
`;

const README = `Welcome to Linux Lab (Ubuntu 24.04.1 LTS)
=========================================

This is a simplified Ubuntu 24.04 LTS desktop and terminal running inside a single file.
Nothing you do here touches your real computer. Break things, explore, try again.

  Hostname : linuxlab
  User     : master
  Password : 1234   (this password can't be changed)
  Sudo     : master is in the sudo and adm groups

Where to start
--------------
  * Left Dock        -> Files, Firefox, Terminal, Text Editor, System Monitor, Logs, Settings, GUFW
  * Bottom-left icon -> Show Apps (all installed apps and search)
  * Top Bar (right)  -> Student Laptop (external SSH / SFTP / Port Probe), USB flash drive, Power

Things Ubuntu remembers about you
---------------------------------
  * Log out or lock screen, enter a wrong password, run sudo, or connect over SSH from
    Student Laptop -> inspect /var/log/auth.log, /var/log/ufw.log, and journalctl.
  * Try: whoami, id, ls -la, ps aux, ss -tulpn, ufw status, systemctl status ssh

Your changes are saved in this browser. To start over:
  Settings > System > Recovery > Reset Linux Lab
`;

const OS_RELEASE = `PRETTY_NAME="Ubuntu 24.04.1 LTS"
NAME="Ubuntu"
VERSION_ID="24.04"
VERSION="24.04.1 LTS (Noble Numbat)"
VERSION_CODENAME=noble
ID=ubuntu
ID_LIKE=debian
HOME_URL="https://www.ubuntu.com/"
SUPPORT_URL="https://help.ubuntu.com/"
BUG_REPORT_URL="https://bugs.launchpad.net/ubuntu/"
`;

const LSB_RELEASE = `DISTRIB_ID=Ubuntu
DISTRIB_RELEASE=24.04
DISTRIB_CODENAME=noble
DISTRIB_DESCRIPTION="Ubuntu 24.04.1 LTS"
`;

const SSHD_CONFIG_DEFAULT = `# OpenSSH Server configuration
Include /etc/ssh/sshd_config.d/*.conf

Port 22
AddressFamily any
ListenAddress 0.0.0.0

PermitRootLogin prohibit-password
PubkeyAuthentication yes
AuthorizedKeysFile\t.ssh/authorized_keys .ssh/authorized_keys2
PasswordAuthentication yes
KbdInteractiveAuthentication no
UsePAM yes
X11Forwarding yes
PrintMotd no
AcceptEnv LANG LC_*
Subsystem\tsftp\t/usr/lib/openssh/sftp-server
`;

const SUDOERS_DEFAULT = `#
# This file MUST be edited with the 'visudo' command as root.
#
Defaults\tenv_reset
Defaults\tmail_badpass
Defaults\tsecure_path="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin"

# User privilege specification
root\tALL=(ALL:ALL) ALL

# Members of the admin group may gain root privileges
%admin ALL=(ALL) ALL

# Allow members of group sudo to execute any command
%sudo\tALL=(ALL:ALL) ALL
`;

const CRONTAB_DEFAULT = `# /etc/crontab: system-wide crontab
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

# Example of job definition:
# .---------------- minute (0 - 59)
# |  .------------- hour (0 - 23)
# |  |  .---------- day of month (1 - 31)
# |  |  |  .------- month (1 - 12) OR jan,feb,mar,apr ...
# |  |  |  |  .---- day of week (0 - 6) (Sunday=0 or 7)
# *  *  *  *  * user-name command to be executed
17 *\t* * *\troot\tcd / && run-parts --report /etc/cron.hourly
25 6\t* * *\troot\ttest -x /usr/sbin/anacron || { cd / && run-parts --report /etc/cron.daily; }
47 6\t* * 7\troot\ttest -x /usr/sbin/anacron || { cd / && run-parts --report /etc/cron.weekly; }
`;

const SMB_CONF_DEFAULT = `[global]
   workgroup = WORKGROUP
   server string = %h server (Samba, Ubuntu)
   log file = /var/log/samba/log.%m
   max log size = 1000
   server role = standalone server
   map to guest = bad user

[homes]
   comment = Home Directories
   browseable = no
   read only = yes
   valid users = %S
`;

const BASHRC_DEFAULT = `# ~/.bashrc: executed by bash(1) for non-login shells.
case $- in
    *i*) ;;
      *) return;;
esac

HISTCONTROL=ignoreboth
HISTSIZE=1000
HISTFILESIZE=2000

alias ll='ls -alF'
alias la='ls -A'
alias l='ls -CF'
`;

const BACKUP_SH = `#!/bin/bash
# Simple lab backup script (try: ls -l, ./backup.sh, chmod +x backup.sh)
echo "Backing up Documents for user: $USER"
date
`;

const SERVICES_FILE = `# Network services, Internet style
ftp-data        20/tcp
ftp             21/tcp
ssh             22/tcp                          # SSH Remote Login Protocol
telnet          23/tcp
smtp            25/tcp          mail
domain          53/tcp                          # Domain Name Server
domain          53/udp
http            80/tcp          www             # WorldWideWeb HTTP
kerberos        88/tcp          kerberos5
pop3            110/tcp
sunrpc          111/tcp         portmapper
ntp             123/udp
netbios-ns      137/udp
netbios-dgm     138/udp
netbios-ssn     139/tcp
imap2           143/tcp         imap
snmp            161/udp
https           443/tcp                         # HTTP over TLS
microsoft-ds    445/tcp                         # SMB directly over TCP
ipp             631/tcp                         # Internet Printing Protocol
mysql           3306/tcp
rdp             3389/tcp
`;

const BIN_LIST = [
  ['bash', 1446024, 'GNU Bourne Again SHell'], ['sh', 125688, 'POSIX shell (dash)'], ['ls', 142312, 'list directory contents'],
  ['cat', 43520, 'concatenate files and print on the standard output'], ['tac', 43456, 'concatenate and print files in reverse'],
  ['nl', 39200, 'number lines of files'], ['head', 47552, 'output the first part of files'], ['tail', 72256, 'output the last part of files'],
  ['less', 194520, 'opposite of more'], ['more', 43288, 'file perusal filter'], ['grep', 215040, 'print lines that match patterns'],
  ['egrep', 215040, 'extended grep'], ['awk', 168960, 'pattern scanning and processing language'], ['sed', 125392, 'stream editor'],
  ['cut', 47488, 'remove sections from each line of files'], ['sort', 117328, 'sort lines of text files'], ['uniq', 43392, 'report or omit repeated lines'],
  ['wc', 47552, 'print newline, word, and byte counts'], ['tr', 47488, 'translate or delete characters'], ['tee', 39232, 'read from stdin and write to stdout and files'],
  ['find', 252416, 'search for files in a directory hierarchy'], ['which', 946, 'locate a command'], ['whereis', 63808, 'locate the binary, source, and manual page'],
  ['file', 27000, 'determine file type'], ['stat', 80448, 'display file or file system status'], ['touch', 92640, 'change file timestamps'],
  ['mkdir', 76224, 'make directories'], ['rmdir', 43328, 'remove empty directories'], ['cp', 138304, 'copy files and directories'],
  ['mv', 142432, 'move (rename) files'], ['rm', 68032, 'remove files or directories'], ['ln', 68032, 'make links between files'],
  ['readlink', 47488, 'print resolved symbolic links'], ['chmod', 63936, 'change file mode bits'], ['chown', 72192, 'change file owner and group'],
  ['chgrp', 63936, 'change group ownership'], ['tar', 543280, 'an archiving utility'], ['gzip', 100768, 'compress or expand files'],
  ['gunzip', 100768, 'decompress gzip files'], ['zip', 227400, 'package and compress archive files'], ['unzip', 186960, 'extract compressed files in a ZIP archive'],
  ['md5sum', 47488, 'compute and check MD5 message digest'], ['sha1sum', 47488, 'compute and check SHA1 message digest'],
  ['sha256sum', 47488, 'compute and check SHA256 message digest'], ['base64', 43392, 'base64 encode/decode data'],
  ['strings', 43584, 'print printable character sequences in files'], ['xxd', 23104, 'make a hexdump or do the reverse'],
  ['hexdump', 51680, 'display file contents in hexadecimal'], ['diff', 199560, 'compare files line by line'],
  ['echo', 35136, 'display a line of text'], ['printf', 55680, 'format and print data'], ['env', 43328, 'run a program in a modified environment'],
  ['printenv', 39232, 'print all or part of environment'], ['date', 104992, 'print or set the system date and time'],
  ['cal', 43504, 'display a calendar'], ['sleep', 35200, 'delay for a specified amount of time'], ['basename', 35200, 'strip directory and suffix from filenames'],
  ['dirname', 35200, 'strip last component from file name'], ['realpath', 47488, 'print the resolved path'], ['tree', 92400, 'list contents of directories in a tree-like format'],
  ['nano', 301640, 'Nano Text Editor'], ['vim', 3389000, 'Vi IMproved, a programmer text editor'], ['vi', 3389000, 'Vi IMproved'],
  ['man', 117168, 'interface to the system reference manuals'], ['python3', 6841600, 'Python 3 interpreter'],
  ['uname', 39296, 'print system information'], ['hostname', 27000, 'show or set the system host name'], ['hostnamectl', 35400, 'control the system hostname'],
  ['timedatectl', 51800, 'control the system time and date'], ['uptime', 18800, 'tell how long the system has been running'],
  ['free', 35200, 'display amount of free and used memory'], ['df', 92640, 'report file system space usage'], ['du', 100992, 'estimate file space usage'],
  ['lsblk', 138400, 'list block devices'], ['mount', 51712, 'mount a filesystem', 0o4755], ['umount', 39424, 'unmount filesystems', 0o4755],
  ['lscpu', 96400, 'display information about the CPU architecture'], ['lspci', 92512, 'list all PCI devices'], ['lsusb', 142000, 'list USB devices'],
  ['dmesg', 88400, 'print or control the kernel ring buffer'], ['ps', 138400, 'report a snapshot of the current processes'],
  ['top', 129600, 'display Linux processes'], ['pgrep', 35300, 'look up processes based on name'], ['pkill', 35300, 'signal processes based on name'],
  ['kill', 31040, 'send a signal to a process'], ['killall', 35136, 'kill processes by name'], ['lsof', 187500, 'list open files'],
  ['whoami', 35200, 'print effective user ID'], ['id', 43456, 'print real and effective user and group IDs'], ['groups', 35200, 'print the groups a user is in'],
  ['who', 51712, 'show who is logged on'], ['w', 27100, 'show who is logged on and what they are doing'],
  ['last', 47500, 'show a listing of last logged in users'], ['lastb', 47500, 'show a listing of last bad login attempts'], ['users', 35200, 'print the user names of currently logged in users'],
  ['passwd', 68208, 'change user password', 0o4755], ['chsh', 53040, 'change login shell', 0o4755],
  ['sudo', 281624, 'execute a command as another user', 0o4755], ['su', 55680, 'run a command with substitute user and group ID', 0o4755],
  ['systemctl', 924000, 'control the systemd system and service manager'], ['journalctl', 321400, 'query the systemd journal'],
  ['crontab', 47600, 'maintain crontab files for individual users', 0o2755],
  ['ip', 628000, 'show / manipulate routing, network devices, interfaces'], ['ss', 176400, 'utility to investigate sockets'],
  ['ping', 88600, 'send ICMP ECHO_REQUEST to network hosts', 0o4755], ['traceroute', 68200, 'print the route packets trace to network host'],
  ['dig', 134500, 'DNS lookup utility'], ['nslookup', 101200, 'query Internet name servers interactively'], ['host', 97100, 'DNS lookup utility'],
  ['curl', 271000, 'transfer a URL'], ['wget', 524000, 'non-interactive network downloader'], ['nc', 43200, 'arbitrary TCP and UDP connections and listens'],
  ['ssh', 892000, 'OpenSSH remote login client'], ['scp', 162000, 'OpenSSH secure file copy'], ['sftp', 194000, 'OpenSSH secure file transfer'],
  ['smbclient', 178400, 'ftp-like client to access SMB/CIFS resources'], ['apt', 22800, 'command-line package interface'], ['apt-get', 47400, 'APT package handling utility'],
  ['dpkg', 344000, 'package manager for Debian'], ['clamscan', 241000, 'scan files and directories for viruses'], ['freshclam', 163000, 'update virus databases'],
  ['xdg-open', 24000, 'opens a file or URL in the user preferred application'], ['firefox', 620000, 'Mozilla Firefox Web Browser'],
  ['gnome-terminal', 410000, 'GNOME Terminal'], ['nautilus', 1980000, 'GNOME Files'], ['gnome-text-editor', 720000, 'GNOME Text Editor'],
  ['gnome-system-monitor', 850000, 'GNOME System Monitor'], ['gnome-logs', 310000, 'GNOME Logs Viewer'],
  ['gnome-control-center', 2450000, 'GNOME Settings'], ['gufw', 180000, 'Uncomplicated Firewall GUI'], ['gnome-disks', 620000, 'GNOME Disks'],
  ['rev', 88864, 'reverse lines characterwise'], ['seq', 106496, 'print a sequence of numbers'], ['xargs', 54032, 'build and execute command lines from standard input'],
  ['paste', 130816, 'merge lines of files'], ['column', 152528, 'columnate lists'], ['comm', 67616, 'compare two sorted files line by line'],
  ['cmp', 50608, 'compare two files byte by byte'], ['fold', 44432, 'wrap each input line to fit in specified width'], ['shuf', 32192, 'generate random permutations'],
  ['fgrep', 132272, 'fixed-string grep'], ['zgrep', 171008, 'search possibly compressed files'], ['zcat', 102848, 'print compressed files'],
  ['zless', 42416, 'view compressed files'], ['expr', 85168, 'evaluate expressions'], ['bc', 163392, 'an arbitrary precision calculator language'],
  ['yes', 167680, 'output a string repeatedly until killed'], ['locate', 121424, 'find files by name'], ['watch', 99520, 'execute a program periodically, showing output fullscreen'],
  ['timeout', 72256, 'run a command with a time limit'], ['nohup', 54832, 'run a command immune to hangups'], ['nice', 95600, 'run a program with modified scheduling priority'],
  ['pstree', 83200, 'display a tree of processes'], ['pidof', 33712, 'find the process ID of a running program'], ['vmstat', 95216, 'report virtual memory statistics'],
  ['lsmod', 98224, 'show the status of modules in the Linux kernel'], ['lsb_release', 77696, 'print distribution-specific information'], ['lastlog', 70192, 'report the most recent login of all users'],
  ['getent', 108224, 'get entries from Name Service Switch libraries'], ['logger', 102912, 'enter messages into the system log'], ['getfacl', 124608, 'get file access control lists'],
  ['lsattr', 49728, 'list file attributes on a Linux file system'], ['mktemp', 185808, 'create a temporary file or directory'], ['dir', 115440, 'list directory contents'],
  ['gawk', 128688, 'pattern scanning and processing language'], ['whois', 159632, 'client for the whois directory service'], ['telnet', 92240, 'user interface to the TELNET protocol'],
  ['tcpdump', 73600, 'dump traffic on a network'], ['ssh-keygen', 91824, 'OpenSSH authentication key utility'], ['openssl', 151136, 'OpenSSL command line program'],
  ['apt-cache', 100384, 'query the APT cache'], ['whatis', 50416, 'display one-line manual page descriptions'], ['apropos', 170560, 'search the manual page names and descriptions'],
  ['test', 105696, 'check file types and compare values'], ['true', 28880, 'do nothing, successfully'], ['false', 103520, 'do nothing, unsuccessfully'],
];

const SBIN_LIST = [
  ['sshd', 1024800, 'OpenSSH Daemon'], ['ufw', 62400, 'program for managing a netfilter firewall'], ['iptables', 112400, 'administration tool for IPv4 packet filtering'],
  ['cron', 55600, 'daemon to execute scheduled commands'], ['rsyslogd', 692000, 'reliable and extended syslogd'],
  ['auditd', 184000, 'Linux Audit daemon'], ['auditctl', 112000, 'utility to assist controlling the kernel audit system'],
  ['ausearch', 148000, 'query audit daemon logs'], ['aureport', 132000, 'produce summary reports of audit daemon logs'],
  ['useradd', 142000, 'create a new user'], ['adduser', 39200, 'add a user or group to the system'], ['userdel', 92400, 'delete a user account'],
  ['usermod', 129000, 'modify a user account'], ['groupadd', 68000, 'create a new group'], ['groupdel', 59800, 'delete a group'],
  ['gpasswd', 84000, 'administer /etc/group and /etc/gshadow'], ['chage', 76000, 'change user password expiry information'],
  ['faillock', 39200, 'tool for displaying and modifying authentication failure record files'], ['visudo', 268000, 'edit the sudoers file'],
  ['fdisk', 142000, 'manipulate disk partition table'], ['blkid', 84000, 'locate/print block device attributes'],
  ['ifconfig', 84000, 'configure a network interface'], ['route', 64000, 'show / manipulate the IP routing table'],
  ['arp', 68000, 'manipulate the system ARP cache'], ['netstat', 154000, 'print network connections'], ['service', 6400, 'run a System V init script'],
  ['smbd', 182000, 'Samba SMB/CIFS server'], ['clamd', 298000, 'anti-virus daemon'], ['NetworkManager', 3120000, 'network management daemon'],
  ['reboot', 92000, 'reboot the machine'], ['poweroff', 92000, 'power-off the machine'], ['shutdown', 92000, 'halt, power-off or reboot the machine'], ['swapon', 47400, 'enable devices and files for paging and swapping'],
];

function userHome(name, uid, gid, t) {
  const o = { uid, gid, ct: t, mt: t };
  return D(name, [
    D('Desktop', [], o),
    D('Documents', [], o),
    D('Downloads', [], o),
    D('Pictures', [], o),
    D('Music', [], o),
    D('Videos', [], o),
    D('.ssh', [F('authorized_keys', 0, Object.assign({ text: '# SSH public keys authorized for this user\n', mode: 0o600 }, o))], Object.assign({ mode: 0o700 }, o)),
    D('.local', [D('share', [D('Trash', [D('files', [], o), D('info', [], o)], o)], o)], o),
    F('.bashrc', 0, Object.assign({ text: BASHRC_DEFAULT }, o)),
    F('.profile', 0, Object.assign({ text: '# ~/.profile: executed by the command interpreter for login shells.\nPATH="$HOME/.local/bin:$PATH"\n' }, o)),
    F('.bash_history', 0, Object.assign({ text: '', mode: 0o600 }, o)),
  ], Object.assign({ mode: 0o750 }, o));
}

function buildFs(t0) {
  const tU = t0 + 3600000;
  const master = userHome(MASTER, 1000, 1000, t0);
  const mc = master.c;
  mc.Desktop.c['Welcome to Linux Lab.txt'] = F('Welcome to Linux Lab.txt', README.length, { text: README, uid: 1000, gid: 1000, ct: tU, mt: tU });
  mc.Documents.c['meeting-notes.txt'] = F('meeting-notes.txt', 0, { text: 'Weekly SOC & Linux meeting\n- Always inspect /var/log/auth.log for SSH brute-force attempts\n- Check ss -tulpn and systemctl list-units --type=service\n- Keep UFW enabled with least privilege\n', uid: 1000, gid: 1000, ct: tU + DAY, mt: tU + 2 * DAY });
  mc.Documents.c['shopping-list.txt'] = F('shopping-list.txt', 0, { text: 'milk\nbread\ncoffee\nUSB flash drive (32 GB)\n', uid: 1000, gid: 1000, ct: tU + 3 * DAY, mt: tU + 3 * DAY });
  mc.Documents.c['backup.sh'] = F('backup.sh', BACKUP_SH.length, { text: BACKUP_SH, mode: 0o644, uid: 1000, gid: 1000, ct: tU + 2 * DAY, mt: tU + 2 * DAY });
  mc.Documents.c['projects'] = D('projects', [F('plan.txt', 0, { text: 'Linux Lab plan\n1. Practice bash pipelines (grep, awk, sort, uniq)\n2. Practice chmod, chown & SUID\n3. Practice systemd, cron, UFW & SSH logs\n', uid: 1000, gid: 1000, ct: tU + 4 * DAY, mt: tU + 4 * DAY })], { uid: 1000, gid: 1000, ct: tU + 4 * DAY, mt: tU + 4 * DAY });
  mc.Downloads.c['ubuntu-24.04.1-desktop-amd64.iso'] = F('ubuntu-24.04.1-desktop-amd64.iso', 6203355136, { uid: 1000, gid: 1000, ct: tU + 5 * DAY, mt: tU + 5 * DAY });
  mc.Downloads.c['report-2026.pdf'] = F('report-2026.pdf', 482113, { uid: 1000, gid: 1000, ct: tU + 6 * DAY, mt: tU + 6 * DAY });
  mc.Downloads.c['tools.tar.gz'] = F('tools.tar.gz', 1249280, { uid: 1000, gid: 1000, ct: tU + 4 * DAY, mt: tU + 4 * DAY });
  mc.Downloads.c['vlc-3.0.21.deb'] = F('vlc-3.0.21.deb', 44195616, { uid: 1000, gid: 1000, ct: tU + DAY, mt: tU + DAY });
  mc.Pictures.c['holiday.jpg'] = F('holiday.jpg', 3245112, { uid: 1000, gid: 1000, ct: tU + 2 * DAY, mt: tU + 2 * DAY });

  const usrBin = D('bin', BIN_LIST.map(([n, s, d, m]) => B(n, s, d, m ? { mode: m } : {})));
  const usrSbin = D('sbin', SBIN_LIST.map(([n, s, d]) => B(n, s, d)));
  const systemdUnits = D('system', DEFAULT_SVCS.map(s => F(s.name + '.service', 0, {
    text: `[Unit]\nDescription=${s.desc}\nAfter=network.target\n\n[Service]\nType=${s.type || 'simple'}\nExecStart=${s.exec}\nRestart=on-failure\n\n[Install]\nWantedBy=multi-user.target\n`,
  })));

  return D('/', [
    L('bin', 'usr/bin'),
    L('sbin', 'usr/sbin'),
    L('lib', 'usr/lib'),
    D('boot', [
      F('vmlinuz-6.8.0-48-generic', 14823936, { mode: 0o600 }),
      F('initrd.img-6.8.0-48-generic', 72481024, { mode: 0o600 }),
      D('grub', [F('grub.cfg', 0, { mode: 0o600, text: '# GRUB configuration\nset default="0"\nset timeout=0\n' })]),
    ]),
    D('dev', []),
    D('etc', [
      F('os-release', OS_RELEASE.length, { text: OS_RELEASE }),
      F('lsb-release', LSB_RELEASE.length, { text: LSB_RELEASE }),
      F('hostname', 9, { text: 'linuxlab\n' }),
      F('hosts', HOSTS_DEFAULT.length, { text: HOSTS_DEFAULT }),
      F('resolv.conf', 0, { text: '# Managed by systemd-resolved\nnameserver 192.168.1.1\nsearch lan\n' }),
      F('nsswitch.conf', 0, { text: 'passwd:         files systemd\ngroup:          files systemd\nshadow:         files systemd\nhosts:          files dns\nservices:       db files\n' }),
      F('services', SERVICES_FILE.length, { text: SERVICES_FILE }),
      F('fstab', 0, { text: '# /etc/fstab: static file system information.\nUUID=a1b2c3d4-0001-4a2b-8c3d-112233445566 /               ext4    errors=remount-ro 0       1\nUUID=ABCD-1234                            /boot/efi       vfat    umask=0077        0       1\n/swap.img                                 none            swap    sw                0       0\n' }),
      F('passwd', 0, { text: '' }),
      F('shadow', 0, { text: '', mode: 0o640, gid: 42 }),
      F('group', 0, { text: '' }),
      F('sudoers', SUDOERS_DEFAULT.length, { text: SUDOERS_DEFAULT, mode: 0o440 }),
      D('sudoers.d', [F('README', 0, { text: '# Drop-in files for sudoers rules\n', mode: 0o440 })], { mode: 0o750 }),
      F('login.defs', 0, { text: 'PASS_MAX_DAYS\t99999\nPASS_MIN_DAYS\t0\nPASS_WARN_AGE\t7\nUID_MIN\t\t1000\nUID_MAX\t\t60000\nCREATE_HOME\tyes\nUMASK\t\t022\n' }),
      F('crontab', CRONTAB_DEFAULT.length, { text: CRONTAB_DEFAULT }),
      D('cron.d', [
        F('e2scrub_all', 0, { text: '30 3 * * 0 root test -e /run/systemd/system || SERVICE_MODE=1 /sbin/e2scrub_all -A -r\n' }),
        F('anacron', 0, { text: '30 7 * * * root [ -x /etc/init.d/anacron ] && /usr/sbin/anacron -s >/dev/null\n' }),
      ]),
      D('cron.daily', [
        F('apt-compat', 0, { mode: 0o755, text: '#!/bin/sh\n# daily apt check\n' }),
        F('logrotate', 0, { mode: 0o755, text: '#!/bin/sh\n/usr/sbin/logrotate /etc/logrotate.conf\n' }),
      ]),
      D('ssh', [
        F('sshd_config', SSHD_CONFIG_DEFAULT.length, { text: SSHD_CONFIG_DEFAULT }),
        D('sshd_config.d', []),
      ]),
      D('netplan', [F('01-netcfg.yaml', 0, { mode: 0o600, text: '' })]),
      D('systemd', [D('system', [
        D('multi-user.target.wants', []),
      ])]),
      D('samba', [F('smb.conf', SMB_CONF_DEFAULT.length, { text: SMB_CONF_DEFAULT })]),
      D('audit', [F('audit.rules', 0, { mode: 0o640, text: '-w /etc/shadow -p rwa -k identity\n-w /etc/passwd -p wa -k identity\n-w /etc/sudoers -p wa -k sudoers_changes\n' })]),
      D('ufw', [F('ufw.conf', 0, { text: 'ENABLED=yes\nLOGLEVEL=low\n' })]),
      F('profile', 0, { text: '# /etc/profile: system-wide .profile file for the Bourne shell.\n' }),
      F('bash.bashrc', 0, { text: '# System-wide .bashrc file for interactive bash(1) shells.\n' }),
      F('motd', 0, { text: 'Welcome to Ubuntu 24.04.1 LTS (GNU/Linux 6.8.0-48-generic x86_64)\n\n * Documentation:  https://help.ubuntu.com\n * Lab Guide:      See ~/Desktop/Welcome to Linux Lab.txt\n' }),
    ]),
    D('home', [master]),
    D('media', [D(MASTER, [], { uid: 1000, gid: 1000 })]),
    D('mnt', []),
    D('opt', []),
    D('proc', []),
    D('root', [
      F('.bashrc', 0, { text: BASHRC_DEFAULT, mode: 0o644 }),
      F('.bash_history', 0, { text: 'systemctl status ssh\nufw status verbose\ntail -n 20 /var/log/auth.log\n', mode: 0o600 }),
      F('notes.txt', 0, { mode: 0o600, text: 'Root admin checklist:\n1. Verify UFW rules before enabling external SSH\n2. Monitor /var/log/auth.log and /var/log/audit/audit.log\n' }),
    ], { mode: 0o700 }),
    D('run', [D('systemd', [])]),
    D('srv', []),
    D('sys', []),
    D('tmp', [], { mode: 0o1777 }),
    D('usr', [
      usrBin,
      usrSbin,
      D('lib', [D('systemd', [systemdUnits]), D('openssh', [B('sftp-server', 124800, 'OpenSSH SFTP server subsystem')])]),
      D('local', [D('bin', []), D('sbin', [])]),
      D('share', [D('doc', []), D('man', [])]),
    ]),
    D('var', [
      D('log', [
        F('auth.log', 0, { text: '', mode: 0o640, uid: 104, gid: 4 }),
        F('syslog', 0, { text: '', mode: 0o640, uid: 104, gid: 4 }),
        F('kern.log', 0, { text: '', mode: 0o640, uid: 104, gid: 4 }),
        F('ufw.log', 0, { text: '', mode: 0o640, uid: 104, gid: 4 }),
        F('dpkg.log', 0, { text: '', mode: 0o644 }),
        D('apt', [F('history.log', 0, { text: '', mode: 0o644 })]),
        D('audit', [F('audit.log', 0, { text: '', mode: 0o600 })], { mode: 0o750 }),
        D('clamav', [F('clamav.log', 0, { text: '', mode: 0o640, gid: 4 })]),
      ]),
      D('spool', [D('cron', [D('crontabs', [], { mode: 0o1777 })])]),
      D('lib', [D('clamav', [D('quarantine', [], { mode: 0o700 })])]),
      D('www', [D('html', [F('index.html', 0, { text: '<!doctype html><html><body><h1>Ubuntu Apache2 Default Page</h1><p>Hosted on linuxlab (192.168.1.105)</p></body></html>\n' })])]),
    ]),
  ]);
}

// ---------- services ----------
const DEFAULT_SVCS = [
  { name: 'systemd-journald', desc: 'Journal Service', exec: '/lib/systemd/systemd-journald', en: true, run: true, user: 'root' },
  { name: 'systemd-udevd', desc: 'Rule-based Manager for Device Events and Files', exec: '/lib/systemd/systemd-udevd', en: true, run: true, user: 'root' },
  { name: 'dbus', desc: 'D-Bus System Message Bus', exec: '/usr/bin/dbus-daemon --system', en: true, run: true, user: 'messagebus' },
  { name: 'NetworkManager', desc: 'Network Manager', exec: '/usr/sbin/NetworkManager --no-daemon', en: true, run: true, user: 'root' },
  { name: 'systemd-resolved', desc: 'Network Name Resolution', exec: '/lib/systemd/systemd-resolved', en: true, run: true, user: 'systemd-resolve' },
  { name: 'rsyslog', desc: 'System Logging Service', exec: '/usr/sbin/rsyslogd -n -iNONE', en: true, run: true, user: 'syslog' },
  { name: 'cron', desc: 'Regular background program processing daemon', exec: '/usr/sbin/cron -f -P', en: true, run: true, user: 'root' },
  { name: 'ssh', alias: 'sshd', desc: 'OpenBSD Secure Shell server', exec: 'sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups', en: true, run: true, user: 'root', type: 'notify' },
  { name: 'ufw', desc: 'Uncomplicated firewall', exec: '/lib/ufw/ufw-init start quiet', en: true, run: true, user: 'root', oneshot: true },
  { name: 'auditd', desc: 'Security Auditing Service', exec: '/sbin/auditd', en: true, run: true, user: 'root' },
  { name: 'clamav-daemon', desc: 'Clam AntiVirus userspace daemon', exec: '/usr/sbin/clamd --foreground=true', en: true, run: true, user: 'clamav' },
  { name: 'gdm3', desc: 'GNOME Display Manager', exec: '/usr/sbin/gdm3', en: true, run: true, user: 'root' },
  { name: 'cups', desc: 'CUPS Scheduler', exec: '/usr/sbin/cupsd -l', en: true, run: true, user: 'root' },
  { name: 'avahi-daemon', desc: 'Avahi mDNS/DNS-SD Stack', exec: 'avahi-daemon: running [linuxlab.local]', en: true, run: true, user: 'avahi' },
  { name: 'smbd', desc: 'Samba SMB Daemon', exec: '/usr/sbin/smbd --foreground --no-process-group', en: false, run: false, user: 'root' },
  { name: 'apache2', desc: 'The Apache HTTP Server', exec: '/usr/sbin/apache2 -k start', en: false, run: false, user: 'www-data' },
  { name: 'unattended-upgrades', desc: 'Unattended Upgrades Shutdown', exec: '/usr/share/unattended-upgrades/unattended-upgrade-shutdown', en: true, run: false, user: 'root', oneshot: true },
];

// ---------- installed & available packages ----------
const PKG_CATALOG = [
  { name: 'bash', ver: '5.2.21-2ubuntu4', sec: 'shells', size: 1840, desc: 'GNU Bourne Again SHell' },
  { name: 'coreutils', ver: '9.4-3ubuntu6', sec: 'utils', size: 14200, desc: 'GNU core utilities' },
  { name: 'openssh-server', ver: '1:9.6p1-3ubuntu13', sec: 'net', size: 1580, desc: 'secure shell (SSH) server, for secure access from remote machines', bin: '/usr/sbin/sshd' },
  { name: 'ufw', ver: '0.36.2-6', sec: 'admin', size: 920, desc: 'program for managing a Netfilter firewall', bin: '/usr/sbin/ufw' },
  { name: 'auditd', ver: '1:3.1.2-2.1build1', sec: 'admin', size: 1080, desc: 'User space tools for security auditing', bin: '/usr/sbin/auditd' },
  { name: 'clamav', ver: '1.0.7+dfsg-0ubuntu0.24.04', sec: 'utils', size: 18400, desc: 'anti-virus utility for Unix', bin: '/usr/bin/clamscan' },
  { name: 'python3', ver: '3.12.3-0ubuntu2', sec: 'python', size: 32000, desc: 'interactive high-level object-oriented language', bin: '/usr/bin/python3' },
  { name: 'firefox', ver: '132.0.1-0ubuntu1', sec: 'web', size: 245000, desc: 'Safe and easy web browser from Mozilla', bin: '/usr/bin/firefox' },
  { name: 'curl', ver: '8.5.0-2ubuntu10', sec: 'web', size: 540, desc: 'command line tool for transferring data with URL syntax', bin: '/usr/bin/curl' },
  { name: 'smbclient', ver: '2:4.19.5+dfsg-4ubuntu9', sec: 'net', size: 2210, desc: 'command-line SMB/CIFS clients for Unix', bin: '/usr/bin/smbclient' },
  { name: 'nmap', ver: '7.94+git20230807.3be01efb1+dfsg-3', sec: 'net', size: 24800, desc: 'The Network Mapper', bin: '/usr/bin/nmap', optional: true },
  { name: 'jq', ver: '1.7.1-3build1', sec: 'utils', size: 420, desc: 'lightweight and flexible command-line JSON processor', bin: '/usr/bin/jq', optional: true },
  { name: 'htop', ver: '3.3.0-4build1', sec: 'utils', size: 480, desc: 'interactive processes viewer', bin: '/usr/bin/htop', optional: true },
  { name: 'net-tools', ver: '2.10-0.1ubuntu4', sec: 'net', size: 860, desc: 'NET-3 networking toolkit (netstat, ifconfig, arp, route)', bin: '/usr/sbin/netstat' },
  { name: 'samba', ver: '2:4.19.5+dfsg-4ubuntu9', sec: 'net', size: 12400, desc: 'SMB/CIFS file, print, and login server for Unix', bin: '/usr/sbin/smbd', svc: 'smbd' },
  { name: 'apache2', ver: '2.4.58-1ubuntu8', sec: 'httpd', size: 4850, desc: 'Apache HTTP Server', bin: '/usr/sbin/apache2', svc: 'apache2', optional: true },
];

const USB_DEV = { vendor: 'SanDisk', product: 'Cruzer Blade', dev: '/dev/sdb', part: '/dev/sdb1', label: 'SANDISK', fs: 'vfat', uuid: '4C53-5464', size: 32010928128 };

function createMachine() {
  const now = Date.now();
  const t0 = now - 14 * DAY - randInt(0, 3) * 3600000;
  const tz = detectTz();
  const st = {
    v: 1, created: now, installedAt: t0, hostname: 'linuxlab', tz,
    cleanShutdown: true, boots: 0, lastBoot: 0, lastShutdown: 0,
    users: [
      { uid: 0, gid: 0, name: 'root', gecos: 'root', home: '/root', shell: '/bin/bash', pw: '', locked: true, system: true, created: t0 },
      { uid: 1, gid: 1, name: 'daemon', gecos: 'daemon', home: '/usr/sbin', shell: '/usr/sbin/nologin', pw: '*', locked: true, system: true, created: t0 },
      { uid: 33, gid: 33, name: 'www-data', gecos: 'www-data', home: '/var/www', shell: '/usr/sbin/nologin', pw: '*', locked: true, system: true, created: t0 },
      { uid: 104, gid: 108, name: 'syslog', gecos: '', home: '/nonexistent', shell: '/usr/sbin/nologin', pw: '*', locked: true, system: true, created: t0 },
      { uid: 112, gid: 65534, name: 'sshd', gecos: '', home: '/run/sshd', shell: '/usr/sbin/nologin', pw: '*', locked: true, system: true, created: t0 },
      { uid: 1000, gid: 1000, name: MASTER, gecos: 'Master,,,', home: '/home/master', shell: '/bin/bash', pw: MASTER_PW, fixed: true, locked: false, bad: 0, lastBad: 0, lockUntil: 0, created: t0, pwSet: t0, logons: 0 },
    ],
    nextUid: 1001,
    groups: [
      { gid: 0, name: 'root', members: [] },
      { gid: 4, name: 'adm', members: [MASTER, 'syslog'] },
      { gid: 27, name: 'sudo', members: [MASTER] },
      { gid: 33, name: 'www-data', members: [] },
      { gid: 42, name: 'shadow', members: [] },
      { gid: 46, name: 'plugdev', members: [MASTER] },
      { gid: 100, name: 'users', members: [] },
      { gid: 108, name: 'syslog', members: [] },
      { gid: 1000, name: MASTER, members: [] },
    ],
    cfg: {
      pam: { deny: 5, unlockTime: 600, minLen: 4 },
      ufw: { enabled: true, defaultIn: 'deny', defaultOut: 'allow', logging: 'low', rules: [] },
      inactivity: 0,
      hiddenFiles: false,
      av: { onAccess: true, det: [], quar: [], allowed: [], lastScan: 0 },
      audit: { enabled: true, seq: 100, rules: [
        { type: 'watch', path: '/etc/shadow', perms: 'rwa', key: 'identity' },
        { type: 'watch', path: '/etc/passwd', perms: 'wa', key: 'identity' },
        { type: 'watch', path: '/etc/sudoers', perms: 'wa', key: 'sudoers_changes' },
      ] },
    },
    net: { dhcp: true, ip: '192.168.1.105', mask: '255.255.255.0', gw: '192.168.1.1', dns: ['192.168.1.1'], released: false },
    usb: { plugged: false, mounted: false, seen: 0, root: null },
    mounts: [],
    svc: {},
    customSvcs: [],
    pkgs: {},
    journal: [],
    journalSeq: 1,
    wtmp: [],
    btmp: [],
  };
  for (const s of DEFAULT_SVCS) st.svc[s.name] = { en: s.en, run: s.run };
  for (const p of PKG_CATALOG) if (!p.optional) st.pkgs[p.name] = { ver: p.ver, t: t0 };
  st.fs = buildFs(t0);
  st.usb.root = D('SANDISK', [
    D('Backup', [F('notes.txt', 0, { uid: 1000, gid: 1000, text: 'USB backup notes\n- copy ~/Documents every Friday\n' })], { uid: 1000, gid: 1000 }),
    F('photo-001.jpg', 2093187, { uid: 1000, gid: 1000 }),
    F('presentation.pptx', 5872311, { uid: 1000, gid: 1000 }),
  ], { uid: 1000, gid: 1000, ct: t0 - 30 * DAY, mt: t0 - 2 * DAY });
  return st;
}

// ---------- persistence ----------
let saveBlocked = false;
const saveNow = () => {
  if (!ST || saveBlocked) return;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(ST)); } catch (e) { console.warn('save failed', e); }
};
const saveState = debounce(saveNow, 600);
function loadState() {
  try { const s = localStorage.getItem(STORE_KEY); if (s) { const o = JSON.parse(s); if (o && o.v === 1 && o.fs) return o; } } catch (e) {}
  return null;
}
function wipeState() { saveBlocked = true; try { localStorage.removeItem(STORE_KEY); } catch (e) {} }
