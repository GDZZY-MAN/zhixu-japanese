$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$iconDir = Join-Path $PSScriptRoot '..\dist\icons'
New-Item -ItemType Directory -Path $iconDir -Force | Out-Null
foreach ($iconSpec in @(@('icon-192.png',192),@('icon-512.png',512),@('maskable-512.png',512),@('apple-touch-icon.png',180))) {
    $side = [int]$iconSpec[1]
    $bitmap = [System.Drawing.Bitmap]::new($side,$side)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml('#5364e8'))
    $scale = $side / 64.0
    $creamBrush = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#ffffff'))
    $sageBrush = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#b9c2ff'))
    $sunBrush = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#ffc383'))
    $greenPen = [System.Drawing.Pen]::new([System.Drawing.ColorTranslator]::FromHtml('#5364e8'),2.3*$scale)
    $greenPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $greenPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $graphics.FillRectangle($creamBrush,[single](19*$scale),[single](19*$scale),[single](17*$scale),[single](29*$scale))
    $graphics.FillRectangle($sageBrush,[single](36*$scale),[single](19*$scale),[single](10*$scale),[single](23*$scale))
    foreach($lineY in @(26,33,40)) { $graphics.DrawLine($greenPen,[single](23*$scale),[single]($lineY*$scale),[single](32*$scale),[single]($lineY*$scale)) }
    $graphics.FillEllipse($sunBrush,[single](40*$scale),[single](13*$scale),[single](9*$scale),[single](9*$scale))
    $bitmap.Save((Join-Path $iconDir $iconSpec[0]),[System.Drawing.Imaging.ImageFormat]::Png)
    $greenPen.Dispose(); $creamBrush.Dispose(); $sageBrush.Dispose(); $sunBrush.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
}
Write-Output 'Created 192px, 512px, maskable and Apple touch icons.'
