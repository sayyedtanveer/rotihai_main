[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$adminSecret = Read-Host 'Choose a unique Super Admin password of at least 16 characters' -AsSecureString
$adminSecretPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($adminSecret)
$hasher = $null
try {
    Push-Location (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..'))
    try {
        $hasher = [System.Diagnostics.Process]::new()
        $hasher.StartInfo.FileName = (Get-Command node -CommandType Application | Select-Object -First 1).Source
        $hasher.StartInfo.Arguments = '-e "const fs=require(''fs''); const bcrypt=require(''bcryptjs''); const p=fs.readFileSync(0,''utf8''); if(p.length<16||Buffer.byteLength(p,''utf8'')>72){process.stderr.write(''Use 16 characters or more and at most 72 UTF-8 bytes.\n''); process.exit(2)} process.stdout.write(bcrypt.hashSync(p,12))"'
        $hasher.StartInfo.CreateNoWindow = $true
        $hasher.StartInfo.UseShellExecute = $false
        $hasher.StartInfo.RedirectStandardInput = $true
        $hasher.StartInfo.RedirectStandardOutput = $true
        $hasher.StartInfo.WorkingDirectory = (Get-Location).Path
        [void]$hasher.Start()
        $encoded = [System.Text.Encoding]::UTF8.GetBytes([Runtime.InteropServices.Marshal]::PtrToStringBSTR($adminSecretPtr))
        try {
            $hasher.StandardInput.BaseStream.Write($encoded, 0, $encoded.Length)
            $hasher.StandardInput.Close()
        } finally {
            [Array]::Clear($encoded, 0, $encoded.Length)
        }
        $passwordHash = $hasher.StandardOutput.ReadToEnd()
        $hasher.WaitForExit()
        if ($hasher.ExitCode -ne 0 -or $passwordHash -notmatch '^\$2[ab]\$12\$[./A-Za-z0-9]{53}$') {
            throw 'Password hash generation failed. Install the repository Node dependencies and check the password length.'
        }
        Write-Output $passwordHash
    } finally {
        Pop-Location
    }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($adminSecretPtr)
    $adminSecret.Dispose()
    if ($hasher) { $hasher.Dispose() }
}
