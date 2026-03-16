/**
 * jobs.js
 * ─────────────────────────────────────────────
 * RojgarSathi Job Board — connected to Flask backend
 * Fetches real jobs from /jobs route
 * ─────────────────────────────────────────────
 */

// Backend address
const BACKEND = "http://localhost:5000";

// Store all jobs so we can filter without refetching
let allJobs = [];


// ── Load Jobs on Page Start ──────────────────────────────────

/**
 * loadAllJobs()
 * Called when page loads.
 * Fetches all jobs from backend and displays them.
 */
async function loadAllJobs() {
  showLoadingState();

  try {
    const response = await fetch(`${BACKEND}/jobs`);
    const data = await response.json();

    // Store jobs for local filtering
    allJobs = data.jobs;

    // Display all jobs
    renderJobs(allJobs);

  } catch (error) {
    // Backend not running or network error
    showErrorState();
  }
}

/**
 * getAllJobs()
 * Returns stored jobs — used by other functions.
 */
function getAllJobs() {
  return allJobs;
}


// ── Filtering ────────────────────────────────────────────────

/**
 * filterJobs()
 * Called when user types in the search bar.
 * Filters locally from allJobs — no extra backend call needed.
 */
function filterJobs() {
  const query = document.getElementById('skillSearch').value.toLowerCase().trim();

  if (!query) {
    renderJobs(allJobs);
    return;
  }

  // Filter jobs where query matches title, description, category or requirements
  const filtered = allJobs.filter(job =>
    job.title.toLowerCase().includes(query) ||
    job.description.toLowerCase().includes(query) ||
    job.category.toLowerCase().includes(query) ||
    job.requirements.some(r => r.toLowerCase().includes(query))
  );

  renderJobs(filtered);
}

/**
 * quickFilter()
 * Called when category pill buttons are clicked.
 * Sends category to backend for exact filtering.
 */
async function quickFilter(category, btn) {
  // Update active pill styling
  document.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
  if (btn) btn.classList.add('active');

  // Update search input to reflect filter
  const searchInput = document.getElementById('skillSearch');

  if (category === 'all') {
    searchInput.value = '';
    renderJobs(allJobs);
    return;
  }

  // Set search input text
  searchInput.value = category;

  // Filter locally from allJobs
  const filtered = allJobs.filter(job =>
    job.category.toLowerCase().includes(category.toLowerCase()) ||
    job.title.toLowerCase().includes(category.toLowerCase()) ||
    job.description.toLowerCase().includes(category.toLowerCase()) ||
    job.requirements.some(r => r.toLowerCase().includes(category.toLowerCase()))
  );

  renderJobs(filtered);
}


// ── Render Functions ─────────────────────────────────────────

/**
 * renderJobs()
 * Takes an array of job objects and renders them as cards.
 */
function renderJobs(jobs) {
  const grid = document.getElementById('jobsGrid');
  const noResults = document.getElementById('noResults');
  const countEl = document.getElementById('jobCount');
  const navCount = document.getElementById('jobCountNav');

  // Update counts
  if (countEl) countEl.textContent = jobs.length;
  if (navCount) navCount.textContent = jobs.length;

  // Show no results state if empty
  if (jobs.length === 0) {
    grid.innerHTML = '';
    if (noResults) noResults.style.display = 'block';
    return;
  }

  if (noResults) noResults.style.display = 'none';

  // Build a card for each job
  grid.innerHTML = jobs.map((job, index) => `
    <div class="job-card" style="animation-delay: ${index * 0.05}s">

      <!-- Header: icon + title + type badge -->
      <div class="job-card-header">
        <div class="job-logo">${getCategoryIcon(job.category)}</div>
        <div class="job-title-wrap">
          <div class="job-title">${job.title}</div>
          <div class="job-company">${job.company}</div>
        </div>
        <span class="job-type ${getTypeClass(job.type)}">${job.type}</span>
      </div>

      <!-- Requirements as tags -->
      <div class="job-tags">
        ${job.requirements.map(r => `<span class="job-tag">${r}</span>`).join('')}
      </div>

      <!-- Salary -->
      <div style="font-size:13px; font-weight:600; color:#1D9E75; margin: 8px 0;">
        💰 ${job.salary}
      </div>

      <!-- Footer: location -->
      <div class="job-footer">
        <span class="job-location">📍 ${job.location}</span>
        <button class="apply-btn" onclick="applyJob('${job.title}', '${job.company}')">
          Apply →
        </button>
      </div>

    </div>
  `).join('');
}

/**
 * getCategoryIcon()
 * Returns an emoji icon based on job category.
 */
function getCategoryIcon(category) {
  const icons = {
    'IT':               '💻',
    'Finance':          '💰',
    'Design':           '🎨',
    'Marketing':        '📣',
    'Admin':            '📋',
    'HR':               '👥',
    'Media':            '📰',
    'Sales':            '🤝',
    'Education':        '📚',
    'Hospitality':      '🏨',
    'Creative':         '✨',
    'Customer Service': '🎧',
  };
  return icons[category] || '💼';
}

/**
 * getTypeClass()
 * Returns CSS class based on job type.
 */
function getTypeClass(type) {
  const classes = {
    'Full-time':  'type-full',
    'Internship': 'type-intern',
    'Remote':     'type-remote',
    'Part Time':  'type-part',
  };
  return classes[type] || 'type-full';
}

/**
 * applyJob()
 * Handles apply button click.
 * Shows a message since we don't have real application URLs.
 */
function applyJob(title, company) {
  const btn = event.target;
  btn.textContent = '✅ Opening...';
  btn.style.background = '#1D9E75';

  setTimeout(() => {
    // Open Merojob search for this job
    const searchQuery = encodeURIComponent(`${title} ${company} Nepal`);
    window.open(`https://merojob.com/search/?q=${searchQuery}`, '_blank');
    btn.textContent = 'Apply →';
    btn.style.background = '';
  }, 600);
}


// ── Loading / Error States ───────────────────────────────────

/**
 * showLoadingState()
 * Shows spinner while jobs are loading.
 */
function showLoadingState() {
  const grid = document.getElementById('jobsGrid');
  grid.innerHTML = `
    <div class="jobs-loading">
      <div class="loading-spinner"></div>
      <p>Loading jobs from Kathmandu...</p>
    </div>
  `;
}

/**
 * showErrorState()
 * Shows error message when backend is not reachable.
 */
function showErrorState() {
  const grid = document.getElementById('jobsGrid');
  grid.innerHTML = `
    <div style="text-align:center; padding:3rem; color:var(--text-3);">
      <div style="font-size:3rem; margin-bottom:1rem;">⚠️</div>
      <h3 style="margin-bottom:0.5rem;">Could not load jobs</h3>
      <p style="font-size:0.9rem;">Make sure the backend server is running on localhost:5000</p>
      <button
        onclick="loadAllJobs()"
        style="margin-top:1rem; padding:8px 20px; border:1px solid var(--text-3); border-radius:8px; background:transparent; cursor:pointer; font-size:0.9rem;"
      >
        🔄 Try Again
      </button>
    </div>
  `;
}
