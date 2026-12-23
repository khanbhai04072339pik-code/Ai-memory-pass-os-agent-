export interface AppBuilderServerStatus {
  githubConfigured: boolean;
  defaultRepo: string;
  defaultBranch: string;
  defaultWorkflow: string;
  tokenSource: 'server_env' | 'none';
}

export interface GitHubPushParams {
  repoFullName: string;
  branchName: string;
  commitMessage: string;
  projectName: string;
  builderPlatform: string;
  targetPlatform: string;
  appPromptSpec: string;
  workflowName: string;
}

export interface GitHubPushResult {
  ok: boolean;
  needsGitHubConfig?: boolean;
  commitSha?: string;
  commitUrl?: string;
  repoUrl?: string;
  pushedFiles?: string[];
  error?: string;
}

export interface GitHubWorkflowTriggerParams {
  repoFullName: string;
  branchName: string;
  workflowName: string;
  apiBaseUrl?: string;
}

export interface GitHubWorkflowTriggerResult {
  ok: boolean;
  needsGitHubConfig?: boolean;
  workflowRunId?: number;
  workflowRunUrl?: string;
  workflowRunStatus?: string;
  workflowConclusion?: string;
  apkArtifactUrl?: string;
  liveOnlineUrl?: string;
  error?: string;
}

const REPO_NAME_RE = /^[a-zA-Z0-9._-]{1,80}\/[a-zA-Z0-9._-]{1,100}$/;
const BRANCH_NAME_RE = /^[a-zA-Z0-9._/-]{1,80}$/;
const WORKFLOW_FILE_RE = /^[a-zA-Z0-9._-]{1,100}\.ya?ml$/i;

function getGitHubPatFromEnv(): string {
  return (process.env.GITHUB_PAT || '').trim();
}

export function getAppBuilderServerStatus(): AppBuilderServerStatus {
  const pat = getGitHubPatFromEnv();
  const owner = (process.env.GITHUB_DEFAULT_OWNER || '').trim();
  const repo = (process.env.GITHUB_DEFAULT_REPO || '').trim();
  const defaultRepo =
    owner && repo && REPO_NAME_RE.test(`${owner}/${repo}`) ? `${owner}/${repo}` : '';
  return {
    githubConfigured: Boolean(pat),
    defaultRepo,
    defaultBranch: 'main',
    defaultWorkflow: 'build-android-apk.yml',
    tokenSource: pat ? 'server_env' : 'none',
  };
}

function validateRepoAndBranch(repoFullName: string, branchName: string): {
  ok: boolean;
  owner?: string;
  repo?: string;
  branch?: string;
  error?: string;
} {
  const cleanRepo = repoFullName.trim();
  const cleanBranch = branchName.trim() || 'main';
  if (!REPO_NAME_RE.test(cleanRepo) || cleanRepo.includes('..')) {
    return {
      ok: false,
      error: 'सही GitHub रिपॉजिटरी नाम दर्ज करें (उदाहरण: username/my-app-repo)।',
    };
  }
  if (!BRANCH_NAME_RE.test(cleanBranch) || cleanBranch.includes('..')) {
    return {
      ok: false,
      error: 'सही GitHub ब्रांच नाम दर्ज करें (उदाहरण: main)।',
    };
  }
  const [owner, repo] = cleanRepo.split('/');
  return { ok: true, owner, repo, branch: cleanBranch };
}

function toProjectSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || `app-${Date.now()}`;
}

