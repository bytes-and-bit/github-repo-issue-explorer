const API_BASE = 'https://api.github.com';
const CACHE_PREFIX = 'gh_explorer_cache_v1:';
const DEBOUNCE_MS = 400;

const state = {
  query: 'react',
  repos: [],
  selectedRepo: null,
  issues: [],
  repoStatus: 'idle', // 'idle' | 'loading' | 'success' | 'empty' | 'error'
  repoError: '',
  issueStatus: 'idle',
  issueError: '',
};

let debounceTimerId = null;
let repoRequestSeq = 0;
let issueRequestSeq = 0;

const els = {
  searchForm: document.getElementById('searchForm'),
  repoQuery: document.getElementById('repoQuery'),
  cacheStatus: document.getElementById('cacheStatus'),
  clearCacheBtn: document.getElementById('clearCacheBtn'),
  repoCountBadge: document.getElementById('repoCountBadge'),
  issueCountBadge: document.getElementById('issueCountBadge'),
  issuesHeading: document.getElementById('issuesHeading'),
  repoStateContainer: document.getElementById('repoStateContainer'),
  issueStateContainer: document.getElementById('issueStateContainer'),
};

function readCache(cacheKey) {
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

function writeCache(cacheKey, data) {
  try {
    sessionStorage.setItem(
      CACHE_PREFIX + cacheKey,
      JSON.stringify({ savedAt: Date.now(), data })
    );
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function clearAllCache() {
  try {
    const keysToRemove = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith(CACHE_PREFIX)) keysToRemove.push(key);
    }
    keysToRemove.forEach((k) => sessionStorage.removeItem(k));
    els.cacheStatus.textContent = 'Cache: Cleared session entries';
  } catch {
    els.cacheStatus.textContent = 'Cache: Unable to clear storage';
  }
}

async function fetchGitHubJson(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json' },
  });

  if (!response.ok) {
    if (response.status === 403 || response.status === 429) {
      const remaining = response.headers.get('X-RateLimit-Remaining');
      throw new Error(
        remaining === '0'
          ? 'GitHub unauthenticated API rate limit reached (60 req/hr). Wait or use cached queries.'
          : `GitHub API rate-limited or forbidden (HTTP ${response.status}).`
      );
    }
    throw new Error(`Request failed with status ${response.status} (${response.statusText || 'Error'}).`);
  }

  return response.json();
}

function renderSkeletons(container, count = 4) {
  container.textContent = '';
  const stack = document.createElement('div');
  stack.className = 'skeleton-stack';
  stack.setAttribute('aria-label', 'Loading content');

  for (let i = 0; i < count; i += 1) {
    const line = document.createElement('div');
    line.className = 'skeleton-line';
    stack.appendChild(line);
  }
  container.appendChild(stack);
}

function renderStateMessage(container, { title, copy, isError = false, onRetry = null }) {
  container.textContent = '';
  const box = document.createElement('div');
  box.className = isError ? 'state-box error' : 'state-box';

  const heading = document.createElement('p');
  heading.className = 'state-title';
  heading.textContent = title;

  const desc = document.createElement('p');
  desc.className = 'state-copy';
  desc.textContent = copy;

  box.append(heading, desc);

  if (typeof onRetry === 'function') {
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn retry';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', onRetry);
    box.appendChild(retryBtn);
  }

  container.appendChild(box);
}

