'use strict';

const DEFAULT_REPOSITORY = 'mac-handel999/Kemist';

async function getWorkflowRuns({ repository = process.env.GITHUB_REPOSITORY || DEFAULT_REPOSITORY, token = process.env.GITHUB_TOKEN, fetchImpl = fetch } = {}) {
  const [owner, repo] = String(repository).split('/');
  if (!owner || !repo || String(repository).split('/').length !== 2) {
    throw new Error('GITHUB_REPOSITORY must use the owner/repository format.');
  }

  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const api = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const runsResponse = await fetchImpl(`${api}/actions/runs?per_page=20`, { headers, signal: AbortSignal.timeout(15000) });
  if (!runsResponse.ok) throw new Error(`GitHub Actions API returned ${runsResponse.status}.`);
  const payload = await runsResponse.json();
  const runs = Array.isArray(payload.workflow_runs) ? payload.workflow_runs : [];

  const runsWithJobs = await Promise.all(runs.slice(0, 8).map(async (run) => {
    const jobsResponse = await fetchImpl(`${api}/actions/runs/${run.id}/jobs?per_page=100`, { headers, signal: AbortSignal.timeout(15000) });
    if (!jobsResponse.ok) throw new Error(`GitHub job status API returned ${jobsResponse.status} for run ${run.run_number}.`);
    const jobsPayload = await jobsResponse.json();
    const jobs = Array.isArray(jobsPayload.jobs) ? jobsPayload.jobs : [];
    return {
      id: run.id,
      runNumber: run.run_number,
      name: run.name,
      status: run.status,
      conclusion: run.conclusion,
      event: run.event,
      branch: run.head_branch,
      createdAt: run.created_at,
      updatedAt: run.updated_at,
      url: run.html_url,
      jobs: jobs.map((job) => ({
        name: job.name,
        status: job.status,
        conclusion: job.conclusion,
        url: job.html_url,
        failedSteps: (job.steps || [])
          .filter((step) => step.conclusion === 'failure')
          .map((step) => step.name),
      })),
    };
  }));

  return {
    repository: `${owner}/${repo}`,
    authenticated: Boolean(token),
    runs: runsWithJobs,
  };
}

module.exports = { DEFAULT_REPOSITORY, getWorkflowRuns };
