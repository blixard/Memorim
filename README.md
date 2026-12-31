# Memorim

A moonlit koi pond that holds your memories. Catch each glowing fish to open a
polaroid; catch them all and the sky fills with lanterns for the New Year.

There is nothing to install or build: open `index.html` in a browser.

## Make it yours

1. Open `admin.html` in Chrome or Edge on a computer.
2. Add as many photos as you like, each with a date and a note. Set the opening
   text, the final message, and whether the kiss button appears.
3. Press **Preview** to try the pond and the final page, or **Open page** to see
   the real page with your details in a new tab, even before saving.
4. Press **Save to site** and choose this folder (the one with `index.html`).
   The editor writes `content.js` and puts your photos in `photos/`.

In other browsers the button is **Download zip** instead. Unzip it into this
folder, replacing `content.js`.

Until you save, changes are kept only in the browser you are using. Photos are
shrunk to 1400 px and lose hidden data such as GPS location. Removing a memory
doesn't delete its photo from `photos/`; delete the file yourself if you don't
want it uploaded.

## Share it

Upload the folder to any static host, such as GitHub Pages, and upload it again
after each save. Anyone with the link (or access to a public repository) can see
the photos and notes, so choose a private option if that matters.

The editor has no password and doesn't need one: it can only change files on the
computer it is used from, never the live site. You can leave `admin.html` out of
the upload.

## How it fits together

| File | Role |
| --- | --- |
| `content.js` | All the content and theme settings, as one object |
| `index.html`, `js/pond.js` | The site. Reads `content.js`, holds no content |
| `admin.html`, `js/admin.js` | The editor. Writes `content.js` |
| `js/drawings.js` | Placeholder drawings for memories without a photo |
| `js/zip.js` | Zip download |

These settings are in `content.js` but not in the editor: `theme` (colours),
`koiCount`, `finale.hint`, and `finale.kissMessages` (each line shows from that
number of kisses on). The editor keeps whatever you put there.

To add a simple setting to the editor, add an input with
`data-path="where.it.lives"` to `admin.html`, then use it in `js/pond.js`.
