# Instala Surco (versión portable) en tu usuario y crea el acceso directo del escritorio.
$ErrorActionPreference = 'Stop'
$zip  = Join-Path $env:USERPROFILE 'Downloads\Surco-win64.zip'
# Registro de la instalación (junto al zip), para revisar si algo falla.
Start-Transcript -Path (Join-Path $env:USERPROFILE 'Downloads\instalar-surco.log') -Force | Out-Null
$dest = Join-Path $env:LOCALAPPDATA 'Programs'
$app  = Join-Path $dest 'Surco'
Write-Host 'Instalando Surco... (puede tardar un minuto)'
# Cierra Surco con calma (para que guarde todo) y solo si no responde, a la fuerza.
$running = Get-Process Surco -ErrorAction SilentlyContinue
if ($running) {
  $running | ForEach-Object { [void]$_.CloseMainWindow() }
  for ($i = 0; $i -lt 16 -and (Get-Process Surco -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }
  Get-Process Surco -ErrorAction SilentlyContinue | Stop-Process -Force
}
# Un ffmpeg de Surco que siguiera vivo dejaría archivos bloqueados.
Get-Process ffmpeg -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$app\*" } | Stop-Process -Force
Start-Sleep -Seconds 1
if (Test-Path $app) {
  for ($i = 1; $i -le 10; $i++) {
    # Se vacía la carpeta sin borrarla: otro programa abierto desde Surco puede tenerla como
    # carpeta de trabajo y Windows no deja quitar la carpeta misma.
    try { Get-ChildItem -LiteralPath $app -Force | Remove-Item -Recurse -Force; break }
    catch {
      if ($i -eq 10) { throw }
      Write-Host "Esperando a que se liberen archivos ($i)..."
      Start-Sleep -Seconds 2
    }
  }
}
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Expand-Archive -Path $zip -DestinationPath $dest -Force
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Surco.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = Join-Path $app 'Surco.exe'
$s.WorkingDirectory = $app
$s.IconLocation = Join-Path $app 'surco.ico'
$s.Description = 'Surco: reproductor y organizador de música'
$s.Save()
Write-Host "Listo. Surco quedó en $app y el acceso directo en el escritorio."
# Se abre sin atarse a esta ventana de consola, para que se pueda cerrar sin cerrar Surco.
$env:ELECTRON_NO_ATTACH_CONSOLE = '1'
Start-Process (Join-Path $app 'Surco.exe')
Start-Sleep -Seconds 3
Stop-Transcript | Out-Null
