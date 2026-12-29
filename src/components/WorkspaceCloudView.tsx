import React, {useCallback, useEffect, useState} from 'react';
import {
  Cloud,
  CloudUpload,
  HardDrive,
  LogOut,
  Mail,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  clearWorkspaceAccessToken,
  getWorkspaceAccessToken,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
  WorkspaceAuthUser,
} from '../services/googleWorkspaceAuth';
import {
  deleteJarvisDriveBackup,
  downloadJarvisDriveBackup,
  DriveBackupFile,
  fetchGmailProfile,
  GmailProfileInfo,
  listGmailMessages,
  listJarvisDriveBackups,
  sendGmailMessage,
  uploadJarvisDriveBackup,
  WorkspaceAuthExpiredError,
} from '../services/googleWorkspaceApi';
import {
  formatStorageBytes,
  GmailMessageSummary,
  isValidEmailAddress,
  JarvisBackupBundle,
  parseAndValidateJarvisBackup,
} from '../utils/workspaceHelpers';

interface WorkspaceCloudViewProps {
  workspaceUser: WorkspaceAuthUser | null;
  hasAccessToken: boolean;
  onAuthChange: (user: WorkspaceAuthUser | null, hasToken: boolean) => void;
  vaultCounts: {
    memories: number;
    messages: number;
    contacts: number;
    notes: number;
    tasks: number;
    payloadBytes: number;
  };
  onBuildBackupBundle: () => JarvisBackupBundle;
  onRestoreBackupBundle: (bundle: JarvisBackupBundle) => Promise<void>;
  onSpeakText: (text: string) => void;
}

type PendingConfirmation =
  | {
      kind: 'send_email';
      to: string;
      subject: string;
      body: string;
    }
  | {
      kind: 'overwrite_backup';
      existingFile: DriveBackupFile;
      bundle: JarvisBackupBundle;
      serializedSize: number;
    }
  | {
      kind: 'restore_backup';
      file: DriveBackupFile;
      bundle: JarvisBackupBundle;
    }
  | {
      kind: 'delete_backup';
      file: DriveBackupFile;
    };

const GoogleColorLogo: React.FC = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="h-4 w-4 shrink-0"
  >
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.64v3h3.88c2.27-2.09 3.54-5.17 3.54-8.88z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.29A7.21 7.21 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.62H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.09c.95-2.85 3.6-4.96 6.72-4.96z"
    />
  </svg>
);

