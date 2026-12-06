// Safe 100% Client-Side Python 3.11+ Runner powered by Pyodide WebAssembly inside a Web Worker.
// Features:
// - Dedicated Web Worker so infinite loops (while True:) never freeze the browser UI
// - Instant Stop / Kill execution via worker.terminate()
// - Multi-file /workspace filesystem sync (import helpers, from models.user import User, open('data.json'))
// - Seeded interactive input() support without COOP/COEP headers or blocking browser popups
// - Automatic package loading via pyodide.loadPackagesFromImports (numpy, pandas, etc.)

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';

const WORKER_SOURCE = `
const PYODIDE_INDEX_URL = '${PYODIDE_INDEX_URL}';
let pyodideReadyPromise = null;

async function ensurePyodide() {
  if (!pyodideReadyPromise) {
    self.postMessage({ type: 'status', message: 'Loading Python 3.11 runtime (Pyodide WASM)...' });
    importScripts(PYODIDE_INDEX_URL + 'pyodide.js');
    pyodideReadyPromise = self.loadPyodide({ indexURL: PYODIDE_INDEX_URL });
  }
  return pyodideReadyPromise;
}

function ensureDirRecursive(FS, dirPath) {
  const parts = dirPath.split('/').filter(Boolean);
  let current = '';
  for (const part of parts) {
    current += '/' + part;
    try {
      FS.mkdir(current);
    } catch (e) {
      // already exists
    }
  }
}

function clearWorkspaceDir(FS, rootPath) {
  try {
    const entries = FS.readdir(rootPath).filter((n) => n !== '.' && n !== '..');
    for (const entry of entries) {
      const full = rootPath + '/' + entry;
      const stat = FS.stat(full);
      if (FS.isDir(stat.mode)) {
        clearWorkspaceDir(FS, full);
        try { FS.rmdir(full); } catch (e) {}
      } else {
        try { FS.unlink(full); } catch (e) {}
      }
    }
  } catch (e) {
    // rootPath may not exist yet
  }
}

self.onmessage = async (event) => {
  const payload = event.data || {};
  if (payload.type !== 'run') return;

  const { runId, files = {}, entryFile = 'main.py', inputs = [], seed = 12345 } = payload;

  try {
    const pyodide = await ensurePyodide();
    const FS = pyodide.FS;

    ensureDirRecursive(FS, '/workspace');
    clearWorkspaceDir(FS, '/workspace');

    const userModulePrefixes = [];

    Object.entries(files).forEach(([rawPath, fileObj]) => {
      if (!fileObj || fileObj.isImage || fileObj.isEducational || fileObj.isFolderKeep) return;
      const cleanRel = String(rawPath).replace(/^\\/+/, '');
      if (!cleanRel || cleanRel.startsWith('.venv/') || cleanRel.startsWith('__pycache__/')) return;

      const fullPath = '/workspace/' + cleanRel;
      const lastSlash = fullPath.lastIndexOf('/');
      if (lastSlash > 0) {
        ensureDirRecursive(FS, fullPath.slice(0, lastSlash));
      }
      FS.writeFile(fullPath, String(fileObj.content ?? ''), { encoding: 'utf8' });

      if (cleanRel.endsWith('.py')) {
        const modName = cleanRel.replace(/\\.py$/, '').split('/')[0];
        if (modName && modName !== '__init__') {
          userModulePrefixes.push(modName);
        }
      }
    });

    const cleanEntry = String(entryFile || 'main.py').replace(/^\\/+/, '');
    const entrySource = files[cleanEntry]?.content ?? '';

    // Auto-install imported Pyodide packages (e.g. numpy, pandas, matplotlib, sqlite3)
    try {
      await pyodide.loadPackagesFromImports(entrySource, {
        messageCallback: (msg) => {
          self.postMessage({ type: 'status', runId, message: msg });
        },
      });
    } catch (pkgErr) {
      // Non-fatal: local module imports are resolved from /workspace
    }

    const segments = [];
    const pushSegment = (stream, text) => {
      if (!text) return;
      segments.push({ stream, text: String(text) });
      self.postMessage({ type: 'stream', runId, stream, text: String(text) });
    };

    pyodide.globals.set('__agy_inputs', pyodide.toPy(inputs || []));
    pyodide.globals.set('__agy_entry_file', '/workspace/' + cleanEntry);
    pyodide.globals.set('__agy_seed', Number(seed) || 12345);
    pyodide.globals.set('__agy_user_mods', pyodide.toPy(userModulePrefixes));
    pyodide.globals.set('__agy_emit', (stream, text) => pushSegment(stream, text));

    const startedAt = performance.now();

    const harnessCode = \`
import sys, os, builtins, importlib, random, traceback, runpy

os.chdir('/workspace')
if '/workspace' not in sys.path:
    sys.path.insert(0, '/workspace')

importlib.invalidate_caches()
for _mod_prefix in list(__agy_user_mods):
    for _loaded in list(sys.modules.keys()):
        if _loaded == _mod_prefix or _loaded.startswith(_mod_prefix + '.'):
            sys.modules.pop(_loaded, None)

random.seed(__agy_seed)

class _AgyStream:
    def __init__(self, name):
        self._name = name
    def write(self, s):
        if s:
            __agy_emit(self._name, str(s))
        return len(s) if s else 0
    def flush(self):
        pass

class _AgyAwaitInput(BaseException):
    def __init__(self, prompt_text):
        self.prompt_text = prompt_text

_input_idx = 0
_input_list = list(__agy_inputs)

def _agy_input(prompt=''):
    global _input_idx
    prompt_str = str(prompt) if prompt is not None else ''
    if _input_idx < len(_input_list):
        val = str(_input_list[_input_idx])
        _input_idx += 1
        __agy_emit('stdout', prompt_str + val + '\\\\n')
        return val
    raise _AgyAwaitInput(prompt_str)

_orig_stdout, _orig_stderr, _orig_input = sys.stdout, sys.stderr, builtins.input
sys.stdout = _AgyStream('stdout')
sys.stderr = _AgyStream('stderr')
builtins.input = _agy_input

_agy_result = {'status': 'ok', 'prompt': ''}
try:
    runpy.run_path(__agy_entry_file, run_name='__main__')
except _AgyAwaitInput as _wait_exc:
    _agy_result = {'status': 'awaiting_input', 'prompt': _wait_exc.prompt_text}
except SystemExit as _sys_exit:
    if _sys_exit.code not in (None, 0):
        __agy_emit('stderr', f'Process exited with code {_sys_exit.code}\\\\n')
except Exception as _err:
    _tb_lines = traceback.format_exception(type(_err), _err, _err.__traceback__)
    _clean_lines = [ln for ln in _tb_lines if '_agy_' not in ln and 'runpy.py' not in ln]
    __agy_emit('stderr', ''.join(_clean_lines or _tb_lines))
    _agy_result = {'status': 'error', 'prompt': ''}
finally:
    sys.stdout = _orig_stdout
    sys.stderr = _orig_stderr
    builtins.input = _orig_input

_agy_result
\`;

    const pyResult = await pyodide.runPythonAsync(harnessCode);
    const resultJs = pyResult?.toJs ? Object.fromEntries(pyResult.toJs()) : { status: 'ok', prompt: '' };
    if (pyResult?.destroy) pyResult.destroy();

    const durationMs = Math.max(1, Math.round(performance.now() - startedAt));

    self.postMessage({
      type: 'done',
      runId,
      status: resultJs.status || 'ok',
      prompt: resultJs.prompt || '',
      segments,
      durationMs,
    });
  } catch (err) {
    self.postMessage({
      type: 'done',
      runId,
      status: 'error',
      prompt: '',
      segments: [{ stream: 'stderr', text: (err && err.message ? err.message : String(err)) + '\\n' }],
      durationMs: 0,
    });
  }
};
`;