function renderRepos() {
  els.repoCountBadge.textContent = String(state.repos.length);

  if (state.repoStatus === 'loading') {
    renderSkeletons(els.repoStateContainer, 4);
    return;
  }

  if (state.repoStatus === 'error') {
    renderStateMessage(els.repoStateContainer, {
      title: 'Could not load repositories',
      copy: state.repoError || 'Network or API error occurred.',
      isError: true,
      onRetry: () => searchRepositories(state.query, { bypassCache: true }),
    });
    return;
  }

  if (state.repoStatus === 'empty' || state.repos.length === 0) {
    renderStateMessage(els.repoStateContainer, {
      title: 'No matching repositories',
      copy: `No public repositories matched "${state.query}". Try another keyword.`,
    });
    return;
  }

  els.repoStateContainer.textContent = '';
  const list = document.createElement('ul');
  list.className = 'card-list';

  state.repos.forEach((repo) => {
    const li = document.createElement('li');
    const isSelected = state.selectedRepo && state.selectedRepo.full_name === repo.full_name;
    li.className = isSelected ? 'repo-card active' : 'repo-card';

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'repo-btn';
    selectBtn.textContent = repo.full_name;
    selectBtn.addEventListener('click', () => {
      state.selectedRepo = repo;
      renderRepos();
      loadIssuesForRepo(repo.full_name);
    });

    const desc = document.createElement('p');
    desc.className = 'repo-desc';
    desc.textContent = repo.description || 'No repository description provided.';

    const stats = document.createElement('div');
    stats.className = 'repo-stats';

    const stars = document.createElement('span');
    stars.textContent = `★ ${(repo.stargazers_count ?? 0).toLocaleString()}`;

    const lang = document.createElement('span');
    lang.textContent = repo.language || 'Unknown';

    const forks = document.createElement('span');
    forks.textContent = `Forks: ${(repo.forks_count ?? 0).toLocaleString()}`;

    stats.append(stars, lang, forks);
    li.append(selectBtn, desc, stats);
    list.appendChild(li);
  });

  els.repoStateContainer.appendChild(list);
}

function renderIssues() {
  els.issueCountBadge.textContent = String(state.issues.length);
  els.issuesHeading.textContent = state.selectedRepo
    ? `Open Issues — ${state.selectedRepo.full_name}`
    : 'Open Issues';

  if (state.issueStatus === 'loading') {
    renderSkeletons(els.issueStateContainer, 3);
    return;
  }

  if (state.issueStatus === 'error') {
    renderStateMessage(els.issueStateContainer, {
      title: 'Could not load issues',
      copy: state.issueError || 'Unable to fetch repository issues.',
      isError: true,
      onRetry: () => {
        if (state.selectedRepo) {
          loadIssuesForRepo(state.selectedRepo.full_name, { bypassCache: true });
        }
      },
    });
    return;
  }

  if (!state.selectedRepo || state.issueStatus === 'empty' || state.issues.length === 0) {
    renderStateMessage(els.issueStateContainer, {
      title: 'No open issues found',
      copy: state.selectedRepo
        ? `${state.selectedRepo.full_name} currently has no standalone open issues in this view.`
        : 'Select a repository to inspect its open issues.',
    });
    return;
  }

  els.issueStateContainer.textContent = '';
  const list = document.createElement('ul');
  list.className = 'card-list';

  state.issues.forEach((issue) => {
    const li = document.createElement('li');
    li.className = 'issue-card';

    const title = document.createElement('p');
    title.className = 'issue-title';

    const link = document.createElement('a');
    link.href = issue.html_url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `#${issue.number} — ${issue.title}`;

    title.appendChild(link);

    const meta = document.createElement('p');
    meta.className = 'issue-meta';
    const author = issue.user?.login || 'unknown';
    const comments = issue.comments ?? 0;
    meta.textContent = `Opened by @${author} • ${comments} comment(s)`;

    li.append(title, meta);
    list.appendChild(li);
  });

  els.issueStateContainer.appendChild(list);
}

