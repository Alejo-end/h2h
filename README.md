# H2H

H2H is a MIDI interface for two computers. It connects them over USB MIDI and gives both a MIDI
IN and a MIDI OUT. This repository is the source of its website.

- Live site: https://alejo-end.github.io/h2h/
- More work: https://alejandrodeleon.space

To ask for a unit, open an issue with the "Ask for an H2H" form.

## Run the site

```
npm install
npm run dev        # http://localhost:5173
npm run build      # the static site in dist/
```

## Deploy

GitHub Pages serves the site from the `gh-pages` branch. Build with the base path `/h2h/`, then
push `dist/` to `gh-pages` as one commit. `tools/deploy.sh` does both:

```
tools/deploy.sh
```

## Case files

`public/print/` holds the case parts as STL files and a PrusaSlicer project, so owners can print
their own case.

## License

- Code (`src/`, `tools/`, `index.html`, build configuration): GPL 3.0, full text in `LICENSE-CODE`.
- Hardware files (`public/print/`, `public/model/`): CC BY-NC-SA 4.0.
- The H2H name, logo, photos and page text: all rights reserved.
- Fonts: Hanken Grotesk and Geist Mono, SIL Open Font License 1.1, in `src/design/fonts/`.

See `LICENSE` for details.
