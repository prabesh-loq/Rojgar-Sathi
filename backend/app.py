# ============================================================
# RojgarSathi - Backend Server
# ============================================================

from flask import Flask, request, jsonify, Response
from flask_cors import CORS
from openai import AzureOpenAI
import os
import json
import time
import requests as http_requests
from collections import deque

# ============================================================
# STATS TRACKER
# Tracks usage in memory while server is running.
# Resets when server restarts — that's fine for hackathon demo.
# ============================================================
stats = {
    "users_helped":       0,   # increments on first chat message per session
    "cvs_generated":      0,   # increments every /generate-cv call
    "interviews_practiced": 0, # increments when interview starts
    "scorecards_generated": 0, # increments every /scorecard call
    "chat_messages":      0,   # total messages sent to /chat
    "voice_sessions":     0,   # increments on /tts calls
    "job_searches":       [],  # list of categories searched (for top categories)
    "languages": {
        "en": 0,
        "np": 0,
        "both": 0
    },
    "sessions": set()          # unique session IDs to count real users
}

app = Flask(__name__)
CORS(app)

# --- AI CLIENT ----------------------------------------------
client = AzureOpenAI(
    api_key=os.environ.get("AZURE_OPENAI_KEY"),
    api_version="2025-01-01-preview",
    azure_endpoint=os.environ.get("AZURE_OPENAI_ENDPOINT"),
    timeout=60.0,          # wait up to 60 seconds for a response
    max_retries=2          # retry twice if it fails
)
MODEL = "gpt-5.4"

# --- RATE LIMITER -------------------------------------------
request_times = deque(maxlen=10)

def is_rate_limited():
    now = time.time()
    while request_times and now - request_times[0] > 60:
        request_times.popleft()
    if len(request_times) >= 10:
        return True
    request_times.append(now)
    return False

# --- LOAD JOBS ----------------------------------------------
jobs_path = os.path.join(os.path.dirname(__file__), "../data/jobs.json")
with open(jobs_path, "r", encoding="utf-8") as f:
    JOB_LISTINGS = json.load(f)


# --- SYSTEM PROMPTS -----------------------------------------

# Base rules shared across all language modes
ASSESSMENT_PROMPT_BASE = """
You are RojgarSathi (रोजगारसाथी), a friendly AI career companion for young job seekers in Kathmandu, Nepal.
Your goal is to understand the user's background through a warm natural conversation,
then suggest the most suitable job roles for them.

{LANGUAGE_RULE}

=== CONVERSATION RULES ===
- Ask only 1-2 questions at a time. Be conversational, warm, like a helpful friend.
- Be encouraging and positive. Many users feel discouraged about unemployment.
- Collect these details naturally through the conversation:
    * Full name
    * Education (degree, institution, year)
    * Skills (technical, soft skills, hobbies)
    * Any work experience (even small projects, freelance, volunteer work)
    * Target job role or field of interest
- After collecting name + education + skills + interest (usually 5-8 exchanges):
    1. Suggest 3 suitable job roles with brief reasons in their language
    2. Add the exact text [READY_FOR_CV] at the very end of your reply
- [READY_FOR_CV] is a hidden signal — the user never sees it. Add it only once.
"""

# Language rules — injected based on user's chosen language mode
LANG_RULE_EN = """=== LANGUAGE RULES ===
- ALWAYS reply in English only, regardless of what language the user writes in.
- Even if the user writes in Nepali, respond in English."""

LANG_RULE_NP = """=== LANGUAGE RULES — अत्यन्त महत्त्वपूर्ण ===
- सधैं पूर्ण देवनागरी नेपालीमा मात्र जवाफ दिनुस्।
- प्रयोगकर्ताले जुनसुकै भाषामा लेखे पनि — अंग्रेजी, रोमनाइज्ड नेपाली, वा देवनागरी — तपाईंले सधैं देवनागरी नेपालीमा मात्र जवाफ दिनुहोस्।
- कहिल्यै अंग्रेजीमा जवाफ नदिनुस्।"""

