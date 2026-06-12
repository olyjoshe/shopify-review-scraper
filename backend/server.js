const express = require('express');
const cors = require('cors');
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { v4: uuidv4 } = require('uuid');
const { scrapeReviews } = require('./scraper');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const JOBS_FILE = path.join(DATA_DIR, 'jobs.json');
const AGENTS_FILE = path.join(DATA_DIR, 'agents.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(JOBS_FILE)) fs.writeFileSync(JOBS_FILE, '[]');
if (!fs.existsSync(AGENTS_FILE)) fs.writeFileSync(AGENTS_FILE, '[]');

function readJSON(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')); } catch { return []; }
}

function writeJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

// POST /api/scrape — starts a scrape job, returns jobId immediately
app.post('/api/scrape', async (req, res) => {
  const { url } = req.body;
  if (!url || !url.includes('apps.shopify.com')) {
    return res.status(400).json({ error: 'Please provide a valid Shopify App Store URL (https://apps.shopify.com/...)' });
  }

  const jobId = uuidv4();
  const job = {
    id: jobId,
    url,
    status: 'running',
    createdAt: new Date().toISOString(),
    completedAt: null,
    reviews: [],
    reviewCount: 0,
    error: null,
  };

  const jobs = readJSON(JOBS_FILE);
  jobs.unshift(job);
  writeJSON(JOBS_FILE, jobs);

  res.json({ jobId, status: 'started' });

  scrapeReviews(url)
    .then(reviews => {
      const jobs = readJSON(JOBS_FILE);
      const idx = jobs.findIndex(j => j.id === jobId);
      if (idx !== -1) {
        jobs[idx].status = 'completed';
        jobs[idx].reviews = reviews;
        jobs[idx].reviewCount = reviews.length;
        jobs[idx].completedAt = new Date().toISOString();
        writeJSON(JOBS_FILE, jobs);
      }
    })
    .catch(err => {
      const jobs = readJSON(JOBS_FILE);
      const idx = jobs.findIndex(j => j.id === jobId);
      if (idx !== -1) {
        jobs[idx].status = 'failed';
        jobs[idx].error = err.message;
        jobs[idx].completedAt = new Date().toISOString();
        writeJSON(JOBS_FILE, jobs);
      }
    });
});

// GET /api/jobs
app.get('/api/jobs', (req, res) => {
  const jobs = readJSON(JOBS_FILE).map(j => ({
    ...j,
    reviews: undefined, // strip reviews from list to keep payload small
  }));
  res.json(jobs);
});

// GET /api/jobs/:id — includes full reviews array
app.get('/api/jobs/:id', (req, res) => {
  const job = readJSON(JOBS_FILE).find(j => j.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

// POST /api/agents
app.post('/api/agents', (req, res) => {
  const { url, days, webhookUrl } = req.body;
  if (!url || !days?.length || !webhookUrl) {
    return res.status(400).json({ error: 'URL, days, and webhookUrl are required' });
  }

  const agent = {
    id: uuidv4(),
    url,
    days,
    webhookUrl,
    status: 'active',
    createdAt: new Date().toISOString(),
    lastRun: null,
  };

  const agents = readJSON(AGENTS_FILE);
  agents.push(agent);
  writeJSON(AGENTS_FILE, agents);

  scheduleAgent(agent);
  res.json(agent);
});

// GET /api/agents
app.get('/api/agents', (req, res) => res.json(readJSON(AGENTS_FILE)));

// DELETE /api/agents/:id
app.delete('/api/agents/:id', (req, res) => {
  const agents = readJSON(AGENTS_FILE);
  const idx = agents.findIndex(a => a.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Agent not found' });

  if (activeCrons[req.params.id]) {
    activeCrons[req.params.id].stop();
    delete activeCrons[req.params.id];
  }

  agents.splice(idx, 1);
  writeJSON(AGENTS_FILE, agents);
  res.json({ success: true });
});

// POST /api/test-webhook
app.post('/api/test-webhook', async (req, res) => {
  const { webhookUrl } = req.body;
  if (!webhookUrl) return res.status(400).json({ error: 'webhookUrl is required' });

  try {
    await axios.post(webhookUrl, {
      test: true,
      message: 'Test webhook from Shopify Review Scraper',
      timestamp: new Date().toISOString(),
    }, { timeout: 8000 });
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: `Webhook test failed: ${err.message}` });
  }
});

// Cron scheduling
const activeCrons = {};
const DAY_MAP = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function scheduleAgent(agent) {
  const cronDays = agent.days.map(d => DAY_MAP[d] ?? d).join(',');
  const cronExpr = `0 9 * * ${cronDays}`; // 9 AM on selected days

  if (!cron.validate(cronExpr)) {
    console.warn(`Invalid cron expression for agent ${agent.id}: ${cronExpr}`);
    return;
  }

  const task = cron.schedule(cronExpr, async () => {
    console.log(`[agent:${agent.id}] Running scheduled scrape for ${agent.url}`);
    try {
      const reviews = await scrapeReviews(agent.url);
      await axios.post(agent.webhookUrl, {
        agentId: agent.id,
        appUrl: agent.url,
        appSlug: reviews[0]?.appSlug,
        scrapedAt: new Date().toISOString(),
        totalReviews: reviews[0]?.totalReviews || reviews.length,
        reviews,
      });

      const agents = readJSON(AGENTS_FILE);
      const idx = agents.findIndex(a => a.id === agent.id);
      if (idx !== -1) {
        agents[idx].lastRun = new Date().toISOString();
        writeJSON(AGENTS_FILE, agents);
      }
      console.log(`[agent:${agent.id}] Sent ${reviews.length} reviews to webhook`);
    } catch (err) {
      console.error(`[agent:${agent.id}] Error:`, err.message);
    }
  });

  activeCrons[agent.id] = task;
}

// Serve built React frontend in production
const FRONTEND_DIST = path.join(__dirname, '../frontend/dist');
if (fs.existsSync(FRONTEND_DIST)) {
  app.use(express.static(FRONTEND_DIST));
  app.get('*', (req, res) => {
    if (!req.path.startsWith('/api')) {
      res.sendFile(path.join(FRONTEND_DIST, 'index.html'));
    }
  });
}

// Restore agents from disk on startup
readJSON(AGENTS_FILE)
  .filter(a => a.status === 'active')
  .forEach(a => { scheduleAgent(a); console.log(`[startup] Restored agent ${a.id}`); });

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
