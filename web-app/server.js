const express = require('express');
const fs = require('fs-extra');
const path = require('path');
const simpleGit = require('simple-git');
const { exec } = require('child_process');

const app = express();
const PORT = 3000;
const ANTORA_ROOT = path.join(__dirname, '..');
const PAGES_DIR = path.join(ANTORA_ROOT, 'modules', 'ROOT', 'pages');
const NAV_FILE = path.join(ANTORA_ROOT, 'modules', 'ROOT', 'nav.adoc');

const git = simpleGit(ANTORA_ROOT);

app.use(express.static('public'));
app.use('/build', express.static(path.join(ANTORA_ROOT, 'build')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve the main editor page
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Get list of all .adoc files
app.get('/api/files', async (req, res) => {
  try {
    const files = await fs.readdir(PAGES_DIR);
    const adocFiles = files.filter(f => f.endsWith('.adoc'));
    res.json(adocFiles);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get content of a specific file
app.get('/api/files/:filename', async (req, res) => {
  try {
    const filePath = path.join(PAGES_DIR, req.params.filename);
    const content = await fs.readFile(filePath, 'utf8');
    res.json({ content });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Save/create a file
app.post('/api/files/:filename', async (req, res) => {
  try {
    const { content } = req.body;
    const filePath = path.join(PAGES_DIR, req.params.filename);
    const isNew = !await fs.pathExists(filePath);
    
    await fs.writeFile(filePath, content, 'utf8');
    
    // Auto-add to navigation if new file
    if (isNew) {
      await addToNavigation(req.params.filename);
    }
    
    res.json({ success: true, isNew });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Build and preview
app.post('/api/build', (req, res) => {
  exec('npx antora antora-playbook.yml --clean', { cwd: ANTORA_ROOT }, (error, stdout, stderr) => {
    if (error) {
      res.status(500).json({ error: error.message, stderr });
    } else {
      res.json({ success: true, output: stdout });
    }
  });
});

// Release version
app.post('/api/release/:version', async (req, res) => {
  try {
    const version = req.params.version;
    
    // Commit changes
    await git.add('.');
    await git.commit(`Add/update documentation`);
    
    // Run release script
    exec(`powershell -File release.ps1 ${version}`, { cwd: ANTORA_ROOT }, (error, stdout, stderr) => {
      if (error) {
        res.status(500).json({ error: error.message, stderr });
      } else {
        res.json({ success: true, output: stdout });
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function addToNavigation(filename) {
  try {
    const navContent = await fs.readFile(NAV_FILE, 'utf8');
    const lines = navContent.split('\n');
    
    // Find the last xref line and add new one after it
    const lastXrefIndex = lines.findLastIndex(line => line.includes('* xref:'));
    if (lastXrefIndex !== -1) {
      lines.splice(lastXrefIndex + 1, 0, `* xref:${filename}[]`);
      await fs.writeFile(NAV_FILE, lines.join('\n'), 'utf8');
    }
  } catch (error) {
    console.error('Failed to update navigation:', error);
  }
}

app.listen(PORT, () => {
  console.log(`📝 Antora Web Editor running at http://localhost:${PORT}`);
  console.log(`📁 Editing files in: ${PAGES_DIR}`);
});