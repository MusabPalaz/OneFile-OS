# Linux Lab (Ubuntu 24.04 LTS) — Öğrenci Rehberi

**Linux Lab**, kurulum veya internet bağlantısı gerektirmeden doğrudan tarayıcında (Chrome, Edge, Safari, Firefox) çalışan sanal bir **Ubuntu 24.04 LTS** makinesidir. Burada yaptığın hiçbir işlem kendi bilgisayarına dokunmaz; sistem dosyalarını inceleyebilir, komutları deneyimleyebilir ve dilediğin zaman makineyi sıfırlayabilirsin.

---

## 1. Nasıl Açılır ve Kullanılır?

- **Başlatma:** `dist/Linux-Lab.html` dosyasına çift tıklaman yeterlidir.
- **Tam Ekran:** İlk tıklamada tam ekrana geçer. Çıkmak için `Esc`, tekrar girmek için sağ üst bardaki tam ekran simgesini kullanabilirsin.
- **Kayıt ve Sıfırlama:** Yaptığın tüm dosya, servis, güvenlik duvarı ve log değişiklikleri açık olduğu tarayıcıda saklanır. Makineyi ilk haline döndürmek için:
  - **Settings > System / About > Recovery — Reset Linux Lab** (`Reset Linux Lab` düğmesi)
  - Veya makine kapalıyken ekrandaki **Reset Linux Lab** seçeneği.
- **Arayüz İpuçları:**
  - **Files**, **Logs**, **Settings** ve **Disks** uygulamalarında sol kenar çubuğunun sağ çizgisini fareyle sürükleyerek daraltıp genişletebilir, çizgiye çift tıklayarak varsayılan genişliğe döndürebilirsin.
  - **GNOME Logs** uygulamasında herhangi bir log satırına **çift tıklayarak** Event Viewer benzeri **Log Properties** penceresini açabilir, **General** ve **Details (Journald JSON)** sekmelerini inceleyip kayıtlar arasında önceki/sonraki geçişi yapabilirsin.
  - Terminal'de (hem yerel GNOME Terminal'de hem de Student Laptop SSH terminalinde) çalışan bir komutu durdurmak için **`Ctrl+C`** kullanabilirsin (metin seçili ve komut çalışmıyorken `Ctrl+C` normal kopyalama yapar).

---

## 2. Giriş ve Ağ Bilgileri

| Bilgi | Değer |
|---|---|
| **İşletim Sistemi** | Ubuntu `24.04.1 LTS` (*Noble Numbat*, Kernel `6.8.0-48-generic`, `x86_64`) |
| **Makine Adı (Hostname)** | `linuxlab` |
| **Kullanıcı Adı** | `master` *(`sudo` ve `adm` gruplarındadır)* |
| **Şifre** | `1234` *(değiştirilemez; `root` hesabı varsayılan olarak kilitlidir, yönetici işleri için `sudo` kullanılır)* |
| **IP Adresi / Ağ Arayüzü** | `192.168.1.105/24` — `enp0s3` (Ağ Geçidi: `192.168.1.1`) |

### Yerel Ağdaki Diğer Cihazlar

| Adres | İsim | Açıklama |
|---|---|---|
| `192.168.1.1` | `router.lan` | Ağ geçidi (Router) |
| `192.168.1.20` | `printer.lan` | Ağ yazıcısı |
| `192.168.1.30` | `nas.lan` | Ağ dosya sunucusu (Samba/SMB paylaşımları) |
| `192.168.1.42` | `phone.lan` | Yerel ağ cihazı |
| `192.168.1.50` | `student-laptop` | Sağ üst bardaki / kilit ekranındaki **Student Laptop** simgesinden açılan kendi dış bilgisayarın (SSH, SFTP ve Port Tarama testleri için) |

> **USB Flash Disk:** Sağ üst bardaki USB simgesine tıklayarak bilgisayara 32 GB FAT32 (`vfat`) USB bellek (`/dev/sdb1`, `/media/master/SANDISK`) takıp çıkarabilirsin.

---

## 3. Hangi Komutlar Var?