async function fetchGitHubJson<T = unknown>(
  url: string,
  pat: string,
  options: {
    method?: 'GET' | 'PUT' | 'POST';
    body?: Record<string, unknown>;
    timeoutMs?: number;
  } = {}
): Promise<{ status: number; ok: boolean; data: T | null; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 4200);
  try {
    const resp = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        Authorization: `Bearer ${pat}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'AI-Memory-Pass-AppBuilder/1.0',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const rawText = await resp.text().catch(() => '');
    let data: T | null = null;
    if (rawText.trim()) {
      try {
        data = JSON.parse(rawText) as T;
      } catch {
        data = null;
      }
    }
    return { status: resp.status, ok: resp.ok, data, rawText };
  } finally {
    clearTimeout(timer);
  }
}

async function upsertGitHubRepoFile(params: {
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
  contentText: string;
  commitMessage: string;
  pat: string;
}): Promise<{
  ok: boolean;
  commitSha?: string;
  commitUrl?: string;
  error?: string;
}> {
  const encodedPath = params.filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const baseUrl = `https://api.github.com/repos/${encodeURIComponent(
    params.owner
  )}/${encodeURIComponent(params.repo)}/contents/${encodedPath}`;

  let existingSha: string | undefined;
  const existingResp = await fetchGitHubJson<{ sha?: string }>(
    `${baseUrl}?ref=${encodeURIComponent(params.branch)}`,
    params.pat,
    { method: 'GET', timeoutMs: 3500 }
  );
  if (existingResp.ok && existingResp.data?.sha) {
    existingSha = existingResp.data.sha;
  }

  const putBody: Record<string, unknown> = {
    message: params.commitMessage.slice(0, 200),
    content: Buffer.from(params.contentText, 'utf8').toString('base64'),
    branch: params.branch,
  };
  if (existingSha) {
    putBody.sha = existingSha;
  }

  const putResp = await fetchGitHubJson<{
    commit?: { sha?: string; html_url?: string };
    message?: string;
  }>(baseUrl, params.pat, {
    method: 'PUT',
    body: putBody,
    timeoutMs: 4200,
  });

  if (!putResp.ok) {
    const ghMsg = putResp.data?.message || `GitHub HTTP ${putResp.status}`;
    return { ok: false, error: ghMsg };
  }

  return {
    ok: true,
    commitSha: putResp.data?.commit?.sha,
    commitUrl: putResp.data?.commit?.html_url,
  };
}

export async function pushAppSpecToGitHub(
  params: GitHubPushParams
): Promise<GitHubPushResult> {
  const pat = getGitHubPatFromEnv();
  if (!pat) {
    return {
      ok: false,
      needsGitHubConfig: true,
      error:
        'सर्वर पर GITHUB_PAT सेट नहीं है। कृपया सर्वर एनवायरनमेंट में GITHUB_PAT (repo + workflow स्कोप के साथ) जोड़ें।',
    };
  }

  const validated = validateRepoAndBranch(params.repoFullName, params.branchName);
  if (!validated.ok || !validated.owner || !validated.repo || !validated.branch) {
    return { ok: false, error: validated.error };
  }

  const slug = toProjectSlug(params.projectName);
  const specPath = `apps/${slug}/APP_SPEC.md`;
  const manifestPath = `.ai-memory-pass/pipelines/${slug}.json`;

  const specMarkdown = `# ${params.projectName}

- **Builder Platform:** ${params.builderPlatform}
- **Target Platform:** ${params.targetPlatform}
- **Repository:** ${validated.owner}/${validated.repo}
- **Branch:** ${validated.branch}
- **APK Workflow:** ${params.workflowName}
- **Approved At:** ${new Date().toISOString()}

## App Specification & Builder Prompt

