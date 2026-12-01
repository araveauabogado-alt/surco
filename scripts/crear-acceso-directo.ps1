# Crea un acceso directo "Surco" en el escritorio que abre la app sin ventana de consola.
# Uso: en la carpeta del proyecto, ejecutar
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\crear-acceso-directo.ps1
$d = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $d 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $exe)) { Write-Error "No se encontró Electron en $exe. Ejecuta antes npm install."; exit 1 }
if (-not (Test-Path (Join-Path $d 'dist\index.html'))) { Push-Location $d; npm run build; Pop-Location }

# Convierte el ícono PNG a .ico para el acceso directo.
Add-Type -AssemblyName System.Drawing
$png = New-Object System.Drawing.Bitmap (Join-Path $d 'build\icon.png')
$bmp = New-Object System.Drawing.Bitmap $png, 256, 256
$ico = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
$out = [IO.File]::Create((Join-Path $d 'build\icon.ico'))
$ico.Save($out); $out.Close()

$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Surco.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = $exe
$s.Arguments = '"' + $d + '"'
$s.WorkingDirectory = $d
$s.IconLocation = Join-Path $d 'build\icon.ico'
$s.Description = 'Surco: reproductor y organizador de música'
$s.Save()
Write-Host "Listo: acceso directo creado en $lnk"
