import React, { useState, useEffect, useMemo, useCallback } from 'react';
import API from '../api';
import {
  FileArchive,
  UploadCloud,
  CheckCircle,
  Clock,
  Search,
  BookOpen,
  Award,
  ExternalLink,
  Globe,
  Code2,
  MessageSquare,
  Edit2,
  Video,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Presentation,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import StudentNavbar from '../components/StudentNavbar';
import { broadcastLiveUpdate, useLiveRefresh } from '../utils/liveSync';
import { clientCache } from '../utils/clientCache';
import {
  sanitizeProjectZipForUpload,
  extractRemoteZipToProjectFiles,
} from '../utils/zipAndRepoExtractor';
import { formatDateTimeDisplay, getDueRelativeLabel } from '../utils/dateTimeUtils';

const WebIDE = React.lazy(() => import('../components/WebIDE/WebIDE'));
import LoadErrorState from '../components/LoadErrorState';

function ensureHttpsUrl(raw = '') {
  if (!raw || typeof raw !== 'string') return '';
  let trimmed = raw.trim().replace(/^['"]+|['"]+$/g, '');
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  if (!/^https?:\/\//i.test(trimmed)) {
    if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(trimmed)) {
      trimmed = `http://${trimmed}`;
    } else {
      trimmed = `https://${trimmed}`;
    }
  }
  return trimmed;
}

function isValidWebUrl(urlStr = '') {
  if (!urlStr) return true;
  try {
    const parsed = new URL(urlStr);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname.includes('.') || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

const CATEGORY_CONFIG = {
  coding: { label: 'Coding & Web App', icon: Code2 },
  research: { label: 'Research & Writing', icon: FileText },
  spreadsheet: { label: 'Spreadsheet & Data', icon: FileSpreadsheet },
  presentation: { label: 'Presentation & Slides', icon: Presentation },
  graphic: { label: 'Graphic & UI Design', icon: ImageIcon },
  video: { label: 'Video Demonstration', icon: Video },
  general: { label: 'Coursework', icon: FileArchive },
};

const MAX_DIRECT_FILE_BYTES = 4 * 1024 * 1024; // 4 MB (Vercel Serverless safe payload limit)

const AssignmentCard = ({ assignment, student, setIdeAssignment, onSubmitted, nowMs }) => {
  const [status, setStatus] = useState(assignment.mySubmission || null);
  const [file, setFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [liveUrl, setLiveUrl] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [driveLink, setDriveLink] = useState('');
  const [assignmentTitle, setAssignmentTitle] = useState('');
  const [showEditForm, setShowEditForm] = useState(false);
  const [expandedDesc, setExpandedDesc] = useState(false);
  const [zipInfoNote, setZipInfoNote] = useState('');
  const [optimizingZip, setOptimizingZip] = useState(false);
  const [openingZip, setOpeningZip] = useState(false);

  const categoryKey =
    assignment.category || (assignment.projectType === 'document' ? 'research' : 'coding');
  const catInfo = CATEGORY_CONFIG[categoryKey] || CATEGORY_CONFIG.coding;
  const CategoryIcon = catInfo.icon || Code2;

  useEffect(() => {
    setStatus(assignment.mySubmission || null);
    if (assignment.mySubmission) {
      setLiveUrl(assignment.mySubmission.liveUrl || '');
      setGithubUrl(assignment.mySubmission.githubUrl || '');
      setDriveLink(assignment.mySubmission.driveLink || '');
      setAssignmentTitle(assignment.mySubmission.assignmentTitle || '');
    }
  }, [assignment.mySubmission]);

  const handleUpload = async () => {
    const cleanLive = ensureHttpsUrl(liveUrl);
    const cleanGithub = ensureHttpsUrl(githubUrl);
    const cleanDrive = ensureHttpsUrl(driveLink);

    if (!file && !cleanLive && !cleanGithub && !cleanDrive) {
      toast.error('Please enter a project link, GitHub URL, Drive link, or attach a file');
      return;
    }

    if (!isValidWebUrl(cleanLive) || !isValidWebUrl(cleanGithub) || !isValidWebUrl(cleanDrive)) {
      toast.error('Please enter a valid web URL (for example: https://my-app.vercel.app)');
      return;
    }

    setUploading(true);
    setProgress(0);

    const endpoint = `/student/assignments/${assignment._id}/submit/${student.studentId}`;

    try {
      let data;
      if (file) {
        // Let Axios/Browser automatically attach the multipart boundary header
        const formData = new FormData();
        formData.append('file', file);
        formData.append('assignmentTitle', assignmentTitle.trim());
        formData.append('liveUrl', cleanLive);
        formData.append('githubUrl', cleanGithub);
        formData.append('driveLink', cleanDrive);

        const res = await API.post(endpoint, formData, {
          onUploadProgress: (progressEvent) => {
            if (progressEvent.total) {
              setProgress(Math.round((progressEvent.loaded * 100) / progressEvent.total));
            }
          },
        });
        data = res.data;
      } else {
        // Pure JSON submission for deployed URLs & links — fast, reliable, zero multipart overhead
        const res = await API.post(endpoint, {
          assignmentTitle: assignmentTitle.trim(),
          liveUrl: cleanLive,
          githubUrl: cleanGithub,
          driveLink: cleanDrive,
        });
        data = res.data;
      }

      setStatus(data);
      setFile(null);
      setZipInfoNote('');
      setImagePreview(null);
      setShowEditForm(false);
      if (onSubmitted) onSubmitted(assignment._id, data);
      broadcastLiveUpdate('ASSIGNMENT_SUBMITTED', {
        studentId: student.studentId,
        assignmentId: assignment._id,
      });
      toast.success('Assignment submitted successfully');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Submission failed. Please check your link or file.');
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  const isPastDue = nowMs > new Date(assignment.dueDate).getTime();
  const canSubmitLate = assignment.allowLateSubmission !== false;
  const isLocked = !status && isPastDue && !canSubmitLate;
  const maxScore = assignment.totalMarks || status?.maxMarks || 20;
  const dueCountdown = getDueRelativeLabel(assignment.dueDate, nowMs);

  const renderStatusBadge = () => {
    if (status) {
      if (status.marksObtained !== null && status.marksObtained !== undefined) {
        return (
          <span className="academic-badge academic-badge-success">
            <Award size={12} /> Graded: {status.marksObtained}/{maxScore}
          </span>
        );
      }
      if (status.isLate) {
        return (
          <span className="academic-badge academic-badge-warning">
            <Clock size={12} /> Submitted Late
          </span>
        );
      }
      return (
        <span className="academic-badge academic-badge-info">
          <CheckCircle size={12} /> Submitted
        </span>
      );
    }

    if (isPastDue) {
      return (
        <span className="academic-badge academic-badge-danger">
          <Clock size={12} /> Past Due
        </span>
      );
    }

    return <span className="academic-badge">Pending</span>;
  };

  const handleFileSelect = async (e) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (selected.name.toLowerCase().endsWith('.zip')) {
      setOptimizingZip(true);
      setZipInfoNote('');
      try {
        const result = await sanitizeProjectZipForUpload(selected);
        if (result.file.size > MAX_DIRECT_FILE_BYTES) {
          toast.error(
            'Even without node_modules, this ZIP exceeds 4MB. Remove large media files or share a GitHub / Google Drive link.'
          );
          e.target.value = '';
          setFile(null);
          return;
        }
        setFile(result.file);
        setImagePreview(null);
        const cleanKb = Math.max(1, Math.round(result.cleanedBytes / 1024));
        if (result.wasCleaned) {
          const origMb = (result.originalBytes / (1024 * 1024)).toFixed(1);
          setZipInfoNote(`Ready · ${origMb} MB → ${cleanKb} KB`);
          toast.success('node_modules removed');
        } else {
          setZipInfoNote(`Ready · ${result.keptFileCount} files · ${cleanKb} KB`);
        }
      } catch (err) {
        toast.error(
          err.message || 'Could not read ZIP file. Please zip your project folder without node_modules.'
        );
        e.target.value = '';
        setFile(null);
      } finally {
        setOptimizingZip(false);
      }
      return;
    }

    if (selected.size > MAX_DIRECT_FILE_BYTES) {
      toast.error(
        'Direct file upload limit is 4MB. For larger files, upload to Google Drive or deploy on Vercel/GitHub and share the link.'
      );
      e.target.value = '';
      return;
    }
    setZipInfoNote('');
    setFile(selected);
    if (selected.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => setImagePreview(reader.result);
      reader.readAsDataURL(selected);
    } else {
      setImagePreview(null);
    }
  };

  const handleOpenZipInIde = async () => {
    if (!status?.fileUrl) return;
    setOpeningZip(true);
    const toastId = toast.loading('Loading your ZIP into Web IDE...');
    try {
      const filesObj = await extractRemoteZipToProjectFiles(status.fileUrl);
      if (!filesObj || Object.keys(filesObj).length === 0) {
        throw new Error('No supported source files found in this ZIP.');
      }
      toast.success(`Loaded ${Object.keys(filesObj).length} files into Web IDE`, { id: toastId });
      setIdeAssignment({
        assignment,
        status,
        readOnly: status.marksObtained !== null && status.marksObtained !== undefined,
        extractedFiles: filesObj,
      });
    } catch (err) {
      console.error(err);
      toast.error(
        err?.message || 'Could not load ZIP. You can still download the file or share a GitHub / live link.',
        { id: toastId }
      );
    } finally {
      setOpeningZip(false);
    }
  };

  const renderCategoryInputs = () => (
    <>
      {categoryKey === 'research' && (
        <>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Google Docs / Paper Link:
            </span>
            <a
              href="https://docs.new"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-semibold text-[var(--accent)] hover:underline flex items-center gap-1"
            >
              Open Google Docs <ExternalLink size={10} />
            </a>
          </div>
          <div className="relative">
            <FileText
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
              size={14}
            />
            <input
              type="text"
              placeholder="https://docs.google.com/document/d/..."
              className="input-field pl-8 py-2 text-xs"
              value={driveLink || liveUrl}
              onChange={(e) => {
                setDriveLink(e.target.value);
                setLiveUrl(e.target.value);
              }}
            />
          </div>
          <input
            type="text"
            placeholder="Research Title / Topic (Optional)"
            className="input-field py-2 text-xs"
            value={assignmentTitle}
            onChange={(e) => setAssignmentTitle(e.target.value)}
          />
        </>
      )}

      {categoryKey === 'spreadsheet' && (
        <>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Google Sheets / Workbook Link:
            </span>
            <a
              href="https://sheets.new"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-semibold text-[var(--accent)] hover:underline flex items-center gap-1"
            >
              Open Google Sheets <ExternalLink size={10} />
            </a>
          </div>
          <div className="relative">
            <FileSpreadsheet
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
              size={14}
            />
            <input
              type="text"
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="input-field pl-8 py-2 text-xs"
              value={driveLink || liveUrl}
              onChange={(e) => {
                setDriveLink(e.target.value);
                setLiveUrl(e.target.value);
              }}
            />
          </div>
        </>
      )}

      {categoryKey === 'presentation' && (
        <>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Google Slides / Canva / Presentation Link:
            </span>
            <a
              href="https://slides.new"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-semibold text-[var(--accent)] hover:underline flex items-center gap-1"
            >
              Open Google Slides <ExternalLink size={10} />
            </a>
          </div>
          <div className="relative">
            <Presentation
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
              size={14}
            />
            <input
              type="text"
              placeholder="https://docs.google.com/presentation/d/... or Canva URL"
              className="input-field pl-8 py-2 text-xs"
              value={driveLink || liveUrl}
              onChange={(e) => {
                setDriveLink(e.target.value);
                setLiveUrl(e.target.value);
              }}
            />
          </div>
        </>
      )}

      {categoryKey === 'video' && (
        <>
          <span className="text-[11px] font-medium text-[var(--text-secondary)] block">
            Video Link (YouTube / Loom / Google Drive / Vimeo):
          </span>
          <div className="relative">
            <Video
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
              size={14}
            />
            <input
              type="text"
              placeholder="https://www.youtube.com/watch?v=..."
              className="input-field pl-8 py-2 text-xs"
              value={liveUrl || driveLink}
              onChange={(e) => {
                setLiveUrl(e.target.value);
                setDriveLink(e.target.value);
              }}
            />
          </div>
        </>
      )}

      {categoryKey === 'graphic' && (
        <>
          <span className="text-[11px] font-medium text-[var(--text-secondary)] block">
            Design Link (Figma / Canva / Behance / Drive):
          </span>
          <div className="relative">
            <Globe
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
              size={14}
            />
            <input
              type="text"
              placeholder="https://www.figma.com/design/..."
              className="input-field pl-8 py-2 text-xs"
              value={liveUrl}
              onChange={(e) => setLiveUrl(e.target.value)}
            />
          </div>
        </>
      )}

      {(categoryKey === 'coding' || categoryKey === 'general') && (
        <>
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
              Live Deployed URL (optional)
            </label>
            <div className="relative">
              <Globe
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
                size={14}
              />
              <input
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                placeholder="https://your-project.vercel.app"
                className="input-field pl-8 py-2 text-xs"
                value={liveUrl}
                onChange={(e) => setLiveUrl(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
              GitHub Repository URL (optional)
            </label>
            <div className="relative">
              <Code2
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
                size={14}
              />
              <input
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                placeholder="https://github.com/username/project"
                className="input-field pl-8 py-2 text-xs"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
              />
            </div>
          </div>
        </>
      )}

      <label className="flex flex-col items-center justify-center w-full p-2.5 bg-[var(--bg-input)] border border-dashed border-[var(--border)] rounded-md cursor-pointer hover:border-[var(--brand-secondary)] text-xs transition-colors">
        <div className="flex items-center gap-2 text-[var(--text-secondary)] font-medium">
          <UploadCloud className="w-4 h-4 shrink-0" />
          <span className="truncate">
            {optimizingZip
              ? 'Preparing ZIP...'
              : file
              ? file.name
              : categoryKey === 'graphic'
              ? 'Upload image'
              : categoryKey === 'spreadsheet'
              ? 'Upload .xlsx / .csv'
              : categoryKey === 'research'
              ? 'Upload .pdf / .docx'
              : categoryKey === 'presentation'
              ? 'Upload .pptx / .pdf'
              : categoryKey === 'video'
              ? 'Upload video'
              : assignment.projectType === 'react'
              ? 'Upload React ZIP (node_modules auto-removed)'
              : 'Upload project ZIP'}
            {!file && !optimizingZip && (
              <span className="text-[var(--text-muted)] font-normal"> · max 4MB</span>
            )}
          </span>
        </div>
        <input
          type="file"
          className="hidden"
          accept={
            categoryKey === 'graphic'
              ? 'image/png,image/jpeg,image/webp,image/svg+xml,image/gif'
              : categoryKey === 'spreadsheet'
              ? '.xlsx,.xls,.csv'
              : categoryKey === 'research'
              ? '.pdf,.doc,.docx,.txt'
              : categoryKey === 'presentation'
              ? '.pptx,.ppt,.pdf'
              : categoryKey === 'video'
              ? 'video/mp4,video/webm'
              : '.zip,.py,.ipynb,.pdf,.doc,.docx,.ppt,.pptx'
          }
          onChange={handleFileSelect}
          disabled={uploading || optimizingZip}
        />
      </label>

      {zipInfoNote && (
        <p className="text-[11px] font-medium text-[var(--status-success)] flex items-center gap-1.5">
          <CheckCircle size={12} className="shrink-0" />
          <span>{zipInfoNote}</span>
        </p>
      )}

      {categoryKey === 'coding' && !zipInfoNote && (
        <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
          React ZIP me <span className="font-semibold">node_modules</span> ho to bhi chalega — upload par khud remove ho jayega. Ya sirf Live / GitHub link share kar dein.
        </p>
      )}

      {imagePreview && (
        <div className="relative rounded-md overflow-hidden border border-[var(--border)] max-h-36 flex items-center justify-center bg-[var(--bg-muted)]">
          <img src={imagePreview} alt="Preview" className="max-h-36 object-contain" />
        </div>
      )}

      {uploading && file && (
        <div className="w-full bg-[var(--bg-muted)] h-1.5 rounded-sm overflow-hidden">
          <div
            className="h-full bg-[var(--accent)] transition-all"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </>
  );

  const safeStatusLiveUrl = ensureHttpsUrl(status?.liveUrl);
  const safeStatusGithubUrl = ensureHttpsUrl(status?.githubUrl);
  const safeStatusDriveLink = ensureHttpsUrl(status?.driveLink);

  return (
    <div className="card flex flex-col p-5">
      <div className="mb-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            <CategoryIcon size={13} className="text-[var(--accent)]" />
            {catInfo.label}
          </span>
          {renderStatusBadge()}
        </div>

        <h3 className="text-[15px] font-bold leading-snug text-[var(--text-primary)]">
          {assignment.title}
        </h3>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 text-xs text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">{maxScore} marks</span>
          <span className="text-[var(--border)]">|</span>
          <span className="flex items-center gap-1">
            <Clock size={12} />
            {formatDateTimeDisplay(assignment.dueDate)}
          </span>
          {!status && !isPastDue && dueCountdown && (
            <span className="text-[var(--accent)] font-medium">· {dueCountdown}</span>
          )}
        </div>

        {assignment.description && (
          <div className="mt-2.5">
            <p
              className={`text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-line ${
                expandedDesc ? '' : 'line-clamp-2'
              }`}
            >
              {assignment.description}
            </p>
            {assignment.description.length > 110 && (
              <button
                type="button"
                onClick={() => setExpandedDesc(!expandedDesc)}
                className="text-[11px] font-semibold text-[var(--accent)] hover:underline mt-0.5 cursor-pointer"
              >
                {expandedDesc ? 'Less' : 'More'}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="mt-auto pt-3.5 border-t border-[var(--border)] space-y-2.5">
        {status ? (
          <div className="space-y-3">
            {status.marksObtained !== null && status.marksObtained !== undefined && (
              <div className="p-3.5 rounded-md academic-badge-success border block space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">
                    Score: {status.marksObtained} / {maxScore}
                  </span>
                  <span className="text-xs font-semibold">
                    {Math.round((status.marksObtained / maxScore) * 100)}%
                  </span>
                </div>
                {(status.remarks || status.feedback) && (
                  <div className="pt-2 border-t border-[var(--status-success-border)]">
                    <p className="font-semibold flex items-center gap-1.5 text-[11px] uppercase tracking-wider">
                      <MessageSquare size={12} /> Instructor Feedback
                    </p>
                    <p className="text-[var(--text-primary)] mt-1 whitespace-pre-line leading-relaxed text-xs font-normal">
                      {status.remarks || status.feedback}
                    </p>
                  </div>
                )}
              </div>
            )}

            {status.submittedAt && (
              <p className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5">
                <Clock size={12} />
                <span>Submitted {formatDateTimeDisplay(status.submittedAt)}</span>
              </p>
            )}

            <div className="flex flex-col gap-2">
              {safeStatusLiveUrl && (
                <a
                  href={safeStatusLiveUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-primary w-full py-2 text-xs flex items-center justify-center gap-1.5"
                >
                  <Globe size={14} /> Open Live Project <ExternalLink size={12} />
                </a>
              )}
              {safeStatusGithubUrl && (
                <a
                  href={safeStatusGithubUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary w-full py-2 text-xs flex items-center justify-center gap-1.5"
                >
                  <Code2 size={14} /> GitHub Repository <ExternalLink size={12} />
                </a>
              )}
              {status.submissionType === 'ide' && (
                <button
                  onClick={() =>
                    setIdeAssignment({
                      assignment,
                      status,
                      readOnly:
                        status.marksObtained !== null && status.marksObtained !== undefined,
                    })
                  }
                  className="btn-secondary w-full py-2 text-xs flex items-center justify-center gap-1.5"
                >
                  <BookOpen size={14} />
                  {status.marksObtained !== null && status.marksObtained !== undefined
                    ? 'View Graded Workspace'
                    : 'Edit / Update Workspace'}
                </button>
              )}
              {status.fileUrl && (
                <div className="flex flex-col gap-2">
                  <a
                    href={status.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary w-full py-2 text-xs flex items-center justify-center gap-1.5"
                  >
                    <FileArchive size={14} /> Download Submitted File
                  </a>
                  {categoryKey === 'coding' &&
                    /(zip|application\/zip)/i.test(`${status.originalFileName || ''} ${status.fileUrl || ''}`) && (
                      <button
                        type="button"
                        onClick={handleOpenZipInIde}
                        disabled={openingZip}
                        className="btn-secondary w-full py-2 text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <Code2 size={14} />
                        {openingZip ? 'Loading ZIP...' : 'Open ZIP in Web IDE'}
                      </button>
                    )}
                </div>
              )}
              {safeStatusDriveLink && safeStatusDriveLink !== safeStatusLiveUrl && (
                <a
                  href={safeStatusDriveLink}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary w-full py-2 text-xs flex items-center justify-center gap-1.5"
                >
                  <ExternalLink size={14} /> Open Submitted Link
                </a>
              )}

              {status.marksObtained === null &&
                !isLocked &&
                status.submissionType !== 'ide' && (
                  <button
                    type="button"
                    onClick={() => setShowEditForm(!showEditForm)}
                    className="btn-secondary w-full py-2 text-xs flex items-center justify-center gap-1.5"
                  >
                    <Edit2 size={13} />{' '}
                    {showEditForm ? 'Cancel Update' : 'Update Link / File'}
                  </button>
                )}
            </div>

            {showEditForm && (
              <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
                {renderCategoryInputs()}
                <button
                  type="button"
                  onClick={handleUpload}
                  disabled={
                    uploading ||
                    optimizingZip ||
                    (!file && !liveUrl.trim() && !githubUrl.trim() && !driveLink.trim())
                  }
                  className="btn-primary w-full py-2 text-xs disabled:opacity-40"
                >
                  {uploading ? 'Saving Update...' : 'Save Updated Submission'}
                </button>
              </div>
            )}
          </div>
        ) : isLocked ? (
          <button
            disabled
            className="w-full py-2 rounded-md bg-[var(--bg-muted)] border border-[var(--border)] text-[var(--text-secondary)] text-xs font-medium cursor-not-allowed"
          >
            Submission Closed
          </button>
        ) : (
          <div className="space-y-2.5">
            {renderCategoryInputs()}

            <button
              type="button"
              onClick={handleUpload}
              disabled={
                uploading ||
                optimizingZip ||
                (!file && !liveUrl.trim() && !githubUrl.trim() && !driveLink.trim())
              }
              className="btn-primary w-full py-2 text-xs disabled:opacity-40"
            >
              {uploading
                ? file
                  ? `Uploading ${progress}%...`
                  : 'Submitting...'
                : isPastDue
                ? 'Submit Late'
                : 'Submit Assignment'}
            </button>

            {categoryKey === 'coding' && (
              <button
                type="button"
                onClick={() => setIdeAssignment({ assignment, status })}
                className="btn-secondary w-full py-2 text-xs flex items-center justify-center gap-1.5"
              >
                <Code2 size={14} /> Open in Web IDE
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const StudentAssignmentsPage = () => {
  const student = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('studentInfo'));
    } catch {
      return null;
    }
  }, []);

  const cacheKey = student?.studentId ? `student_assignments_${student.studentId}` : null;
  const cached = cacheKey ? clientCache.get(cacheKey) : null;

  const [assignments, setAssignments] = useState(cached || []);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [loading, setLoading] = useState(!cached);
  const [loadError, setLoadError] = useState('');
  const [ideAssignment, setIdeAssignment] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const navigate = useNavigate();

  useEffect(() => {
    if (!student) {
      navigate('/', { replace: true });
    }
  }, [student, navigate]);

  const fetchAssignments = useCallback(
    async (silent = false) => {
      const hasCache = cacheKey && clientCache.has(cacheKey);
      if (!silent && !hasCache) setLoading(true);
      try {
        const { data } = await API.get(`/student/assignments/${student.studentId}`);
        setAssignments(data);
        setLoadError('');
        if (cacheKey) clientCache.set(cacheKey, data);
      } catch (error) {
        if (error?.code === 'SESSION_EXPIRED') return;
        console.error(error);
        setLoadError(
          error?.friendlyMessage ||
            error?.response?.data?.message ||
            'Unable to load assignments. Please try again.'
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [student, cacheKey]
  );

  useEffect(() => {
    if (student) fetchAssignments(cacheKey && clientCache.has(cacheKey) ? true : false);
  }, [student, fetchAssignments, cacheKey]);

  useLiveRefresh(fetchAssignments, 30000, [
    'ASSIGNMENT_GRADED',
    'ASSIGNMENT_CREATED',
    'ASSIGNMENT_UPDATED',
    'ASSIGNMENT_SUBMISSION_DELETED',
  ]);

  const handleSubmittedUpdate = (assignmentId, subData) => {
    setAssignments((prev) =>
      prev.map((a) => (a._id === assignmentId ? { ...a, mySubmission: subData } : a))
    );
  };

  const filteredAssignments = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return assignments.filter((a) => {
      const matchSearch = !q || a.title.toLowerCase().includes(q);
      const sub = a.mySubmission;
      const matchStatus =
        filterStatus === ''
          ? true
          : filterStatus === 'pending'
          ? !sub
          : filterStatus === 'graded'
          ? sub && sub.marksObtained !== null && sub.marksObtained !== undefined
          : Boolean(sub);
      return matchSearch && matchStatus;
    });
  }, [assignments, searchTerm, filterStatus]);

  const handleIdeSubmit = async (projectData) => {
    if (!ideAssignment) return;
    try {
      const { data } = await API.post(
        `/student/assignments/${ideAssignment.assignment._id}/submit-ide/${student.studentId}`,
        { projectData }
      );
      toast.success('Workspace submitted successfully!');
      handleSubmittedUpdate(ideAssignment.assignment._id, data);
      broadcastLiveUpdate('ASSIGNMENT_SUBMITTED', {
        studentId: student.studentId,
        assignmentId: ideAssignment.assignment._id,
      });
      setIdeAssignment(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit workspace');
      throw err;
    }
  };

  if (ideAssignment) {
    return (
      <div className="student-portal fixed inset-0 z-50 flex flex-col bg-[var(--bg-primary)]">
        <div className="flex items-center justify-between px-3 sm:px-6 h-12 bg-[var(--bg-sidebar)] text-[var(--sidebar-text)] border-b border-[var(--sidebar-border)] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setIdeAssignment(null)}
              className="text-xs font-semibold text-[var(--sidebar-muted)] hover:text-white cursor-pointer"
            >
              ← Back to Assignments
            </button>
            <h2 className="text-xs sm:text-sm font-bold text-white truncate max-w-[200px] sm:max-w-md">
              {ideAssignment.assignment.title}
            </h2>
          </div>
          {ideAssignment.readOnly && (
            <span className="text-[11px] font-medium text-[var(--sidebar-muted)] border border-[var(--sidebar-border)] px-2.5 py-0.5 rounded">
              Read-Only
            </span>
          )}
        </div>
        <div className="flex-1 min-h-0">
<React.Suspense
  fallback={
    <div className="flex-1 flex items-center justify-center bg-[var(--bg-primary)]">
      <div className="flex flex-col items-center gap-3 text-[var(--text-secondary)]">
        <div className="w-7 h-7 rounded-full border-2 border-[var(--border)] border-t-[var(--accent)] animate-spin" />
        <span className="text-xs font-medium">Loading Web IDE...</span>
      </div>
    </div>
  }
>
  <WebIDE
    initialProjectData={ideAssignment.extractedFiles || ideAssignment.status?.projectData}
    onSubmit={handleIdeSubmit}
    studentId={student.studentId}
    assignmentId={ideAssignment.assignment._id}
    projectType={ideAssignment.assignment.projectType}
    readOnly={ideAssignment.readOnly}
  />
</React.Suspense>
        </div>
      </div>
    );
  }

  return (
    <div className="student-portal min-h-screen pb-16">
      <StudentNavbar student={student} />
      <main className="lg:pl-60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8">
          <header className="mb-6">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Course Assignments
            </h1>

          </header>

          <div className="flex flex-col sm:flex-row gap-3 mb-6">
            <div className="relative flex-1">
              <Search
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
                size={16}
              />
              <input
                type="text"
                placeholder="Search assignments..."
                className="input-field pl-10"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <select
              className="input-field sm:w-48"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="submitted">Submitted</option>
              <option value="graded">Graded</option>
            </select>
          </div>

          <LoadErrorState
            message={loadError}
            onRetry={() => fetchAssignments(false)}
            retrying={loading}
            className="mb-5"
          />

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-60 rounded-md bg-[var(--bg-surface)] border border-[var(--border)] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredAssignments.map((assignment) => (
                <AssignmentCard
                  key={assignment._id}
                  assignment={assignment}
                  student={student}
                  setIdeAssignment={setIdeAssignment}
                  onSubmitted={handleSubmittedUpdate}
                  nowMs={nowMs}
                />
              ))}
            </div>
          )}

          {filteredAssignments.length === 0 && !loading && !loadError && (
            <div className="card p-12 text-center">
              <FileArchive className="mx-auto text-[var(--text-secondary)] mb-3" size={34} />
              <p className="font-semibold text-base text-[var(--text-primary)]">
                No assignments found
              </p>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                You are all caught up on your coursework.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default StudentAssignmentsPage;
