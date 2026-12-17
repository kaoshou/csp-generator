# Compare one HTML response with the managed headers in an exported web.config.
# Compatible with Windows PowerShell 3+ and PowerShell 7. Read-only HTTP GET.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][uri]$Uri,
    [Parameter(Mandatory=$true)][string]$ExpectedConfig
)

$ErrorActionPreference = 'Stop'
$xml = New-Object System.Xml.XmlDocument
$xml.XmlResolver = $null
$xml.Load((Resolve-Path -LiteralPath $ExpectedConfig).ProviderPath)
$expected = @{}
foreach ($entry in $xml.SelectNodes('/configuration/system.webServer/httpProtocol/customHeaders/add')) {
    $name = $entry.GetAttribute('name')
    if ($name -in @('Content-Security-Policy','Content-Security-Policy-Report-Only','Reporting-Endpoints')) {
        $expected.Add($name, $entry.GetAttribute('value'))
    }
}
if (!$expected.ContainsKey('Content-Security-Policy') -and !$expected.ContainsKey('Content-Security-Policy-Report-Only')) {
    throw 'ExpectedConfig must contain an exported CSP header.'
}
if (!$Uri.IsAbsoluteUri -or $Uri.Scheme -notin @('https','http')) { throw 'Provide an absolute HTTP(S) document URL.' }
$request = [System.Net.HttpWebRequest]::Create($Uri)
$request.AllowAutoRedirect = $false
$request.Timeout = 15000
$response = $request.GetResponse()
try {
    if ([int]$response.StatusCode -ne 200 -or $response.ContentType -notmatch '^(text/html|application/xhtml\+xml)(\s*;|$)') {
        throw "Expected a 200 HTML document, received $([int]$response.StatusCode) $($response.ContentType)."
    }
    foreach ($name in $expected.Keys) {
        $values = @($response.Headers.GetValues($name) | Where-Object { $null -ne $_ })
        if ($values.Count -ne 1 -or $values[0] -cne $expected[$name]) {
            throw "Mismatch for ${name}. Expected [$($expected[$name])], received [$($values -join ' | ')]."
        }
        Write-Output "Matched $name"
    }
    foreach ($name in @('Content-Security-Policy','Content-Security-Policy-Report-Only','Reporting-Endpoints')) {
        if (!$expected.ContainsKey($name) -and $response.Headers[$name]) {
            Write-Warning "Additional $name on response: $($response.Headers[$name])"
        }
    }
} finally {
    $response.Close()
}