### Terminal Kısayolları ve Bash Özellikleri
- `Tab`: komut veya dosya yolu tamamlama
- `↑` / `↓`: komut geçmişi (`~/.bash_history`), `Ctrl+R`: geçmişte arama, `!!`, `!n`, `!metin`
- `Ctrl+C`: çalışan komutu (`ping`, `tail -f`, `sleep`, `python3 -m http.server`, `sudo` parola istemi dahil) anında durdurur (`$? = 130`)
- `Ctrl+D`: girdiyi bitirir / kabuktan çıkar, `Ctrl+U`: satırı siler, `Ctrl+L`: ekranı temizler
- Boru ve yönlendirme: `|`, `>`, `>>`, `<`, `2>/dev/null`, `2>&1`, `<<EOF`, `<<<`, `<(komut)`, `&&`, `||`, `;`, `&`
- Değişkenler ve açılımlar: `$X`, `${X:-değer}`, `${#X}`, `${X^^}`, diziler, `$(komut)`, `$((2+3))`, `{1..5}`, `*.txt`
- Betikler: `if`, `for`, `while`, `until`, `case`, fonksiyonlar, `[ ]`, `[[ ]]`, `$1`, `$@`, `read`, `trap`, `set -e`, `set -x`; `./betik.sh` ile çalıştırma
- Birden fazla satır yapıştırılabilir; yarım kalan komutta `>` istemi çıkar.
- Hazır alias'lar: `ll` (`ls -alF`), `la` (`ls -A`), `l` (`ls -CF`)
- Yardım: `help`, `man <komut>`, `man -k <kelime>`, `<komut> --help`

### Bash Komutları (220'den fazla)

| Kategori | Komutlar |
|---|---|
| **Dosya & Dizin** | `ls`, `cd`, `pwd`, `mkdir`, `rmdir`, `touch`, `cp`, `mv`, `rm`, `ln`, `tree`, `find`, `locate`, `stat`, `file`, `du`, `df`, `basename`, `dirname`, `readlink`, `realpath`, `mktemp`, `tar`, `gzip`, `gunzip`, `zcat`, `zip`, `unzip`, `xdg-open` |
| **Metin İşleme, Arama & Düzenleme** | `cat`, `tac`, `head`, `tail` (`-f`), `less`, `more`, `grep`, `egrep`, `zgrep`, `awk`, `sed`, `cut`, `sort`, `uniq`, `wc`, `tr`, `tee`, `diff`, `cmp`, `comm`, `paste`, `column`, `fold`, `nl`, `rev`, `shuf`, `seq`, `xargs`, `echo`, `printf`, `expr`, `bc`, `jq`, `nano`, `vi`, `vim` |
| **Kullanıcı, İzin & Yetki** | `whoami`, `id`, `groups`, `users`, `who`, `w`, `sudo`, `su`, `visudo`, `passwd`, `chage`, `useradd`, `adduser`, `usermod`, `userdel`, `groupadd`, `groupdel`, `gpasswd`, `getent`, `faillock`, `chmod`, `chown`, `chgrp`, `umask`, `getfacl`, `lsattr` |
| **Süreç, Sistem & Disk** | `ps`, `pstree`, `pidof`, `top`, `htop`, `pgrep`, `pkill`, `kill`, `killall`, `jobs`, `bg`, `fg`, `wait`, `nice`, `nohup`, `timeout`, `watch`, `sleep`, `free`, `vmstat`, `swapon`, `lsmod`, `uptime`, `uname`, `lsb_release`, `hostname`, `hostnamectl`, `timedatectl`, `date`, `cal`, `lscpu`, `lspci`, `lsusb`, `lsblk`, `blkid`, `fdisk`, `mount`, `umount`, `dmesg` |
| **Ağ, Güvenlik Duvarı & Uzak Erişim** | `ip`, `ifconfig`, `route`, `arp`, `ss`, `netstat`, `lsof`, `ping`, `traceroute`, `dig`, `nslookup`, `host`, `whois`, `curl`, `wget`, `nc`, `telnet`, `tcpdump`, `nmap` (`apt install` sonrası), `ufw`, `iptables`, `ssh`, `ssh-keygen`, `smbclient`, `python3` (`-c`, betik, `-m http.server`) |
| **Servisler, Zamanlama & Paket Yönetimi** | `systemctl`, `service`, `crontab`, `apt`, `apt-get`, `apt-cache`, `dpkg`, `reboot`, `poweroff`, `shutdown` |
| **Loglar, Denetim, Adli Analiz & Antivirüs** | `journalctl`, `logger`, `last`, `lastb`, `lastlog`, `auditctl`, `ausearch`, `aureport`, `sha256sum`, `sha1sum`, `md5sum`, `base64`, `openssl`, `strings`, `xxd`, `hexdump`, `clamscan`, `freshclam` |
| **Kabuk & Yardım** | `bash`, `env`, `printenv`, `export`, `unset`, `set`, `source`, `test`, `read`, `alias`, `history`, `which`, `whereis`, `type`, `man`, `whatis`, `apropos`, `help`, `clear`, `true`, `false`, `exit` |

