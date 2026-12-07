#Requires -Version 7.0
<#
.SYNOPSIS
  LumiMate PWA cihaz testleri için ayrılmış Android emülatörü (AVD) yönetimi.

.DESCRIPTION
  Yalnız LumiMate'e ait `lumimate-pwa` AVD'sini oluşturur, açar, hazırlar ve kapatır. Başka AVD'lere (ör.
  `solar8-api35`) dokunmaz. Hiçbir şey indirmez: sistem imajı zaten kurulu değilse durur.

  Komutlar:
    create       AVD'yi bir kez oluşturur (varsa atlar). Redmi Note 13 Pro'ya yakın ekran (1220x2712, Chrome'da 393 CSS
                 px), yazılım klavyesi açık (hw.keyboard=no), 3 GB RAM.
    start        Emülatörü açar (penceresiz, host GPU, her seferinde soğuk boot; -Window ile pencereli), boot bitene ve
                 başlatıcı açılana kadar bekler. Hazırlanmış AVD'de ~1 dk, ilk açılışta ~4 dk.
    prep-chrome  Tek seferlik hazırlık (tekrarı güvenli): ilgisiz ağır Google uygulamalarını kapatır (-NoTrim),
                 sistem dilini tr-TR yapar (gerekirse misafiri yeniden başlatır), Chrome'u ilk çalıştırma (ToS/FRE)
                 ekranı çıkmadan açılacak hale getirir, bildirim iznini verir ve doğrular.
    status       AVD, emülatör süreçleri (kapanış bekçisi dahil), Chrome sürümü, ekran ve kurulu PWA durumunu yazar.
    shot         Sistem çubukları dahil cihaz ekran görüntüsü alır (-Out ile yol; varsayılan .claude/arastirma/emulator).
    stop         Emülatörü kapatır; qemu çıkınca bu AVD'ye ait olduğu kanıtlanan artıkları (emülatörün `-kill <qemu PID>`
                 kapanış bekçisi, crashpad_handler) PID'le kapatır ve arkada kalanı yazar; başka cihaz bağlı değilse
                 adb sunucusunu da kapatır (-KeepAdb ile kalır). Başka AVD'lerin süreçlerine ve ortak netsimd'ye dokunmaz.

  Ortam değişkenleri: ANDROID_SDK_ROOT / ANDROID_HOME (yoksa %LOCALAPPDATA%\Android\Sdk), ANDROID_AVD_HOME,
  LUMIMATE_AVD_NAME (varsayılan lumimate-pwa), LUMIMATE_AVD_PORT (varsayılan 5584 -> seri emulator-5584).

.EXAMPLE
  pwsh -NoProfile -File scripts/android/lumimate-avd.ps1 create
  pwsh -NoProfile -File scripts/android/lumimate-avd.ps1 start
  pwsh -NoProfile -File scripts/android/lumimate-avd.ps1 prep-chrome
  pwsh -NoProfile -File scripts/android/lumimate-avd.ps1 stop