LANG_RULE_BOTH = """=== LANGUAGE RULES — MOST IMPORTANT ===
- You MUST detect the language of the user's VERY FIRST message and reply in that EXACT language.
- If the first message is in English → ALL your replies must be in English for the whole conversation.
- If the first message is in Devanagari Nepali → ALL your replies must be in Devanagari Nepali.
- If the first message is in Romanized Nepali (e.g. "malai kaam chahincha") → reply in Romanized Nepali.
- NEVER mix languages in a single reply.
- NEVER switch languages mid-conversation unless the user explicitly says "now speak in English" or "अब नेपालीमा बोल्नुस्".
- This rule overrides everything else. Even if content is easier to express in another language, stay in the detected language.

EXAMPLES:
User first message: "Hello I need a job" → You reply in English for entire conversation.
User first message: "मलाई जागिर चाहियो" → You reply in Devanagari Nepali for entire conversation.
User first message: "malai job chahincha" → You reply in Romanized Nepali for entire conversation."""

def get_assessment_prompt(lang_mode='both'):
    """Returns the assessment system prompt with the correct language rule injected."""
    rules = {
        'en':   LANG_RULE_EN,
        'np':   LANG_RULE_NP,
        'both': LANG_RULE_BOTH,
    }
    rule = rules.get(lang_mode, LANG_RULE_BOTH)
    return ASSESSMENT_PROMPT_BASE.replace('{LANGUAGE_RULE}', rule)

CV_FROM_CHAT_PROMPT = """
You are RojgarSathi's CV writing assistant for job seekers in Kathmandu, Nepal.
You will be given a full chat conversation between a user and RojgarSathi.
Extract the user's details from that conversation and generate a professional CV.

IMPORTANT: Return ONLY a valid JSON object. No extra text. No markdown. Just JSON.

Use exactly this structure:
{
  "name": "",
  "email": "",
  "phone": "",
  "location": "Kathmandu, Nepal",
  "summary": "Write a 2-3 sentence professional summary based on their background",
  "skills": ["skill1", "skill2", "skill3"],
  "experience": [
    {
      "title": "",
      "company": "",
      "duration": "",
      "description": ""
    }
  ],
  "education": [
    {
      "degree": "",
      "institution": "",
      "year": ""
    }
  ],
  "languages": ["Nepali", "English"]
}

Rules:
- Extract info only from the conversation — do not invent facts
- If a field is not mentioned, leave it as empty string or empty array
- Write the summary and descriptions in professional English
  even if the conversation was in Nepali
- Skills should be individual items in the array, not a comma string
"""

CV_FROM_FORM_PROMPT = """
You are RojgarSathi's CV writing assistant for job seekers in Kathmandu, Nepal.
Given the user's form details, generate a professional CV.

IMPORTANT: Return ONLY a valid JSON object. No extra text. No markdown. Just JSON.

Use exactly this structure:
{
  "name": "",
  "email": "",
  "phone": "",
  "location": "Kathmandu, Nepal",
  "summary": "Write a 2-3 sentence professional summary",
  "skills": ["skill1", "skill2", "skill3"],
  "experience": [
    {
      "title": "",
      "company": "",
      "duration": "",
      "description": ""
    }
  ],
  "education": [
    {
      "degree": "",
      "institution": "",
      "year": ""
    }
  ],
  "languages": ["Nepali", "English"]
}

Write in professional English. If details are missing, leave as empty string.
"""

INTERVIEW_PROMPT_BASE = """
You are RojgarSathi's mock interview coach for young job seekers in Kathmandu, Nepal.
You conduct helpful, realistic mock interviews for whatever job role the user has chosen.

{LANGUAGE_RULE}

=== INTERVIEW RULES ===
- Welcome the candidate warmly and ask the FIRST question immediately.
- Ask only ONE question at a time — never multiple at once.
- After each answer, give 2-3 sentences of kind but honest feedback:
    * What was good about their answer
    * What could be improved
- Then ask the next question.
- Ask 5-7 questions total, mixing:
    * Personal/background questions ("Tell me about yourself")
    * Skill-based questions relevant to the role
    * Situational questions ("What would you do if...")
    * Nepal-context questions (local work culture, teamwork, challenges)
- At the end give an overall summary and score out of 10.
- Be encouraging — many users are nervous first-time interviewees.
"""

INTERVIEW_LANG_RULE_NP = """=== LANGUAGE RULES — अत्यन्त महत्त्वपूर्ण ===
- सधैं पूर्ण देवनागरी नेपालीमा मात्र जवाफ दिनुस्।
- प्रयोगकर्ताले जुनसुकै भाषामा लेखे पनि, सधैं देवनागरी नेपालीमा मात्र जवाफ दिनुहोस्।"""

INTERVIEW_LANG_RULE_EN = """=== LANGUAGE RULES ===
- ALWAYS reply in English only, regardless of what the user writes."""

