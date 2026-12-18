import JSZip from 'jszip';
import axios from 'axios';

const TEXT_EXTENSIONS = {
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'css',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'javascript',
  tsx: 'javascript',
  py: 'python',
  json: 'json',
  txt: 'plaintext',
  md: 'markdown',
  svg: 'html',
  env: 'ini',
};

const SPECIAL_TEXT_FILENAMES = new Set([
  '.gitignore',
  '.env',
  '.env.example',
  '.prettierrc',
  '.eslintrc',
  'requirements.txt',
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'ico']);

// Heavy/generated directories & lockfiles that should NEVER be uploaded or extracted
const IGNORED_PATH_SEGMENTS = [
  '__MACOSX/',
  '.DS_Store',
  'node_modules/',
  '.venv/',
  'venv/',
  '__pycache__/',
  '.pytest_cache/',
  '.git/',
  '.next/',
  '.vite/',
  '.turbo/',
  '.parcel-cache/',
  '.cache/',
  '.nuxt/',
  '.svelte-kit/',
  '.vercel/',
  'dist/',
  'build/',
  'out/',
  'coverage/',
];

// Guard against browser memory crashes from enormous archives (e.g. uploaded with node_modules)
const MAX_ZIP_SAFE_BYTES = 120 * 1024 * 1024;
const MAX_SANITIZED_BYTES = 3.8 * 1024 * 1024;

const IGNORED_LOCKFILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
]);

function shouldIgnoreZipEntry(entryPath = '') {
  const normalized = entryPath.replace(/\\/g, '/');
  const padded = '/' + normalized;
  if (
    IGNORED_PATH_SEGMENTS.some(
      (seg) => normalized.startsWith(seg) || padded.includes('/' + seg)
    )
  ) {
    return true;
  }
  const baseName = normalized.split('/').pop() || '';
  if (baseName === '.DS_Store' || baseName === 'Thumbs.db') return true;
  return false;
}

// In-memory cache to prevent re-fetching and extracting files repeatedly
// Zero hits to Cloudinary / DB when navigating between students
const extractionCache = new Map();

export function getCachedExtraction(key) {
  if (!key) return null;
  return extractionCache.get(key) || null;
}

export function hasCachedExtraction(key) {
  if (!key) return false;
  return extractionCache.has(key);
}

export function setCachedExtraction(key, data) {
  if (key && data) {
    extractionCache.set(key, data);
  }
}

export function clearExtractionCache() {
  extractionCache.clear();
}

/**
 * Inspects a student-selected .zip file locally in the browser BEFORE uploading.
 * If the student accidentally included `node_modules/`, `.git/`, `dist/`, `build/`, or huge lockfiles,
 * automatically strips them out and returns a lightweight clean File ready for fast upload!
 */