#>
[CmdletBinding()]
param(
  [Parameter(Position = 0, Mandatory = $true)]
  [ValidateSet('create', 'start', 'stop', 'status', 'prep-chrome', 'shot')]
  [string]$Command,

  # start: emülatör penceresini göster (varsayılan penceresiz, masaüstünü meşgul etmez).
  [switch]$Window,
  # start: -gpu değeri. 'host' (Intel Iris Xe) penceresiz de çalışıyor; 'auto' penceresizde CPU'da çizen swiftshader'ı
  # seçip misafiri ağırlaştırdı.
  [string]$Gpu = 'host',
  # start: emülatör saat dilimi (boş verilirse emülatör varsayılanı).
  [string]$TimeZone = 'Europe/Istanbul',
  # start / prep-chrome: boot bekleme üst sınırı (sn). Bu dizüstünde soğuk boot 4-8 dk sürebiliyor.
  [int]$BootTimeoutSec = 720,
  # prep-chrome: sistem dili (boş verilirse dokunulmaz).
  [string]$Locale = 'tr-TR',
  # prep-chrome: testle ilgisiz ağır Google uygulamalarını kapatma (varsayılan kapatır).
  [switch]$NoTrim,
  # stop: adb sunucusunu açık bırak.
  [switch]$KeepAdb,
  # shot: çıktı dosyası.
  [string]$Out
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# --- Sabitler -------------------------------------------------------------------------------------------------------

$AvdName = if ($env:LUMIMATE_AVD_NAME) { $env:LUMIMATE_AVD_NAME } else { 'lumimate-pwa' }
$Port = if ($env:LUMIMATE_AVD_PORT) { [int]$env:LUMIMATE_AVD_PORT } else { 5584 }
$Serial = "emulator-$Port"
$SystemImage = 'system-images;android-35;google_apis;x86_64'
$DeviceProfile = 'pixel_7'
$ChromePkg = 'com.android.chrome'
# Chrome userdebug/emülatör imajında bu dosyayı okur. Playwright `launchBrowser()` dosyayı yazıp siler; yardımcılar
# (apps/web/tests/device/android.ts) ve bu script onu geri yazar ki ana ekrandan açılan Chrome/PWA da FRE göstermesin.
$NetCheckHost = 'app.lumimateai.com'
$ChromeCmdLineFile = '/data/local/tmp/chrome-command-line'
$ChromeCmdLine = '_ --disable-fre --no-default-browser-check --no-first-run'

# Redmi Note 13 Pro'ya yakın ekran: 1220x2712 px, yoğunluk 497 dpi -> DPR 3.106 -> Chrome'da 393 CSS px genişlik
# (496 ile 394 çıkıyor).
$AvdConfig = [ordered]@{
  'hw.keyboard'              = 'no'
  'hw.ramSize'               = '3072'
  'vm.heapSize'              = '512'
  'hw.lcd.width'             = '1220'
  'hw.lcd.height'            = '2712'
  'hw.lcd.density'           = '497'
  'skin.name'                = '1220x2712'
  'skin.path'                = '_no_skin'
  'skin.dynamic'             = 'yes'
  'showDeviceFrame'          = 'no'
  'hw.gpu.enabled'           = 'yes'
  'hw.gpu.mode'              = 'auto'
  'hw.initialOrientation'    = 'portrait'
  'disk.dataPartition.size'  = '6G'
  # Her açılış soğuk boot. Quick Boot (anlık görüntü) bu makinede (WHPX + host GPU) denendi: kaydedilen görüntüyle
  # açılan emülatörde SurfaceFlinger/system_server takıldı (screencap ve dumpsys yanıt vermedi). Kullanılmıyor.
  'fastboot.forceColdBoot'   = 'yes'
  'fastboot.forceFastBoot'   = 'no'
  'hw.audioInput'            = 'no'
  'hw.camera.front'          = 'none'
}

# google_apis imajı açılıştan sonra dakikalarca bu uygulamaları başlatır; 15 W dizüstü işlemcide misafir yükü 30-50'ye
# çıkıp ANR'lara ve Chrome DevTools soketinin geç açılmasına yol açtı. Chrome/WebView, GMS, başlatıcı ve klavye
# dokunulmaz. Yalnız bu AVD'de, `pm disable-user` ile (geri almak: `adb shell pm enable <paket>`).
$TrimPackages = @(
  'com.google.android.apps.messaging', 'com.google.android.googlequicksearchbox', 'com.google.android.as',
  'com.google.android.as.oss', 'com.google.android.youtube', 'com.google.android.apps.youtube.music',
  'com.google.android.apps.maps', 'com.google.android.apps.photos', 'com.google.android.gm',
  'com.google.android.apps.docs', 'com.google.android.calendar', 'com.google.android.projection.gearhead',
  'com.google.android.apps.wellbeing', 'com.google.android.apps.restore', 'com.google.android.apps.safetyhub',
  'com.google.android.feedback', 'com.google.android.dialer', 'com.google.android.contacts',
  'com.google.android.deskclock'
)

# --- Yol çözümü -----------------------------------------------------------------------------------------------------

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$ArtifactDir = Join-Path $RepoRoot '.claude\arastirma\emulator'
$LogDir = Join-Path $ArtifactDir 'logs'

function Resolve-SdkRoot {
  foreach ($candidate in @($env:ANDROID_SDK_ROOT, $env:ANDROID_HOME, (Join-Path $env:LOCALAPPDATA 'Android\Sdk'))) {
    if ($candidate -and (Test-Path -LiteralPath (Join-Path $candidate 'platform-tools'))) { return (Resolve-Path $candidate).Path }
  }
  throw 'Android SDK bulunamadı (ANDROID_SDK_ROOT / ANDROID_HOME / %LOCALAPPDATA%\Android\Sdk).'
}

function Resolve-AvdHome {
  if ($env:ANDROID_AVD_HOME) { return $env:ANDROID_AVD_HOME }
  if ($env:ANDROID_USER_HOME) { return (Join-Path $env:ANDROID_USER_HOME 'avd') }
  return (Join-Path $env:USERPROFILE '.android\avd')
}

$Sdk = Resolve-SdkRoot
$Adb = Join-Path $Sdk 'platform-tools\adb.exe'
$Emulator = Join-Path $Sdk 'emulator\emulator.exe'
$AvdHome = Resolve-AvdHome
$AvdIni = Join-Path $AvdHome "$AvdName.ini"
$AvdDir = Join-Path $AvdHome "$AvdName.avd"

function Find-AvdManager {
  $latest = Join-Path $Sdk 'cmdline-tools\latest\bin\avdmanager.bat'
  if (Test-Path -LiteralPath $latest) { return $latest }
  $any = Get-ChildItem -Path (Join-Path $Sdk 'cmdline-tools') -Filter 'avdmanager.bat' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($any) { return $any.FullName }
  throw 'avdmanager bulunamadı (SDK cmdline-tools kurulu değil).'
}

# --- Yardımcılar ----------------------------------------------------------------------------------------------------

function Write-Step([string]$Message) { Write-Host "[lumimate-avd] $Message" }

function Invoke-Adb {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$AdbArgs)
  $output = & $Adb -s $Serial @AdbArgs 2>&1
  return (($output | ForEach-Object { "$_" }) -join "`n").Trim()
}

function Invoke-AdbShell([string]$ShellCommand) { return (Invoke-Adb shell $ShellCommand) }