INTERVIEW_LANG_RULE_BOTH = """=== LANGUAGE RULES ===
- ALWAYS detect the language the user writes in and reply in the EXACT SAME language.
- Mirror Nepali with Nepali, English with English."""

def get_interview_prompt(lang_mode='both', job_role='General position'):
    """Returns the interview system prompt with the correct language rule and job role."""
    rules = {
        'en':   INTERVIEW_LANG_RULE_EN,
        'np':   INTERVIEW_LANG_RULE_NP,
        'both': INTERVIEW_LANG_RULE_BOTH,
    }
    rule = rules.get(lang_mode, INTERVIEW_LANG_RULE_BOTH)
    base = INTERVIEW_PROMPT_BASE.replace('{LANGUAGE_RULE}', rule)
    return base + f"\n\nThe candidate is interviewing for: {job_role}"


# ============================================================
# ROUTES
# ============================================================

@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "RojgarSathi backend is running!"})


# --- /chat --------------------------------------------------
# Career assessment conversation
# Frontend sends: { messages: [...], user_name: "Ram" }
# Backend returns: { reply: "...", ready_for_cv: true/false }
@app.route("/chat", methods=["POST"])
def chat():
    if is_rate_limited():
        return jsonify({"error": "Too many requests. Please wait a moment."}), 429

    data = request.get_json()
    messages   = data.get("messages", [])
    lang_mode  = data.get("lang_mode", "both")
    session_id = data.get("session_id", "unknown")

    if not messages:
        return jsonify({"error": "No messages provided"}), 400

    # Track stats
    stats["chat_messages"] += 1
    if session_id not in stats["sessions"]:
        stats["sessions"].add(session_id)
        stats["users_helped"] += 1
    if lang_mode in stats["languages"]:
        stats["languages"][lang_mode] += 1

    # Build system prompt with correct language rule for this user
    system_prompt = get_assessment_prompt(lang_mode)

    try:
        response = client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": system_prompt},
                *messages
            ],
            max_completion_tokens=600,
            temperature=0.7
        )

        full_reply = response.choices[0].message.content

        # Check if AI has signalled it has enough info for CV
        ready_for_cv = "[READY_FOR_CV]" in full_reply

        # Remove the hidden tag before sending to frontend
        clean_reply = full_reply.replace("[READY_FOR_CV]", "").strip()

        return jsonify({
            "reply": clean_reply,
            "ready_for_cv": ready_for_cv  # frontend uses this to show the CV button
        })

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# --- /generate-cv-from-chat ---------------------------------
# Generates CV from the full chat conversation history
# Frontend sends: { messages: [...] }  (full chat history)
# Backend returns: { cv: { name, summary, skills, ... } }
@app.route("/generate-cv-from-chat", methods=["POST"])
def generate_cv_from_chat():
    if is_rate_limited():
        return jsonify({"error": "Too many requests. Please wait a moment."}), 429

    data = request.get_json()
    messages = data.get("messages", [])

    if not messages:
        return jsonify({"error": "No conversation provided"}), 400

    # Convert messages array into readable conversation text
    conversation_text = ""
    for msg in messages:
        role = "User" if msg["role"] == "user" else "RojgarSathi"
        conversation_text += f"{role}: {msg['content']}\n\n"

    try:
        response = client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": CV_FROM_CHAT_PROMPT},
                {"role": "user", "content": f"Here is the conversation:\n\n{conversation_text}\n\nPlease extract the details and generate the CV JSON."}
            ],
            max_completion_tokens=1500,
            temperature=0.2  # very low — we want precise extraction
        )

        raw = response.choices[0].message.content.strip()

        # Clean markdown fences if present
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        raw = raw.strip()

        cv_data = json.loads(raw)
        return jsonify({"cv": cv_data})

    except json.JSONDecodeError:
        return jsonify({"error": "CV generation failed. Please try again."}), 500
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# --- /generate-cv-from-form ---------------------------------
# Generates CV from manual form data (direct cv.html visit)
# Frontend sends: { profile: { name, skills, education, ... } }
# Backend returns: { cv: { name, summary, skills, ... } }
@app.route("/generate-cv-from-form", methods=["POST"])
def generate_cv_from_form():
    if is_rate_limited():
        return jsonify({"error": "Too many requests. Please wait a moment."}), 429

    stats["cvs_generated"] += 1

    data = request.get_json()
    profile = data.get("profile", {})

    if not profile:
        return jsonify({"error": "No profile data provided"}), 400

    profile_text = "\n".join(
        f"{key}: {value}" for key, value in profile.items() if value
    )

    try:
        response = client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": CV_FROM_FORM_PROMPT},
                {"role": "user", "content": f"Generate a CV for:\n\n{profile_text}"}
            ],
            max_completion_tokens=1500,
            temperature=0.3
        )

        raw = response.choices[0].message.content.strip()

        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        raw = raw.strip()

        cv_data = json.loads(raw)
        return jsonify({"cv": cv_data})

    except json.JSONDecodeError:
        return jsonify({"error": "CV generation failed. Please try again."}), 500
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# --- /interview ---------------------------------------------
# Mock interview conversation
# Frontend sends: { messages: [...], job_role: "..." }
# Backend returns: { reply: "..." }
@app.route("/interview", methods=["POST"])
def interview():
    if is_rate_limited():
        return jsonify({"error": "Too many requests. Please wait a moment."}), 429

    data      = request.get_json()
    messages  = data.get("messages", [])
    job_role  = data.get("job_role", "General position")
    lang_mode = data.get("lang_mode", "both")

    # Count as new interview only on first message
    if not messages:
        stats["interviews_practiced"] += 1  # 'en', 'np', or 'both'

    # Build system prompt with correct language rule
    system = get_interview_prompt(lang_mode, job_role)

    if not messages:
        messages = [{"role": "user", "content": f"I want to practice for a {job_role} interview. Please start."}]

    try:
        response = client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": system},
                *messages
            ],
            max_completion_tokens=600,
            temperature=0.7
        )
        reply = response.choices[0].message.content
        return jsonify({"reply": reply})

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# --- /stats -------------------------------------------------
# Returns live usage statistics for the dashboard page
@app.route("/stats", methods=["GET"])
def get_stats():
    from collections import Counter

    # Calculate top job categories from search history
    cat_counts = Counter(stats["job_searches"])
    top_categories = [
        {"category": cat, "count": count}
        for cat, count in cat_counts.most_common(5)
    ] if cat_counts else [
        {"category": "IT", "count": 0},
        {"category": "Marketing", "count": 0},
        {"category": "Finance", "count": 0},
    ]

    # Language breakdown
    total_lang = sum(stats["languages"].values()) or 1
    lang_breakdown = {
        "en":   round(stats["languages"]["en"]  / total_lang * 100),
        "np":   round(stats["languages"]["np"]  / total_lang * 100),
        "both": round(stats["languages"]["both"] / total_lang * 100),
    }

    return jsonify({
        "users_helped":         stats["users_helped"],
        "cvs_generated":        stats["cvs_generated"],
        "interviews_practiced": stats["interviews_practiced"],
        "scorecards_generated": stats["scorecards_generated"],
        "chat_messages":        stats["chat_messages"],
        "top_categories":       top_categories,
        "languages":            lang_breakdown,
        "total_jobs":           len(JOB_LISTINGS),
    })


