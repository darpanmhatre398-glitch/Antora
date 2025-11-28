# release.ps1 - Automated versioning script for Antora (PowerShell)

param(
    [Parameter(Mandatory=$true)]
    [string]$Version
)

Write-Host "Creating release version $Version..." -ForegroundColor Green

# Update version in antora.yml
$content = Get-Content antora.yml -Raw
$content = $content -replace "version: '[0-9.]*'", "version: '$Version'"
$content | Set-Content antora.yml

# Commit changes
git add antora.yml
git commit -m "Set version to $Version"

# Create and push tag
git tag -a "v$Version" -m "Release version $Version"
git push origin master
git push origin "v$Version"

Write-Host "✅ Version $Version released successfully!" -ForegroundColor Green
Write-Host "Check GitLab CI pipeline for deployment status." -ForegroundColor Yellow