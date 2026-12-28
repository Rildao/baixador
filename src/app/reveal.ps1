# "Mostrar na pasta" sem empilhar janelas: se a pasta já está aberta no Explorer,
# usa essa janela (traz para a frente, restaura se minimizada e seleciona o arquivo).
# Saída: 0 = reaproveitou uma janela; 2 = nenhuma janela com essa pasta (o app abre uma nova).
param([Parameter(Mandatory = $true)][string]$Target)

$ErrorActionPreference = 'Stop'
Add-Type -Namespace Baixador -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
'@

function Normalize([string]$p) { return ([IO.Path]::GetFullPath($p)).TrimEnd('\').ToLowerInvariant() }

$dir = Normalize ([IO.Path]::GetDirectoryName($Target))
$name = [IO.Path]::GetFileName($Target)

$shell = New-Object -ComObject Shell.Application
$found = @()
foreach ($w in @($shell.Windows())) {
  try {
    $p = $w.Document.Folder.Self.Path
    if ($p -and (Normalize $p) -eq $dir) { $found += $w }
  } catch { } # Internet Explorer, painéis especiais etc.
}
if ($found.Count -eq 0) { exit 2 }

# Se houver mais de uma janela na mesma pasta, usa a que você mexeu por último
# (a mais à frente na pilha de janelas do Windows).
$order = @{}
$h = [Baixador.Win]::GetTopWindow([IntPtr]::Zero); $i = 0
while ($h -ne [IntPtr]::Zero -and $i -lt 5000) { $order[[int64]$h] = $i; $i++; $h = [Baixador.Win]::GetWindow($h, 2) }
$win = $found | Sort-Object { $o = $order[[int64]$_.HWND]; if ($null -eq $o) { [int]::MaxValue } else { $o } } | Select-Object -First 1

# O arquivo acabou de chegar: o Explorer pode levar um instante para listá-lo.
$item = $null
for ($t = 0; $t -lt 20 -and -not $item; $t++) {
  $item = $win.Document.Folder.ParseName($name)
  if (-not $item) { if ($t -eq 3) { try { $win.Refresh() } catch { } }; Start-Sleep -Milliseconds 150 }
}

$hwnd = [IntPtr][int64]$win.HWND
if ([Baixador.Win]::IsIconic($hwnd)) { [void][Baixador.Win]::ShowWindow($hwnd, 9) } # 9 = restaurar
[void][Baixador.Win]::SetForegroundWindow($hwnd)

# 1 selecionar + 4 desmarcar os outros + 8 rolar até ele + 16 dar foco
if ($item) { $win.Document.SelectItem($item, 1 + 4 + 8 + 16) }
exit 0