export async function sanitizeProjectZipForUpload(file) {
  const originalBytes = file.size;

  if (originalBytes > MAX_ZIP_SAFE_BYTES) {
    throw new Error(
      'This ZIP is too large to process in the browser. Remove node_modules before zipping, or share a GitHub / Drive link instead.'
    );
  }

  const zip = await JSZip.loadAsync(file);
  const allPaths = Object.keys(zip.files);

  // Fast path: nothing to strip and already small => return original file untouched
  const entriesToStrip = allPaths.filter((rawPath) => {
    if (zip.files[rawPath].dir) return false;
    const norm = rawPath.replace(/\\/g, '/');
    const baseName = norm.split('/').pop() || '';
    return shouldIgnoreZipEntry(norm) || IGNORED_LOCKFILES.has(baseName);
  });

  if (entriesToStrip.length === 0 && originalBytes <= MAX_SANITIZED_BYTES) {
    const keptFileCount = allPaths.filter((p) => !zip.files[p].dir).length;
    if (keptFileCount === 0) {
      throw new Error(
        'This ZIP is empty. Please zip your project folder (including package.json and src/).'
      );
    }
    return {
      file,
      wasCleaned: false,
      originalBytes,
      cleanedBytes: originalBytes,
      keptFileCount,
    };
  }

  const strippedHeavyItems = entriesToStrip.length > 0;
  const cleanZip = new JSZip();
  let keptFileCount = 0;

  for (const rawPath of allPaths) {
    const entry = zip.files[rawPath];
    if (entry.dir) continue;

    const norm = rawPath.replace(/\\/g, '/');
    const baseName = norm.split('/').pop() || '';

    if (shouldIgnoreZipEntry(norm) || IGNORED_LOCKFILES.has(baseName)) {
      continue;
    }

    const contentUint8 = await entry.async('uint8array');
    cleanZip.file(norm, contentUint8);
    keptFileCount++;
  }

  if (keptFileCount === 0) {
    throw new Error(
      'This ZIP archive only contained ignored folders (like node_modules) and no source files (src/, index.html, package.json).'
    );
  }

  // If nothing heavy was stripped and file is already comfortably under limit, return original untouched
  if (!strippedHeavyItems && originalBytes <= MAX_SANITIZED_BYTES) {
    return {
      file,
      wasCleaned: false,
      originalBytes,
      cleanedBytes: originalBytes,
      keptFileCount,
    };
  }

  const cleanBlob = await cleanZip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const cleanFile = new File([cleanBlob], file.name, {
    type: 'application/zip',
    lastModified: Date.now(),
  });

  return {
    file: cleanFile,
    wasCleaned: strippedHeavyItems,
    originalBytes,
    cleanedBytes: cleanFile.size,
    keptFileCount,
  };
}

/**
 * Unwraps nested wrapper folders (e.g. "Assignment-2/my-react-app/src/App.jsx" -> "src/App.jsx")
 * while never unwrapping core project directories like `src/` or `public/`.
 */
function stripCommonWrapperFolders(paths = []) {
  if (paths.length === 0) return '';
  const PROTECTED_ROOT_DIRS = new Set([
    'src',
    'public',
    'frontend',
    'backend',
    'client',
    'server',
    'components',
    'pages',
    'assets',
    'styles',
    'routes',
    'controllers',
    'models',
    'middleware',
    'utils',
  ]);

  let prefix = '';
  let current = paths.slice();
  const isStrayRootDoc = (p) =>
    /^(readme|license|licence|\.gitignore|\.env|notes?)(\.|$)/i.test(p);

  while (true) {
    const nested = current.filter((p) => p.includes('/'));
    if (nested.length === 0) break;

    const topDirs = new Set(nested.map((p) => p.split('/')[0]));
    if (topDirs.size !== 1) break;

    const top = [...topDirs][0];
    if (!top || PROTECTED_ROOT_DIRS.has(top.toLowerCase())) break;

    const strayRootFiles = current.filter((p) => !p.includes('/'));
    if (strayRootFiles.length > 0 && !strayRootFiles.every(isStrayRootDoc)) {
      break;
    }

    prefix += `${top}/`;
    current = current
      .filter((p) => p.startsWith(`${top}/`))
      .map((p) => p.slice(top.length + 1));
  }

  return prefix;
}

/**
 * Parses a ZIP file (Blob, File, or ArrayBuffer) and converts it to WebIDE files object
 */
