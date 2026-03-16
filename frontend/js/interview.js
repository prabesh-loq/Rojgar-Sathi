/**
 * interview.js
 * ─────────────────────────────────────────────
 * RojgarSathi Mock Interview — connected to Flask backend
 * Uses real GPT-5.4 via /interview route
 * AI questions are spoken out loud via /tts route
 * ─────────────────────────────────────────────
 */

// Backend address
const BACKEND = "http://localhost:5000";

// Conversation history — sent to backend every time
let messages = [];

// Current job role
let currentRole = '';

// Track question number for display
let questionCount = 0;

// Is TTS currently playing?
let isSpeaking = false;


// ── Role Setup ───────────────────────────────────────────────

/**
 * setRole()
 * Fills the job title input when a pill button is clicked.
 */
function setRole(role) {
  document.getElementById('jobTitle').value = role;
  document.getElementById('jobTitle').focus();
}

/**
 * startInterview()
 * Called when user clicks "Start Interview".
 * Hides setup screen, shows interview session, asks first question.
 */
async function startInterview() {
  const titleInput = document.getElementById('jobTitle').value.trim();

  if (!titleInput) {
    alert('Please enter a job title first!');
    return;
  }

  currentRole = titleInput;

  // Reset everything for a fresh interview
  messages = [];
  questionCount = 0;

  // Hide setup, show session
  document.getElementById('interviewSetup').style.display = 'none';
  document.getElementById('interviewSession').style.display = 'block';

  // Set role badge
  document.getElementById('roleLabel').textContent = currentRole;

  // Disable answer input until first question loads
  document.getElementById('answerInput').disabled = true;
  document.getElementById('nextBtn').disabled = true;

  // Show loading state in question card
  document.getElementById('questionText').textContent = 'Loading your first question...';
  document.getElementById('questionNum').textContent = 'Q1';

  // Get first question from GPT
  await askNextQuestion();
}


// ── Interview Flow ───────────────────────────────────────────

/**
 * askNextQuestion()
 * Sends conversation history to /interview route.
 * Gets next question or feedback from GPT.
 * Also plays the question as voice using TTS.
 */
async function askNextQuestion(userAnswer = null) {

  // If user gave an answer, add it to history
  if (userAnswer) {
    messages.push({ role: "user", content: userAnswer });
  }

  // Show loading in question card
  document.getElementById('questionText').textContent = '⏳ AI is thinking...';
  document.getElementById('answerInput').disabled = true;
  document.getElementById('nextBtn').disabled = true;

  try {
    // Send to backend
    const response = await fetch(`${BACKEND}/interview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: messages,
        job_role: currentRole
      })
    });

    const data = await response.json();

    if (data.error) {
      document.getElementById('questionText').textContent = '❌ Error loading question. Please try again.';
      return;
    }

    const aiReply = data.reply;

    // Add AI reply to conversation history
    messages.push({ role: "assistant", content: aiReply });

    // Check if interview is finished
    // GPT will mention "score" or "overall" when done
    const isFinished = aiReply.toLowerCase().includes('score') &&
                       (aiReply.toLowerCase().includes('overall') ||
                        aiReply.toLowerCase().includes('out of 10') ||
                        aiReply.toLowerCase().includes('/10'));

    if (isFinished) {
      showResults(aiReply);
      return;
    }

    // Update question count and display
    questionCount++;
    document.getElementById('questionNum').textContent = `Q${questionCount}`;
    document.getElementById('progressLabel').textContent = `Question ${questionCount}`;

    // Update progress bar (assume max 7 questions)
    const progressPct = Math.min(((questionCount - 1) / 7) * 100, 85);
    document.getElementById('progressFill').style.width = `${progressPct}%`;

    // Show the question text
    document.getElementById('questionText').textContent = aiReply;

    // Clear previous answer
    document.getElementById('answerInput').value = '';
    document.getElementById('answerInput').disabled = false;
    document.getElementById('nextBtn').disabled = false;
    document.getElementById('answerInput').focus();

    // Play question as voice (TTS)
    await speakText(aiReply);

  } catch (error) {
    document.getElementById('questionText').textContent = '⚠️ Could not connect to server. Make sure backend is running.';
  }
}

/**
 * nextQuestion()
 * Called when user clicks "Next" button.
 * Saves their answer and asks next question.
 */
async function nextQuestion() {
  const answer = document.getElementById('answerInput').value.trim();

  if (!answer) {
    alert('Please type your answer before continuing!');
    return;
  }

  // Update button to show loading
  document.getElementById('nextBtn').textContent = '⏳ Getting feedback...';
  document.getElementById('nextBtn').disabled = true;

  // Ask GPT for feedback + next question
  await askNextQuestion(answer);

  // Reset button text
  document.getElementById('nextBtn').textContent = 'Next →';
}


// ── TTS Voice ────────────────────────────────────────────────

/**
 * speakText()
 * Sends text to /tts route on backend.
 * Backend calls Nexalaris TTS and returns audio.
 * Browser plays it automatically.
 */
async function speakText(text) {
  // Show speaking indicator
  const indicator = document.getElementById('voiceIndicator');
  if (indicator) {
    indicator.style.display = 'block';
    indicator.textContent = '🔊 AI is speaking...';
  }

  isSpeaking = true;

  try {
    const response = await fetch(`${BACKEND}/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text })
    });

    // Check if we got audio back
    if (!response.ok) {
      console.log('TTS failed — showing text only');
      if (indicator) indicator.style.display = 'none';
      isSpeaking = false;
      return;
    }

    // Convert response to audio blob
    const audioBlob = await response.blob();
    const audioUrl = URL.createObjectURL(audioBlob);

    // Play the audio
    const audio = new Audio(audioUrl);
    audio.play();

    // Hide indicator when audio finishes
    audio.onended = () => {
      if (indicator) indicator.style.display = 'none';
      isSpeaking = false;
      // Clean up the blob URL
      URL.revokeObjectURL(audioUrl);
    };

  } catch (error) {
    // TTS failed — just show text, no voice
    console.log('TTS error:', error);
    if (indicator) indicator.style.display = 'none';
    isSpeaking = false;
  }
}


