# Nivaran

**Voice-first civic complaint assistant for India (Hindi and English).**
The citizen speaks. Nivaran fills in the complaint form, asks only for what is missing, confirms by voice, gives a ticket number, and emails the complaint to the department (when email is set up).

Built for the Scaler x Wispr Flow "India Runs on Voice" hackathon, Round 2 (theme: public infrastructure and civic services).

## The problem
When water, electricity, roads, sanitation or streetlights fail, people have to find the right department and fill out English-heavy forms. Many give up or depend on a middleman. Nivaran lets them just speak, in Hindi or English, and handles the form for them.

## Run

Requirements: Docker, **or** Node.js 22 (20.12 or newer). Chrome is needed for voice, because Safari and Firefox do not support the speech recognition used here.

```bash
docker compose up --build      # then open http://localhost:3000 in Chrome
# or without Docker:
npm install && npm start
```

No API key is needed to start the app. Voice needs localhost or HTTPS, and an internet connection.

To reset the demo data, stop the app and delete `data/complaints.json`. The three sample complaints come back.

## How it works
1. Tap the mic and describe the problem, for example "Gandhi Nagar mein teen din se paani nahi aa raha".
2. The form on the right fills itself: problem type, address, and ward number and pincode (looked up from the area, because most people do not know their ward).
3. Nivaran asks only for what is missing (usually the mobile number), reads everything back, and waits for "haan" or "yes". If it hears the wrong number of digits, it says how many it heard and asks again.
4. The complaint is saved, emailed to the department, and a ticket number (for example NIV-1234) is read out and shown.
5. Say "meri shikayat ka kya hua?" (or "status of my complaint") to hear the latest status. Say a ticket number to check a different complaint.

Voice details:
- The mic stops listening **5 seconds after you stop speaking**. Tapping the mic ends it sooner.
- Everything can also be typed into the form. Voice is the main way, typing is the backup.
- The header has a Hindi/English switch and a light/dark theme switch.
- Numbers spoken in Hindi, English or Hinglish (including "double nine") are understood, and the app always reads the mobile number back before sending.

## Email setup (optional)
Copy `.env.example` to `.env` and fill it in (a Gmail App Password works for a test inbox). With Docker, put the same variables in a `.env` file next to `docker-compose.yml`.

Without these settings, complaints are still saved and ticketed, and the app says honestly that email is not set up. Government portals have no public API, so in this prototype every complaint goes to the test inbox in `MAIL_TO` (per-department overrides: `MAIL_WATER`, `MAIL_ROADS`, and so on).

## Ward numbers and pincodes
`areas.json` maps area names (English and Hindi) to a ward number and pincode. **The values in it are sample placeholders for the demo.** Replace them with real data: the ward list from your city's municipal corporation and the India Post pincode directory. If an area is not in the file, the fields stay empty and the citizen can fill them in on the form. The ward depends on the area, not on the type of complaint; the complaint type only decides which department is emailed.

## Under the hood
- `public/index.html`: the whole UI and the voice loop (browser speech recognition and speech synthesis, which are free).
- `server.js`: Express API, rule-based extraction of category, address, ward, pincode and mobile number (Hindi, English, Hinglish, Devanagari digits), email sending with Nodemailer, and storage in `data/complaints.json`.
- `Dockerfile` and `docker-compose.yml`: one-command start on port 3000.

Because extraction is rule-based, the app works with no AI service, API key or cost. If the browser's speech service is unavailable, the form still works by typing.

## Privacy
Nivaran does not record or store audio. Chrome's speech recognition sends audio to Google's servers to produce text, so voice needs an internet connection. Complaint details, including the mobile number, are stored in `data/complaints.json` and in the email. The API only returns masked mobile numbers.

## Limits of the prototype
- Hindi and English only. Speech recognition can still mishear digits or place names, which is why the app reads everything back before sending.
- Voice quality depends on the voices installed on the device.
- Ward and pincode data is sample data for a few areas in Meerut.
- Status updates are moved by a demo button in the Complaints tab. In production, the department's reply would do this.
- Complaints are emailed to one test inbox, not to real department addresses.

## Next steps
- More Indian languages.
- Real ward and pincode data from municipal sources, and real department email addresses and, where available, official grievance portal integrations.
- A WhatsApp and phone-call version for people without smartphones.
- A server-side speech model so voice works without depending on Chrome.