async function loadIssuesForRepo(fullName, { bypassCache = false } = {}) {
  const reqId = ++issueRequestSeq;
  const cacheKey = `issues:${fullName.toLowerCase()}`;

  if (!bypassCache) {
    const cachedIssues = readCache(cacheKey);
    if (Array.isArray(cachedIssues)) {
      if (reqId !== issueRequestSeq) return;
      state.issues = cachedIssues;
      state.issueStatus = cachedIssues.length > 0 ? 'success' : 'empty';
      state.issueError = '';
      els.cacheStatus.textContent = `Cache: Hit for issues (${fullName})`;
      renderIssues();
      return;
    }
  }

  state.issueStatus = 'loading';
  state.issueError = '';
  renderIssues();

  try {
    const url = `${API_BASE}/repos/${fullName}/issues?state=open&per_page=8`;
    const data = await fetchGitHubJson(url);
    if (reqId !== issueRequestSeq) return;

    // GitHub's /issues endpoint includes pull requests unless filtered out
    const pureIssues = Array.isArray(data) ? data.filter((item) => !item.pull_request) : [];
    writeCache(cacheKey, pureIssues);

    state.issues = pureIssues;
    state.issueStatus = pureIssues.length > 0 ? 'success' : 'empty';
    els.cacheStatus.textContent = `Cache: Stored issues (${fullName})`;
  } catch (err) {
    if (reqId !== issueRequestSeq) return;
    state.issues = [];
    state.issueStatus = 'error';
    state.issueError = err instanceof Error ? err.message : 'Unexpected error loading issues.';
  }

  renderIssues();
}

async function searchRepositories(rawQuery, { bypassCache = false } = {}) {
  const trimmed = rawQuery.trim();
  state.query = trimmed;

  if (!trimmed) {
    state.repos = [];
    state.selectedRepo = null;
    state.issues = [];
    state.repoStatus = 'empty';
    state.issueStatus = 'empty';
    renderRepos();
    renderIssues();
    return;
  }

  const reqId = ++repoRequestSeq;
  const normalizedKey = `repos:${trimmed.toLowerCase()}`;

  if (!bypassCache) {
    const cachedRepos = readCache(normalizedKey);
    if (Array.isArray(cachedRepos)) {
      if (reqId !== repoRequestSeq) return;
      state.repos = cachedRepos;
      state.repoStatus = cachedRepos.length > 0 ? 'success' : 'empty';
      state.repoError = '';
      state.selectedRepo = cachedRepos[0] || null;
      els.cacheStatus.textContent = `Cache: Hit for "${trimmed}"`;
      renderRepos();

      if (state.selectedRepo) {
        await loadIssuesForRepo(state.selectedRepo.full_name);
      } else {
        state.issues = [];
        state.issueStatus = 'empty';
        renderIssues();
      }
      return;
    }
  }

  state.repoStatus = 'loading';
  state.repoError = '';
  state.issueStatus = 'loading';
  renderRepos();
  renderIssues();

  try {
    const url = `${API_BASE}/search/repositories?q=${encodeURIComponent(trimmed)}&per_page=6`;
    const payload = await fetchGitHubJson(url);
    if (reqId !== repoRequestSeq) return;

    const items = Array.isArray(payload.items) ? payload.items : [];
    writeCache(normalizedKey, items);

    state.repos = items;
    state.repoStatus = items.length > 0 ? 'success' : 'empty';
    state.selectedRepo = items[0] || null;
    els.cacheStatus.textContent = `Cache: Stored "${trimmed}"`;
    renderRepos();

    if (state.selectedRepo) {
      await loadIssuesForRepo(state.selectedRepo.full_name);
    } else {
      state.issues = [];
      state.issueStatus = 'empty';
      renderIssues();
    }
  } catch (err) {
    if (reqId !== repoRequestSeq) return;
    state.repos = [];
    state.selectedRepo = null;
    state.issues = [];
    state.repoStatus = 'error';
    state.issueStatus = 'empty';
    state.repoError = err instanceof Error ? err.message : 'Unexpected network error.';
    renderRepos();
    renderIssues();
  }
}

els.repoQuery.addEventListener('input', (event) => {
  const value = event.target.value;
  window.clearTimeout(debounceTimerId);
  debounceTimerId = window.setTimeout(() => {
    searchRepositories(value);
  }, DEBOUNCE_MS);
});

els.searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  window.clearTimeout(debounceTimerId);
  searchRepositories(els.repoQuery.value);
});

els.clearCacheBtn.addEventListener('click', () => {
  clearAllCache();
});

els.repoQuery.value = state.query;
searchRepositories(state.query);