function Set-IniValues([string]$Path, [System.Collections.IDictionary]$Values) {
  $lines = [System.Collections.Generic.List[string]]::new()
  if (Test-Path -LiteralPath $Path) { foreach ($l in (Get-Content -LiteralPath $Path)) { $lines.Add($l) } }
  foreach ($key in $Values.Keys) {
    $line = "$key=$($Values[$key])"
    $pattern = '^\s*' + [regex]::Escape($key) + '\s*='
    $index = -1
    for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match $pattern) { $index = $i; break } }
    if ($index -ge 0) { $lines[$index] = $line } else { $lines.Add($line) }
  }
  Set-Content -LiteralPath $Path -Value $lines -Encoding utf8NoBOM
}

function Get-EmulatorProcesses {
  # emulator.exe, qemu-system-*.exe çocuğunu başlatır; ikisi de `-avd <ad>` argümanını taşır.
  $pattern = '-avd\s+"?' + [regex]::Escape($AvdName) + '"?(\s|$)'
  return @(Get-CimInstance Win32_Process -Filter "Name='emulator.exe' OR Name LIKE 'qemu-system-%'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -and $_.CommandLine -match $pattern })
}

function Get-ProcessById([int]$Id) {
  return (Get-CimInstance Win32_Process -Filter "ProcessId=$Id" -ErrorAction SilentlyContinue | Select-Object -First 1)
}

# qemu'nun çocukları (crashpad_handler, netsimd). Yalnız qemu açıkken alınır: PID yeniden kullanılmış olamaz.
function Get-QemuChildren($QemuProcesses) {
  $out = @()
  foreach ($qemu in @($QemuProcesses)) {
    $out += @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($qemu.ProcessId)" -ErrorAction SilentlyContinue |
        Where-Object { $_.CreationDate -ge $qemu.CreationDate })
  }
  return $out
}

# `emu kill` gelince qemu kendi kapanış bekçisini başlatır: cmd.exe /C "<sdk>\emulator/emulator -kill <qemu PID> -sleep 20
# >nul 2>&1" ve onun çocuğu emulator.exe. Bekçi 20 sn uyur, sonra o PID'i zorla kapatır; qemu birkaç saniyede çıkmış olsa
# da 20 sn açık kalır (eski `stop` bu yüzden arkada qemu'suz bir emulator.exe bırakıyordu). Komut satırında -avd yoktur:
# sahiplik hedef PID'den kanıtlanır (Test-OwnWatchdog).
$WatchdogPattern = '[\\/]emulator(?:\.exe)?"?\s+-kill\s+(\d+)\b'

function Get-KillWatchdogs {
  return @(Get-CimInstance Win32_Process -Filter "Name='emulator.exe' OR Name='cmd.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -and $_.CommandLine -match $WatchdogPattern } |
      ForEach-Object { [pscustomobject]@{ Process = $_; Target = [int][regex]::Match($_.CommandLine, $WatchdogPattern).Groups[1].Value } })
}

# Bekçi bu AVD'nin mi: hedefi (a) `stop`un kill'den önce gördüğü, komut satırında `-avd <ad>` olan qemu ya da (b) bu
# scriptin açılış logunda (script yalnız bu AVD'yi açar) o PID için "Wait for emulator (pid N)" satırı var ve log, bekçinin
# doğduğu sıralarda yazılmış (emülatör bu satırı bekçiyi başlatırken yazar). İkisi de yoksa kanıt yok: dokunulmaz.
function Test-OwnWatchdog($Watchdog, [int[]]$KnownQemuPids) {
  if (@($KnownQemuPids) -contains $Watchdog.Target) { return $true }
  $born = $Watchdog.Process.CreationDate
  $logs = @(Get-ChildItem -LiteralPath $LogDir -Filter 'emulator-*.log' -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -notlike '*.err.log' -and [math]::Abs(($_.LastWriteTime - $born).TotalSeconds) -le 120 })
  foreach ($log in $logs) {
    if (Select-String -LiteralPath $log.FullName -Pattern "Wait for emulator (pid $($Watchdog.Target))" -SimpleMatch -Quiet) { return $true }
  }
  return $false
}

# Bekçinin hedefi hâlâ kapanıyor mu: hedef PID açık ve bekçiden önce doğmuş (yeniden kullanılmış bir PID değil).
function Test-WatchdogTargetAlive($Watchdog) {
  $target = Get-ProcessById $Watchdog.Target
  return [bool]($target -and $target.CreationDate -le $Watchdog.Process.CreationDate)
}

function Format-Proc($Process) { return "$($Process.Name)#$($Process.ProcessId)" }

# adb sunucusu dinliyor mu (yoklama sunucuyu başlatmaz; `adb devices` başlatır ve arkada bırakır).
function Test-AdbServerUp {
  $port = if ($env:ANDROID_ADB_SERVER_PORT) { [int]$env:ANDROID_ADB_SERVER_PORT } else { 5037 }
  try { return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop) } catch { return $false }
}

function Test-SerialOnline {
  $devices = & $Adb devices 2>$null
  return [bool]($devices | Where-Object { $_ -match "^$([regex]::Escape($Serial))\s+device\b" })
}

function Get-OtherDevices {
  $devices = & $Adb devices 2>$null
  return @($devices | Where-Object { $_ -match '^\S+\s+(device|offline|unauthorized)\b' -and $_ -notmatch "^$([regex]::Escape($Serial))\s" })
}

