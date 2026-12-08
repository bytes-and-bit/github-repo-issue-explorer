# GitHub Repository & Issue Explorer

**Live Demo:** https://cute-stardust-093b36.netlify.app
**Tech Stack:** HTML5, CSS3, Vanilla JavaScript (`Fetch API`, `Async/Await`, `sessionStorage`), GitHub REST API


A responsive client-side dashboard for searching public GitHub repositories and inspecting open issues, built with resilient asynchronous error handling, debounced input, and session-level response caching.

## Key Engineering Features
- **Complete 4-State UI Management:** Explicitly renders animated loading skeletons, empty-result states, recoverable error banners with a **Retry** button, and populated data views.
- **Debounced Search & Request Deduplication:** Delays keystroke queries by `400ms` and uses sequence tokens (`repoRequestSeq`, `issueRequestSeq`) to prevent stale responses from overwriting newer searches.
- **Client-Side Session Caching:** Caches normalized search and issue payloads in `sessionStorage` to reduce redundant network requests and preserve quota.
- **Rate-Limit & Pull Request Filtering:** Detects HTTP `403`/`429` rate-limit headers with actionable user feedback and filters pull requests out of GitHub's `/issues` endpoint.

## API & Security Configuration
- **Zero Hardcoded Secrets:** Connects exclusively to public unauthenticated GitHub REST endpoints (`https://api.github.com/search/repositories` and `/repos/{owner}/{repo}/issues`). No API keys or private tokens are stored in client code.
- **Rate-Limit Awareness:** Unauthenticated requests are subject to GitHub's 60 requests/hour IP limit, mitigated by debouncing and session caching.

## Run Locally
1. Clone the repository:
   ```bash
   git clone [https://github.com/](https://github.com/)bytes-and-bit/github-repo-issue-explorer.git
