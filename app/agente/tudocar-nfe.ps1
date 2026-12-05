# Tudocar - ponte da NF-e de entrada (roda no PC da loja)
# O Tudocar monta os pedidos para a SEFAZ (consulta de notas recebidas e Ciencia da Operacao) e este programa
# so os entrega com o certificado da empresa que esta no Windows, devolvendo a resposta ao Tudocar.
# - Nao emite nota, nao decide nada e nunca reenvia um pedido sozinho.
# - So fala com enderecos https://*.nfe.fazenda.gov.br.
# - Nao guarda nem mostra a senha do certificado (usa o certificado ja instalado no Windows).
# - A chave do PC fica protegida pelo Windows (DPAPI) e so funciona neste usuario/PC.
param([switch]$Teste)

$ErrorActionPreference = 'Stop'
$VERSAO = '1.0.0'
$pasta = Join-Path $env:LOCALAPPDATA 'TudocarNFe'
$arqConfig = Join-Path $pasta 'config.json'
$arqLog = Join-Path $pasta 'agente.log'

function Log([string]$msg) {
  try {
    if ((Test-Path $arqLog) -and (Get-Item $arqLog).Length -gt 1MB) { Move-Item $arqLog "$arqLog.1" -Force }
    Add-Content -Path $arqLog -Value ("{0:yyyy-MM-dd HH:mm:ss}  {1}" -f (Get-Date), $msg) -Encoding UTF8
  } catch { }
  if ($Teste) { Write-Host $msg }
}

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
[Net.ServicePointManager]::Expect100Continue = $false

$cfg = Get-Content $arqConfig -Raw -Encoding UTF8 | ConvertFrom-Json
$sec = ConvertTo-SecureString $cfg.chave_protegida
$CHAVE = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$URL = $cfg.url.TrimEnd('/')

function Achar-Certificado {
  $c = Get-Item ("Cert:\{0}\My\{1}" -f $cfg.loja, $cfg.thumbprint) -ErrorAction SilentlyContinue
  if (-not $c) { throw "Certificado $($cfg.thumbprint) nao encontrado no Windows." }
  if (-not $c.HasPrivateKey) { throw 'O certificado do Windows esta sem a chave privada.' }
  return $c
}

function Supabase-Rpc([string]$fn, $corpo) {
  $json = $corpo | ConvertTo-Json -Compress -Depth 5
  $req = [Net.HttpWebRequest]::Create("$URL/rest/v1/rpc/$fn")
  $req.Method = 'POST'
  $req.ContentType = 'application/json; charset=utf-8'
  $req.Headers.Add('apikey', $cfg.anon)
  $req.Headers.Add('Authorization', 'Bearer ' + $cfg.anon)
  $req.Timeout = 60000
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $s = $req.GetRequestStream(); $s.Write($bytes, 0, $bytes.Length); $s.Close()
  $resp = $req.GetResponse()
  try {
    $r = New-Object IO.StreamReader($resp.GetResponseStream(), [Text.Encoding]::UTF8)
    return ($r.ReadToEnd() | ConvertFrom-Json)
  } finally { $resp.Close() }
}

