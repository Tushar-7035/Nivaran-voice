# Nivaran

Voice-first civic complaint assistant for India (Hindi and English). The citizen speaks; Nivaran fills in the complaint form, asks only for what is missing, confirms by voice, emails the complaint to the department and gives a ticket number.

## Run

```bash
docker compose up --build      # then open http://localhost:3000
# or without Docker:
npm install && npm start
```

Use **Chrome** (speech recognition needs it, plus localhost or HTTPS). No API key is needed to start the app.

## How it works
1. Tap the mic and describe the problem, for example "Gandhi Nagar mein teen din se paani nahi aa raha".
2. The form on the right fills itself: problem type, address, and ward number and pincode (looked up from the area, because most people do not know their ward).
3. Nivaran asks only for what is missing (usually the mobile number), reads everything back and waits for "haan" / "yes". If it hears the wrong number of digits it says how many it heard and asks again.
4. The complaint is saved, emailed to the department, and a ticket number (NIV-1234) is read out and shown.
5. Say "meri shikayat ka kya hua?" (or "status of my complaint") to hear the latest status. Say a ticket number to check another one.

The mic stops listening **5 seconds after you stop speaking**; tapping the mic ends it sooner. Everything can also be typed in the form. The header has a Hindi/English switch and a light/dark theme switch.

## Email setup (optional)
Copy `.env.example` to `.env` and fill it in (a Gmail App Password works for a test inbox). With Docker, put the same variables in a `.env` file next to `docker-compose.yml`. Without them, complaints are saved and ticketed but the app says honestly that email is not set up. Government portals have no public API, so in this prototype every complaint goes to the test inbox in `MAIL_TO` (per-department overrides: `MAIL_WATER`, `MAIL_ROADS`, ...).

## Ward numbers and pincodes
`areas.json` maps area names (English and Hindi) to a ward number and pincode. **The values in it are sample placeholders for the demo.** Replace them with real data: the ward list from your city's municipal corporation and the India Post pincode directory. If an area is not in the file, the fields stay empty and the citizen or the form can fill them in. The ward depends on the area, not on the type of complaint; the type only decides which department is emailed.

## Under the hood
- `public/index.html`: the whole UI and voice loop (browser speech recognition and speech synthesis, which are free).
- `server.js`: Express API, rule-based extraction of category, address, ward, pincode and mobile number (Hindi, English, Hinglish, Devanagari digits), email sending, storage in `data/complaints.json`.

## Limits of the prototype
- Hindi and English only. Numbers spoken in Hindi, English or Hinglish (including "double nine") are understood, but speech recognition can still mishear digits, which is why the app always reads the number back. The voice quality depends on the voices installed on the device.
- Status updates are moved by a demo button in the Complaints tab; in production the department's reply would do this.
- Full mobile numbers are stored in `data/complaints.json` and the email only; the API returns them masked.
