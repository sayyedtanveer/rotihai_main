# RotiHai Mobile Testing - Firewall Rules Setup
# Run this script as Administrator

Write-Host "🔧 Adding Windows Firewall rules for RotiHai mobile testing..." -ForegroundColor Green

# Add rule for Vite dev server (port 5173)
netsh advfirewall firewall add rule `
  name="RotiHai Dev - Vite Port 5173" `
  dir=in `
  action=allow `
  protocol=tcp `
  localport=5173 `
  profile=private `
  description="Allow Vite dev server on private networks"

# Add rule for Express backend (port 5000)
netsh advfirewall firewall add rule `
  name="RotiHai Dev - Express Port 5000" `
  dir=in `
  action=allow `
  protocol=tcp `
  localport=5000 `
  profile=private `
  description="Allow Express API server on private networks"

Write-Host "✅ Firewall rules added successfully!" -ForegroundColor Green
Write-Host ""
Write-Host "You can now access from your phone:" -ForegroundColor Yellow
Write-Host "  Frontend: http://192.168.0.150:5173/" -ForegroundColor Cyan
Write-Host "  API: http://192.168.0.150:5000/" -ForegroundColor Cyan
Write-Host ""
