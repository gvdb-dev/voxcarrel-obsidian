# VoxCarrel for Obsidian

A side panel that shows the book a note is about, read from your VoxCarrel library on the same Mac.

VoxCarrel is a library manager for audiobooks, ebooks and comics, at https://voxcarrel.com. This plugin is a companion to the app. It does not work without it.

![The book card beside a note in Obsidian](docs/card.png)

## What it does

Free, with the free app:

- A book card in the side panel for the note in front: cover, title, author, series, status, rating and the formats you own.
- An "Open in VoxCarrel" button on the card.
- A command to link a note to a book.
- A command to insert a link to a book.

With VoxCarrel Pro (paid, with a 30-day trial):

- The book's highlights on the card, each with an Insert button that puts it in the note as a quote.
- Search inside the book: highlights, and transcripts where you have made them and shared them with other programs (VoxCarrel, Settings).
- A transcript result shows its time in the audio. Clicking it opens the book in VoxCarrel. It does not start playback at that moment.
- The next book in the series.

Without Pro, the card shows one quiet line saying highlights and search need it, with a link to the trial.

## What it needs

- VoxCarrel 1.0.2 or later for Mac. It is free, from https://voxcarrel.com. Use the official download: an app built from source does not register the `voxcarrel://` link that the plugin uses to open books.
- Obsidian 1.7.2 or later, on a Mac. The plugin is desktop only.

## What it does outside your vault

- It starts a small read-only program that is part of the VoxCarrel app (`voxcarrel-mcp`) to read your library.
- It reads cover pictures from your VoxCarrel library folder.
- It makes no network requests and collects nothing.
- Highlights and search need VoxCarrel Pro, which is paid and has a 30-day trial.

More detail:

- When Obsidian starts, and when you change its settings, the plugin looks for the VoxCarrel app. It runs the Mac's own `plutil` to read the app's identifier from its `Info.plist`, and asks the helper for its version.
- The helper reads the library VoxCarrel last had open, or the folder named in the "Library folder" setting.
- The helper also reads VoxCarrel's own settings and licence (to tell which library was last open and whether Pro is unlocked) and, for search, the transcripts VoxCarrel keeps outside the library folder.
- "Open in VoxCarrel", "Up next" and transcript results open `voxcarrel://` links, which the VoxCarrel app handles.
- Two links, voxcarrel.com and its trial page, open in your browser only when you click them.

In your vault, the plugin writes only what you ask for in a note (the `voxcarrel_book` property, a link or a quote) and its own settings file, `data.json` in its plugin folder. It never writes to the VoxCarrel library.

## Linking a note to a book

A note is linked by a property in its front matter:

```
---
voxcarrel_book: 123
---
```

The number is the book's id in VoxCarrel. Run the command "Link this note to a book", pick the book, and the plugin sets the property for you. Notes written by VoxCarrel Pro's own vault notes feature already carry it.

## Commands

- Show the book card
- Link this note to a book
- Insert a link to a book (puts a Markdown link at the cursor that opens the book in VoxCarrel, and replaces any text you have selected)
- Open this note's book in the app

The ribbon has a book icon that shows the card.

## Settings

- VoxCarrel app: the path to VoxCarrel. Leave it empty to look in `/Applications` and `~/Applications`.
- Library folder: leave it empty to use the library VoxCarrel last had open.

## Install

In Obsidian, open Settings, Community plugins, Browse, and search for VoxCarrel. Install it and turn it on. It is also on the web at https://community.obsidian.md/plugins/voxcarrel.

To install it by hand, copy `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/voxcarrel/`, then turn the plugin on under Settings, Community plugins.

## Build from source

```
npm install
npm run build
```

This makes `main.js` in the project folder. `npm test` runs the tests.

## Licence

MIT. See `LICENSE`.

Source: https://github.com/gvdb-dev/voxcarrel-obsidian. The app's source is at https://github.com/gemglobalventures/voxcarrel.
