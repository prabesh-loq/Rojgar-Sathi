/**
 * cv.js
 * ──────────────────────────────────────────────────────────
 * Handles all CV Builder logic:
 * - Live CV preview (updates as you type)
 * - ATS score calculation
 * - Cover letter generation
 * ──────────────────────────────────────────────────────────
 */

/**
 * updateCV()
 * Reads all form fields and re-renders the CV preview.
 * Called on every input event via oninput="updateCV()"
 */
function updateCV() {
  // Collect form values
  const data = getFormData();

  // If the form is mostly empty, show placeholder
  if (!data.name && !data.email) {
    document.getElementById('cvDoc').innerHTML = `
      <div class="cv-placeholder">
        <div class="placeholder-icon">📄</div>
        <p>Start typing to see your CV appear here</p>
      </div>
    `;
    return;
  }

  // Render the CV document
  document.getElementById('cvDoc').innerHTML = buildCVHTML(data);
}

/**
 * getFormData()
 * Safely reads all form field values.
 * @returns {Object} All CV field values
 */
function getFormData() {
  return {
    name:       document.getElementById('cvName')?.value.trim()       || '',
    email:      document.getElementById('cvEmail')?.value.trim()      || '',
    phone:      document.getElementById('cvPhone')?.value.trim()      || '',
    location:   document.getElementById('cvLocation')?.value.trim()   || '',
    education:  document.getElementById('cvEducation')?.value.trim()  || '',
    skills:     document.getElementById('cvSkills')?.value.trim()     || '',
    experience: document.getElementById('cvExperience')?.value.trim() || '',
    projects:   document.getElementById('cvProjects')?.value.trim()   || '',
  };
}

/**
 * buildCVHTML()
 * Constructs the visual CV HTML from the data object.
 * @param {Object} data
 * @returns {string} HTML string for the CV preview
 */
function buildCVHTML(data) {
  // Parse skills into individual chips
  const skillChips = data.skills
    ? data.skills.split(',').map(s => s.trim()).filter(Boolean).map(s =>
        `<span class="cv-skill-chip">${s}</span>`
      ).join('')
    : '';

  // Build contact row
  const contactParts = [
    data.email    ? `<span>📧 ${data.email}</span>`    : '',
    data.phone    ? `<span>📞 ${data.phone}</span>`    : '',
    data.location ? `<span>📍 ${data.location}</span>` : '',
  ].filter(Boolean).join('');

  // Build each optional section (only show if content exists)
  const educationSection = data.education ? `
    <div class="cv-section">
      <div class="cv-section-title">Education</div>
      <div class="cv-section-body">${data.education}</div>
    </div>` : '';

  const skillsSection = data.skills ? `
    <div class="cv-section">
      <div class="cv-section-title">Skills</div>
      <div class="cv-skills-wrap">${skillChips}</div>
    </div>` : '';

  const experienceSection = data.experience ? `
    <div class="cv-section">
      <div class="cv-section-title">Experience</div>
      <div class="cv-section-body">${data.experience}</div>
    </div>` : '';

  const projectsSection = data.projects ? `
    <div class="cv-section">
      <div class="cv-section-title">Projects</div>
      <div class="cv-section-body">${data.projects}</div>
    </div>` : '';

  return `
    <div class="cv-header">
      <div class="cv-name">${data.name || 'Your Name'}</div>
      ${contactParts ? `<div class="cv-contact">${contactParts}</div>` : ''}
    </div>
    ${educationSection}
    ${skillsSection}
    ${experienceSection}
    ${projectsSection}
  `;
}

// ── ATS Scoring ──────────────────────────────────────────────

/**
 * checkATS()
 * Calculates a simulated ATS (Applicant Tracking System) score
 * based on the completeness of the CV.
 * 
 * Scoring breakdown (total 100):
 * - Name present:        10 pts
 * - Email present:       10 pts
 * - Phone present:        5 pts
 * - Education present:   15 pts
 * - Skills (1–3):        10 pts, (4–6): 15 pts, (7+): 20 pts
 * - Experience present:  20 pts
 * - Projects present:    20 pts
 */
