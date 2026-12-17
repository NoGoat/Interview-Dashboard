$ErrorActionPreference = 'Stop'
$apiPort = if ($env:API_PORT) { [int]$env:API_PORT } else { 8080 }
$webPort = if ($env:WEB_PORT) { [int]$env:WEB_PORT } else { 5173 }
$backend = $null

function Test-DashboardPort([int]$Port) {
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        $client.Connect('127.0.0.1', $Port)
        return $true
    } catch [System.Net.Sockets.SocketException] {
        return $false
    } finally {
        $client.Dispose()
    }
}

Push-Location $PSScriptRoot
try {
    foreach ($port in @($apiPort, $webPort)) {
        if (Test-DashboardPort $port) { throw "Port $port is already in use. Stop the existing server first." }
    }

    Set-Location "$PSScriptRoot/frontend"
    npm.cmd ci --include=dev
    if ($LASTEXITCODE -ne 0) { throw 'Frontend installation failed.' }

    Set-Location "$PSScriptRoot/backend"
    .\mvnw.cmd -B -ntp clean package
    if ($LASTEXITCODE -ne 0) { throw 'Backend build failed.' }

    $jar = Get-Item .\target\*.jar
    $backend = Start-Process java -ArgumentList @('-jar', "target/$($jar.Name)", '--server.address=127.0.0.1', "--server.port=$apiPort") -NoNewWindow -PassThru
    $deadline = (Get-Date).AddSeconds(90)
    while (!(Test-DashboardPort $apiPort)) {
        if ($backend.HasExited) { throw 'Backend exited during startup.' }
        if ((Get-Date) -gt $deadline) { throw 'Backend startup timed out.' }
        Start-Sleep -Milliseconds 500
    }

    Set-Location "$PSScriptRoot/frontend"
    node node_modules/vite/bin/vite.js --host 127.0.0.1 --port $webPort --strictPort
    if ($LASTEXITCODE -ne 0) { throw 'Frontend exited with an error.' }
} finally {
    if ($backend -and !$backend.HasExited) { Stop-Process -Id $backend.Id }
    Pop-Location
}