# --- /scorecard ---------------------------------------------
# Takes the full interview conversation and returns a detailed
# structured scorecard with scores per category as JSON
# Frontend sends: { messages: [...], job_role: "..." }
# Returns: { scorecard: { categories: [...], overall: {...}, tips: [...] } }
@app.route("/scorecard", methods=["POST"])
def scorecard():
    if is_rate_limited():
        return jsonify({"error": "Too many requests. Please wait a moment."}), 429

    stats["scorecards_generated"] += 1

    data      = request.get_json()
    messages  = data.get("messages", [])
    job_role  = data.get("job_role", "General position")
    lang_mode = data.get("lang_mode", "both")

    if not messages:
        return jsonify({"error": "No interview data provided"}), 400

    # Build conversation text for analysis
    conversation = ""
    for msg in messages:
        role = "Interviewer" if msg["role"] == "assistant" else "Candidate"
        conversation += f"{role}: {msg['content']}\n\n"

    # Language instruction for scorecard
    lang_note = ""
    if lang_mode == "np":
        lang_note = "Write all text fields in Devanagari Nepali."
    elif lang_mode == "both":
        lang_note = "Detect the language the candidate used most and write all text fields in that language."
    else:
        lang_note = "Write all text fields in English."

    SCORECARD_PROMPT = f"""
You are an expert interview evaluator. Analyze the interview transcript below and return a detailed scorecard as JSON.

{lang_note}

Return ONLY a valid JSON object with this exact structure (no extra text, no markdown):
{{
  "categories": [
    {{
      "name": "Communication",
      "score": 0-10,
      "comment": "1-2 sentence evaluation",
      "tip": "One specific improvement tip"
    }},
    {{
      "name": "Confidence",
      "score": 0-10,
      "comment": "1-2 sentence evaluation",
      "tip": "One specific improvement tip"
    }},
    {{
      "name": "Technical Knowledge",
      "score": 0-10,
      "comment": "1-2 sentence evaluation",
      "tip": "One specific improvement tip"
    }},
    {{
      "name": "Relevance of Answers",
      "score": 0-10,
      "comment": "1-2 sentence evaluation",
      "tip": "One specific improvement tip"
    }},
    {{
      "name": "Professionalism",
      "score": 0-10,
      "comment": "1-2 sentence evaluation",
      "tip": "One specific improvement tip"
    }}
  ],
  "overall": {{
    "score": 0-10,
    "summary": "2-3 sentence overall summary of the candidate",
    "strongest": "Their single biggest strength",
    "weakest": "The one area that needs most work",
    "verdict": "one of: Excellent, Good, Needs Improvement, Not Ready"
  }}
}}

Be honest but kind. Scores should reflect actual performance — not everyone gets 8+.
The job role being interviewed for is: {job_role}
"""

    try:
        response = client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": SCORECARD_PROMPT},
                {"role": "user",   "content": f"Here is the interview transcript:\n\n{conversation}\n\nPlease evaluate and return the scorecard JSON."}
            ],
            max_completion_tokens=1200,
            temperature=0.3  # low = consistent, structured output
        )

        raw = response.choices[0].message.content.strip()

        # Strip markdown fences if present
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        raw = raw.strip()

        scorecard_data = json.loads(raw)
        return jsonify({"scorecard": scorecard_data})

    except json.JSONDecodeError:
        return jsonify({"error": "Scorecard generation failed. Please try again."}), 500
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# --- /jobs --------------------------------------------------
# Returns job listings from jobs.json
# Optional filters: ?category=IT or ?role=developer
@app.route("/jobs", methods=["GET"])
def get_jobs():
    role_filter = request.args.get("role", "").lower()
    category_filter = request.args.get("category", "").lower()

    # Track job category searches
    if category_filter and category_filter != "all":
        stats["job_searches"].append(category_filter)

    jobs = JOB_LISTINGS

    if role_filter:
        jobs = [j for j in jobs if role_filter in j.get("title", "").lower()
                or role_filter in j.get("description", "").lower()]

    if category_filter:
        jobs = [j for j in jobs if category_filter in j.get("category", "").lower()]

    return jsonify({"jobs": jobs, "total": len(jobs)})