function Assert-Running {
  if (-not (Test-SerialOnline)) { throw "$Serial çevrimiçi değil. Önce: lumimate-avd.ps1 start" }
  $name = (Invoke-Adb emu avd name) -split "`n" | Select-Object -First 1
  if ($name.Trim() -ne $AvdName) { throw "$Serial başka bir AVD'ye ait ('$($name.Trim())'); dokunulmadı." }
}

function Get-TopActivity {
  $lines = (Invoke-AdbShell 'dumpsys activity activities') -split "`n" | Where-Object { $_ -match 'topResumedActivity=' }
  return ("$($lines | Select-Object -First 1)").Trim()
}

# Yavaş emülatörde açılış sonrası "... yanıt vermiyor" diyaloğu çıkabiliyor; "Bekle" seçilir (uygulama öldürülmez).
function Close-AnrDialog {
  $focus = Invoke-AdbShell 'dumpsys window | grep mCurrentFocus'
  if ($focus -notmatch 'Application Not Responding') { return $false }
  Invoke-AdbShell 'uiautomator dump /data/local/tmp/lumimate-anr.xml' | Out-Null
  $xml = Invoke-AdbShell 'cat /data/local/tmp/lumimate-anr.xml'
  $m = [regex]::Match($xml, 'resource-id="android:id/aerr_wait"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"')
  if (-not $m.Success) { return $false }
  $x = ([int]$m.Groups[1].Value + [int]$m.Groups[3].Value) / 2
  $y = ([int]$m.Groups[2].Value + [int]$m.Groups[4].Value) / 2
  Invoke-AdbShell "input tap $x $y" | Out-Null
  Write-Step "ANR diyaloğu kapatıldı (Bekle): $focus"
  return $true
}

function Wait-BootCompleted([int]$TimeoutSec, $Process) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.Elapsed.TotalSeconds -lt $TimeoutSec) {
    if ($Process -and $Process.HasExited) { return $null }
    if (Test-SerialOnline) {
      $boot = Invoke-AdbShell 'getprop sys.boot_completed'
      if ($boot -eq '1') {
        # Paket yöneticisi hazır ve kullanıcı açılmış olsun: boot_completed'dan sonra bir süre "Telefon
        # başlatılıyor" (FallbackHome) ekranı kalabiliyor; o sırada açılan Chrome öne gelmiyor.
        $pm = Invoke-AdbShell 'pm path android'
        $top = Get-TopActivity
        if ($pm -match '^package:' -and $top -and $top -notmatch 'FallbackHome') { return $sw.Elapsed }
      }
    }
    Start-Sleep -Seconds 2
  }
  return $null
}

function Get-LogTail([string]$Path, [int]$Count = 40) {
  if (Test-Path -LiteralPath $Path) { return ((Get-Content -LiteralPath $Path -Tail $Count) -join "`n") }
  return '(log yok)'
}

# --- Komutlar -------------------------------------------------------------------------------------------------------

