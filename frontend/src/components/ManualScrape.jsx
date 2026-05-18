import { useState, useEffect, useRef } from 'react';

export default function ManualScrape() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [jobs, setJobs] = useState(null);
  const [expandedJob, setExpandedJob] = useState(null);
  const [expandedReviews, setExpandedReviews] = useState(null);
  const pollRef = useRef(null);

  useEffect(() => {
    fetchJobs();
    return () => clearInterval(pollRef.current);
  }, []);

  async function fetchJobs() {
    try {
      const res = await fetch('/api/jobs');
      setJobs(await res.json());
    } catch {
      setJobs([]);
    }
  }

  async function handleScrape() {
    const trimmed = url.trim();
    if (!trimmed) return setError('Please enter a Shopify App Store URL');
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to start scraping');

      await fetchJobs();

      // Poll until job finishes
      pollRef.current = setInterval(async () => {
        const jr = await fetch(`/api/jobs/${data.jobId}`);
        const job = await jr.json();
        if (job.status === 'completed' || job.status === 'failed') {
          clearInterval(pollRef.current);
          setLoading(false);
          await fetchJobs();
        } else {
          await fetchJobs(); // refresh list to show running state
        }
      }, 2000);
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  async function expandJob(job) {
    if (expandedJob === job.id) {
      setExpandedJob(null);
      setExpandedReviews(null);
      return;
    }
    setExpandedJob(job.id);
    try {
      const res = await fetch(`/api/jobs/${job.id}`);
      const full = await res.json();
      setExpandedReviews(full.reviews || []);
    } catch {
      setExpandedReviews([]);
    }
  }

  function exportCSV(job) {
    if (!expandedReviews?.length) return;
    const headers = ['Reviewer Name', 'Star Rating', 'Review Date', 'Location', 'Usage Time', 'Review Content', 'Review Index', 'Total Reviews', 'App URL', 'App Slug', 'Scraped At'];
    const rows = expandedReviews.map(r => [
      csvCell(r.reviewerName),
      r.starRating ?? '',
      r.reviewDate ?? '',
      csvCell(r.location),
      csvCell(r.usageTime),
      csvCell(r.reviewContent),
      r.reviewIndex ?? '',
      r.totalReviews ?? '',
      csvCell(r.appUrl),
      csvCell(r.appSlug),
      r.scrapedAt ?? '',
    ]);
    const csv = [headers, ...rows].map(r => r.join(',')).join('\n');
    download(`reviews-${job.id.slice(0, 8)}.csv`, csv, 'text/csv');
  }

  function exportJSON(job) {
    if (!expandedReviews?.length) return;
    download(`reviews-${job.id.slice(0, 8)}.json`, JSON.stringify(expandedReviews, null, 2), 'application/json');
  }

  return (
    <>
      <div className="card">
        <div className="card-title">Configure Scraping</div>

        <div className="form-group">
          <label className="label">Shopify App URL</label>
          <input
            className="input"
            type="url"
            placeholder="https://apps.shopify.com/your-app"
            value={url}
            onChange={e => { setUrl(e.target.value); setError(''); }}
            onKeyDown={e => e.key === 'Enter' && !loading && handleScrape()}
          />
          <p className="input-hint">Enter the full URL of the Shopify app you want to scrape reviews from</p>
        </div>

        {error && <p className="error-msg">{error}</p>}

        <button className="btn-primary" onClick={handleScrape} disabled={loading}>
          {loading && <span className="spinner" />}
          {loading ? 'Scraping...' : 'Start Scraping'}
        </button>
      </div>

      <div className="card">
        <div className="card-header">
          <span className="card-title">Job History</span>
          <span className="card-subtitle">
            {jobs === null ? 'Loading...' : `${jobs.length} job${jobs.length !== 1 ? 's' : ''}`}
          </span>
        </div>

        {jobs === null && <p className="loading-text">Loading history...</p>}
        {jobs?.length === 0 && <p className="empty-state">No jobs yet. Start scraping to see history.</p>}

        {jobs?.map(job => (
          <div key={job.id} className="job-item">
            <div className="job-header">
              <span className="job-url">{job.url}</span>
              <span className={`badge badge-${job.status}`}>
                {job.status === 'running' && (
                  <span className="spinner spinner-dark" style={{ width: 10, height: 10, borderWidth: 1.5 }} />
                )}
                {job.status}
              </span>
            </div>

            <p className="job-meta">
              {new Date(job.createdAt).toLocaleString()}
              {job.status === 'completed' && ` · ${job.reviewCount} review${job.reviewCount !== 1 ? 's' : ''} scraped`}
              {job.status === 'failed' && ` · ${job.error}`}
            </p>

            {job.status === 'completed' && job.reviewCount > 0 && (
              <div className="job-actions">
                <button className="btn-sm" onClick={() => expandJob(job)}>
                  {expandedJob === job.id ? 'Hide reviews' : `View ${job.reviewCount} reviews`}
                </button>
                {expandedJob === job.id && expandedReviews?.length > 0 && (
                  <>
                    <button className="btn-sm" onClick={() => exportCSV(job)}>Export CSV</button>
                    <button className="btn-sm" onClick={() => exportJSON(job)}>Export JSON</button>
                  </>
                )}
              </div>
            )}

            {expandedJob === job.id && (
              <div>
                {expandedReviews === null && <p className="loading-text" style={{ padding: '12px 0' }}>Loading reviews...</p>}
                {expandedReviews?.length > 0 && (
                  <div className="reviews-wrap">
                    <table className="reviews-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Reviewer</th>
                          <th>Rating</th>
                          <th>Date</th>
                          <th>Location</th>
                          <th>Usage Time</th>
                          <th>Review</th>
                        </tr>
                      </thead>
                      <tbody>
                        {expandedReviews.map((r, i) => (
                          <tr key={i}>
                            <td>{r.reviewIndex}</td>
                            <td title={r.reviewerName}>{r.reviewerName || '—'}</td>
                            <td>{r.starRating ? '★'.repeat(r.starRating) : '—'}</td>
                            <td>{r.reviewDate || '—'}</td>
                            <td title={r.location}>{r.location || '—'}</td>
                            <td title={r.usageTime}>{r.usageTime || '—'}</td>
                            <td title={r.reviewContent}>{truncate(r.reviewContent, 80)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function csvCell(v) {
  if (!v) return '';
  return `"${String(v).replace(/"/g, '""')}"`;
}

function truncate(str, n) {
  if (!str) return '—';
  return str.length > n ? str.slice(0, n) + '…' : str;
}

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