${params.appPromptSpec}
`;

  const manifestJson = JSON.stringify(
    {
      projectName: params.projectName,
      slug,
      builderPlatform: params.builderPlatform,
      targetPlatform: params.targetPlatform,
      repoFullName: `${validated.owner}/${validated.repo}`,
      branchName: validated.branch,
      workflowName: params.workflowName,
      approvedAt: new Date().toISOString(),
    },
    null,
    2
  );

  try {
    const specCommit = await upsertGitHubRepoFile({
      owner: validated.owner,
      repo: validated.repo,
      branch: validated.branch,
      filePath: specPath,
      contentText: specMarkdown,
      commitMessage: params.commitMessage || `feat(${slug}): add approved app spec`,
      pat,
    });
    if (!specCommit.ok) {
      return {
        ok: false,
        error: `GitHub पुश विफल: ${specCommit.error}`,
      };
    }

    const manifestCommit = await upsertGitHubRepoFile({
      owner: validated.owner,
      repo: validated.repo,
      branch: validated.branch,
      filePath: manifestPath,
      contentText: manifestJson,
      commitMessage: `${params.commitMessage || `feat(${slug}): add pipeline manifest`} [manifest]`,
      pat,
    });

    const finalSha = manifestCommit.commitSha || specCommit.commitSha || '';
    const finalUrl =
      manifestCommit.commitUrl ||
      specCommit.commitUrl ||
      `https://github.com/${validated.owner}/${validated.repo}/tree/${encodeURIComponent(
        validated.branch
      )}`;

    return {
      ok: true,
      commitSha: finalSha,
      commitUrl: finalUrl,
      repoUrl: `https://github.com/${validated.owner}/${validated.repo}/tree/${encodeURIComponent(
        validated.branch
      )}`,
      pushedFiles: manifestCommit.ok ? [specPath, manifestPath] : [specPath],
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'GitHub API अनुरोध टाइमआउट (4.2s) हो गया। कृपया पुनः प्रयास करें।'
        : err instanceof Error
          ? err.message
          : 'GitHub push failed.';
    return { ok: false, error: msg };
  }
}

export async function triggerGitHubApkWorkflow(
  params: GitHubWorkflowTriggerParams
): Promise<GitHubWorkflowTriggerResult> {
  const pat = getGitHubPatFromEnv();
  if (!pat) {
    return {
      ok: false,
      needsGitHubConfig: true,
      error:
        'सर्वर पर GITHUB_PAT सेट नहीं है। कृपया GitHub Actions चलाने के लिए GITHUB_PAT (actions/workflow स्कोप) सेट करें।',
    };
  }

  const validated = validateRepoAndBranch(params.repoFullName, params.branchName);
  if (!validated.ok || !validated.owner || !validated.repo || !validated.branch) {
    return { ok: false, error: validated.error };
  }

  const cleanWorkflow = params.workflowName.trim() || 'build-android-apk.yml';
  if (!WORKFLOW_FILE_RE.test(cleanWorkflow) || cleanWorkflow.includes('..')) {
    return {
      ok: false,
      error: 'सही GitHub Actions वर्कफ़्लो फ़ाइल नाम दें (जैसे build-android-apk.yml)।',
    };
  }

  const dispatchUrl = `https://api.github.com/repos/${encodeURIComponent(
    validated.owner
  )}/${encodeURIComponent(
    validated.repo
  )}/actions/workflows/${encodeURIComponent(cleanWorkflow)}/dispatches`;

  try {
    const payload: Record<string, unknown> = { ref: validated.branch };
    if (params.apiBaseUrl && /^https:\/\//i.test(params.apiBaseUrl)) {
      payload.inputs = { api_base_url: params.apiBaseUrl.slice(0, 240) };
    }

    let dispatchResp = await fetchGitHubJson<{ message?: string }>(dispatchUrl, pat, {
      method: 'POST',
      body: payload,
      timeoutMs: 4200,
    });

    if (
      dispatchResp.status === 422 &&
      payload.inputs &&
      (dispatchResp.data?.message || '').toLowerCase().includes('unexpected inputs')
    ) {
      dispatchResp = await fetchGitHubJson<{ message?: string }>(dispatchUrl, pat, {
        method: 'POST',
        body: { ref: validated.branch },
        timeoutMs: 4200,
      });
    }

    if (!dispatchResp.ok) {
      return {
        ok: false,
        error: `GitHub Actions ट्रिगर विफल (${dispatchResp.status}): ${
          dispatchResp.data?.message || 'वर्कफ़्लो फ़ाइल या ब्रांच की जाँच करें।'
        }`,
      };
    }

    // Brief pause so GitHub indexes the newly dispatched run
    await new Promise((r) => setTimeout(r, 900));

    const runsUrl = `https://api.github.com/repos/${encodeURIComponent(
      validated.owner
    )}/${encodeURIComponent(
      validated.repo
    )}/actions/workflows/${encodeURIComponent(
      cleanWorkflow
    )}/runs?branch=${encodeURIComponent(validated.branch)}&per_page=3`;

    const runsResp = await fetchGitHubJson<{
      workflow_runs?: Array<{
        id: number;
        html_url?: string;
        status?: string;
        conclusion?: string | null;
      }>;
    }>(runsUrl, pat, { method: 'GET', timeoutMs: 3500 });

    const latestRun = runsResp.ok ? runsResp.data?.workflow_runs?.[0] : undefined;
    const actionsTabUrl = `https://github.com/${validated.owner}/${validated.repo}/actions/workflows/${encodeURIComponent(
      cleanWorkflow
    )}`;

    return {
      ok: true,
      workflowRunId: latestRun?.id,
      workflowRunUrl: latestRun?.html_url || actionsTabUrl,
      workflowRunStatus: latestRun?.status || 'queued',
      workflowConclusion: latestRun?.conclusion || undefined,
      apkArtifactUrl: latestRun?.html_url || actionsTabUrl,
      liveOnlineUrl: `https://github.com/${validated.owner}/${validated.repo}/releases`,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'GitHub Actions अनुरोध टाइमआउट हो गया। कृपया पुनः प्रयास करें।'
        : err instanceof Error
          ? err.message
          : 'Failed to trigger APK workflow.';
    return { ok: false, error: msg };
  }
}

