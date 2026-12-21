# 0023. Fonts ship inside the app build, as files in the repo

- Status: Accepted (amended 2026-12-21, 027: Manrope replaces Inter and Barlow Condensed)
- Date: 2026-12-12
- Feature: specs/023-scoreboard-look

## Context
The Scoreboard look (023) uses Inter for body text and Barlow Condensed for page titles and times. Until now the app used the system font. Fonts can reach a React Native app three ways: loaded from the network at run time, loaded from the app's JavaScript assets at start (`useFonts`), or embedded in the native build. `expo-font` 58 is already in the build (part of `expo`; pod `ExpoFont`), and its config plugin can embed fonts.

## Decision
- The five faces the app uses (Inter Regular, SemiBold, Bold; Barlow Condensed Bold, ExtraBold) are committed under `apps/mobile/assets/fonts/`, each file named after its PostScript name (`Inter-Regular.ttf`), with each family's SIL OFL 1.1 licence and a `SOURCES.md` giving where each came from (`@expo-google-fonts/inter@0.4.3`, `@expo-google-fonts/barlow-condensed@0.4.1`, both Google Fonts builds) and its sha256.
- They are embedded by the `expo-font` config plugin in `app.config.ts`. The theme names faces by PostScript name, which is also the Android family name because the files carry that name.
- With a named face, text sets no `fontWeight` (the face carries the weight).
- No new npm dependency is added.

## Alternatives considered
- `@expo-google-fonts/*` as dependencies with `useFonts` at start: no rebuild, but the splash must wait for the fonts on every cold start and the phone tests can begin before text settles. Two packages that ship dozens of unused faces.
- The same packages as dependencies, embedded through the plugin: works, but the files' names (`Inter_400Regular`) differ from their PostScript names, so iOS and Android would need different family names in the theme.
- Network loading (Google Fonts): a request to a third party from a children's app on every start (Principle IX's spirit), and no text font offline.

## Consequences
- The first build after this change is a cold build (about 6 minutes more, once), for `scripts/verify` and for each developer's simulator dev client.
- About 1.2 MB of font files in the repo and in the app.
- A new face or weight means copying one more file, recording it in `SOURCES.md` and adding it to the plugin list.
- Looks that don't use these fonts (Calm) keep the system font; the files stay in the build.

## Amendment (027, 2026-12-21)
Direction G ("Connected feel") uses one family, Manrope, so the Scoreboard and Calm looks and their fonts are gone. The four faces the app uses are Manrope Regular, SemiBold, Bold and ExtraBold (`@expo-google-fonts/manrope@0.4.3`), committed under `apps/mobile/assets/fonts/` by PostScript name with the SIL OFL 1.1 licence and sha256 in `SOURCES.md`. Inter and Barlow Condensed files and licences are deleted. Everything else above stands: embedded by the `expo-font` plugin, no `fontWeight` on a named face, no new npm dependency (the tarball was fetched with `npm pack` and copied). About 0.5 MB of font files now, down from 1.2 MB. The system font is still used in the chat room at the largest text sizes (`SystemFontAbove`).
