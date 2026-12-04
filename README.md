# Wrapped

Turn your exported WhatsApp chats, X archive, or YouTube Music history into a personalized, shareable year-in-review.

**Website:** [yearwrap.vercel.app](https://yearwrap.vercel.app)

## What it supports

- WhatsApp chat exports as `.txt` files or ZIP archives
- X (Twitter) archive ZIP files
- YouTube Music history from a Google Takeout ZIP or `watch-history.json`

Wrapped reads the files in your browser and builds story-style cards from the information available in each export. The cards vary by service and by which data your archive includes. It does not invent unavailable statistics.

## Privacy

Your archive is processed locally in your browser. Its contents are not uploaded to a server.

## Run locally

This is a static web app. Open `index.html` in a modern browser, or serve this folder with any static file server. No build step is required.

For example, with Python installed:

```sh
python -m http.server 8000
```

Then visit [http://localhost:8000](http://localhost:8000).