> **Önemli not:** `ping` komutu gerçek Ubuntu'daki gibi `-c` sayısı verilmezse `Ctrl+C` ile durdurulana kadar sürekli paket gönderir. `apt`, `systemctl`, `ufw`, `iptables`, `auditctl`, `/etc/shadow` okuma ve sistem kullanıcı işlemleri yetki gerektirir (`sudo`).

---

## 4. Neleri Simüle Edebilirsin?

- **GNOME Masaüstü & Uygulamalar:** Sol Ubuntu Dock, üst bar, **Show Apps** menüsü, **Files**, **Text Editor**, **Terminal**, **System Monitor** (canlı CPU/RAM grafikleri ve süreç sonlandırma), **Logs**, **Settings**, **Firewall (GUFW)**, **Disks**, **Security & ClamAV** ve **Ubuntu Software**.
- **POSIX Dosya Sistemi & İzinler:** `/etc`, `/var/log`, `/proc` (canlı `/proc/<pid>`, `/proc/cpuinfo`, `/proc/meminfo`), `/dev` ve `/home/master` dizinleri; `chmod` (ör. `755` veya SUID `4755`), `chown`, `chgrp`, `find / -perm -4000` ve `/etc/shadow` erişim kısıtlamaları.
- **Kullanıcı Yönetimi & PAM `faillock`:** Yeni kullanıcı/grup ekleme, şifre ve grup yönetimi, grafiksel yetki doğrulama (`pkexec`), art arda hatalı girişlerde geçici hesap kilitleme (`faillock`) ve `/var/log/auth.log` kayıtları.
- **Servis Kalıcılığı (`systemd`) & Zamanlama (`cron`):** `/etc/systemd/system/*.service` dosyası oluşturup `systemctl daemon-reload` ve `enable --now` ile başlangıçta otomatik çalışan servis kurma; `crontab` veya `/etc/cron.d/*` ile zamanlanmış görev tanımlama ve `syslog` üzerinden çalışma izlerini takip etme.
- **Loglar & `auditd` Denetim Sistemi:** GNOME **Logs** (çift tıklamayla detaylı **Log Properties**) ve `/var/log/auth.log`, `syslog`, `kern.log`, `ufw.log`, `dpkg.log` + `journalctl` ile olay inceleme; `auditctl` ile dosya erişimi veya `execve` süreç çalıştırma kuralları yazıp `ausearch` / `aureport` ile raporlama.
- **Ağ, UFW Güvenlik Duvarı & Student Laptop (`192.168.1.50`):** `ip`, `ss -tulpn`, `/etc/hosts` ve Netplan ayarları; **GUFW** veya `ufw`/`iptables` ile gelen bağlantıları yönetme (`/var/log/ufw.log` içinde `[UFW BLOCK]` kayıtları); kendi dış bilgisayarın **Student Laptop** üzerinden canlı **SSH** oturumu açma (parola veya `~/.ssh/authorized_keys` anahtarı ile), **SFTP** dosya listeleme, **Port Probe** ile açık port tarama ve `nas.lan` (`192.168.1.30`) paylaşımlarına erişim.
- **ClamAV Antivirüs & Adli Araçlar:** EICAR test metni bir dosyaya yazıldığında otomatik tespit edilip `/var/lib/clamav/quarantine/` altına alınması ve `clamscan` taraması; `sha256sum`, `strings`, `xxd`, `base64` ile dosya analizi.
- **Paket Yönetimi & Disk/USB İnceleme:** `apt update` / `apt install` (ör. `nmap`, `jq`, `htop`, `apache2`) ve `dpkg.log`; USB disk bağlayıp GNOME **Disks**, `lsblk`, `blkid`, `df -h` ve `dmesg` çıktılarında donanım/bağlama izlerini görme.
- **Firefox Araştırma Tarayıcısı:** Laboratuvar penceresi içinde Bash ve Linux dokümantasyonunu (SS64 Bash, Linux `man` sayfaları, Wikipedia) araştırma (`linuxlab` makinesinin kendi doğrudan internet çıkışı yoktur).
