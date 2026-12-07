# Wrapped

Turn an exported WhatsApp chat, X archive, or YouTube Music history into a personalized story of your activity.

**Open the app:** [yearwrap.vercel.app](https://yearwrap.vercel.app)

Wrapped processes your archive in your browser and turns the available information into animated cards. Download a PNG poster for any supported export. Where the browser supports WebM recording, you can also download an animated story.

## Supported exports

| Service | File to upload |
| --- | --- |
| WhatsApp | One or more exported `.txt` chat files, or the export `.zip` |
| X (formerly Twitter) | Your X archive `.zip` |
| YouTube Music | A Google Takeout `.zip` containing listening history, or `watch-history.json` |

Upload ZIP files as they were exported. The app finds the relevant files inside the archive. For WhatsApp exports, Wrapped asks you to confirm which participant is you before building the cards.

## What you’ll see

Cards are chosen from the data available in the export. Depending on the service and archive, they can include activity totals and trends, streaks, top conversations or artists, commonly used words or emojis, available post engagement, and a personalized profile. Use the Back and Next controls or tap the card to move through the story. The **Home** button returns to the upload screen so you can choose another export.

Some exports omit information. Wrapped hides or labels unavailable stats instead of making them up. X engagement is shown only when counts are present in the archive. YouTube Music exports do not include track durations, so listening hours are estimates based on plays.

## Privacy

Your files are read and processed locally in your browser. Their contents are not uploaded to Wrapped’s server.

## Run it locally

Wrapped is a static web app and has no build step or package installation. Open `index.html` in a modern browser, or serve the folder with a local web server. For example, if Python is installed:

```sh
python -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000).