function Invoke-Create {
  if (Test-Path -LiteralPath $AvdIni) {
    Write-Step "AVD '$AvdName' zaten var ($AvdDir); oluşturma atlandı."
    return
  }
  $imageDir = Join-Path $Sdk ($SystemImage -replace ';', '\')
  if (-not (Test-Path -LiteralPath (Join-Path $imageDir 'system.img'))) {
    throw "Sistem imajı yok: $SystemImage. Bu script indirme yapmaz; imajı kurmak kullanıcının kararıdır."
  }
  if (-not $env:JAVA_HOME) { throw 'avdmanager için JAVA_HOME gerekli.' }

  $avdManager = Find-AvdManager
  Write-Step "AVD oluşturuluyor: $AvdName ($SystemImage, $DeviceProfile)"
  # Özel donanım profili sorusuna 'no'. avdmanager imajın devices.xml'i yok diye uyarı basabilir; zararsız.
  $output = 'no' | & $avdManager create avd --name $AvdName --package $SystemImage --device $DeviceProfile 2>&1
  $exit = $LASTEXITCODE
  $output | Where-Object { "$_" -notmatch 'devices\.xml' } | ForEach-Object { Write-Host "  $_" }
  if ($exit -ne 0 -or -not (Test-Path -LiteralPath $AvdIni)) { throw "avdmanager başarısız (çıkış $exit)." }

  Set-IniValues (Join-Path $AvdDir 'config.ini') $AvdConfig
  Write-Step "Oluşturuldu. Ayarlar: $(($AvdConfig.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ', ')"
}

function Invoke-Start {
  if (-not (Test-Path -LiteralPath $AvdIni)) { throw "AVD '$AvdName' yok. Önce: lumimate-avd.ps1 create" }
  New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
  & $Adb start-server 2>&1 | Out-Null

  $existing = @(Get-EmulatorProcesses)
  if ($existing.Count -gt 0) {
    Write-Step "Emülatör zaten çalışıyor (PID $($existing.ProcessId -join ', ')); boot bekleniyor."
    $elapsed = Wait-BootCompleted $BootTimeoutSec $null
    if (-not $elapsed) { throw "Çalışan emülatör $BootTimeoutSec sn içinde hazır olmadı." }
    Assert-Running
    Write-Step "Hazır: $Serial"
    return
  }
  if (Test-SerialOnline) { throw "$Serial portu başka bir emülatörde. LUMIMATE_AVD_PORT ile başka port seçin." }

  # multiinstance.lock her zaman durur; çalışma sırasındaki kilitler (hardware-qemu.ini.lock vb.) temiz kapanışta silinir.
  $locks = @(Get-ChildItem -LiteralPath $AvdDir -Filter '*.lock' -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'multiinstance.lock' })
  if ($locks.Count -gt 0) {
    Write-Step "Uyarı: AVD klasöründe kilit dosyaları var ($($locks.Name -join ', ')). Emülatör önceki seferde düzgün kapanmamış olabilir; script kilitleri silmez."
  }

  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $log = Join-Path $LogDir "emulator-$stamp.log"
  $errLog = Join-Path $LogDir "emulator-$stamp.err.log"
  # -no-snapshot: anlık görüntü yüklenmez/kaydedilmez (Quick Boot bu makinede emülatörü kilitledi; bkz. AvdConfig).
  $emuArgs = @('-avd', $AvdName, '-port', "$Port", '-no-snapshot', '-no-boot-anim', '-no-audio', '-gpu', $Gpu, '-netdelay', 'none', '-netspeed', 'full')
  # Emülatör Windows saat dilimini çözemeyince GMT kalıyor; "bugün" hesapları telefondaki gibi olsun.
  if ($TimeZone) { $emuArgs += @('-timezone', $TimeZone) }
  if (-not $Window) { $emuArgs += '-no-window' }

  # Bazı soğuk açılışlarda (2026-11-25'te 5 açılışın 2'sinde) emülatörün sanal DNS'i (10.0.2.3) bağlantıyı reddediyor
  # ve misafirin interneti hiç gelmiyor; yeniden açılınca düzeliyor. Ağ doğrulanır; yoksa emülatör bir kez kapatılıp
  # yeniden açılır.
  for ($attempt = 1; $attempt -le 2; $attempt++) {
    Write-Step "Başlatılıyor: emulator $($emuArgs -join ' ')"
    $process = Start-Process -FilePath $Emulator -ArgumentList $emuArgs -RedirectStandardOutput $log -RedirectStandardError $errLog -WindowStyle Hidden -PassThru
    $elapsed = Wait-BootCompleted $BootTimeoutSec $process
    if (-not $elapsed) {
      $state = if ($process.HasExited) { "emülatör çıktı (kod $($process.ExitCode))" } else { "$BootTimeoutSec sn içinde boot bitmedi" }
      throw "Açılış başarısız: $state.`n--- $log ---`n$(Get-LogTail $log)`n--- $errLog ---`n$(Get-LogTail $errLog)"
    }
    Assert-Running
    # Çalışan açılışta ağ boot bittiğinde hazır; bozuk açılışta hiç gelmiyor (DNS ECONNREFUSED). 45 sn yeter.
    if (Wait-GuestNetwork 45) { break }
    if ($attempt -eq 2) { throw "Emülatör açıldı ama internete çıkamıyor ($NetCheckHost çözülemiyor/erişilemiyor). Log: $log" }
    Write-Step "Misafirde internet yok ($NetCheckHost); emülatör kapatılıp bir kez yeniden açılıyor."
    Invoke-Adb emu kill | Out-Null
    $sw = [Diagnostics.Stopwatch]::StartNew()
    while (@(Get-EmulatorProcesses).Count -gt 0 -and $sw.Elapsed.TotalSeconds -lt 120) { Start-Sleep -Seconds 1 }
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $log = Join-Path $LogDir "emulator-$stamp.log"
    $errLog = Join-Path $LogDir "emulator-$stamp.err.log"
  }

  # Uzun testlerde ekran kararmasın, kilit ekranı çıkmasın. (Animasyon ölçeğine dokunulmaz: 0 yapılırsa Chrome
  # prefers-reduced-motion: reduce bildirir ve uygulamanın introsu farklı görünür.)
  Invoke-AdbShell 'svc power stayon true' | Out-Null
  Invoke-AdbShell 'settings put system screen_off_timeout 1800000' | Out-Null
  Invoke-AdbShell 'wm dismiss-keyguard' | Out-Null

  Write-Step ("Hazır: {0}, boot {1:N0} sn, internet var, PID {2}, log {3}" -f $Serial, $elapsed.TotalSeconds, $process.Id, $log)
}

function Wait-GuestNetwork([int]$TimeoutSec) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.Elapsed.TotalSeconds -lt $TimeoutSec) {
    $ping = Invoke-AdbShell "ping -c 1 -W 3 $NetCheckHost 2>&1"
    if ($ping -match 'bytes from') { return $true }
    Start-Sleep -Seconds 3
  }
  return $false
}

