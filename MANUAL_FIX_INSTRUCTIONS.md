# Manual Fix Instructions for index.html

## Issue
The web app needs:
1. **Upload Folder** button to upload .adoc files
2. **Correct preview path** to `/build/site/project-name/test/test/index.html`

## Changes Needed

### Change 1: Add Upload Button (around line 52)

**Find this:**
```html
            </div>
            <button class="btn" onclick="saveFile()">Save File</button>
```

**Replace with:**
```html
            </div>
            <div class="input-group">
                <input type="file" id="folder-upload" webkitdirectory multiple style="display: none;">
                <button class="btn" onclick="document.getElementById('folder-upload').click()">📁 Upload Folder</button>
                <button class="btn" onclick="loadFiles()">🔄 Refresh</button>
            </div>
            <button class="btn" onclick="saveFile()">Save File</button>
```

### Change 2: Fix Preview Path (around line 272-273)

**Find this:**
```html
                        <p>Your site has been built. <a href="/build/site/index.html" target="_blank">Open in new tab</a></p>
                        <iframe src="/build/site/index.html" style="width: 100%; height: 400px; border: 1px solid #ddd; border-radius: 4px; margin: 1rem 0;"></iframe>
```

**Replace with:**
```html
                        <p>Your site has been built. <a href="/build/site/project-name/test/test/index.html" target="_blank">Open in new tab</a></p>
                        <iframe src="/build/site/project-name/test/test/index.html" style="width: 100%; height: 400px; border: 1px solid #ddd; border-radius: 4px; margin: 1rem 0;"></iframe>
```

### Change 3: Add Upload Handler (around line 343, BEFORE `loadFiles();`)

**Find this:**
```javascript
        // Load files on page load
        loadFiles();
        connectToUpdates();
```

**Replace with:**
```javascript
        // Upload folder handler
        document.getElementById('folder-upload').addEventListener('change', function(e) {
            const files = e.target.files;
            if (!files.length) return;
            const formData = new FormData();
            for (let i = 0; i < files.length; i++) {
                formData.append('files', files[i]);
                formData.append(`webkitRelativePath_${files[i].name}`, files[i].webkitRelativePath || files[i].name);
            }
            showStatus(`Uploading ${files.length} files...`, 'success');
            fetch('/api/upload-folder', { method: 'POST', body: formData })
                .then(r => r.json())
                .then(result => {
                    if (result.success) {
                        showStatus(result.message || 'Upload successful!', 'success');
                        loadFiles();
                    } else {
                        showStatus('Upload failed: ' + result.error, 'error');
                    }
                })
                .catch(err => showStatus('Upload failed: ' + err.message, 'error'));
            e.target.value = '';
        });

        // Load files on page load
        loadFiles();
        connectToUpdates();
```

## Summary
After these 3 changes, your web app will have:
- ✅ Upload Folder button
- ✅ Refresh button  
- ✅ Working preview at correct path
- ✅ Full upload functionality

The backend already supports `/api/upload-folder`, so no server changes needed!
