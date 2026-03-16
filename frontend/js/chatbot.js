/**
 * chatbot.js
 * ─────────────────────────────────────────────
 * RojgarSathi Chat — connected to Flask backend
 * Talks to real GPT-5.4 via /chat route
 * ─────────────────────────────────────────────
 */

// The address of Aarekh's backend server
const BACKEND = "http://localhost:5000";

// This array stores the full conversation history
// We send the WHOLE array every time so GPT remembers
const messages = [];

// Track if CV button has already been shown
let cvButtonShown = false;


// ── Send Message ─────────────────────────────────────────────

/**
 * sendMessage()
 * Called when user clicks Send or presses Enter.
 * Sends message to backend, gets GPT reply, displays it.
 */
async function sendMessage() {
  const input = document.getElementById('chatInput');
  const userText = input.value.trim();

  // Don't send empty messages
  if (!userText) return;

  // Clear the input box
  input.value = '';

  // Show user's message as a bubble
  appendMessage(userText, 'user');

  // Add to conversation history
  messages.push({ role: "user", content: userText });

  // Mark chat as done for progress tracker
  localStorage.setItem('chatDone', 'true');

  // Show typing indicator while waiting
  showTypingIndicator();

  try {
    // Send to backend
    const response = await fetch(`${BACKEND}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: messages })
    });

    const data = await response.json();

    // Remove typing indicator
    removeTypingIndicator();

    // Check for error
    if (data.error) {
      appendMessage("Sorry, something went wrong. Please try again.", 'bot');
      return;
    }

    // Show AI reply as a bubble
    appendMessage(data.reply, 'bot');

    // Add AI reply to conversation history
    messages.push({ role: "assistant", content: data.reply });

    // If AI has collected enough info — show Generate CV button
    if (data.ready_for_cv && !cvButtonShown) {
      showCVButton();
      cvButtonShown = true;
    }

  } catch (error) {
    // Network error — backend might not be running
    removeTypingIndicator();
    appendMessage(
      "⚠️ Could not connect to the server. Make sure the backend is running.",
      'bot'
    );
  }
}


// ── Generate CV from Chat ─────────────────────────────────────

/**
 * generateCVFromChat()
 * Called when user clicks the "Generate my CV" button.
 * Sends full conversation to backend → gets CV data → goes to cv page.
 */
async function generateCVFromChat() {
  const btn = document.getElementById('cvGenerateBtn');
  btn.textContent = '⏳ Building your CV...';
  btn.disabled = true;

  try {
    const response = await fetch(`${BACKEND}/generate-cv-from-chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: messages })
    });

    const data = await response.json();

    if (data.error) {
      btn.textContent = '❌ Failed. Try again.';
      btn.disabled = false;
      return;
    }

    // Save CV data to localStorage so cv-builder page can read it
    localStorage.setItem('cvDataFromChat', JSON.stringify(data.cv));

    // Go to CV builder page
    window.location.href = 'cv-builder.html';

  } catch (error) {
    btn.textContent = '❌ Connection error. Try again.';
    btn.disabled = false;
  }
}


// ── Skill Recommender ────────────────────────────────────────

/**
 * recommendSkills()
 * Sends skill to backend chat and gets AI recommendation.
 */
async function recommendSkills() {
  const input = document.getElementById('skillInput').value.trim();
  const results = document.getElementById('skillResults');

  if (!input) {
    results.innerHTML = '<p style="color:var(--text-3);text-align:center;font-size:0.85rem;">Please enter a skill first!</p>';
    return;
  }

  results.innerHTML = '<p style="text-align:center;font-size:0.85rem;">⏳ Getting recommendations...</p>';

  try {
    const response = await fetch(`${BACKEND}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{
          role: "user",
          content: `I know ${input}. What skills should I learn next to get a job in Kathmandu? Give me a short list with reasons.`
        }]
      })
    });

    const data = await response.json();

    if (data.reply) {
      results.innerHTML = `<div style="font-size:0.85rem;line-height:1.7;color:var(--text-2)">${data.reply.replace(/\n/g, '<br>')}</div>`;
    }

  } catch (error) {
    results.innerHTML = '<p style="color:var(--text-3);text-align:center;font-size:0.85rem;">⚠️ Could not connect to server.</p>';
  }
}


// ── UI Helper Functions ──────────────────────────────────────

/**
 * appendMessage()
 * Adds a chat bubble to the message area.
 */
function appendMessage(text, type) {
  const container = document.getElementById('chatMessages');

  const msgDiv = document.createElement('div');
  msgDiv.className = `chat-msg ${type}`;

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  // Convert newlines to <br> for display
  bubble.innerHTML = text.replace(/\n/g, '<br>');

  const time = document.createElement('div');
  time.className = 'msg-time';
  time.textContent = getCurrentTime();

  msgDiv.appendChild(bubble);
  msgDiv.appendChild(time);
  container.appendChild(msgDiv);

  // Auto scroll to bottom
  container.scrollTop = container.scrollHeight;
}

/**
 * showCVButton()
 * Shows the "Generate my CV" button in the chat.
 * Only appears when AI has collected enough info.
 */
function showCVButton() {
  const container = document.getElementById('chatMessages');

  const btnDiv = document.createElement('div');
  btnDiv.className = 'chat-msg bot';
  btnDiv.innerHTML = `
    <button
      id="cvGenerateBtn"
      onclick="generateCVFromChat()"
      style="
        background: #1D9E75;
        color: white;
        border: none;
        border-radius: 12px;
        padding: 12px 24px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
        margin-top: 8px;
        width: 100%;
      "
    >
      📄 Generate my CV →
    </button>
  `;
  container.appendChild(btnDiv);
  container.scrollTop = container.scrollHeight;
}

/**
 * showTypingIndicator()
 * Shows "..." bubble while waiting for AI reply.
 */
function showTypingIndicator() {
  const container = document.getElementById('chatMessages');
  const typingDiv = document.createElement('div');
  typingDiv.className = 'chat-msg bot typing-bubble';
  typingDiv.id = 'typingIndicator';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.innerHTML = '● ● ●';

  typingDiv.appendChild(bubble);
  container.appendChild(typingDiv);
  container.scrollTop = container.scrollHeight;
}

/**
 * removeTypingIndicator()
 * Removes the "..." bubble.
 */
function removeTypingIndicator() {
  const indicator = document.getElementById('typingIndicator');
  if (indicator) indicator.remove();
}

/**
 * getCurrentTime()
 * Returns time like "2:34 PM"
 */
function getCurrentTime() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * sendSuggestion()
 * Handles quick reply button clicks.
 */
function sendSuggestion(text) {
  document.getElementById('chatInput').value = text;
  sendMessage();
}

/**
 * handleChatKey()
 * Sends on Enter key press.
 */
function handleChatKey(event) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
}
