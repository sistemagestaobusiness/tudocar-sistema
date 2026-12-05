# Tudocar - instalador da ponte da NF-e de entrada (rodar no PC da loja, no usuario que fica logado no dia a dia)
# Nao precisa ser administrador. Nao mexe no Oficina Inteligente nem no certificado que ele usa:
# se o certificado da empresa ja estiver no Windows, so e USADO (leitura); se nao estiver, e importado no seu usuario.
$ErrorActionPreference = 'Stop'
$SITE = 'https://tudocar.pages.dev'
$pasta = Join-Path $env:LOCALAPPDATA 'TudocarNFe'
New-Item -ItemType Directory -Force -Path $pasta | Out-Null
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Write-Host ''
Write-Host '=== Tudocar - ponte da NF-e de entrada ===' -ForegroundColor Cyan
Write-Host 'No Tudocar: Financeiro > Notas de entrada > "PC da loja" > Gerar codigo de instalacao.'
Write-Host ''

# 1) codigo de instalacao (digitado escondido; nao fica no historico)
$sec = Read-Host 'Cole o codigo de instalacao e aperte Enter' -AsSecureString
$codigo = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
try { $dados = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($codigo)) | ConvertFrom-Json }
catch { throw 'Codigo de instalacao invalido. Gere outro na tela e copie inteiro.' }
if (-not $dados.u -or -not $dados.k -or -not $dados.c -or -not $dados.cnpj) { throw 'Codigo de instalacao incompleto.' }
$cnpj = ($dados.cnpj -replace '\D', '')

# 2) certificado da empresa no Windows
$achados = @(@(foreach ($loja in 'CurrentUser', 'LocalMachine') {
  Get-ChildItem "Cert:\$loja\My" -ErrorAction SilentlyContinue |
    Where-Object { $_.Subject -match $cnpj -and $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date) } |
    ForEach-Object { [pscustomobject]@{ loja = $loja; cert = $_ } }
}) | Sort-Object { $_.cert.NotAfter } -Descending)
if ($achados.Count -gt 0) {
  $escolhido = $achados[0]
  Write-Host "Certificado encontrado no Windows ($($escolhido.loja)): $($escolhido.cert.GetNameInfo('SimpleName', $false)), valido ate $($escolhido.cert.NotAfter.ToString('dd/MM/yyyy'))" -ForegroundColor Green
} else {
  Write-Host "O certificado da empresa (CNPJ $cnpj) nao esta instalado neste usuario do Windows." -ForegroundColor Yellow
  Add-Type -AssemblyName System.Windows.Forms
  $dlg = New-Object System.Windows.Forms.OpenFileDialog
  $dlg.Title = 'Escolha o certificado A1 da empresa (.pfx)'
  $dlg.Filter = 'Certificado A1 (*.pfx;*.p12)|*.pfx;*.p12'
  if ($dlg.ShowDialog() -ne 'OK') { throw 'Nenhum certificado escolhido.' }
  $senha = Read-Host 'Senha do certificado' -AsSecureString
  $imp = Import-PfxCertificate -FilePath $dlg.FileName -CertStoreLocation Cert:\CurrentUser\My -Password $senha
  $c = @($imp | Where-Object { $_.HasPrivateKey -and $_.Subject -match $cnpj })[0]
  if (-not $c) { throw "O arquivo escolhido nao e o certificado do CNPJ $cnpj." }
  $escolhido = [pscustomobject]@{ loja = 'CurrentUser'; cert = $c }
  Write-Host "Certificado importado: $($c.GetNameInfo('SimpleName', $false))" -ForegroundColor Green
}

# 3) configuracao (a chave do PC fica protegida pelo Windows deste usuario)
$chaveSec = ConvertTo-SecureString ([string]$dados.c) -AsPlainText -Force
@{ url = $dados.u; anon = $dados.k; chave_protegida = (ConvertFrom-SecureString $chaveSec); loja = $escolhido.loja; thumbprint = $escolhido.cert.Thumbprint } |
  ConvertTo-Json | Set-Content -Path (Join-Path $pasta 'config.json') -Encoding UTF8

# 4) programa
$prog = Join-Path $pasta 'tudocar-nfe.ps1'
Invoke-WebRequest -Uri "$SITE/agente/tudocar-nfe.ps1" -OutFile $prog -UseBasicParsing
Unblock-File $prog

# 5) teste de conexao (so baixa a descricao do servico; nao consulta notas)
Write-Host 'Testando a conexao com a SEFAZ...'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $prog -Teste
if ($LASTEXITCODE -ne 0) { throw 'A conexao com a SEFAZ falhou. Veja a mensagem acima e chame o suporte.' }

# 6) inicia junto com o Windows (neste usuario) e reinicia se cair
$nome = 'Tudocar NF-e'
$acao = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$prog`""
$gatilho = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$ajustes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $gatilho -Settings $ajustes -Description 'Ponte da NF-e de entrada do Tudocar (consulta notas recebidas na SEFAZ).' -Force | Out-Null
Start-ScheduledTask -TaskName $nome

Write-Host ''
Write-Host 'Pronto! A ponte esta ligada. Na tela Notas de entrada deve aparecer "PC da loja: conectado" em ate 1 minuto.' -ForegroundColor Green
Write-Host "Registro de funcionamento: $pasta\agente.log"
