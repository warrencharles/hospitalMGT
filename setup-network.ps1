<#
.SYNOPSIS
  Configures Windows Firewall for TCP port 8080 and can automatically detect
  the active LAN/Wi-Fi adapter, gateway, DNS, and assign a free dedicated static IPv4 address.
  Run as Administrator (or double-click setup-network.bat).
#>

param(
    [int]$Port = 8080,
    [switch]$AutoSetIP,
    [string]$InterfaceAlias = "",
    [string]$StaticIP = "",
    [int]$PrefixLength = 0,
    [string]$DefaultGateway = "",
    [string]$DnsServer = ""
)

Write-Host "=== CareCore HMS Network Setup ===" -ForegroundColor Cyan

# 1. Open Windows Firewall for TCP Port 8080
$ruleName = "CareCore-HMS-Port-$Port"
$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "[OK] Firewall rule '$ruleName' already exists." -ForegroundColor Green
} else {
    try {
        New-NetFirewallRule `
            -DisplayName $ruleName `
            -Direction Inbound `
            -Protocol TCP `
            -LocalPort $Port `
            -Action Allow `
            -Profile Private,Domain `
            -ErrorAction Stop | Out-Null
        Write-Host "[OK] Created Windows Firewall inbound rule for TCP port $Port." -ForegroundColor Green
    } catch {
        Write-Host "[WARN] Could not add firewall rule. Run as Administrator and retry." -ForegroundColor Yellow
        Write-Host $_.Exception.Message
    }
}

# 2. Auto-detect active primary IPv4 adapter & gateway if requested or if StaticIP not manually provided
if ($AutoSetIP -and -not $StaticIP) {
    Write-Host "`nAuto-detecting active network adapter..." -ForegroundColor Cyan

    $defaultRoute = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.NextHop -ne '0.0.0.0' } |
        Sort-Object RouteMetric, InterfaceMetric |
        Select-Object -First 1

    if (-not $defaultRoute) {
        Write-Host "[WARN] No active IPv4 default gateway found. Connect to LAN/Wi-Fi first." -ForegroundColor Yellow
    } else {
        $ifIndex = $defaultRoute.InterfaceIndex
        $ipObj = Get-NetIPAddress -InterfaceIndex $ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object { $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -ne '127.0.0.1' } |
            Select-Object -First 1

        if (-not $ipObj) {
            Write-Host "[WARN] Could not read IPv4 address on interface index $ifIndex." -ForegroundColor Yellow
        } else {
            $InterfaceAlias = $ipObj.InterfaceAlias
            $DefaultGateway = $defaultRoute.NextHop
            $PrefixLength = if ($ipObj.PrefixLength) { [int]$ipObj.PrefixLength } else { 24 }

            $dnsList = (Get-DnsClientServerAddress -InterfaceIndex $ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue).ServerAddresses
            if ($dnsList -and $dnsList.Count -gt 0) {
                $DnsServer = $dnsList[0]
            } else {
                $DnsServer = $DefaultGateway
            }

            if ($ipObj.PrefixOrigin -eq 'Manual') {
                Write-Host "[OK] '$InterfaceAlias' already uses a dedicated static IP: $($ipObj.IPAddress)" -ForegroundColor Green
                $StaticIP = ""
            } else {
                # Pick an unused high IP (.200-.220) on the same /24 subnet, or keep current IP if needed
                $octets = $ipObj.IPAddress.Split('.')
                if ($octets.Count -eq 4 -and $PrefixLength -ge 24) {
                    $prefix3 = "$($octets[0]).$($octets[1]).$($octets[2])"
                    $chosen = $null
                    foreach ($lastOctet in 200..220) {
                        $candidate = "$prefix3.$lastOctet"
                        if ($candidate -eq $DefaultGateway) { continue }
                        $inUse = Test-Connection -ComputerName $candidate -Count 1 -Quiet -ErrorAction SilentlyContinue
                        if (-not $inUse) {
                            $chosen = $candidate
                            break
                        }
                    }
                    $StaticIP = if ($chosen) { $chosen } else { $ipObj.IPAddress }
                } else {
                    $StaticIP = $ipObj.IPAddress
                }
                Write-Host "Detected Adapter : $InterfaceAlias"
                Write-Host "Detected Gateway : $DefaultGateway"
                Write-Host "Detected DNS     : $DnsServer"
                Write-Host "Selected Static  : $StaticIP/$PrefixLength"
            }
        }
    }
}

# 3. Apply dedicated static IP if we have one to set
if ($InterfaceAlias -and $StaticIP -and $DefaultGateway) {
    if ($PrefixLength -le 0) { $PrefixLength = 24 }
    Write-Host "`nApplying dedicated static IP $StaticIP/$PrefixLength to '$InterfaceAlias'..." -ForegroundColor Cyan
    try {
        Get-NetIPAddress -InterfaceAlias $InterfaceAlias -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Remove-NetIPAddress -Confirm:$false -ErrorAction SilentlyContinue
        Get-NetRoute -InterfaceAlias $InterfaceAlias -DestinationPrefix '0.0.0.0/0' -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Remove-NetRoute -Confirm:$false -ErrorAction SilentlyContinue

        New-NetIPAddress `
            -InterfaceAlias $InterfaceAlias `
            -IPAddress $StaticIP `
            -PrefixLength $PrefixLength `
            -DefaultGateway $DefaultGateway `
            -ErrorAction Stop | Out-Null

        if ($DnsServer) {
            Set-DnsClientServerAddress -InterfaceAlias $InterfaceAlias -ServerAddresses $DnsServer -ErrorAction SilentlyContinue
        }
        Write-Host "[OK] Dedicated static IP is now active!" -ForegroundColor Green
        Write-Host "Other PCs can access CareCore HMS at: http://$StaticIP`:$Port" -ForegroundColor Green
    } catch {
        Write-Host "[ERROR] Failed to set static IP: $($_.Exception.Message)" -ForegroundColor Red
    }
}

# 4. Show current LAN IPv4 addresses
Write-Host "`nActive IPv4 Network Interfaces:" -ForegroundColor Cyan
Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.InterfaceAlias -notmatch 'Loopback' -and $_.IPAddress -notlike '169.254.*' } |
    Select-Object InterfaceAlias, IPAddress, PrefixLength, PrefixOrigin |
    Format-Table -AutoSize