function checkATS() {
  const data = getFormData();
  let score = 0;
  const feedback = [];

  // ── Personal info scoring ──
  if (data.name) { score += 10; } 
  else { feedback.push('❌ Missing: Full name'); }

  if (data.email) { score += 10; } 
  else { feedback.push('❌ Missing: Email address'); }

  if (data.phone) { score += 5; } 
  else { feedback.push('⚠️ Consider adding a phone number'); }

  // ── Education ──
  if (data.education) { score += 15; } 
  else { feedback.push('❌ Missing: Education section'); }

  // ── Skills — more skills = higher score ──
  const skillCount = data.skills
    ? data.skills.split(',').filter(s => s.trim()).length
    : 0;

  if (skillCount === 0) {
    feedback.push('❌ Missing: Skills section (very important for ATS!)');
  } else if (skillCount <= 3) {
    score += 10;
    feedback.push(`⚠️ Only ${skillCount} skill(s) listed — ATS favours 6+ keywords`);
  } else if (skillCount <= 6) {
    score += 15;
    feedback.push(`✅ ${skillCount} skills listed — good!`);
  } else {
    score += 20;
    feedback.push(`✅ ${skillCount} skills listed — excellent keyword density!`);
  }

  // ── Experience ──
  if (data.experience) { 
    score += 20; 
    feedback.push('✅ Experience section found');
  } else { 
    feedback.push('⚠️ No experience — add internships, part-time work, or freelance projects'); 
  }

  // ── Projects ──
  if (data.projects) { 
    score += 20; 
    feedback.push('✅ Projects section found — great for freshers!');
  } else { 
    feedback.push('⚠️ No projects — even personal side projects boost your ATS score significantly'); 
  }

  // Cap at 100
  score = Math.min(score, 100);

  // Display results
  displayATSResult(score, feedback);

  // Update nav score
  document.getElementById('atsScoreNav').textContent = score + '/100';
}

/**
 * displayATSResult()
 * Shows the ATS score UI with a circular visual and feedback list.
 */
function displayATSResult(score, feedbackItems) {
  const resultDiv = document.getElementById('atsResult');
  const scoreNum  = document.getElementById('atsScoreNum');
  const feedbackDiv = document.getElementById('atsFeedback');

  // Show the result section
  resultDiv.style.display = 'block';

  // Animate score number
  let current = 0;
  const increment = Math.ceil(score / 30);
  const timer = setInterval(() => {
    current = Math.min(current + increment, score);
    scoreNum.textContent = current;
    // Update conic-gradient for visual ring
    document.querySelector('.ats-circle').style.setProperty('--pct', `${current}%`);
    if (current >= score) clearInterval(timer);
  }, 40);

  // Feedback text
  feedbackDiv.innerHTML = feedbackItems.map(f => `<div style="margin-bottom:0.3rem;font-size:0.84rem">${f}</div>`).join('');

  // Scroll to result
  resultDiv.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ── Cover Letter Generator ───────────────────────────────────

/**
 * generateCoverLetter()
 * Builds a professional cover letter template from CV data.
 * Opens in a modal overlay.
 */
function generateCoverLetter() {
  const data = getFormData();

  // Require at least a name to generate
  if (!data.name) {
    alert('Please enter your name first!');
    return;
  }

  // Extract first skill for the letter
  const primarySkill = data.skills
    ? data.skills.split(',')[0].trim()
    : 'software development';

  // Extract first line of education
  const eduFirstLine = data.education
    ? data.education.split('\n')[0]
    : 'pursuing a degree in Computer Science';

  // Extract first project/experience highlight
  const highlight = data.projects
    ? data.projects.split('\n')[0]
    : data.experience
    ? data.experience.split('\n')[0]
    : 'various personal and academic projects';

  const today = new Date().toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric'
  });

  // Build the letter
  const letter = `${today}

Hiring Manager
[Company Name]
[Company Address]

Subject: Application for [Job Title] Position

Dear Hiring Manager,

I am writing to express my strong interest in the [Job Title] position at [Company Name]. As a motivated and detail-oriented individual with a solid foundation in ${primarySkill}, I am excited about the opportunity to contribute to your team.

${eduFirstLine ? `I am currently ${eduFirstLine}. Throughout my academic journey, I have developed both theoretical knowledge and practical skills that I am eager to apply in a professional setting.` : ''}

${data.skills ? `My technical skill set includes ${data.skills}. These skills have been developed through coursework, self-study, and hands-on project work.` : ''}

${highlight ? `One of my notable experiences includes: ${highlight}. This work strengthened my problem-solving abilities and taught me how to deliver results under real-world constraints.` : ''}

I am particularly drawn to [Company Name] because of [mention something specific about the company — their mission, products, or culture]. I believe my skills and enthusiasm make me a strong fit for your team.

I would welcome the opportunity to discuss how I can contribute to [Company Name]. Thank you for considering my application. I look forward to hearing from you.

Warm regards,

${data.name}
${data.email || '[your email]'}
${data.phone || '[your phone]'}`;

  // Display in modal
  document.getElementById('coverLetterText').textContent = letter;
  document.getElementById('coverLetterModal').style.display = 'flex';
}

/**
 * closeModal()
 * Closes the cover letter modal
 */
function closeModal() {
  document.getElementById('coverLetterModal').style.display = 'none';
}

/**
 * copyCoverLetter()
 * Copies the cover letter text to the user's clipboard
 */
function copyCoverLetter() {
  const text = document.getElementById('coverLetterText').textContent;
  navigator.clipboard.writeText(text).then(() => {
    const btn = event.target;
    btn.textContent = '✅ Copied!';
    setTimeout(() => { btn.textContent = 'Copy to Clipboard'; }, 2000);
  });
}
