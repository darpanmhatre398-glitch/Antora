const express = require('express');
const fs = require('fs-extra');
const path = require('path');
const simpleGit = require('simple-git');
const { exec } = require('child_process');
const chokidar = require('chokidar');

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

// Get file tree structure
app.get('/api/files', async (req, res) => {
  try {
    const fileTree = await buildFileTree(PAGES_DIR);
    res.json(fileTree);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Build hierarchical file tree
async function buildFileTree(dir, basePath = '') {
  const items = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.join(basePath, entry.name).replace(/\\/g, '/');
    
    if (entry.isDirectory()) {
      // Recursively get subdirectory contents
      const children = await buildFileTree(fullPath, relativePath);
      items.push({
        name: entry.name,
        type: 'folder',
        path: relativePath,
        children: children
      });
    } else if (entry.name.endsWith('.adoc')) {
      items.push({
        name: entry.name,
        type: 'file',
        path: relativePath
      });
    }
  }
  
  return items.sort((a, b) => {
    // Folders first, then files
    if (a.type !== b.type) {
      return a.type === 'folder' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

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

// Watch for file changes
const watcher = chokidar.watch(PAGES_DIR, { ignored: /^\./, persistent: true });
let clients = [];

// Server-Sent Events for real-time updates
app.get('/api/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*'
  });
  
  clients.push(res);
  
  req.on('close', () => {
    clients = clients.filter(client => client !== res);
  });
});

// Notify clients of file changes
function notifyClients(event, data) {
  const message = `data: ${JSON.stringify({ event, data })}\n\n`;
  clients.forEach(client => {
    try {
      client.write(message);
    } catch (error) {
      // Remove dead connections
      clients = clients.filter(c => c !== client);
    }
  });
}

watcher.on('add', (filePath) => {
  if (filePath.endsWith('.adoc')) {
    notifyClients('fileAdded', { path: filePath });
  }
});

watcher.on('unlink', (filePath) => {
  if (filePath.endsWith('.adoc')) {
    notifyClients('fileDeleted', { path: filePath });
  }
});

app.listen(PORT, () => {
  console.log(`📝 Antora Web Editor running at http://localhost:${PORT}`);
  console.log(`📁 Editing files in: ${PAGES_DIR}`);
  console.log(`👀 Watching for file changes...`);
});