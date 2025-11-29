const express = require('express');
const fs = require('fs-extra');
const path = require('path');
const simpleGit = require('simple-git');
const { exec } = require('child_process');
const chokidar = require('chokidar');
const multer = require('multer');

const app = express();
const PORT = 3000;
const ANTORA_ROOT = path.join(__dirname, '..');
const PAGES_DIR = path.join(ANTORA_ROOT, 'modules', 'ROOT', 'pages');
const NAV_FILE = path.join(ANTORA_ROOT, 'modules', 'ROOT', 'nav.adoc');

// Track current workspace for uploaded folders
let currentWorkspace = {
  pagesDir: path.join(ANTORA_ROOT, 'empty-workspace'),
  navFile: path.join(ANTORA_ROOT, 'empty-workspace', 'nav.adoc'),
  workspaceDir: path.join(ANTORA_ROOT, 'empty-workspace'),
  projectName: 'no-project',
  version: 'test',
  playbookFile: 'antora-playbook.yml'
};

const git = simpleGit(ANTORA_ROOT);

// Configure multer for file uploads
const upload = multer({
  dest: 'uploads/',
  fileFilter: (req, file, cb) => {
    cb(null, true);
  }
});

// Helper: Extract root folder name from uploaded files
function extractRootFolderName(files, body) {
  if (!files || files.length === 0) return 'uploaded-docs';

  const firstFile = files[0];
  let relativePath = body[`webkitRelativePath_${firstFile.originalname}`];

  if (Array.isArray(relativePath)) {
    relativePath = relativePath[0];
  }

  if (!relativePath || typeof relativePath !== 'string') {
    relativePath = firstFile.originalname;
  }

  const parts = relativePath.split(/[\/\\]/);
  return parts[0] || 'uploaded-docs';
}

// Helper: Create unique workspace for uploaded folder
async function createWorkspaceForUpload(folderName) {
  const timestamp = Date.now();
  const safeFolderName = folderName.replace(/[^a-zA-Z0-9-_]/g, '-');
  const workspaceName = `uploaded-${safeFolderName}-${timestamp}`;
  const workspaceDir = path.join(ANTORA_ROOT, workspaceName);
  const pagesDir = path.join(workspaceDir, 'modules', 'ROOT', 'pages');
  const navFile = path.join(workspaceDir, 'modules', 'ROOT', 'nav.adoc');

  await fs.ensureDir(pagesDir);

  const antoraConfig = `name: ${safeFolderName}
version: 'test'
title: ${folderName} Documentation
nav:
- modules/ROOT/nav.adoc`;
  await fs.writeFile(path.join(workspaceDir, 'antora.yml'), antoraConfig, 'utf8');

  const navContent = `// modules/ROOT/nav.adoc
.Documentation
`;
  await fs.writeFile(navFile, navContent, 'utf8');

  return {
    workspaceDir,
    workspaceName,
    pagesDir,
    navFile,
    projectName: safeFolderName
  };
}

// Helper: Generate playbook file for workspace
async function generatePlaybookForWorkspace(workspaceName, projectName) {
  const playbookFile = `antora-playbook-${projectName}.yml`;
  const playbookPath = path.join(ANTORA_ROOT, playbookFile);

  const playbookContent = `site:
  title: ${projectName} Documentation Site
content:
  sources:
  - url: .
    start_path: ./${workspaceName}
ui:
  bundle:
    url: ./ui-bundle.zip
    snapshot: true`;

  await fs.writeFile(playbookPath, playbookContent, 'utf8');

  return playbookFile;
}

