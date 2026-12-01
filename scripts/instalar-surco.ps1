# Instala Surco (versión portable) en tu usuario y crea el acceso directo del escritorio.
$ErrorActionPreference = 'Stop'
$zip  = Join-Path $env:USERPROFILE 'Downloads\Surco-win64.zip'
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
if (Test-Path $app) { Remove-Item $app -Recurse -Force }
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
# Se abre a través del Explorador para que Surco no quede atado a esta ventana de consola.
Start-Process explorer.exe -ArgumentList ('"' + (Join-Path $app 'Surco.exe') + '"')
Start-Sleep -Seconds 3
