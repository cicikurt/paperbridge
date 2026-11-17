param([Parameter(Mandatory)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = (New-Item -ItemType Directory -Force -Path $OutputDirectory).FullName
$bmp = [Drawing.Bitmap]::new(1040, 720)
$canvas = [Drawing.Graphics]::FromImage($bmp)
$font = [Drawing.Font]::new('Arial', 44, [Drawing.FontStyle]::Regular, [Drawing.GraphicsUnit]::Pixel)
try {
    $canvas.Clear([Drawing.Color]::White)
    $canvas.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $canvas.FillRectangle([Drawing.Brushes]::Red, 22, 22, 34, 34)
    $canvas.FillRectangle([Drawing.Brushes]::Blue, 984, 664, 34, 34)
    $lines = @('Enrollment certificate', 'Name: Alex Example', 'School: Example University', 'Current status: 00123')
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $canvas.DrawString($lines[$i], $font, [Drawing.Brushes]::Black, 104, (95 + $i * 120))
    }
    $canvas.Dispose()
    $png = Join-Path $root 'pb019-proof.png'
    $bmp.Save($png, [Drawing.Imaging.ImageFormat]::Png)

    # EXIF 7 is reflection about the anti-diagonal, its own inverse.
    $bmp.RotateFlip([Drawing.RotateFlipType]::Rotate90FlipY)
    $jpeg = [IO.MemoryStream]::new()
    try {
        $bmp.Save($jpeg, [Drawing.Imaging.ImageFormat]::Jpeg)
        $original = $jpeg.ToArray()
        [byte[]]$exif = 0xff,0xe1,0x00,0x22,0x45,0x78,0x69,0x66,0,0,0x49,0x49,0x2a,0,8,0,0,0,1,0,
            0x12,0x01,3,0,1,0,0,0,7,0,0,0,0,0,0,0
        [IO.File]::WriteAllBytes((Join-Path $root 'pb019-transverse.jpg'), ($original[0..1] + $exif + $original[2..($original.Length - 1)]))
    } finally { $jpeg.Dispose() }

    $raw = [IO.File]::ReadAllBytes($png)
    [IO.File]::WriteAllBytes((Join-Path $root 'pb019-truncated.png'), $raw[0..($raw.Length - 14)])
    forEach ($sample in @(@('pb019-blank.png', 1040, 720), @('pb019-oversize.png', 2100, 2000))) {
        $blank = [Drawing.Bitmap]::new($sample[1], $sample[2])
        $fill = [Drawing.Graphics]::FromImage($blank)
        try {
            $fill.Clear([Drawing.Color]::White)
            $blank.Save((Join-Path $root $sample[0]), [Drawing.Imaging.ImageFormat]::Png)
        } finally {
            $fill.Dispose()
            $blank.Dispose()
        }
    }
} finally {
    $font.Dispose()
    $canvas.Dispose()
    $bmp.Dispose()
}