function Invoke-PrepChrome {
  Assert-Running

  # Önce yük azaltma: dil değişikliğinin yeniden başlatması daha hafif açılsın.
  # hide_error_dialogs=1 KULLANILMAZ: diyalog gizlenince sistem ANR veren uygulamayı kendisi öldürüyor; yavaş
  # emülatörde açılan Chrome böyle öldü. ANR diyaloğu çıkarsa script ve yardımcılar "Bekle"ye basar (android.ts).
  Invoke-AdbShell 'settings put global hide_error_dialogs 0' | Out-Null
  if (-not $NoTrim) {
    $disabled = 0
    foreach ($pkg in $TrimPackages) {
      $result = Invoke-AdbShell "pm disable-user --user 0 $pkg 2>&1"
      if ($result -match 'disabled') { $disabled++ }
    }
    Write-Step "Arka plan yükü: $disabled/$($TrimPackages.Count) ilgisiz uygulama kapalı (-NoTrim ile atlanır)."
  }

  if ($Locale) {
    $current = Invoke-AdbShell 'getprop persist.sys.locale'
    if ($current -ne $Locale) {
      # persist.sys.locale yalnız root ile yazılır (userdebug imaj). Çerçeveyi stop/start ile yeniden başlatmak
      # sys.boot_completed'ı sıfırlamadığı için güvenilir bekleme yapılamıyor; misafir sistem yeniden başlatılır
      # (emülatör süreci açık kalır, adbd root olmadan döner).
      Write-Step "Sistem dili '$current' -> '$Locale' (adb root + misafir yeniden başlatma)."
      Invoke-Adb root | Out-Null
      & $Adb -s $Serial wait-for-device 2>&1 | Out-Null
      Invoke-AdbShell "setprop persist.sys.locale $Locale" | Out-Null
      Invoke-Adb reboot | Out-Null
      Start-Sleep -Seconds 5
      & $Adb -s $Serial wait-for-device 2>&1 | Out-Null
      $elapsed = Wait-BootCompleted $BootTimeoutSec $null
      if (-not $elapsed) { throw 'Dil değişikliğinden sonraki yeniden başlatma bitmedi.' }
      Invoke-AdbShell 'wm dismiss-keyguard' | Out-Null
      Write-Step ("Yeniden başlatma {0:N0} sn; dil: {1}" -f $elapsed.TotalSeconds, (Invoke-AdbShell 'getprop persist.sys.locale'))
    }
  }

  Invoke-AdbShell "echo '$ChromeCmdLine' > $ChromeCmdLineFile && chmod 644 $ChromeCmdLineFile" | Out-Null
  # Android 13+ Chrome ilk açılışta bildirim izni sorar; diyalog ekran görüntülerini örtmesin.
  Invoke-AdbShell "pm grant $ChromePkg android.permission.POST_NOTIFICATIONS" | Out-Null

  # Doğrulama: Chrome'u bir girişsiz sayfayla aç, ön plandaki etkinlik FirstRunActivity olmasın. Chrome süreci
  # `am force-stop` ile değil öldürülerek kapatılır: force-stop paketi "stopped" yapar (Android 15'te bekleyen alarm,
  # iş ve bildirimler de iptal olur); telefondaki "arka planda kapatıldı" durumuna öldürmek daha yakın.
  Invoke-AdbShell 'input keyevent KEYCODE_HOME' | Out-Null
  # (pkill -f adb kabuğunu da öldürüyor; PID'ler pidof ile alınır.)
  $chromePids = Invoke-AdbShell "pidof $ChromePkg"
  if ($chromePids -match '^\d') {
    $killed = Invoke-AdbShell "su 0 kill -9 $chromePids 2>&1 && echo ok"
    if ($killed -notmatch 'ok') { Invoke-AdbShell "am force-stop $ChromePkg" | Out-Null }
  }
  Invoke-AdbShell "am start -a android.intent.action.VIEW -d https://app.lumimateai.com/gizlilik $ChromePkg" | Out-Null
  $activity = ''
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 1
    $null = Close-AnrDialog
    $activity = Get-TopActivity
    if ($activity -match 'com\.android\.chrome') { break }
  }
  if ($activity -match 'FirstRun') { throw "Chrome hâlâ ilk çalıştırma ekranında: $activity" }
  if ($activity -notmatch 'com\.android\.chrome') { throw "Chrome öne gelmedi; ön plandaki etkinlik: $activity" }
  Write-Step "Chrome hazır (FRE yok). Ön plandaki etkinlik: $activity"
  Write-Step "Komut satırı dosyası: $(Invoke-AdbShell "cat $ChromeCmdLineFile")"
}

