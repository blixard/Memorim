# Memorim

A moonlit koi pond that holds your memories. Catch each glowing fish to open a
polaroid; catch them all and the sky fills with lanterns for the New Year.

There is nothing to install or build: open `index.html` in a browser.

It works in one of two ways:

- **One pond.** You edit it on your computer and upload the folder. No accounts.
- **A pond for everyone.** People sign in with Google, make their own pond, and
  get a private link to share. This uses Firebase's free plan, with no card.

## One pond: make it yours

1. Open `admin.html` in Chrome or Edge on a computer.
2. Add as many photos as you like, each with a date and a note. Set the opening
   text, the final message, and whether the button that
   sends hearts appears and what it's called ("Send a kiss", "Send a hug"…). Turn
   the chime and music on or off.
3. Press **Preview** to try the pond and the final page, or **Open page** to see
   the real page with your details in a new tab, even before saving.
4. Press **Save to site** and choose this folder (the one with `index.html`).
   The editor writes `content.js` and puts your photos in `photos/`.

In other browsers the button is **Download zip** instead. Unzip it into this
folder, replacing `content.js`.

When a photo includes the date it was taken or its GPS position, the editor fills
in the date and the nearest town. This happens in the browser, using the town list
in `js/places.js`; positions are never sent anywhere. Many photos have lost these
details: messaging apps usually remove them, Android's photo picker often hides
the location, and on an iPhone the location is only included if it's turned on
under **Options** when choosing photos.

Until you save, changes are kept only in the browser you are using. Photos are
shrunk to 1400 px and lose hidden data such as GPS location. Removing a memory
doesn't delete its photo from `photos/`; delete the file yourself if you don't
want it uploaded.

### Share it

Upload the folder to any static host, such as GitHub Pages, and upload it again
after each save. Anyone with the link (or access to a public repository) can see
the photos and notes, so choose a private option if that matters.

Used this way, the editor has no password and doesn't need one: it can only change files on the
computer it is used from, never the live site. You can leave `admin.html` out of
the upload.

## Let everyone make their own

Leave the sample memories in `content.js`: it becomes the public front page and
the starting point for each new pond, so keep anything personal out of it.

### Set up Firebase (once)

1. At <https://console.firebase.google.com>, create a project. Stay on the free
   Spark plan and don't add billing.
2. **Authentication**: get started, then enable **Google** as a sign-in method.
3. **Firestore Database**: create a database, Standard edition, in production
   mode. Choose a location near your users; it can't be changed later.
4. **Project settings > Your apps**: add a web app and copy its `firebaseConfig`
   values into `js/firebase-config.js`.
5. In this folder, with Node.js installed, run these with your own project ID:

   ```
   npx firebase-tools login
   npx firebase-tools deploy --project your-project-id
   ```

The last command prints the site's address. It uploads the site and
`firestore.rules`, which protects everyone's data, so run it again after changing
either. If you host the site elsewhere, still deploy the rules with
`--only firestore:rules`, and add the site's domain under **Authentication >
Settings > Authorized domains**.

### Try it on your computer

Add `localhost` to the authorized domains, run
`npx firebase-tools serve --only hosting --project your-project-id`, and open
<http://localhost:5000>. This uses your real project and its data.

To test without touching real data, add `emulators: true` to the config and run
`npx firebase-tools emulators:start --project demo-memorim` (needs Java), then
open <http://127.0.0.1:5000>. Remove `emulators` before deploying.

### Limits

Each account has one pond with up to 50 memories. Photos are shrunk to 1000 px
and at most 280 KB. Firebase's free plan stores 1 GB in total, roughly 4,000
photos at full size, and sends 10 GB a month, roughly 3,000 full viewings of a
12-photo pond. When a limit is reached, the site stops loading ponds until it
resets; you are not charged.

### Privacy

A pond's link is hard to guess and ponds can't be listed, but anyone who has the
link can view it. As the site's owner you can see everything stored, in the
Firebase console. People can delete their pond, photos and account from the
editor.

## How it fits together

| File | Role |
| --- | --- |
| `content.js` | All the content and theme settings, as one object |
| `index.html`, `js/pond.js` | The site. Reads `content.js`, holds no content |
| `admin.html`, `js/admin.js` | The editor. Writes `content.js` |
| `js/firebase-config.js` | Turns accounts on |
| `js/cloud.js` | Accounts and online storage; the only file that knows about Firebase |
| `firestore.rules` | Who can read and change what, and the hard limits |
| `firebase.json` | Tells Firebase what to upload |
| `js/sound.js` | The chime and music, generated in the browser |
| `js/drawings.js` | Placeholder drawings for memories without a photo |
| `js/photo-info.js` | Reads a photo's date and place |
| `js/places.js` | Town list from [GeoNames](https://www.geonames.org), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `js/zip.js` | Zip download |

These settings are in `content.js` but not in the editor: `theme` (colours),
`koiCount`, `finale.hint`, and `finale.kissMessages` (each line shows from that
number of taps on, with `{count}`, `{one}` and `{many}` filled in). The editor keeps whatever you put there.

To add a simple setting to the editor, add an input with
`data-path="where.it.lives"` to `admin.html`, then use it in `js/pond.js`. With accounts on, also
add it to `pack` in `js/cloud.js`, which lists what is stored.
