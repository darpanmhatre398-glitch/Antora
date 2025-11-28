#!/bin/bash
# release.sh - Automated versioning script for Antora

if [ $# -eq 0 ]; then
    echo "Usage: ./release.sh <version>"
    echo "Example: ./release.sh 6.0"
    exit 1
fi

VERSION=$1

echo "Creating release version $VERSION..."

# Update version in antora.yml
sed -i "s/version: '[0-9.]*'/version: '$VERSION'/" antora.yml

# Commit changes
git add antora.yml
git commit -m "Set version to $VERSION"

# Create and push tag
git tag -a "v$VERSION" -m "Release version $VERSION"
git push origin master
git push origin "v$VERSION"

echo "✅ Version $VERSION released successfully!"
echo "Check GitLab CI pipeline for deployment status."