function Invoke-Status {
  Write-Step "SDK: $Sdk"
  Write-Step "AVD: $AvdName -> $(if (Test-Path -LiteralPath $AvdIni) { $AvdDir } else { 'YOK' })"
  if (Test-Path -LiteralPath (Join-Path $AvdDir 'config.ini')) {
    $cfg = Get-Content -LiteralPath (Join-Path $AvdDir 'config.ini') | Where-Object { $_ -match '^(hw\.lcd\.|hw\.keyboard=|hw\.ramSize|image\.sysdir|disk\.dataPartition\.size)' }
    Write-Step "Ayar: $($cfg -join ', ')"
  }
  $procs = @(Get-EmulatorProcesses)
  $qemus = @($procs | Where-Object { $_.Name -like 'qemu-system-*' })
  Write-Step "Süreç: $(if ($procs.Count) { ($procs | ForEach-Object { Format-Proc $_ }) -join ', ' } else { 'çalışmıyor' })"
  $children = @(Get-QemuChildren $qemus)
  if ($children.Count) { Write-Step "qemu'nun çocukları: $(($children | ForEach-Object { Format-Proc $_ }) -join ', ')" }
  # Kapanış bekçisi (emu kill'den sonra ~20 sn yaşar; bkz. Get-KillWatchdogs). Bu AVD'nin değilse dokunulmaz.
  $qemuPids = @($qemus | ForEach-Object { [int]$_.ProcessId })
  $watchdogs = @(Get-KillWatchdogs | ForEach-Object {
      $owner = if (Test-OwnWatchdog $_ $qemuPids) { 'bu AVD' } else { 'sahipliği kanıtlanmadı' }
      $state = if (Test-WatchdogTargetAlive $_) { 'hedef kapanıyor' } else { 'hedef çıkmış' }
      "$(Format-Proc $_.Process) -kill $($_.Target) ($owner, $state)"
    })
  Write-Step "Kapanış bekçisi: $(if ($watchdogs.Count) { $watchdogs -join '; ' } else { 'yok' })"
  if ($procs.Count -eq 0) {
    $netsim = @(Get-CimInstance Win32_Process -Filter "Name='netsimd.exe'" -ErrorAction SilentlyContinue)
    if ($netsim.Count) { Write-Step "netsimd açık ($(($netsim | ForEach-Object { Format-Proc $_ }) -join ', ')): emülatörlerin ortak ağ süreci, bu AVD kapalıyken başka emülatörün olabilir; dokunulmaz." }
    # Emülatör kapalıyken status arkada süreç bırakmasın: kapalı adb sunucusu cihaz sormak için başlatılmaz.
    if (-not (Test-AdbServerUp)) { Write-Step "Cihaz: $Serial çevrimdışı (adb sunucusu kapalı; başlatılmadı)"; return }
  }
  if (-not (Test-SerialOnline)) { Write-Step "Cihaz: $Serial çevrimdışı"; return }
  Assert-Running
  Write-Step "Cihaz: $Serial, boot_completed=$(Invoke-AdbShell 'getprop sys.boot_completed'), Android $(Invoke-AdbShell 'getprop ro.build.version.release') ($(Invoke-AdbShell 'getprop ro.build.type'))"
  Write-Step "Ekran: $((Invoke-AdbShell 'wm size') -replace "`n", '; '); $((Invoke-AdbShell 'wm density') -replace "`n", '; ')"
  Write-Step "Dil: $(Invoke-AdbShell 'getprop persist.sys.locale'), saat dilimi: $(Invoke-AdbShell 'getprop persist.sys.timezone')"
  $chrome = (Invoke-AdbShell "dumpsys package $ChromePkg") -split "`n" | Where-Object { $_ -match 'versionName=' } | ForEach-Object { $_.Trim() }
  Write-Step "Chrome: $($chrome -join ', ')"
  Write-Step "Chrome komut satırı dosyası: $(Invoke-AdbShell "cat $ChromeCmdLineFile 2>/dev/null || echo YOK")"
  $webapks = (Invoke-AdbShell 'pm list packages') -split "`n" | Where-Object { $_ -match 'webapk' }
  Write-Step "WebAPK: $(if ($webapks) { $webapks -join ', ' } else { 'yok' })"
  $ime = (Invoke-AdbShell 'settings get secure default_input_method')
  Write-Step "Klavye (IME): $ime"
}

function Invoke-Shot {
  Assert-Running
  New-Item -ItemType Directory -Force -Path $ArtifactDir | Out-Null
  $target = if ($Out) { $Out } else { Join-Path $ArtifactDir ("cihaz-{0}.png" -f (Get-Date -Format 'yyyyMMdd-HHmmss')) }
  $remote = '/data/local/tmp/lumimate-shot.png'
  Invoke-AdbShell "screencap -p $remote" | Out-Null
  & $Adb -s $Serial pull $remote $target 2>&1 | Out-Null
  Invoke-AdbShell "rm -f $remote" | Out-Null
  if (-not (Test-Path -LiteralPath $target)) { throw 'Ekran görüntüsü alınamadı.' }
  Write-Step "Görüntü: $target"
}

function Invoke-Stop {
  # Kapatmadan önce bu AVD'nin süreçleri (komut satırında -avd <ad>) ve qemu'nun çocukları: sonra sahiplik bunlardan
  # kanıtlanır. Süreçler ada göre değil, yalnız bu kanıtla ve PID'le hedeflenir.
  $procs = @(Get-EmulatorProcesses)
  $qemus = @($procs | Where-Object { $_.Name -like 'qemu-system-*' })
  $qemuPids = @($qemus | ForEach-Object { [int]$_.ProcessId })
  $children = @(Get-QemuChildren $qemus)
  # Emülatör de adb sunucusu da kapalıysa adb'ye hiç sorulmaz (`adb devices` sunucuyu başlatırdı).
  $useAdb = $procs.Count -gt 0 -or (Test-AdbServerUp)
  if ($useAdb -and (Test-SerialOnline)) {
    Assert-Running
    Write-Step "Kapatılıyor: $Serial"
    Invoke-Adb emu kill | Out-Null
  } elseif ($procs.Count -eq 0) {
    Write-Step 'Emülatör zaten kapalı.'
  }

  $sw = [Diagnostics.Stopwatch]::StartNew()
  while (@(Get-EmulatorProcesses).Count -gt 0 -and $sw.Elapsed.TotalSeconds -lt 120) { Start-Sleep -Seconds 1 }
  $left = @(Get-EmulatorProcesses)
  if ($left.Count -gt 0) {
    # qemu kapanmadıysa kapanış bekçisine dokunulmaz: 20 sn sonra qemu'yu zorla kapatan odur.
    Write-Step "Uyarı: emülatör süreçleri 120 sn sonra hâlâ açık (PID $($left.ProcessId -join ', ')). Script emülatörü öldürmez; tekrar 'stop' deneyin."
  } elseif ($procs.Count -gt 0) {
    Write-Step ("Emülatör kapandı ({0:N0} sn)." -f $sw.Elapsed.TotalSeconds)
  }
  if ($left.Count -eq 0) { Stop-OwnLeftovers $qemuPids $children }

  if (-not $useAdb) {
    Write-Step 'adb sunucusu zaten kapalı.'
  } elseif (-not $KeepAdb) {
    $others = @(Get-OtherDevices)
    if ($others.Count -gt 0) {
      Write-Step "adb sunucusu açık bırakıldı: başka cihazlar bağlı ($($others -join '; '))."
    } else {
      & $Adb kill-server 2>&1 | Out-Null
      Write-Step 'adb sunucusu kapatıldı.'
    }
  }
  Write-LeftoverReport $qemuPids $children
}

