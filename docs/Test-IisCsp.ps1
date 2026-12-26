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
$settings = New-Object System.Xml.XmlReaderSettings
$settings.DtdProcessing = [System.Xml.DtdProcessing]::Prohibit
$settings.XmlResolver = $null
$file = [System.IO.File]::OpenRead((Resolve-Path -LiteralPath $ExpectedConfig).ProviderPath)
try {
    $reader = [System.Xml.XmlReader]::Create($file, $settings)
    try { $xml.Load($reader) } finally { $reader.Close() }
} catch [System.Xml.XmlException] {
    throw 'ExpectedConfig must be a complete web.config with well-formed XML and no DTD.'
} finally {
    $file.Close()
}
$managed = @('Content-Security-Policy','Content-Security-Policy-Report-Only','Reporting-Endpoints')
$expected = @{}
foreach ($entry in $xml.SelectNodes('/configuration/system.webServer/httpProtocol/customHeaders/add')) {
    $name = $entry.GetAttribute('name')
    if ($name -in $managed) {
        $value = $entry.GetAttribute('value')
        if ([string]::IsNullOrWhiteSpace($value)) { throw "Empty $name in ExpectedConfig." }
        if ($expected.ContainsKey($name)) { throw "Duplicate $name in ExpectedConfig." }
        $expected.Add($name, $value)
    }
}
if (!$expected.ContainsKey('Content-Security-Policy') -and !$expected.ContainsKey('Content-Security-Policy-Report-Only')) {
    throw 'ExpectedConfig must contain an exported CSP header.'
}
if (!$Uri.IsAbsoluteUri -or $Uri.Scheme -notin @('https','http')) { throw 'Provide an absolute HTTP(S) document URL.' }
$request = [System.Net.HttpWebRequest]::Create($Uri)
$request.AllowAutoRedirect = $false
$request.Timeout = 15000
$response = $null
try {
    # HttpWebRequest throws for 4xx/5xx but still provides a response to close.
    try {
        $response = $request.GetResponse()
    } catch [System.Net.WebException] {
        $response = $_.Exception.Response
        if ($null -eq $response) { throw }
    }
    if ([int]$response.StatusCode -ne 200 -or $response.ContentType -notmatch '^(text/html|application/xhtml\+xml)(\s*;|$)') {
        throw "Expected an HTTP 200 HTML document, received HTTP $([int]$response.StatusCode) $($response.ContentType)."
    }
    # CSP and Reporting-Endpoints can contain sensitive URLs. Never echo their values.
    foreach ($name in $expected.Keys) {
        $values = @($response.Headers.GetValues($name) | Where-Object { $null -ne $_ })
        if ($values.Count -eq 0) { throw "Missing $name on response." }
        if ($values.Count -gt 1) { throw "Duplicate $name on response." }
        if (![string]::Equals($values[0], $expected[$name], [System.StringComparison]::Ordinal)) {
            throw "Mismatch for $name. Check the final response for changed or combined values."
        }
    }
    foreach ($name in $managed) {
        if ($expected.ContainsKey($name)) {
            Write-Output "Matched $name"
        } elseif ($null -ne $response.Headers[$name]) {
            Write-Warning "Additional $name on response."
        }
    }
} finally {
    if ($null -ne $response) { $response.Close() }
}