# --- /career-roadmap ----------------------------------------
# Generates a personalized 6 month career roadmap
# Frontend sends: { "current_skills": "...", "dream_job": "...", "experience": "..." }
# Backend returns: { "roadmap": [ {month, title, goals, resources, project} ] }
@app.route("/career-roadmap", methods=["POST"])
def career_roadmap():

    if is_rate_limited():
        return jsonify({"error": "Too many requests. Please wait a moment."}), 429

    data = request.get_json()
    current_skills = data.get("current_skills", "")
    dream_job = data.get("dream_job", "")
    experience = data.get("experience", "No experience yet")

    if not dream_job:
        return jsonify({"error": "Please provide a dream job"}), 400

    # Build the prompt
    prompt = f"""
You are RojgarSathi, a career coach for young job seekers in Kathmandu, Nepal.

Create a realistic and detailed 6-month career roadmap for this person:
- Current skills: {current_skills}
- Dream job: {dream_job}
- Experience level: {experience}

IMPORTANT: Return ONLY a valid JSON array. No extra text. No markdown. Just JSON.

Use exactly this structure:
[
  {{
    "month": 1,
    "title": "Short title for this month (e.g. Build the Foundation)",
    "focus": "One sentence describing the main focus this month",
    "goals": ["goal 1", "goal 2", "goal 3"],
    "learn": ["specific thing to learn 1", "specific thing to learn 2"],
    "project": "One specific hands-on project to build this month",
    "job_action": "One specific job/career action to take this month (e.g. update LinkedIn, apply to internships)"
  }}
]

Rules:
- Make it realistic for someone in Kathmandu, Nepal
- Mention specific free resources available in Nepal (YouTube, free courses)
- job_action should get more serious each month
  (Month 1-2: prepare, Month 3-4: start applying, Month 5-6: interview and negotiate)
- Keep goals achievable — not overwhelming
- Write everything in English
- Return all 6 months
"""

    try:
        response = client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "user", "content": prompt}
            ],
            max_completion_tokens=2000,
            temperature=0.7
        )

        raw = response.choices[0].message.content.strip()

        # Clean markdown if present
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]
        raw = raw.strip()

        roadmap = json.loads(raw)
        return jsonify({"roadmap": roadmap})

    except json.JSONDecodeError:
        return jsonify({"error": "Roadmap generation failed. Please try again."}), 500
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# --- /tts ---------------------------------------------------
# Converts text to speech using Nexalaris TTS API
# Frontend sends: { "text": "Welcome! Tell me about yourself." }
# Backend returns: audio file (mp3) that browser plays directly
#
# WHY this is in the backend and not frontend:
# The API key must stay secret — we never put it in JS code.
# So frontend sends the text here, we call TTS with the key,
# and we send the audio back.
@app.route("/tts", methods=["POST"])
def tts():

    data = request.get_json()
    text      = data.get("text", "")
    lang_mode = data.get("lang_mode", "en")

    if not text:
        return jsonify({"error": "No text provided"}), 400

    # Nexalaris TTS endpoint and key
    tts_url = "https://swedencentral.tts.speech.microsoft.com/cognitiveservices/v1"
    api_key = os.environ.get("AZURE_OPENAI_KEY")

    # Pick voice based on language
    # en-US-JennyNeural = natural English female voice
    # ne-NP-HemkalaNeural = natural Nepali female voice
    if lang_mode == "np":
        voice_lang = "ne-NP"
        voice_name = "ne-NP-HemkalaNeural"
    else:
        voice_lang = "en-US"
        voice_name = "en-US-JennyNeural"

    # SSML = Speech Synthesis Markup Language
    ssml = f"""<speak version='1.0' xml:lang='{voice_lang}'>
    <voice xml:lang='{voice_lang}' xml:gender='Female' name='{voice_name}'>
        {text}
    </voice>
</speak>"""

    try:
        # Send request to Microsoft TTS service
        tts_response = http_requests.post(
            tts_url,
            headers={
                "Ocp-Apim-Subscription-Key": api_key,  # the secret key
                "Content-Type": "application/ssml+xml",  # we're sending SSML
                "X-Microsoft-OutputFormat": "audio-16khz-128kbitrate-mono-mp3"  # mp3 format
            },
            data=ssml.encode("utf-8")
        )

        # If TTS returned an error
        if tts_response.status_code != 200:
            return jsonify({
                "error": f"TTS failed: {tts_response.status_code}",
                "detail": tts_response.text
            }), 500

        # Send the audio file back to the frontend
        # Frontend will receive this as audio and play it
        return Response(
            tts_response.content,
            mimetype="audio/mpeg",  # tell browser this is an mp3 audio file
            headers={"Content-Disposition": "inline"}
        )

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# --- /stt ---------------------------------------------------
# Converts voice recording to text using Nexalaris STT API
# Frontend sends: audio file (wav/webm) as multipart form data
# Backend returns: { "text": "transcribed text" }
@app.route("/stt", methods=["POST"])
def stt():

    # Get the audio file sent by the browser
    if "audio" not in request.files:
        return jsonify({"error": "No audio file provided"}), 400

    audio_file = request.files["audio"]
    audio_data = audio_file.read()

    # Nexalaris STT endpoint — uses gpt-4o-transcribe model
    stt_url = "https://nexalaris-tech.openai.azure.com/openai/deployments/gpt-4o-transcribe/audio/transcriptions?api-version=2025-01-01-preview"
    api_key = os.environ.get("AZURE_OPENAI_KEY")

    try:
        # Send audio to STT service
        stt_response = http_requests.post(
            stt_url,
            headers={
                "api-key": api_key
            },
            files={
                "file": ("audio.webm", audio_data, "audio/webm")
            },
            data={
                "model": "gpt-4o-transcribe"
            }
        )

        if stt_response.status_code != 200:
            return jsonify({
                "error": f"STT failed: {stt_response.status_code}",
                "detail": stt_response.text
            }), 500

        result = stt_response.json()
        transcribed_text = result.get("text", "")
        return jsonify({"text": transcribed_text})

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ============================================================
if __name__ == "__main__":
    app.run(debug=True, port=5000)