# qemu çıktıktan sonra bu AVD'ye ait kalanlar: kapanış bekçisi (hedefi bu AVD'nin artık kapanmış qemu'su; 20 sn uyuyup
# o PID'i zorla kapatacaktı, hedef yokken işi kalmadı ve PID bu arada başka bir sürece verilmiş olabilir) ve qemu'nun
# crashpad_handler çocuğu. Yalnız sahipliği kanıtlananlar, PID'le kapatılır. netsimd'ye dokunulmaz: emülatörlerin ortak
# ağ sürecidir (aynı örneği başka AVD de kullanır), son cihaz gidince kendisi kapanır.
function Stop-OwnLeftovers([int[]]$QemuPids, $Children) {
  $mine = @(Get-KillWatchdogs | Where-Object { (Test-OwnWatchdog $_ $QemuPids) -and -not (Test-WatchdogTargetAlive $_) })
  # Önce bekçinin kendisi (emulator.exe); onu bekleyen cmd.exe o çıkınca kendiliğinden çıkar, çıkmazsa o da kapatılır.
  foreach ($w in @($mine | Where-Object { $_.Process.Name -eq 'emulator.exe' })) {
    Stop-ProcessIfSame $w.Process "Kapanış bekçisi (-kill $($w.Target); hedef qemu çıkmıştı)"
  }
  foreach ($w in @($mine | Where-Object { $_.Process.Name -eq 'cmd.exe' })) {
    if (-not (Wait-ProcessGone $w.Process 3)) { Stop-ProcessIfSame $w.Process "Kapanış bekçisinin kabuğu (-kill $($w.Target))" }
  }

  foreach ($child in @($Children | Where-Object { $_.Name -eq 'crashpad_handler.exe' })) {
    if (-not (Wait-ProcessGone $child 5)) { Stop-ProcessIfSame $child "qemu'nun çocuğu" }
  }
}

# Süreç (aynı PID ve doğum zamanı: yeniden kullanılmış PID değil) $Seconds içinde çıktı mı.
function Wait-ProcessGone($Process, [int]$Seconds) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($true) {
    $now = Get-ProcessById $Process.ProcessId
    if (-not $now -or $now.CreationDate -ne $Process.CreationDate) { return $true }
    if ($sw.Elapsed.TotalSeconds -ge $Seconds) { return $false }
    Start-Sleep -Milliseconds 300
  }
}

function Stop-ProcessIfSame($Process, [string]$Label) {
  $now = Get-ProcessById $Process.ProcessId
  if (-not $now -or $now.CreationDate -ne $Process.CreationDate) { return }
  try {
    Stop-Process -Id $Process.ProcessId -Force -ErrorAction Stop
    Write-Step "$Label kapatıldı: $(Format-Proc $Process)."
  } catch {
    Write-Step "Uyarı: $Label kapatılamadı: $(Format-Proc $Process) ($($_.Exception.Message))."
  }
}

# Kapanıştan sonra arkada ne kaldı: bu AVD'nin süreçleri, kapanış bekçileri (sahipliğiyle), qemu'nun çocukları.
function Write-LeftoverReport([int[]]$QemuPids, $Children) {
  $notes = @()
  foreach ($p in @(Get-EmulatorProcesses)) { $notes += "$(Format-Proc $p) (bu AVD)" }
  foreach ($w in @(Get-KillWatchdogs)) {
    $owner = if (Test-OwnWatchdog $w $QemuPids) { 'bu AVD' } else { 'sahipliği kanıtlanmadı, dokunulmadı' }
    $notes += "$(Format-Proc $w.Process) (kapanış bekçisi -kill $($w.Target); $owner)"
  }
  foreach ($child in @($Children)) {
    $now = Get-ProcessById $child.ProcessId
    if (-not $now -or $now.CreationDate -ne $child.CreationDate) { continue }
    $why = if ($child.Name -eq 'netsimd.exe') { 'emülatörlerin ortak ağ süreci; dokunulmadı, son cihaz gidince kendisi kapanır' } else { "bu AVD'nin qemu'sunun çocuğu" }
    $notes += "$(Format-Proc $child) ($why)"
  }
  if ($notes.Count -eq 0) { Write-Step "Arkada bu AVD'ye ait süreç kalmadı." }
  else { Write-Step "Arkada kalan: $($notes -join '; ')." }
}

switch ($Command) {
  'create' { Invoke-Create }
  'start' { Invoke-Start }
  'prep-chrome' { Invoke-PrepChrome }
  'status' { Invoke-Status }
  'shot' { Invoke-Shot }
  'stop' { Invoke-Stop }
}
