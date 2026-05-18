import { useState, useEffect } from 'react';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function RecurringScrape() {
  const [url, setUrl] = useState('');
  const [selectedDays, setSelectedDays] = useState(['Mon']);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [testLoading, setTestLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [agents, setAgents] = useState(null);

  useEffect(() => { fetchAgents(); }, []);

  async function fetchAgents() {
    try {
      const res = await fetch('/api/agents');
      setAgents(await res.json());
    } catch {
      setAgents([]);
    }
  }

  function toggleDay(day) {
    setSelectedDays(prev =>
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
    );
  }

  function clearMessages() { setError(''); setSuccess(''); }

  async function handleCreate() {
    clearMessages();
    if (!url.trim()) return setError('Please enter a Shopify App Store URL');
    if (!selectedDays.length) return setError('Select at least one day');
    if (!webhookUrl.trim()) return setError('Please enter a webhook URL');

    setLoading(true);
    try {
      const res = await fetch('/api/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim(), days: selectedDays, webhookUrl: webhookUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create agent');

      setSuccess('Agent created! It will run at 9 AM on selected days.');
      setUrl('');
      setWebhookUrl('');
      setSelectedDays(['Mon']);
      await fetchAgents();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleTestWebhook() {
    if (!webhookUrl.trim()) return setError('Please enter a webhook URL first');
    clearMessages();
    setTestLoading(true);
    try {
      const res = await fetch('/api/test-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl: webhookUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Webhook test failed');
      setSuccess('Test payload sent successfully!');
    } catch (err) {
      setError(err.message);
    } finally {
      setTestLoading(false);
    }
  }

  async function handleDelete(agentId) {
    try {
      const res = await fetch(`/api/agents/${agentId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      await fetchAgents();
    } catch {
      setError('Failed to delete agent');
    }
  }

  return (
    <>
      <div className="card">
        <div className="card-title">Create New Agent</div>

        <div className="form-group">
          <label className="label">Shopify App URL</label>
          <input
            className="input"
            type="url"
            placeholder="https://apps.shopify.com/your-app"
            value={url}
            onChange={e => { setUrl(e.target.value); clearMessages(); }}
          />
        </div>

        <div className="form-group">
          <label className="label">Run on</label>
          <div className="day-selector">
            {DAYS.map(day => (
              <button
                key={day}
                className={`day-btn ${selectedDays.includes(day) ? 'selected' : ''}`}
                onClick={() => { toggleDay(day); clearMessages(); }}
              >
                {day}
              </button>
            ))}
          </div>
        </div>

        <div className="form-group">
          <label className="label">Webhook URL</label>
          <div className="input-row">
            <input
              className="input"
              type="url"
              placeholder="https://api.clay.com/v1/webhook/..."
              value={webhookUrl}
              onChange={e => { setWebhookUrl(e.target.value); clearMessages(); }}
            />
            <button className="btn-secondary" onClick={handleTestWebhook} disabled={testLoading}>
              {testLoading ? 'Testing…' : 'Test'}
            </button>
          </div>
          <p className="input-hint">New reviews will be pushed to this webhook URL</p>
        </div>

        {error && <p className="error-msg">{error}</p>}
        {success && <p className="success-msg">{success}</p>}

        <button className="btn-primary" onClick={handleCreate} disabled={loading}>
          {loading && <span className="spinner" />}
          {loading ? 'Creating…' : 'Create Agent'}
        </button>
      </div>

      <div className="card">
        <div className="card-title">Active Agents</div>

        {agents === null && <p className="loading-text">Loading agents...</p>}
        {agents?.length === 0 && <p className="empty-state">No active agents. Create one above.</p>}

        {agents?.map(agent => (
          <div key={agent.id} className="agent-item">
            <div className="agent-header">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="agent-url">{agent.url}</div>
                <div className="agent-meta">
                  Runs on: {agent.days.join(', ')} at 9 AM
                  {' · '}Created {new Date(agent.createdAt).toLocaleDateString()}
                  {agent.lastRun && ` · Last run: ${new Date(agent.lastRun).toLocaleString()}`}
                </div>
                <div className="agent-meta" style={{ wordBreak: 'break-all' }}>
                  → {agent.webhookUrl}
                </div>
              </div>
              <button className="btn-danger-sm" onClick={() => handleDelete(agent.id)}>
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
