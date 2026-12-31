/* The pond's sound, made in the browser rather than played from files: a chime that
   climbs with each fish caught, and quiet music that never quite repeats.

   Browsers only allow sound after a tap or key press, so everything starts then. */

// Notes in semitones from middle D. The chime and melody use only D major
// pentatonic, so whatever sounds together is in tune.
const PENTATONIC = [0, 2, 4, 7, 9];
const pitch = semitones => 293.66 * 2 ** (semitones / 12);
const step = n => PENTATONIC[((n % 5) + 5) % 5] + 12 * Math.floor(n / 5);

const CHORDS = [[-12, -5, 2, 4], [-15, -8, -3, 4], [-19, -12, -3, 0], [-17, -10, -5, 2]];   // D, Bm, G, A, with soft added notes
const BAR = 7;                                   // seconds per chord

// Every instrument, connected to one audio context.
function makeInstruments(ctx) {
  const out = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 4 });
  const master = new GainNode(ctx, { gain: .8 });
  out.connect(master).connect(ctx.destination);

  // The echo of an open, quiet place: noise that fades over three seconds.
  const tail = ctx.createBuffer(2, ctx.sampleRate * 3, ctx.sampleRate);
  for (const side of [0, 1]) {
    const data = tail.getChannelData(side);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  }
  const echo = new ConvolverNode(ctx, { buffer: tail });
  echo.connect(new GainNode(ctx, { gain: .5 })).connect(out);

  function tone(type, frequency, at, attack, length, volume, destination) {
    const wave = new OscillatorNode(ctx, { type, frequency });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + attack);
    gain.gain.exponentialRampToValueAtTime(.0001, at + length);
    wave.connect(gain).connect(destination);
    wave.start(at);
    wave.stop(at + length + .05);
  }

  // A struck bell: a pure note plus fainter, faster-fading overtones.
  function bell(semitones, at, volume, pan = 0) {
    const place = new StereoPannerNode(ctx, { pan });
    place.connect(out);
    place.connect(echo);
    const f = pitch(semitones);
    tone("sine", f, at, .006, 2.4, volume, place);
    tone("sine", f * 2, at, .004, 1.3, volume * .3, place);
    tone("sine", f * 4.07, at, .002, .45, volume * .1, place);
  }

  let wander = 5;                                // the melody's place on the scale
  return {
    master,
    // Five rising notes. `progress` (0 to 1) lifts the start as the pond empties.
    chime(at, progress = 0) {
      const first = 3 + Math.round(progress * 5);
      for (let i = 0; i < 5; i++) bell(step(first + i), at + i * .13, .15 + i * .012, -.4 + i * .2);
    },
    // A longer climb for the moment the sky opens.
    flourish(at) {
      for (let i = 0; i < 11; i++) bell(step(i), at + i * .17, .12, Math.sin(i) * .5);
    },
    bar(at, number) {
      const soft = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 750 });
      soft.connect(out);
      soft.connect(echo);
      const chord = CHORDS[number % CHORDS.length];
      for (const note of chord) for (const detune of [-.04, .04]) tone("triangle", pitch(note + detune), at, 2.8, BAR + 3.5, .035, soft);
      tone("sine", pitch(chord[0] - 12), at, 1.5, BAR + 1, .07, soft);
      for (let beat = 0; beat < 7; beat++) {
        if (Math.random() > (beat % 2 ? .3 : .6)) continue;
        wander = Math.max(2, Math.min(10, wander + Math.round(Math.random() * 4 - 2)));
        bell(step(wander), at + beat * BAR / 7 + Math.random() * .05, .035 + Math.random() * .025, Math.random() * 1.2 - .6);
      }
    },
  };
}

const sound = (() => {
  let ctx = null, play = null, wants = { chime: true, music: true };
  let nextBar = 0, barNumber = 0, muted = false;
  try { muted = localStorage.getItem("memorim:muted") === "1"; } catch { /* private window: start with sound on */ }

  // Books each bar shortly before it is due.
  function keepPlaying() {
    if (!wants.music || ctx?.state !== "running") return;
    if (nextBar < ctx.currentTime) nextBar = ctx.currentTime + .2;
    if (nextBar - ctx.currentTime > 1.5) return;
    play.bar(nextBar, barNumber++);
    nextBar += BAR;
  }

  // Starting audio can take a second, so it's made ready, still silent, before the first tap.
  function prepare() {
    if (ctx || muted || !(wants.chime || wants.music) || !window.AudioContext) return;
    ctx = new AudioContext();
    play = makeInstruments(ctx);
    setInterval(keepPlaying, 500);
  }

  function wake() {
    prepare();
    if (!ctx || muted || document.hidden) return;
    ctx.resume().then(keepPlaying).catch(() => {});
  }

  function showButton() {
    const button = document.getElementById("mute");
    button.setAttribute("aria-pressed", muted);
    button.hidden = !(wants.chime || wants.music);
  }

  return {
    setUp(settings = {}) {
      wants = { chime: settings.chime !== false, music: settings.music !== false };
      for (const event of ["pointerup", "click", "keydown"]) addEventListener(event, wake);
      document.addEventListener("visibilitychange", () => { if (document.hidden) ctx?.suspend(); else if (ctx) wake(); });
      document.getElementById("mute").addEventListener("click", () => {
        muted = !muted;
        try { localStorage.setItem("memorim:muted", muted ? "1" : "0"); } catch { /* not remembered, still works */ }
        if (muted) ctx?.suspend(); else wake();
        showButton();
      });
      showButton();
      setTimeout(prepare, 300);
    },
    // If this is the very first tap, the sound waits the instant until the finger lifts.
    chime(progress) { if (wants.chime) { wake(); if (!muted) play?.chime(ctx.currentTime + .03, progress); } },
    flourish() { if (wants.chime) { wake(); if (!muted) play?.flourish(ctx.currentTime + .6); } },
  };
})();
