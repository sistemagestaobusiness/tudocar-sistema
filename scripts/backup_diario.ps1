# Backup diário do banco Tudocar (Supabase/Postgres) na máquina do usuário.
# Mantém os 2 últimos dias. A senha NÃO fica neste arquivo: vem da variável de ambiente TUDOCAR_DB_URL,
# definida pelo próprio usuário (veja o passo a passo no chat).
# Requer pg_dump (PostgreSQL client) instalado e no PATH.

$ErrorActionPreference = 'Stop'
$pasta = Join-Path $env:USERPROFILE 'Backups\Tudocar'
New-Item -ItemType Directory -Force -Path $pasta | Out-Null

$url = $env:TUDOCAR_DB_URL
if (-not $url) { throw 'Variável TUDOCAR_DB_URL não definida.' }

$arquivo = Join-Path $pasta ("tudocar_{0}.dump" -f (Get-Date -Format 'yyyy-MM-dd_HHmm'))
& pg_dump --format=custom --no-owner --no-privileges --file="$arquivo" "$url"
if ($LASTEXITCODE -ne 0) { throw "pg_dump falhou (código $LASTEXITCODE)." }

# Mantém só os 2 dias mais recentes (backups das últimas 48 h por data)
$datas = Get-ChildItem $pasta -Filter 'tudocar_*.dump' | ForEach-Object { $_.Name.Substring(8, 10) } | Sort-Object -Unique -Descending
$manter = $datas | Select-Object -First 2
Get-ChildItem $pasta -Filter 'tudocar_*.dump' | Where-Object { $manter -notcontains $_.Name.Substring(8, 10) } | Remove-Item -Force
Write-Output "Backup gerado: $arquivo"