// ── Results ──────────────────────────────────────────────────

/**
 * showResults()
 * Hides session, shows results panel with GPT's final feedback.
 */
function showResults(finalFeedback) {
  // Hide session
  document.getElementById('interviewSession').style.display = 'none';
  document.getElementById('interviewResults').style.display = 'block';

  // Set role
  document.getElementById('resultsRole').textContent = currentRole;

  // Extract score from GPT's reply
  // GPT says things like "I give you a 7/10" or "score: 8/10"
  const scoreMatch = finalFeedback.match(/(\d+)\s*\/\s*10/);
  const score = scoreMatch ? parseInt(scoreMatch[1]) * 10 : 70;

  // Animate score
  let current = 0;
  const scoreEl = document.getElementById('finalScore');
  const timer = setInterval(() => {
    current = Math.min(current + 2, score);
    scoreEl.textContent = current;
    if (current >= score) clearInterval(timer);
  }, 25);

  // Grade
  const gradeInfo = getGrade(score);
  document.getElementById('resultsGrade').textContent = `${gradeInfo.emoji} ${gradeInfo.grade}`;
  document.getElementById('resultsGrade').style.color = gradeInfo.color;

  // Show GPT's full feedback
  document.getElementById('resultsFeedback').innerHTML =
    finalFeedback.replace(/\n/g, '<br>');

  // Hide improvement tips and Q&A (GPT already gave full feedback)
  const tipsContainer = document.getElementById('improvementTips');
  if (tipsContainer) tipsContainer.style.display = 'none';

  const qaContainer = document.getElementById('qaReview');
  if (qaContainer) qaContainer.style.display = 'none';

  // Update nav score
  const scoreValue = document.querySelector('.score-value');
  if (scoreValue) scoreValue.textContent = Math.round(score / 10) + '/10';

  // Scroll to results
  document.getElementById('interviewResults').scrollIntoView({ behavior: 'smooth' });

  // Also speak the final feedback
  speakText("Interview complete! " + finalFeedback.substring(0, 200));
}

/**
 * getGrade()
 * Returns grade label and emoji for a score.
 */
function getGrade(score) {
  if (score >= 85) return { grade: 'Excellent',        emoji: '🌟', color: '#4caf84' };
  if (score >= 70) return { grade: 'Good',             emoji: '✅', color: '#f5a623' };
  if (score >= 55) return { grade: 'Average',          emoji: '📈', color: '#f5a623' };
  if (score >= 40) return { grade: 'Needs Work',       emoji: '💪', color: '#e8522d' };
  return                   { grade: 'Keep Practising', emoji: '🔁', color: '#e8522d' };
}

/**
 * resetInterview()
 * Resets back to the setup screen.
 */
function resetInterview() {
  messages = [];
  questionCount = 0;
  currentRole = '';

  document.getElementById('jobTitle').value = '';
  document.getElementById('interviewResults').style.display = 'none';
  document.getElementById('interviewSetup').style.display = 'block';

  const scoreValue = document.querySelector('.score-value');
  if (scoreValue) scoreValue.textContent = 'AI';

  window.scrollTo({ top: 0, behavior: 'smooth' });
}