export const WorkspaceCloudView: React.FC<WorkspaceCloudViewProps> = ({
  workspaceUser,
  hasAccessToken,
  onAuthChange,
  vaultCounts,
  onBuildBackupBundle,
  onRestoreBackupBundle,
  onSpeakText,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);

  // Real Gmail State (strictly empty until fetched from live Gmail API)
  const [gmailProfile, setGmailProfile] = useState<GmailProfileInfo | null>(null);
  const [emails, setEmails] = useState<GmailMessageSummary[]>([]);
  const [emailQuery, setEmailQuery] = useState('');
  const [loadingGmail, setLoadingGmail] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);

  // Compose Email State
  const [composeOpen, setComposeOpen] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  // Real Google Drive State (strictly empty until fetched from live Drive API)
  const [driveBackups, setDriveBackups] = useState<DriveBackupFile[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Mandatory Explicit Confirmation Modal for all mutating Gmail/Drive actions
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmation | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const handleExpiredToken = useCallback(
    (err: unknown) => {
      if (err instanceof WorkspaceAuthExpiredError) {
        clearWorkspaceAccessToken();
        setNeedsReconnect(true);
        onAuthChange(workspaceUser, false);
        setAuthError('Google session expired. Click Reconnect to continue.');
        return true;
      }
      return false;
    },
    [onAuthChange, workspaceUser]
  );

  const loadWorkspaceData = useCallback(
    async (token: string, queryOverride?: string) => {
      setLoadingGmail(true);
      setLoadingDrive(true);
      setGmailError(null);
      setDriveError(null);
      setNeedsReconnect(false);

      const [gmailResult, driveResult] = await Promise.allSettled([
        (async () => {
          const [prof, msgs] = await Promise.all([
            fetchGmailProfile(token),
            listGmailMessages(token, {
              query: queryOverride ?? emailQuery,
              maxResults: 10,
            }),
          ]);
          return {prof, msgs};
        })(),
        listJarvisDriveBackups(token),
      ]);

      if (gmailResult.status === 'fulfilled') {
        setGmailProfile(gmailResult.value.prof);
        setEmails(gmailResult.value.msgs);
      } else {
        if (!handleExpiredToken(gmailResult.reason)) {
          setGmailError(
            gmailResult.reason instanceof Error
              ? gmailResult.reason.message
              : 'Could not load Gmail messages.'
          );
        }
      }
      setLoadingGmail(false);

      if (driveResult.status === 'fulfilled') {
        setDriveBackups(driveResult.value);
      } else {
        if (!handleExpiredToken(driveResult.reason)) {
          setDriveError(
            driveResult.reason instanceof Error
              ? driveResult.reason.message
              : 'Could not load Google Drive backups.'
          );
        }
      }
      setLoadingDrive(false);
    },
    [emailQuery, handleExpiredToken]
  );

  useEffect(() => {
    const token = getWorkspaceAccessToken();
    if (workspaceUser && hasAccessToken && token) {
      void loadWorkspaceData(token);
    }
  }, [workspaceUser, hasAccessToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleGoogleSignIn = async (forceConsent = false) => {
    setSigningIn(true);
    setAuthError(null);
    setStatusMessage(null);
    try {
      const {user, accessToken} = await signInWithGoogleWorkspace({
        forceConsent,
      });
      setNeedsReconnect(false);
      onAuthChange(user, true);
      await loadWorkspaceData(accessToken);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked.';
      setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutGoogleWorkspace();
    } catch {
      clearWorkspaceAccessToken();
    }
    setGmailProfile(null);
    setEmails([]);
    setDriveBackups([]);
    setNeedsReconnect(false);
    setStatusMessage(null);
    setAuthError(null);
    onAuthChange(null, false);
  };

  const handleSearchGmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getWorkspaceAccessToken();
    if (!token) {
      setNeedsReconnect(true);
      return;
    }
    setLoadingGmail(true);
    setGmailError(null);
    try {
      const msgs = await listGmailMessages(token, {
        query: emailQuery,
        maxResults: 12,
      });
      setEmails(msgs);
    } catch (err) {
      if (!handleExpiredToken(err)) {
        setGmailError(
          err instanceof Error ? err.message : 'Gmail search failed.'
        );
      }
    } finally {
      setLoadingGmail(false);
    }
  };

  const handleInitiateBackup = async (createNewSnapshot = false) => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setNeedsReconnect(true);
      return;
    }
    setDriveError(null);
    setStatusMessage(null);
    const bundle = onBuildBackupBundle();
    const json = JSON.stringify(bundle, null, 2);
    const size = new TextEncoder().encode(json).length;

    const existingPrimary = !createNewSnapshot
      ? driveBackups.find((f) => f.name === 'jarvis-memory-backup.json')
      : undefined;

    if (existingPrimary) {
      // Mandatory user confirmation before overwriting existing Google Drive backup
      setPendingConfirm({
        kind: 'overwrite_backup',
        existingFile: existingPrimary,
        bundle,
        serializedSize: size,
      });
      return;
    }

    // Creating a brand-new backup file (non-destructive creation)
    setBackingUp(true);
    try {
      const fileName = createNewSnapshot
        ? `jarvis-memory-backup-${new Date().toISOString().slice(0, 10)}.json`
        : 'jarvis-memory-backup.json';
      const uploaded = await uploadJarvisDriveBackup(token, json, {fileName});
      setDriveBackups((prev) => [
        uploaded,
        ...prev.filter((f) => f.id !== uploaded.id),
      ]);
      setStatusMessage(
        `Backup saved to Google Drive (${uploaded.name} · ${formatStorageBytes(
          uploaded.size || size
        )}).`
      );
    } catch (err) {
      if (!handleExpiredToken(err)) {
        setDriveError(
          err instanceof Error ? err.message : 'Could not save backup to Drive.'
        );
      }
    } finally {
      setBackingUp(false);
    }
  };

  const handlePrepareRestore = async (file: DriveBackupFile) => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setNeedsReconnect(true);
      return;
    }
    setDriveError(null);
    setStatusMessage(null);
    setLoadingDrive(true);
    try {
      const rawJson = await downloadJarvisDriveBackup(token, file.id);
      const parsed = parseAndValidateJarvisBackup(rawJson);
      if (parsed.ok === false) {
        setDriveError(parsed.error);
        return;
      }
      // Mandatory user confirmation before restoring and overwriting local memory
      setPendingConfirm({
        kind: 'restore_backup',
        file,
        bundle: parsed.bundle,
      });
    } catch (err) {
      if (!handleExpiredToken(err)) {
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Could not download backup from Drive.'
        );
      }
    } finally {
      setLoadingDrive(false);
    }
  };

  const handlePrepareSendEmail = (e: React.FormEvent) => {
    e.preventDefault();
    setGmailError(null);
    if (!isValidEmailAddress(emailTo)) {
      setGmailError('Please enter a valid recipient email address.');
      return;
    }
    if (!emailSubject.trim() || !emailBody.trim()) {
      setGmailError('Please enter both a subject and message body.');
      return;
    }
    // Mandatory explicit confirmation modal before calling gmail.send
    setPendingConfirm({
      kind: 'send_email',
      to: emailTo.trim(),
      subject: emailSubject.trim(),
      body: emailBody.trim(),
    });
  };

  const handleExecuteConfirmedAction = async () => {
    if (!pendingConfirm) return;
    const token = getWorkspaceAccessToken();
    if (!token) {
      setPendingConfirm(null);
      setNeedsReconnect(true);
      return;
    }

    setConfirmBusy(true);
    setGmailError(null);
    setDriveError(null);

    try {
      if (pendingConfirm.kind === 'send_email') {
        await sendGmailMessage(token, {
          to: pendingConfirm.to,
          subject: pendingConfirm.subject,
          body: pendingConfirm.body,
          from: gmailProfile?.emailAddress || workspaceUser?.email || undefined,
        });
        setStatusMessage(`Email sent to ${pendingConfirm.to}.`);
        setEmailTo('');
        setEmailSubject('');
        setEmailBody('');
        setComposeOpen(false);
        setPendingConfirm(null);
      } else if (pendingConfirm.kind === 'overwrite_backup') {
        const json = JSON.stringify(pendingConfirm.bundle, null, 2);
        const updated = await uploadJarvisDriveBackup(token, json, {
          existingFileId: pendingConfirm.existingFile.id,
          fileName: pendingConfirm.existingFile.name,
        });
        setDriveBackups((prev) => [
          updated,
          ...prev.filter((f) => f.id !== updated.id),
        ]);
        setStatusMessage(
          `Google Drive backup updated (${updated.name} · ${formatStorageBytes(
            updated.size || pendingConfirm.serializedSize
          )}).`
        );
        setPendingConfirm(null);
      } else if (pendingConfirm.kind === 'restore_backup') {
        await onRestoreBackupBundle(pendingConfirm.bundle);
        setStatusMessage(
          `Restored ${pendingConfirm.bundle.stats.memoriesCount} memories and ${pendingConfirm.bundle.stats.messagesCount} messages from ${pendingConfirm.file.name}.`
        );
        setPendingConfirm(null);
      } else if (pendingConfirm.kind === 'delete_backup') {
        await deleteJarvisDriveBackup(token, pendingConfirm.file.id);
        setDriveBackups((prev) =>
          prev.filter((f) => f.id !== pendingConfirm.file.id)
        );
        setStatusMessage(`Deleted ${pendingConfirm.file.name} from Google Drive.`);
        setPendingConfirm(null);
      }
    } catch (err) {
      if (!handleExpiredToken(err)) {
        const msg =
          err instanceof Error ? err.message : 'Workspace operation failed.';
        if (pendingConfirm.kind === 'send_email') setGmailError(msg);
        else setDriveError(msg);
      }
      setPendingConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const tokenReady = Boolean(workspaceUser && hasAccessToken && !needsReconnect);

  return (
    <section className="space-y-6" data-testid="workspace-cloud-view">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-sky-50">
            Gmail &amp; Google Drive Cloud
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-slate-400">
            Attach your Gmail inbox and store encrypted-in-transit Jarvis memory backups in your personal Google Drive.
          </p>
        </div>

        {workspaceUser && (
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-slate-700 px-3 text-xs font-medium text-zinc-700 dark:text-slate-300 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Disconnect</span>
          </button>
        )}
      </div>

      {/* Status & Auth Notices */}
      {statusMessage && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {statusMessage}
        </div>
      )}

      {authError && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-400">
          {authError}
        </div>
      )}

      {/* Signed-Out / Reconnect State (Official Google Sign-In Button, Zero Fake Data) */}
      {!tokenReady ? (
        <div className="rounded-2xl border border-sky-500/25 bg-white dark:bg-[#0D1524] p-6 space-y-5">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-500">
              <Cloud className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-sky-50">
                {workspaceUser
                  ? `Reconnect ${workspaceUser.email || 'Google Account'}`
                  : 'Connect your Google Account'}
              </h3>
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-slate-400">
                {workspaceUser
                  ? 'Your Google Workspace session token is kept strictly in memory and needs a fresh sign-in to access Gmail and Google Drive.'
                  : 'Sign in with Google so Jarvis can read/send your Gmail messages (always with your confirmation) and store full Memory Vault backups in Google Drive.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-zinc-600 dark:text-slate-300">
            <div className="rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-[#080E1A] p-3.5">
              <p className="font-semibold text-zinc-900 dark:text-sky-100">
                Gmail Inbox &amp; Voice Readout
              </p>
              <p className="mt-1 text-zinc-500 dark:text-slate-400">
                Search real inbox messages, have Jarvis read emails aloud, and compose emails with mandatory send confirmation.
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-[#080E1A] p-3.5">
              <p className="font-semibold text-zinc-900 dark:text-sky-100">
                Google Drive Memory Backup
              </p>
              <p className="mt-1 text-zinc-500 dark:text-slate-400">
                Back up and restore all {vaultCounts.memories} memories, {vaultCounts.messages} messages, contacts, notes &amp; tasks privately in Drive.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              data-testid="google-workspace-signin-btn"
              disabled={signingIn}
              onClick={() => handleGoogleSignIn(Boolean(workspaceUser))}
              className="inline-flex min-h-[44px] items-center justify-center gap-2.5 rounded-xl border border-[#747775] bg-white px-5 py-2.5 text-sm font-medium text-[#1F1F1F] shadow-2xs hover:bg-zinc-50 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <GoogleColorLogo />
              <span>
                {signingIn
                  ? 'Connecting to Google...'
                  : workspaceUser
                    ? 'Reconnect with Google'
                    : 'Sign in with Google'}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Connected Account Summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-500/25 bg-white dark:bg-[#0D1524] px-4 py-3.5">
            <div className="flex items-center gap-3 min-w-0">
              {workspaceUser?.photoURL ? (
                <img
                  src={workspaceUser.photoURL}
                  alt={workspaceUser.displayName || 'Google profile'}
                  className="h-10 w-10 rounded-full object-cover border border-sky-500/30"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-sky-400 font-semibold text-sm">
                  {(workspaceUser?.displayName || workspaceUser?.email || 'G')[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-900 dark:text-sky-50 truncate">
                  {workspaceUser?.displayName || 'Connected Google Account'}
                </p>
                <p className="text-xs text-zinc-500 dark:text-slate-400 truncate">
                  {gmailProfile?.emailAddress || workspaceUser?.email}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const token = getWorkspaceAccessToken();
                if (token) void loadWorkspaceData(token);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-slate-700 px-3 text-xs font-medium text-zinc-700 dark:text-slate-200 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  loadingGmail || loadingDrive ? 'animate-spin' : ''
                }`}
              />
              <span>Refresh</span>
            </button>
          </div>

          {/* SECTION 1: GOOGLE DRIVE BACKUP VAULT */}
          <div className="rounded-2xl border border-zinc-200 dark:border-sky-500/20 bg-white dark:bg-[#0D1524] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <HardDrive className="h-4 w-4 text-sky-500 shrink-0" />
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-sky-50">
                    Google Drive Memory Backup
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-slate-400 tabular-nums">
                    Local Vault: {vaultCounts.memories} facts · {vaultCounts.messages} messages ·{' '}
                    {vaultCounts.contacts} contacts · {formatStorageBytes(vaultCounts.payloadBytes)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={backingUp}
                  onClick={() => handleInitiateBackup(false)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 cursor-pointer"
                >
                  <CloudUpload className="h-3.5 w-3.5" />
                  <span>{backingUp ? 'Uploading...' : 'Backup to Drive'}</span>
                </button>
                <button
                  type="button"
                  disabled={backingUp}
                  onClick={() => handleInitiateBackup(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-zinc-300 dark:border-slate-700 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-slate-200 hover:bg-zinc-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  <span>New Snapshot</span>
                </button>
              </div>
            </div>

            {driveError && (
              <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
                {driveError}
              </p>
            )}

            {loadingDrive ? (
              <div className="space-y-2" aria-busy="true">
                <div className="h-14 rounded-xl bg-zinc-100 dark:bg-slate-800/70 animate-pulse" />
                <div className="h-14 rounded-xl bg-zinc-100 dark:bg-slate-800/70 animate-pulse" />
              </div>
            ) : driveBackups.length === 0 ? (
              <p className="rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-[#080E1A] px-4 py-4 text-xs text-zinc-500 dark:text-slate-400">
                No Jarvis backups stored in Google Drive yet. Tap &ldquo;Backup to Drive&rdquo; to save your memories, chat archive, contacts, notes, and tasks safely.
              </p>
            ) : (
              <div className="divide-y divide-zinc-100 dark:divide-slate-800 rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50/70 dark:bg-[#080E1A]">
                {driveBackups.map((file) => (
                  <div
                    key={file.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-900 dark:text-sky-100 truncate">
                        {file.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-slate-400 tabular-nums">
                        {file.modifiedTime
                          ? new Date(file.modifiedTime).toLocaleString()
                          : 'Saved'}{' '}
                        · {formatStorageBytes(file.size)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePrepareRestore(file)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Restore</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({kind: 'delete_backup', file})
                        }
                        aria-label={`Delete ${file.name} from Google Drive`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* SECTION 2: GMAIL INBOX & COMPOSE */}
          <div className="rounded-2xl border border-zinc-200 dark:border-sky-500/20 bg-white dark:bg-[#0D1524] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 text-sky-500 shrink-0" />
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-sky-50">
                    Gmail Inbox
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-slate-400 tabular-nums">
                    {gmailProfile?.emailAddress || workspaceUser?.email}
                    {typeof gmailProfile?.messagesTotal === 'number'
                      ? ` · ${gmailProfile.messagesTotal.toLocaleString()} total messages`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setComposeOpen((v) => !v)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/10 px-3 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{composeOpen ? 'Hide Compose' : 'Compose Email'}</span>
              </button>
            </div>

            {gmailError && (
              <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
                {gmailError}
              </p>
            )}

            {/* Compose Email Form (Gated by Explicit Confirmation Modal) */}
            {composeOpen && (
              <form
                onSubmit={handlePrepareSendEmail}
                className="space-y-3 rounded-xl border border-sky-500/25 bg-zinc-50 dark:bg-[#080E1A] p-4"
              >
                <input
                  type="email"
                  required
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder="Recipient email (e.g. colleague@gmail.com)"
                  aria-label="Recipient email address"
                  className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-slate-700 bg-white dark:bg-[#0D1524] px-3.5 text-xs text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:border-sky-500 focus:outline-none"
                />
                <input
                  type="text"
                  required
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  placeholder="Subject"
                  aria-label="Email subject"
                  className="w-full min-h-[42px] rounded-xl border border-zinc-300 dark:border-slate-700 bg-white dark:bg-[#0D1524] px-3.5 text-xs text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:border-sky-500 focus:outline-none"
                />
                <textarea
                  rows={3}
                  required
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  placeholder="Write your email message..."
                  aria-label="Email message body"
                  className="w-full rounded-xl border border-zinc-300 dark:border-slate-700 bg-white dark:bg-[#0D1524] p-3.5 text-xs text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:border-sky-500 focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setComposeOpen(false)}
                    className="min-h-[38px] rounded-xl border border-zinc-300 dark:border-slate-700 px-3.5 text-xs font-medium text-zinc-600 dark:text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-sky-500 px-4 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Review &amp; Send</span>
                  </button>
                </div>
              </form>
            )}

            {/* Gmail Search */}
            <form onSubmit={handleSearchGmail} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={emailQuery}
                  onChange={(e) => setEmailQuery(e.target.value)}
                  placeholder="Search Gmail (e.g. is:unread, from:boss, invoice)"
                  aria-label="Search Gmail messages"
                  className="w-full min-h-[42px] rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-[#080E1A] pl-9 pr-3 text-xs text-zinc-900 dark:text-slate-100 placeholder:text-zinc-400 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loadingGmail}
                className="min-h-[42px] shrink-0 rounded-xl border border-zinc-300 dark:border-slate-700 px-3.5 text-xs font-medium text-zinc-700 dark:text-slate-200 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Search
              </button>
            </form>

            {/* Real Gmail Messages List */}
            {loadingGmail ? (
              <div className="space-y-2" aria-busy="true">
                <div className="h-16 rounded-xl bg-zinc-100 dark:bg-slate-800/70 animate-pulse" />
                <div className="h-16 rounded-xl bg-zinc-100 dark:bg-slate-800/70 animate-pulse" />
                <div className="h-16 rounded-xl bg-zinc-100 dark:bg-slate-800/70 animate-pulse" />
              </div>
            ) : emails.length === 0 ? (
              <p className="rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-[#080E1A] px-4 py-4 text-xs text-zinc-500 dark:text-slate-400">
                No Gmail messages matched your query.
              </p>
            ) : (
              <div className="divide-y divide-zinc-100 dark:divide-slate-800 rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50/70 dark:bg-[#080E1A] max-h-80 overflow-y-auto">
                {emails.map((msg) => (
                  <div
                    key={msg.id}
                    className="flex items-start justify-between gap-3 px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p
                          className={`text-xs truncate ${
                            msg.unread
                              ? 'font-bold text-zinc-900 dark:text-sky-50'
                              : 'font-medium text-zinc-800 dark:text-slate-200'
                          }`}
                        >
                          {msg.subject}
                        </p>
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-slate-400 truncate">
                        {msg.from}
                      </p>
                      {msg.snippet && (
                        <p className="mt-1 text-[11px] leading-relaxed text-zinc-600 dark:text-slate-400 line-clamp-2">
                          {msg.snippet}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onSpeakText(
                          `Email from ${msg.from.replace(/<[^>]+>/g, '').trim()}. Subject: ${msg.subject}. ${msg.snippet}`
                        )
                      }
                      aria-label={`Read aloud email ${msg.subject}`}
                      title="Read Aloud via Jarvis"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-sky-500/15 hover:text-sky-400 cursor-pointer"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Mandatory Explicit Confirmation Dialog for Gmail Send & Drive Overwrite/Restore/Delete */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Google Workspace action"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-sky-500/35 bg-white dark:bg-[#0C1422] p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
                  <ShieldAlert className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-sky-50">
                  {pendingConfirm.kind === 'send_email'
                    ? 'Confirm Sending Email'
                    : pendingConfirm.kind === 'overwrite_backup'
                      ? 'Confirm Overwriting Drive Backup'
                      : pendingConfirm.kind === 'restore_backup'
                        ? 'Confirm Restoring Backup'
                        : 'Confirm Deleting Drive Backup'}
                </h3>
              </div>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setPendingConfirm(null)}
                aria-label="Cancel confirmation"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {pendingConfirm.kind === 'send_email' && (
              <div className="space-y-2 rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-[#080E1A] p-3.5 text-xs">
                <p className="text-zinc-600 dark:text-slate-300">
                  <span className="font-semibold">To:</span> {pendingConfirm.to}
                </p>
                <p className="text-zinc-600 dark:text-slate-300">
                  <span className="font-semibold">Subject:</span>{' '}
                  {pendingConfirm.subject}
                </p>
                <p className="pt-1 border-t border-zinc-200 dark:border-slate-800 text-zinc-700 dark:text-slate-200 whitespace-pre-wrap max-h-36 overflow-y-auto">
                  {pendingConfirm.body}
                </p>
              </div>
            )}

            {pendingConfirm.kind === 'overwrite_backup' && (
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-slate-300">
                This will update <strong>{pendingConfirm.existingFile.name}</strong> in your Google Drive with{' '}
                <strong>{pendingConfirm.bundle.stats.memoriesCount} memories</strong>,{' '}
                <strong>{pendingConfirm.bundle.stats.messagesCount} messages</strong>,{' '}
                <strong>{pendingConfirm.bundle.stats.contactsCount} contacts</strong>, and{' '}
                <strong>{pendingConfirm.bundle.stats.notesCount} notes</strong> (
                {formatStorageBytes(pendingConfirm.serializedSize)}).
              </p>
            )}

            {pendingConfirm.kind === 'restore_backup' && (
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-slate-300">
                Restoring <strong>{pendingConfirm.file.name}</strong> will replace your local Jarvis vault with{' '}
                <strong>{pendingConfirm.bundle.stats.memoriesCount} memories</strong>,{' '}
                <strong>{pendingConfirm.bundle.stats.messagesCount} messages</strong>,{' '}
                <strong>{pendingConfirm.bundle.stats.contactsCount} contacts</strong>, and{' '}
                <strong>{pendingConfirm.bundle.stats.notesCount} notes</strong>.
              </p>
            )}

            {pendingConfirm.kind === 'delete_backup' && (
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-slate-300">
                Permanently delete <strong>{pendingConfirm.file.name}</strong> from your Google Drive? Your local Jarvis memories will remain untouched.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setPendingConfirm(null)}
                className="min-h-[40px] rounded-xl border border-zinc-300 dark:border-slate-700 px-4 text-xs font-medium text-zinc-700 dark:text-slate-200 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={handleExecuteConfirmedAction}
                className={`min-h-[40px] rounded-xl px-4 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  pendingConfirm.kind === 'delete_backup'
                    ? 'bg-red-600 text-white hover:bg-red-500'
                    : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                }`}
              >
                {confirmBusy
                  ? 'Working...'
                  : pendingConfirm.kind === 'send_email'
                    ? 'Send Email Now'
                    : pendingConfirm.kind === 'overwrite_backup'
                      ? 'Update Drive Backup'
                      : pendingConfirm.kind === 'restore_backup'
                        ? 'Restore Vault Now'
                        : 'Delete Backup'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
