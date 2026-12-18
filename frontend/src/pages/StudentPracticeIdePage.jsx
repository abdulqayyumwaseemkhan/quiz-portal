import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Code2, RotateCcw, Layers, Server, ArrowLeft, Lock, Terminal, Database } from 'lucide-react';
import StudentNavbar from '../components/StudentNavbar';
import API from '../api';
import { clientCache } from '../utils/clientCache';
import { useLiveRefresh } from '../utils/liveSync';
import toast from 'react-hot-toast';

const WebIDE = React.lazy(() => import('../components/WebIDE/WebIDE'));

function normalizeIdeSettings(raw = {}) {
  const validStacks = ['vanilla', 'react', 'node', 'python', 'mern'];
  return {
    enableHtmlPracticeIde: raw?.enableHtmlPracticeIde !== false,
    enableReactPracticeIde: raw?.enableReactPracticeIde !== false,
    enableNodePracticeIde: Boolean(raw?.enableNodePracticeIde),
    enablePythonPracticeIde: Boolean(raw?.enablePythonPracticeIde),
    enableMernPracticeIde: Boolean(raw?.enableMernPracticeIde),
    defaultPracticeStack: validStacks.includes(raw?.defaultPracticeStack)
      ? raw.defaultPracticeStack
      : 'vanilla',
  };
}

function resolveAllowedStack(settings, requestedStack, isAdminUser, currentStack = '') {
  const allowedMap = {
    vanilla: Boolean(settings.enableHtmlPracticeIde || isAdminUser),
    react: Boolean(settings.enableReactPracticeIde || isAdminUser),
    node: Boolean(settings.enableNodePracticeIde || isAdminUser),
    python: Boolean(settings.enablePythonPracticeIde || isAdminUser),
    mern: Boolean(settings.enableMernPracticeIde || isAdminUser),
  };

  if (requestedStack && allowedMap[requestedStack]) return requestedStack;
  if (currentStack && allowedMap[currentStack]) return currentStack;
  if (settings.defaultPracticeStack && allowedMap[settings.defaultPracticeStack]) {
    return settings.defaultPracticeStack;
  }
  return ['vanilla', 'react', 'node', 'python', 'mern'].find((s) => allowedMap[s]) || 'vanilla';
}