export async function extractZipToProjectFiles(zipData) {
  const zip = await JSZip.loadAsync(zipData);
  const filesObj = {};

  const entries = Object.keys(zip.files)
    .map((p) => ({ raw: p, norm: p.replace(/\\/g, '/') }))
    .filter(({ raw, norm }) => {
      if (zip.files[raw].dir) return false;
      if (shouldIgnoreZipEntry(norm)) return false;
      const base = norm.split('/').pop() || '';
      if (IGNORED_LOCKFILES.has(base)) return false;
      return true;
    });

  const prefix = stripCommonWrapperFolders(entries.map((e) => e.norm));

  for (const { raw, norm } of entries) {
    const relPath = (prefix && norm.startsWith(prefix) ? norm.slice(prefix.length) : norm).replace(/^\/+/, '');
    const fileName = relPath.split('/').pop();
    if (!fileName) continue;

    const lowerFile = fileName.toLowerCase();
    const ext = lowerFile.includes('.') ? lowerFile.split('.').pop() : '';
    const storeKey = relPath || fileName;

    if (IMAGE_EXTENSIONS.has(ext)) {
      const base64 = await zip.files[raw].async('base64');
      const mime = ext === 'jpg' ? 'jpeg' : ext === 'ico' ? 'x-icon' : ext;
      const dataUrl = `data:image/${mime};base64,${base64}`;
      filesObj[storeKey] = {
        name: storeKey,
        isImage: true,
        url: dataUrl,
      };
    } else if (TEXT_EXTENSIONS[ext] || SPECIAL_TEXT_FILENAMES.has(lowerFile)) {
      const content = await zip.files[raw].async('string');
      filesObj[storeKey] = {
        name: storeKey,
        language: TEXT_EXTENSIONS[ext] || 'plaintext',
        content,
      };
    }
  }

  // Ensure a root index.html exists for single-folder web/CRA apps (skip if dual-folder MERN frontend/index.html or pure Python/Node)
  if (!filesObj['index.html'] && !filesObj['frontend/index.html']) {
    const craHtmlKey =
      filesObj['public/index.html']
        ? 'public/index.html'
        : Object.keys(filesObj).find((k) => k.toLowerCase().endsWith('index.html')) ||
          Object.keys(filesObj).find((k) => k.toLowerCase().endsWith('.html'));

    if (craHtmlKey) {
      const cleanHtml = String(filesObj[craHtmlKey].content || '').replace(/%PUBLIC_URL%/g, '');
      filesObj['index.html'] = {
        ...filesObj[craHtmlKey],
        name: 'index.html',
        content: cleanHtml,
      };
    }
  } else if (filesObj['index.html']?.content?.includes('%PUBLIC_URL%')) {
    filesObj['index.html'] = {
      ...filesObj['index.html'],
      content: filesObj['index.html'].content.replace(/%PUBLIC_URL%/g, ''),
    };
  }

  return filesObj;
}

/**
 * Extracts a remote ZIP URL (e.g. Cloudinary stored zip from student submission)
 * Uses intelligent in-memory caching to eliminate redundant Cloudinary / network requests
 */
export async function extractRemoteZipToProjectFiles(zipUrl, forceRefresh = false) {
  if (!zipUrl) return {};
  if (!forceRefresh && extractionCache.has(zipUrl)) {
    return extractionCache.get(zipUrl);
  }

  const response = await axios.get(zipUrl, {
    responseType: 'arraybuffer',
    timeout: 30000,
  });
  const filesObj = await extractZipToProjectFiles(response.data);
  extractionCache.set(zipUrl, filesObj);
  return filesObj;
}

/**
 * Extracts project files from a public GitHub repository link
 * Uses in-memory caching to avoid hitting GitHub API / rate-limits repeatedly
 */