export async function fetchGitHubWorkflowRunStatus(params: {
  repoFullName: string;
  runId: number;
}): Promise<GitHubWorkflowTriggerResult> {
  const pat = getGitHubPatFromEnv();
  if (!pat) {
    return {
      ok: false,
      needsGitHubConfig: true,
      error: 'सर्वर पर GITHUB_PAT सेट नहीं है।',
    };
  }

  const validated = validateRepoAndBranch(params.repoFullName, 'main');
  if (!validated.ok || !validated.owner || !validated.repo) {
    return { ok: false, error: validated.error };
  }
  if (!Number.isFinite(params.runId) || params.runId <= 0) {
    return { ok: false, error: 'Invalid workflow run ID.' };
  }

  const runUrl = `https://api.github.com/repos/${encodeURIComponent(
    validated.owner
  )}/${encodeURIComponent(validated.repo)}/actions/runs/${Math.round(params.runId)}`;

  try {
    const runResp = await fetchGitHubJson<{
      id?: number;
      html_url?: string;
      status?: string;
      conclusion?: string | null;
      message?: string;
    }>(runUrl, pat, { method: 'GET', timeoutMs: 3800 });

    if (!runResp.ok || !runResp.data) {
      return {
        ok: false,
        error: runResp.data?.message || `GitHub HTTP ${runResp.status}`,
      };
    }

    let artifactUrl = runResp.data.html_url;
    const artifactsResp = await fetchGitHubJson<{
      artifacts?: Array<{ id: number; name?: string; archive_download_url?: string }>;
    }>(`${runUrl}/artifacts`, pat, { method: 'GET', timeoutMs: 3200 });

    if (artifactsResp.ok && artifactsResp.data?.artifacts?.length) {
      const apkArtifact =
        artifactsResp.data.artifacts.find((a) =>
          (a.name || '').toLowerCase().includes('apk')
        ) || artifactsResp.data.artifacts[0];
      if (apkArtifact && runResp.data.html_url) {
        artifactUrl = `${runResp.data.html_url}#artifacts`;
      }
    }

    return {
      ok: true,
      workflowRunId: runResp.data.id,
      workflowRunUrl: runResp.data.html_url,
      workflowRunStatus: runResp.data.status || 'queued',
      workflowConclusion: runResp.data.conclusion || undefined,
      apkArtifactUrl: artifactUrl,
      liveOnlineUrl: `https://github.com/${validated.owner}/${validated.repo}/releases`,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'GitHub स्टेटस चेक टाइमआउट हो गया।'
        : err instanceof Error
          ? err.message
          : 'Failed to fetch run status.';
    return { ok: false, error: msg };
  }
}
