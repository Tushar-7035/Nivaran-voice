# Nivaran

Voice-first civic complaint assistant for Hindi/English speakers. One core flow, end to end:

**speak a complaint -> app extracts category, location and duration -> reads it back -> user says "haan" -> complaint saved with a reference ID -> user can ask for the status by voice.**

## Run

```bash
docker compose up --build      # then open http://localhost:3000
# or, without Docker:
npm install && npm start
```

No API keys are needed. Speech recognition uses the browser's Web Speech API (use Chrome; it needs HTTPS or localhost). Browsers without it can answer through the text box.

## Try it
- "Hamare mohalle mein teen din se paani nahi aa raha, Rajendra Nagar"
- Say "Meri shikayat ka kya hua?" for the status of your latest complaint.
- The **Shikayatein** tab lists all complaints; "Aage badhayein" moves one through Submitted, Under review, Resolved (demo helper).

## How it works
- `public/index.html`: voice loop (listen -> understand -> confirm -> save -> speak) and the tracking dashboard.
- `server.js`: Express API. `/api/parse` is a rule-based extractor for Hindi/English/Hinglish, so the app works with no AI service. Complaints are stored in `data/complaints.json`.

## Limits of the prototype
Complaints are saved to Nivaran only (no emails or government portals yet). The extractor covers five categories and common area words; unknown places are asked for by voice.