export async function extractGitHubRepoToProjectFiles(githubUrl, forceRefresh = false) {
  let cleanUrl = (githubUrl || '').trim();
  if (!cleanUrl) return {};
  if (!/^https?:\/\//i.test(cleanUrl)) {
    cleanUrl = `https://${cleanUrl}`;
  }
  if (!forceRefresh && extractionCache.has(cleanUrl)) {
    return extractionCache.get(cleanUrl);
  }

  const match = cleanUrl.match(/github\.com\/([^/]+)\/([^/?#]+)(?:\/tree\/([^/?#]+))?/i);
  if (!match) {
    throw new Error('Invalid GitHub repository URL format');
  }

  const owner = match[1];
  let repo = match[2];
  if (repo.endsWith('.git')) repo = repo.slice(0, -4);
  const explicitBranch = match[3] || '';

  const candidateBranches = explicitBranch
    ? [explicitBranch, 'main', 'master']
    : ['main', 'master'];

  if (!explicitBranch) {
    try {
      const metaRes = await axios.get(`https://api.github.com/repos/${owner}/${repo}`, {
        timeout: 6000,
      });
      if (metaRes.data?.default_branch && !candidateBranches.includes(metaRes.data.default_branch)) {
        candidateBranches.unshift(metaRes.data.default_branch);
      } else if (metaRes.data?.default_branch) {
        candidateBranches.splice(candidateBranches.indexOf(metaRes.data.default_branch), 1);
        candidateBranches.unshift(metaRes.data.default_branch);
      }
    } catch {
      // fallback to main/master
    }
  }

  for (const b of candidateBranches) {
    try {
      const treeRes = await axios.get(
        `https://api.github.com/repos/${owner}/${repo}/git/trees/${b}?recursive=1`,
        { timeout: 8000 }
      );
      const treeEntries = (treeRes.data?.tree || []).filter((item) => {
        if (item.type !== 'blob' || !item.path) return false;
        if (shouldIgnoreZipEntry(item.path)) return false;
        const base = item.path.split('/').pop() || '';
        if (IGNORED_LOCKFILES.has(base)) return false;
        const ext = base.includes('.') ? base.split('.').pop()?.toLowerCase() : '';
        return Boolean(TEXT_EXTENSIONS[ext] || IMAGE_EXTENSIONS.has(ext));
      });

      if (treeEntries.length > 0) {
        const filesObj = {};
        const limitedEntries = treeEntries.slice(0, 60);
        await Promise.all(
          limitedEntries.map(async (entry) => {
            try {
              const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${b}/${entry.path}`;
              const ext = entry.path.split('.').pop()?.toLowerCase() || '';
              if (IMAGE_EXTENSIONS.has(ext)) {
                filesObj[entry.path] = {
                  name: entry.path,
                  isImage: true,
                  url: rawUrl,
                };
                return;
              }
              const res = await axios.get(rawUrl, {
                responseType: 'text',
                transformResponse: [(d) => d],
                timeout: 6000,
              });
              filesObj[entry.path] = {
                name: entry.path,
                language: TEXT_EXTENSIONS[ext] || 'javascript',
                content: typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2),
              };
            } catch {
              // skip unreadable individual blob
            }
          })
        );

        if (Object.keys(filesObj).length > 0) {
          if (!filesObj['index.html'] && filesObj['public/index.html']) {
            filesObj['index.html'] = {
              ...filesObj['public/index.html'],
              name: 'index.html',
              content: String(filesObj['public/index.html'].content || '').replace(/%PUBLIC_URL%/g, ''),
            };
          }
          extractionCache.set(cleanUrl, filesObj);
          return filesObj;
        }
      }
    } catch {
      // try next branch or fallback probe
    }
  }

  const commonFiles = [
    'index.html',
    'public/index.html',
    'style.css',
    'styles.css',
    'script.js',
    'src/main.jsx',
    'src/main.tsx',
    'src/index.js',
    'src/App.jsx',
    'src/App.tsx',
    'src/App.js',
    'src/index.css',
    'src/App.css',
    'App.jsx',
    'index.jsx',
    'package.json',
  ];
  const filesObj = {};

  for (const b of candidateBranches) {
    let anyFound = false;
    for (const f of commonFiles) {
      try {
        const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${b}/${f}`;
        const res = await axios.get(rawUrl, {
          responseType: 'text',
          transformResponse: [(d) => d],
          timeout: 3500,
        });
        if (res.data) {
          const ext = f.split('.').pop()?.toLowerCase();
          filesObj[f] = {
            name: f,
            language: TEXT_EXTENSIONS[ext] || 'javascript',
            content: typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2),
          };
          anyFound = true;
        }
      } catch {
        // file not present in this branch
      }
    }
    if (anyFound) break;
  }

  if (Object.keys(filesObj).length === 0) {
    throw new Error(
      'Could not fetch repository source files. Please verify that the GitHub repository is Public.'
    );
  }

  if (!filesObj['index.html'] && filesObj['public/index.html']) {
    filesObj['index.html'] = {
      ...filesObj['public/index.html'],
      name: 'index.html',
      content: String(filesObj['public/index.html'].content || '').replace(/%PUBLIC_URL%/g, ''),
    };
  }

  extractionCache.set(cleanUrl, filesObj);
  return filesObj;
}
