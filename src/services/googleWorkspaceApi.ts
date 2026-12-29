import {
  decodeGmailSnippet,
  encodeGmailMimeMessage,
  getGmailHeader,
  GmailHeader,
  GmailMessageSummary,
} from '../utils/workspaceHelpers';

export class WorkspaceAuthExpiredError extends Error {
  constructor(message = 'Google session expired. Please reconnect your Google account.') {
    super(message);
    this.name = 'WorkspaceAuthExpiredError';
  }
}

export interface GmailProfileInfo {
  emailAddress: string;
  messagesTotal?: number;
  threadsTotal?: number;
}

export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime: string;
  size: number;
}

async function workspaceFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, {...init, headers});
  if (res.status === 401) {
    throw new WorkspaceAuthExpiredError();
  }
  return res;
}

export async function fetchGmailProfile(
  accessToken: string
): Promise<GmailProfileInfo> {
  const res = await workspaceFetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/profile',
    accessToken
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      res.status === 403
        ? 'Gmail access permission was not granted. Please reconnect and allow Gmail access.'
        : `Could not load Gmail profile (${res.status}): ${errText.slice(0, 120)}`
    );
  }
  return (await res.json()) as GmailProfileInfo;
}

export async function listGmailMessages(
  accessToken: string,
  options?: {query?: string; maxResults?: number}
): Promise<GmailMessageSummary[]> {
  const maxResults = Math.min(Math.max(options?.maxResults ?? 10, 1), 25);
  const params = new URLSearchParams({maxResults: String(maxResults)});
  if (options?.query?.trim()) {
    params.set('q', options.query.trim());
  }

  const listRes = await workspaceFetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
    accessToken
  );
  if (!listRes.ok) {
    if (listRes.status === 403) {
      throw new Error(
        'Gmail read permission is required. Click Reconnect to grant Gmail access.'
      );
    }
    throw new Error(`Could not list Gmail messages (${listRes.status}).`);
  }

  const listJson = (await listRes.json()) as {
    messages?: Array<{id: string; threadId?: string}>;
  };
  const refs = listJson.messages || [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.map(async (ref): Promise<GmailMessageSummary | null> => {
      try {
        const msgRes = await workspaceFetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
          accessToken
        );
        if (!msgRes.ok) return null;
        const data = (await msgRes.json()) as {
          id: string;
          threadId?: string;
          snippet?: string;
          labelIds?: string[];
          payload?: {headers?: GmailHeader[]};
        };
        const headers = data.payload?.headers;
        return {
          id: data.id,
          threadId: data.threadId,
          from: getGmailHeader(headers, 'From') || 'Unknown sender',
          subject: getGmailHeader(headers, 'Subject') || '(No subject)',
          date: getGmailHeader(headers, 'Date'),
          snippet: decodeGmailSnippet(data.snippet || ''),
          unread: Array.isArray(data.labelIds)
            ? data.labelIds.includes('UNREAD')
            : false,
        };
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) throw err;
        return null;
      }
    })
  );

  return details.filter((m): m is GmailMessageSummary => m !== null);
}

export async function sendGmailMessage(
  accessToken: string,
  draft: {to: string; subject: string; body: string; from?: string}
): Promise<{id: string; threadId?: string}> {
  const raw = encodeGmailMimeMessage(draft);
  const res = await workspaceFetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    accessToken,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({raw}),
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      res.status === 403
        ? 'Gmail send permission is required. Please reconnect and allow sending emails.'
        : `Failed to send email (${res.status}): ${errText.slice(0, 140)}`
    );
  }
  return (await res.json()) as {id: string; threadId?: string};
}

export async function listJarvisDriveBackups(
  accessToken: string
): Promise<DriveBackupFile[]> {
  const q = "name contains 'jarvis-memory-backup' and trashed = false";
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,modifiedTime,size)',
    orderBy: 'modifiedTime desc',
    pageSize: '20',
  });
  const res = await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  if (!res.ok) {
    if (res.status === 403) {
      throw new Error(
        'Google Drive permission is required. Please reconnect and allow Drive access.'
      );
    }
    throw new Error(`Could not list Google Drive backups (${res.status}).`);
  }
  const data = (await res.json()) as {
    files?: Array<{id: string; name: string; modifiedTime?: string; size?: string}>;
  };
  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    modifiedTime: f.modifiedTime || '',
    size: Number(f.size || 0),
  }));
}

export async function uploadJarvisDriveBackup(
  accessToken: string,
  jsonContent: string,
  options?: {existingFileId?: string; fileName?: string}
): Promise<DriveBackupFile> {
  const fileName = options?.fileName || 'jarvis-memory-backup.json';
  const boundary = `jarvis_backup_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const metadata = options?.existingFileId
    ? {name: fileName, mimeType: 'application/json'}
    : {
        name: fileName,
        mimeType: 'application/json',
        description: 'Jarvis Personal AI Assistant Memory & Settings Backup',
      };

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonContent,
    `--${boundary}--`,
  ].join('\r\n');

  const url = options?.existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        options.existingFileId
      )}?uploadType=multipart&fields=id,name,modifiedTime,size`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size';

  const res = await workspaceFetch(url, accessToken, {
    method: options?.existingFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      res.status === 403
        ? 'Google Drive upload permission is required. Please reconnect your Google account.'
        : `Google Drive backup failed (${res.status}): ${errText.slice(0, 140)}`
    );
  }

  const data = (await res.json()) as {
    id: string;
    name: string;
    modifiedTime?: string;
    size?: string;
  };
  return {
    id: data.id,
    name: data.name,
    modifiedTime: data.modifiedTime || new Date().toISOString(),
    size: Number(data.size || new TextEncoder().encode(jsonContent).length),
  };
}

export async function downloadJarvisDriveBackup(
  accessToken: string,
  fileId: string
): Promise<string> {
  const res = await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
  if (!res.ok) {
    throw new Error(`Could not download backup from Drive (${res.status}).`);
  }
  return res.text();
}

export async function deleteJarvisDriveBackup(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    accessToken,
    {method: 'DELETE'}
  );
  if (!res.ok && res.status !== 204) {
    throw new Error(`Could not delete Drive backup (${res.status}).`);
  }
}
