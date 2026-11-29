# Generates public/icons/ from assets/images/icon.png (27.6).
#
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/make-pwa-icons.ps1
#
# System.Drawing keeps this dependency-free: no sharp, no image pipeline.
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'assets/images/icon.png'
$outDir = Join-Path $root 'public/icons'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function Resize-Icon([string] $src, [string] $dest, [int] $size, [double] $scale, [string] $background) {
    $img = [System.Drawing.Image]::FromFile($src)
    try {
        $bmp = New-Object System.Drawing.Bitmap($size, $size)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        try {
            $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            if ($background) {
                $g.Clear([System.Drawing.ColorTranslator]::FromHtml($background))
            }
            $inner = [int][Math]::Round($size * $scale)
            $offset = [int](($size - $inner) / 2)
            $g.DrawImage($img, $offset, $offset, $inner, $inner)
        } finally {
            $g.Dispose()
        }
        $bmp.Save($dest, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
    } finally {
        $img.Dispose()
    }
}

Resize-Icon $source (Join-Path $outDir 'icon-192.png') 192 1 '#0A0A0C'
Resize-Icon $source (Join-Path $outDir 'icon-512.png') 512 1 '#0A0A0C'
# Maskable: the artwork inside the 80% safe zone, canvas colour filling the rest.
Resize-Icon $source (Join-Path $outDir 'maskable-512.png') 512 0.72 '#0A0A0C'
Resize-Icon $source (Join-Path $outDir 'apple-touch-icon-180.png') 180 1 '#0A0A0C'
Resize-Icon $source (Join-Path $outDir 'favicon.png') 64 1 '#0A0A0C'

Write-Host "wrote $outDir"