const StudentPracticeIdePage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedStack = searchParams.get('stack');
  const isAdminPreviewParam = searchParams.get('adminPreview') === '1';
  const userSelectedTabRef = useRef(Boolean(requestedStack));

  const student = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('studentInfo'));
    } catch {
      return null;
    }
  }, []);

  const admin = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('adminData'));
    } catch {
      return null;
    }
  }, []);

  const isAdminUser = Boolean(admin && (isAdminPreviewParam || !student));

  const cachedIdeSettings = clientCache.get('practice_ide_settings');
  const [ideSettings, setIdeSettings] = useState(() =>
    normalizeIdeSettings(cachedIdeSettings || {})
  );

  const [projectType, setProjectType] = useState(() =>
    resolveAllowedStack(normalizeIdeSettings(cachedIdeSettings || {}), requestedStack, isAdminUser)
  );
  const [resetKey, setResetKey] = useState(0);

  useEffect(() => {
    if (!student && !admin) {
      navigate('/', { replace: true });
    }
  }, [student, admin, navigate]);

  const applyServerSettings = useCallback(
    (data) => {
      const normalized = normalizeIdeSettings(data);
      setIdeSettings(normalized);
      clientCache.set('practice_ide_settings', normalized);
      setProjectType((prev) =>
        resolveAllowedStack(
          normalized,
          requestedStack,
          isAdminUser,
          userSelectedTabRef.current ? prev : ''
        )
      );
    },
    [isAdminUser, requestedStack]
  );

  const fetchIdeSettings = useCallback(async () => {
    try {
      const endpoint = isAdminUser ? '/admin/ide-settings' : '/student/ide-settings';
      const { data } = await API.get(endpoint);
      applyServerSettings(data);
    } catch {
      // keep cached/default settings
    }
  }, [isAdminUser, applyServerSettings]);

  useEffect(() => {
    let active = true;
    const endpoint = isAdminUser ? '/admin/ide-settings' : '/student/ide-settings';
    API.get(endpoint)
      .then(({ data }) => {
        if (!active) return;
        applyServerSettings(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAdminUser, applyServerSettings]);

  useLiveRefresh(fetchIdeSettings, 30000, ['IDE_SETTINGS_UPDATED']);

  const canAccessHtml = ideSettings.enableHtmlPracticeIde || isAdminUser;
  const canAccessReact = ideSettings.enableReactPracticeIde || isAdminUser;
  const canAccessNode = ideSettings.enableNodePracticeIde || isAdminUser;
  const canAccessPython = ideSettings.enablePythonPracticeIde || isAdminUser;
  const canAccessMern = ideSettings.enableMernPracticeIde || isAdminUser;
  const anyStackAvailable =
    canAccessHtml || canAccessReact || canAccessNode || canAccessPython || canAccessMern;
  const workspaceOwnerId = student?.studentId || `admin_${admin?._id || 'preview'}`;

  const handleSelectStack = (nextStack) => {
    userSelectedTabRef.current = true;
    setProjectType(nextStack);
  };

  const handleReset = () => {
    const confirmed = window.confirm(
      'Reset this playground workspace back to its starter files? Your custom edits in this stack will be cleared.'
    );
    if (!confirmed) return;
    localStorage.removeItem(`ide_draft_${workspaceOwnerId}_practice_${projectType}_v3`);
    localStorage.removeItem(`ide_draft_${workspaceOwnerId}_practice_${projectType}_v2`);
    localStorage.removeItem(`ide_draft_${workspaceOwnerId}_practice_${projectType}`);
    localStorage.removeItem(`ide_mongodb_v1_${workspaceOwnerId}_practice_${projectType}`);
    setResetKey((k) => k + 1);
    toast.success('Workspace reset to default starter structure!');
  };

  if (!student && !admin) return null;

  return (
    <div className="student-portal flex flex-col h-[100dvh] overflow-hidden">
      {student && !isAdminPreviewParam ? (
        <StudentNavbar student={student} compact />
      ) : (
        <div className="px-4 h-12 bg-[var(--bg-sidebar)] text-[var(--sidebar-text)] border-b border-[var(--sidebar-border)] flex items-center justify-between text-xs shrink-0">
          <Link
            to="/admin/dashboard"
            className="inline-flex items-center gap-1.5 font-semibold text-white hover:underline"
          >
            <ArrowLeft size={14} />
            <span>Back to Admin Dashboard</span>
          </Link>
          <span className="academic-badge academic-badge-warning">
            Admin IDE Preview Mode
          </span>
        </div>
      )}

      {/* Compact Responsive Stack Sub-Header */}
      <div className="px-3 sm:px-5 py-2 bg-[var(--bg-surface)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-1.5 rounded bg-[var(--accent-subtle)] text-[var(--accent)] shrink-0">
            <Code2 size={16} />
          </div>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate">
              Practice Web IDE
            </h1>
            <p className="text-[11px] text-[var(--text-secondary)] hidden md:block truncate">
              Multi-file code workspace with Prettier formatter, ES7+ snippets &amp; auto-save
            </p>
          </div>
        </div>

        {anyStackAvailable && (
          <div className="flex items-center gap-2 max-w-full overflow-x-auto no-scrollbar">
            {/* Stack Switcher */}
            <div className="flex items-center bg-[var(--bg-muted)] p-0.5 rounded-md border border-[var(--border)] text-xs shrink-0">
              {canAccessHtml && (
                <button
                  type="button"
                  onClick={() => handleSelectStack('vanilla')}
                  className={`px-2.5 sm:px-3 py-1 rounded font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    projectType === 'vanilla'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Code2 size={13} />
                  <span>HTML / CSS</span>
                  {!ideSettings.enableHtmlPracticeIde && isAdminUser && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded academic-badge-warning font-semibold">
                      Hidden
                    </span>
                  )}
                </button>
              )}

              {canAccessReact && (
                <button
                  type="button"
                  onClick={() => handleSelectStack('react')}
                  className={`px-2.5 sm:px-3 py-1 rounded font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    projectType === 'react'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Layers size={13} />
                  <span>React (Vite)</span>
                  {!ideSettings.enableReactPracticeIde && isAdminUser && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded academic-badge-warning font-semibold">
                      Hidden
                    </span>
                  )}
                </button>
              )}

              {canAccessNode && (
                <button
                  type="button"
                  onClick={() => handleSelectStack('node')}
                  className={`px-2.5 sm:px-3 py-1 rounded font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    projectType === 'node'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Server size={13} />
                  <span>Node + Express</span>
                  {!ideSettings.enableNodePracticeIde && isAdminUser && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded academic-badge-warning font-semibold">
                      Hidden
                    </span>
                  )}
                </button>
              )}

              {canAccessPython && (
                <button
                  type="button"
                  onClick={() => handleSelectStack('python')}
                  className={`px-2.5 sm:px-3 py-1 rounded font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    projectType === 'python'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Terminal size={13} />
                  <span>Python 3</span>
                  {!ideSettings.enablePythonPracticeIde && isAdminUser && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded academic-badge-warning font-semibold">
                      Hidden
                    </span>
                  )}
                </button>
              )}

              {canAccessMern && (
                <button
                  type="button"
                  onClick={() => handleSelectStack('mern')}
                  className={`px-2.5 sm:px-3 py-1 rounded font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    projectType === 'mern'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Database size={13} />
                  <span>MERN Stack</span>
                  {!ideSettings.enableMernPracticeIde && isAdminUser && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded academic-badge-warning font-semibold">
                      Hidden
                    </span>
                  )}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleReset}
              className="btn-secondary py-1.5 px-2.5 sm:px-3 text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
              title="Reset workspace to default starter files"
            >
              <RotateCcw size={13} />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>
        )}
      </div>

      {/* Main IDE Workspace */}
      <div className="flex-1 min-h-0">
        {anyStackAvailable ? (
          <React.Suspense
            fallback={
              <div className="h-full flex items-center justify-center bg-[var(--bg-primary)]">
                <div className="flex flex-col items-center gap-3 text-[var(--text-secondary)]">
                  <div className="w-7 h-7 rounded-full border-2 border-[var(--border)] border-t-[var(--accent)] animate-spin" />
                  <span className="text-xs font-medium">Loading Web IDE...</span>
                </div>
              </div>
            }
          >
            <WebIDE
              key={`${projectType}_${resetKey}`}
              studentId={workspaceOwnerId}
              assignmentId={`practice_${projectType}`}
              projectType={projectType}
            />
          </React.Suspense>
        ) : (
          <div className="h-full flex items-center justify-center p-6 bg-[var(--bg-primary)]">
            <div className="card max-w-md w-full p-6 text-center space-y-3">
              <div className="w-10 h-10 rounded-md bg-[var(--accent-subtle)] text-[var(--accent)] flex items-center justify-center mx-auto">
                <Lock size={18} />
              </div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Practice Web IDE Currently Closed
              </h2>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Your instructor has temporarily paused the practice lab environments. They will appear here automatically once enabled for your module.
              </p>
              <Link to="/dashboard" className="btn-primary inline-flex text-xs py-2 px-4">
                Return to Dashboard
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default StudentPracticeIdePage;
