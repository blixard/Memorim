# Memorim

A moonlit koi pond that holds your memories. Catch each glowing fish to open a
polaroid; catch them all and the sky fills with lanterns for the New Year.

Everything is in `index.html`. There is nothing to install or build: open the
file in a browser.

## Make it yours

Edit the `CONFIG` object at the top of the script in `index.html`.

| Setting | What it does |
| --- | --- |
| `recipient`, `from`, `year` | Names and year, usable in any text as `{name}`, `{from}`, `{year}` |
| `intro` | Opening title and instructions |
| `memories` | One entry per fish, any number of them |
| `revealInOrder` | `true` tells the story in the listed order; `false` gives each fish its own memory |
| `finale` | Closing title, message, kiss button and kiss counter lines |
| `koiCount`, `theme` | Number of large koi, and every main colour |

To use your own photos, put them in a `photos` folder beside `index.html`:

```js
memories: [
  { image: "photos/beach.jpg", date: "19 July 2026", note: "We stayed until dark.", alt: "Us on the beach" },
],
```

Square photos around 1000 px wide work best; others are cropped to fit. `alt` is
an optional description for screen readers. If an image can't be loaded, a
built-in drawing appears in its place.

## Share it

Upload `index.html` and `photos` to any static host, such as GitHub Pages.
Anyone with the link (or access to a public repository) can see the photos and
notes, so choose a private option if that matters.