class PythonWorkerController {
  constructor() {
    this.worker = null;
    this.workerUrl = null;
    this.activeRunId = 0;
    this.listeners = new Map();
  }

  ensureWorker() {
    if (this.worker) return this.worker;
    const blob = new Blob([WORKER_SOURCE], { type: 'application/javascript' });
    this.workerUrl = URL.createObjectURL(blob);
    this.worker = new Worker(this.workerUrl);

    this.worker.onmessage = (e) => {
      const msg = e.data || {};
      const handler = msg.runId ? this.listeners.get(msg.runId) : this.listeners.get(this.activeRunId);
      if (handler) handler(msg);
    };

    this.worker.onerror = (err) => {
      const handler = this.listeners.get(this.activeRunId);
      if (handler) {
        handler({
          type: 'done',
          runId: this.activeRunId,
          status: 'error',
          segments: [{ stream: 'stderr', text: `Worker error: ${err.message || 'Unknown error'}\n` }],
          durationMs: 0,
        });
      }
    };

    return this.worker;
  }

  run({ files, entryFile = 'main.py', inputs = [], seed = 12345, onStatus, onStream }) {
    const worker = this.ensureWorker();
    const runId = ++this.activeRunId;
    const bufferedSegments = [];

    return new Promise((resolve) => {
      this.listeners.set(runId, (msg) => {
        if (msg.type === 'status') {
          if (onStatus) onStatus(msg.message);
          return;
        }
        if (msg.type === 'stream') {
          bufferedSegments.push({ stream: msg.stream, text: msg.text });
          if (onStream) onStream(bufferedSegments.slice());
          return;
        }
        if (msg.type === 'done') {
          this.listeners.delete(runId);
          resolve({
            status: msg.status,
            prompt: msg.prompt || '',
            segments: msg.segments?.length ? msg.segments : bufferedSegments,
            durationMs: msg.durationMs || 0,
          });
        }
      });

      worker.postMessage({
        type: 'run',
        runId,
        files,
        entryFile,
        inputs,
        seed,
      });
    });
  }

  stop() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.workerUrl) {
      URL.revokeObjectURL(this.workerUrl);
      this.workerUrl = null;
    }
    const handler = this.listeners.get(this.activeRunId);
    if (handler) {
      this.listeners.delete(this.activeRunId);
      handler({
        type: 'done',
        runId: this.activeRunId,
        status: 'stopped',
        segments: [{ stream: 'stderr', text: '\n[Execution stopped by user]\n' }],
        durationMs: 0,
      });
    }
  }
}

export const pythonRunner = new PythonWorkerController();