app.use(express.static('public'));
app.use('/build', express.static(path.join(ANTORA_ROOT, 'build')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/api/files', async (req, res) => {
  try {
    const fileTree = await buildFileTree(currentWorkspace.pagesDir);
    res.json(fileTree);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function buildFileTree(dir, basePath = '') {
  const items = [];

  if (!await fs.pathExists(dir)) {
    return items;
  }

  const entries = await fs.readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.join(basePath, entry.name).replace(/\\/g, '/');

    if (entry.isDirectory()) {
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
    if (a.type !== b.type) {
      return a.type === 'folder' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

app.get('/api/files/:filename', async (req, res) => {
  try {
    const filePath = path.join(currentWorkspace.pagesDir, req.params.filename);
    const content = await fs.readFile(filePath, 'utf8');
    res.json({ content });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/files/:filename', async (req, res) => {
  try {
    const { content } = req.body;
    const filePath = path.join(currentWorkspace.pagesDir, req.params.filename);
    const isNew = !await fs.pathExists(filePath);

    await fs.writeFile(filePath, content, 'utf8');

    if (isNew) {
      await addToNavigation(req.params.filename);
    }

    res.json({ success: true, isNew });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/upload-folder', upload.array('files'), async (req, res) => {
  try {
    const folderName = extractRootFolderName(req.files, req.body);
    const workspace = await createWorkspaceForUpload(folderName);
    const playbookFile = await generatePlaybookForWorkspace(workspace.workspaceName, workspace.projectName);

    currentWorkspace = {
      pagesDir: workspace.pagesDir,
      navFile: workspace.navFile,
      workspaceDir: workspace.workspaceDir,
      projectName: workspace.projectName,
      version: 'test',
      playbookFile: playbookFile
    };

    const uploadedFiles = [];
    const errors = [];

    for (const file of req.files) {
      try {
        let relativePath = req.body[`webkitRelativePath_${file.originalname}`];

        if (Array.isArray(relativePath)) {
          relativePath = relativePath[0];
        }

        if (!relativePath || typeof relativePath !== 'string') {
          relativePath = file.originalname;
        }

        const pathParts = relativePath.split(/[\/\\]/);
        const targetRelativePath = pathParts.join('/');

        // Check if file is in assets folder
        let targetPath;
        const assetsIndex = pathParts.findIndex(part => part === 'assets');

        if (assetsIndex !== -1) {
          // File is in assets folder - route to modules/ROOT/assets
          const assetsPath = pathParts.slice(assetsIndex).join('/');
          targetPath = path.join(workspace.workspaceDir, 'modules', 'ROOT', assetsPath);
        } else {
          // Regular file - route to pages directory
          targetPath = path.join(workspace.pagesDir, targetRelativePath);
        }

        await fs.ensureDir(path.dirname(targetPath));
        await fs.copy(file.path, targetPath);
        await fs.remove(file.path);

        uploadedFiles.push(targetRelativePath);
      } catch (error) {
        errors.push(`${file.originalname}: ${error.message}`);
      }
    }

    await regenerateNavigation();

    res.json({
      success: true,
      uploadedFiles,
      errors,
      workspace: workspace.workspaceName,
      projectName: workspace.projectName,
      playbookFile: playbookFile,
      message: `Created workspace "${workspace.workspaceName}" and uploaded ${uploadedFiles.length} files${errors.length > 0 ? ` with ${errors.length} errors` : ''}. Navigation updated automatically.`
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/regenerate-nav', async (req, res) => {
  try {
    await regenerateNavigation();
    res.json({ success: true, message: 'Navigation regenerated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/build', (req, res) => {
  const playbookFile = currentWorkspace.playbookFile;
  exec(`npx antora ${playbookFile} --clean`, { cwd: ANTORA_ROOT }, (error, stdout, stderr) => {
    if (error) {
      res.status(500).json({ error: error.message, stderr });
    } else {
      res.json({
        success: true,
        output: stdout,
        projectName: currentWorkspace.projectName,
        previewPath: `/build/site/${currentWorkspace.projectName}/test/test/test1/index.html`
      });
    }
  });
});

app.post('/api/release/:version', async (req, res) => {
  try {
    const version = req.params.version;

    await git.add('.');
    await git.commit(`Add/update documentation`);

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
    await regenerateNavigation();
  } catch (error) {
    console.error('Failed to update navigation:', error);
  }
}

async function regenerateNavigation() {
  try {
    const adocFiles = await scanAdocFiles(currentWorkspace.pagesDir);

    let navContent = `// modules/ROOT/nav.adoc
.Documentation
`;

    const filesByDir = {};
    adocFiles.forEach(file => {
      const dir = path.dirname(file);
      if (!filesByDir[dir]) filesByDir[dir] = [];
      filesByDir[dir].push(file);
    });

    if (filesByDir['.']) {
      filesByDir['.'].sort().forEach(file => {
        navContent += `* xref:${file}[]\n`;
      });
      delete filesByDir['.'];
    }

    Object.keys(filesByDir).sort().forEach(dir => {
      const dirName = dir.replace(/\\/g, '/');
      navContent += `\n.${dirName.charAt(0).toUpperCase() + dirName.slice(1)} Files\n`;
      filesByDir[dir].sort().forEach(file => {
        navContent += `* xref:${file.replace(/\\/g, '/')}[]\n`;
      });
    });

    await fs.writeFile(currentWorkspace.navFile, navContent, 'utf8');
    console.log('Navigation updated with all .adoc files');
  } catch (error) {
    console.error('Failed to regenerate navigation:', error);
  }
}

async function scanAdocFiles(dir) {
  const files = [];

  if (!await fs.pathExists(dir)) {
    return files;
  }

  async function scan(currentDir, relativePath = '') {
    const items = await fs.readdir(currentDir);

    for (const item of items) {
      const fullPath = path.join(currentDir, item);
      const relativeItemPath = relativePath ? path.join(relativePath, item) : item;

      const stat = await fs.stat(fullPath);
      if (stat.isDirectory()) {
        await scan(fullPath, relativeItemPath);
      } else if (item.endsWith('.adoc')) {
        files.push(relativeItemPath);
      }
    }
  }

  await scan(dir);
  return files;
}

let watcher = chokidar.watch(currentWorkspace.pagesDir, { ignored: /^\./, persistent: true });
let clients = [];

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

function notifyClients(event, data) {
  const message = `data: ${JSON.stringify({ event, data })}\n\n`;
  clients.forEach(client => {
    try {
      client.write(message);
    } catch (error) {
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
  console.log(`📝 Antora Web Editor running at http://localhost:3000`);
  console.log(`📁 Current workspace: ${currentWorkspace.pagesDir}`);
  console.log(`👀 Watching for file changes...`);
});