# Envia UM pedido a SEFAZ com o certificado do Windows (SChannel faz a renegociacao que a SEFAZ pede).
function Enviar-Sefaz($t, $cert) {
  $u = [Uri]$t.url
  if ($u.Scheme -ne 'https' -or -not ($u.Host -match '^[a-z0-9.]+\.nfe\.fazenda\.gov\.br$')) { throw "Endereco nao permitido: $($u.Host)" }
  $req = [Net.HttpWebRequest]::Create($u)
  $req.Method = $t.metodo
  $req.ClientCertificates.Add($cert) | Out-Null
  $req.Timeout = 35000
  $req.ReadWriteTimeout = 35000
  $req.KeepAlive = $true
  $req.UserAgent = "TudocarNFe/$VERSAO"
  if ($t.metodo -eq 'POST') {
    $ct = 'application/soap+xml; charset=utf-8'
    if ($t.action) { $ct += "; action=`"$($t.action)`"" }
    $req.ContentType = $ct
    $bytes = [Text.Encoding]::UTF8.GetBytes([string]$t.corpo)
    $req.ContentLength = $bytes.Length
    $s = $req.GetRequestStream(); $s.Write($bytes, 0, $bytes.Length); $s.Close()
  }
  try { $resp = $req.GetResponse() }
  catch [Net.WebException] { if ($_.Exception.Response) { $resp = $_.Exception.Response } else { throw } }
  try {
    $ms = New-Object IO.MemoryStream
    $resp.GetResponseStream().CopyTo($ms)
    return @{ status = [int]$resp.StatusCode; corpo = [Text.Encoding]::UTF8.GetString($ms.ToArray()) }
  } finally { $resp.Close() }
}

function Rodar-Tarefa($t, $cert) {
  Log "pedido $($t.id): $($t.metodo) $(([Uri]$t.url).Host)$(([Uri]$t.url).AbsolutePath)"
  try {
    $r = Enviar-Sefaz $t $cert
    Log "pedido $($t.id): SEFAZ respondeu HTTP $($r.status) ($($r.corpo.Length) caracteres)"
    $null = Supabase-Rpc 'fn_nfe_agente_responder' @{ p_chave = $CHAVE; p_id = $t.id; p_status = $r.status; p_resposta = $r.corpo }
  } catch {
    $erro = $_.Exception.Message
    if ($_.Exception.InnerException) { $erro += ' | ' + $_.Exception.InnerException.Message }
    Log "pedido $($t.id): falhou: $erro"
    $null = Supabase-Rpc 'fn_nfe_agente_responder' @{ p_chave = $CHAVE; p_id = $t.id; p_status = 0; p_resposta = $null; p_erro = $erro }
  }
}

# ---------- modo teste (instalador): so baixa a descricao do servico (?wsdl), nao consulta notas ----------
if ($Teste) {
  $cert = Achar-Certificado
  Write-Host "Certificado: $($cert.Subject)  (valido ate $($cert.NotAfter.ToString('dd/MM/yyyy')))"
  $r = Enviar-Sefaz @{ id = 0; metodo = 'GET'; url = 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx?wsdl' } $cert
  if ($r.status -eq 200 -and $r.corpo -match 'nfeDistDFeInteresse') { Write-Host 'Conexao com a SEFAZ: OK' -ForegroundColor Green; exit 0 }
  Write-Host "Conexao com a SEFAZ: HTTP $($r.status)" -ForegroundColor Red; exit 1
}

# ---------- laco principal ----------
$mutex = New-Object Threading.Mutex($false, 'Local\TudocarNFeAgente')
if (-not $mutex.WaitOne(0)) { exit 0 }   # ja esta rodando
Log "iniciado (versao $VERSAO, PC $env:COMPUTERNAME)"
$descricaoCert = ''
while ($true) {
  try {
    $cert = Achar-Certificado
    $descricaoCert = "$($cert.GetNameInfo('SimpleName', $false)) - valido ate $($cert.NotAfter.ToString('dd/MM/yyyy'))"
    $r = Supabase-Rpc 'fn_nfe_agente_pegar' @{ p_chave = $CHAVE; p_maquina = $env:COMPUTERNAME; p_versao = $VERSAO; p_certificado = $descricaoCert }
    if (-not $r.ok) { Log "Tudocar recusou: $($r.motivo) (aguardando 5 min)"; Start-Sleep -Seconds 300; continue }
    if ($r.tarefa) { Rodar-Tarefa $r.tarefa $cert; continue }   # pode haver outro pedido logo em seguida
  } catch {
    Log "erro: $($_.Exception.Message)"
    Start-Sleep -Seconds 30
  }
  Start-Sleep -Seconds 3
}
