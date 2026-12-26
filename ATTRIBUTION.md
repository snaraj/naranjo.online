# Third-party content attribution

## JetBrains Mono webfont

The site's figure typeface is [JetBrains Mono](https://www.jetbrains.com/lp/mono/),
copyright 2020 The JetBrains Mono Project Authors, used under the SIL Open
Font License 1.1. The license text ships beside the font files as
`frontend/src/assets/fonts/OFL.txt`, per this repository's webfont
convention. The four `.woff2` files are the variable face (weights 100–800,
upright and italic) split into the latin and latin-ext character ranges, as
compiled and subset by the Google Fonts pipeline from the same OFL sources
(fonts.gstatic.com, jetbrainsmono v24); they are vendored here so the page
serves them from its own origin and no visitor request ever leaves it.

Figures, labels, hashes and dates are still set in it. Everything a person
READS is set in Archivo, below.

## Archivo webfont

The ledger's reading face (owner directive, 2026-09-03, issue #287) is
[Archivo](https://fonts.google.com/specimen/Archivo), copyright The Archivo
Project Authors, used under the SIL Open Font License 1.1 — the same licence
and the same convention as the mono face above. The licence text ships beside
the files as `frontend/src/assets/fonts/OFL-Archivo.txt`. The two `.woff2`
files are the variable face, weight 100–900, split into the latin and latin-ext
character ranges by the Google Fonts pipeline from the same OFL sources
(fonts.gstatic.com), and vendored here for the same reason: requirement 1 keeps
this frontend local-origin-only, so no visitor request may leave the origin to
fetch a letterform. One weight axis is what lets the masthead be set at 900 and
the prose at 400 with no second download.

**The latin file is modified (2026-12-25, issue #428).** The pipeline's file
also varies width, 62–125%, and the page draws every word at 100%, the
default. The width variations of its outlines are removed: 1,782 of the 2,382
in its `gvar` table. At 100% they are multiplied by zero, so every weight draws
as it did; at any other width the letters would no longer change shape. Its
glyphs, spacing, kerning, names and axis list are untouched, and the latin-ext
file is the pipeline's own, both axes in it. The licence permits modified
files, and its copyright line reserves no font name, so the family keeps its
name. To make the file again, take the original out of this repository's
history and run the script beside the frontend's build:

    cd frontend
    git show b18d00b:frontend/src/assets/fonts/Archivo-Variable-latin.woff2 > original.woff2
    node scripts/drop-font-axis.mjs original.woff2 smaller.woff2 wdth

| File | Bytes | SHA-256 |
| --- | --- | --- |
| original | 90,096 | `4c98b9d490d1698ec95f2ff17a6c7d0e72691864c0c5d7bc2a2c161b45afe5ad` |
| modified | 38,312 | `db94dcee426d9cbc736cad333d3b3894a5c3782088f53e8f2d78922b33a9acff` |

The compressed bytes depend on the brotli version inside Node; the font tables
inside them do not.

## Instrument Serif webfont

The name and the headings (owner's pick, 2026-10-19) are set in
[Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif),
copyright 2022 The Instrument Serif Project Authors
(https://github.com/Instrument/instrument-serif), used under the SIL Open Font
License 1.1 — the same licence and convention as the faces above. The licence
text ships beside the files as
`frontend/src/assets/fonts/OFL-InstrumentSerif.txt`. The two `.woff2` files are
the family's one upright cut (Regular, weight 400), split into the latin and
latin-ext character ranges by the Google Fonts pipeline from the same OFL
sources (fonts.gstatic.com), and vendored here for the same reason: no visitor
request leaves the origin to fetch a letterform.

## Cormorant Garamond webfont

The leaves of the chained tome (owner's pick, 2026-10-20) are set in
[Cormorant Garamond](https://fonts.google.com/specimen/Cormorant+Garamond),
copyright 2015 the Cormorant Project Authors
(https://github.com/CatharsisFonts/Cormorant), used under the SIL Open Font
License 1.1 — the same licence and convention as the faces above. The licence
text ships beside the files as
`frontend/src/assets/fonts/OFL-CormorantGaramond.txt`. The two `.woff2` files
are the family's upright variable cut (weights 300 to 700), split into the
latin and latin-ext character ranges by the Google Fonts pipeline from the same
OFL sources (fonts.gstatic.com), and vendored here for the same reason.

## UnifrakturMaguntia webfont

The tome's illuminated initials are set in
[UnifrakturMaguntia](https://fonts.google.com/specimen/UnifrakturMaguntia),
copyright 2009 and 2010 its authors as named in its licence file, with Reserved
Font Name UnifrakturMaguntia, used under the SIL Open Font License 1.1. The
licence text, with its copyright lines in full, ships beside the file as
`frontend/src/assets/fonts/OFL-UnifrakturMaguntia.txt`. The one `.woff2` file
is the family's one cut (Regular, weight 400) in the latin character range,
which holds every capital an initial can be, as the Google Fonts pipeline
serves it from the same OFL sources (fonts.gstatic.com), vendored here for the
same reason.

## Castle wall photograph

The sheet's castle wall (owner's pick, 2026-10-19) is derived from
[a photograph of a rustic stone wall by Y](https://images.unsplash.com/photo-1779636826516-955b8b293989)
on Unsplash (published 2026-05-24), used under the
[Unsplash License](https://unsplash.com/license), which permits free use,
including modification, without permission. The photograph itself is not
vendored: `frontend/src/assets/images/keep/wall-night.webp` and
`wall-day.webp` are 2160x2880 derivatives of the wall above the grass, made
seamless, sharpened by local contrast and toned to two narrow bands of
brightness so the page's text keeps its contrast on them; each is the
2160x1440 derivative over its own vertical mirror, so the wall repeats down
the page without a seam (2026-11-02). Thanks to the photographer.

## Old School RuneScape boss icons

The images under `frontend/src/assets/icons/bosses/` are small downscaled
thumbnails of Old School RuneScape artwork, sourced from the
[Old School RuneScape Wiki](https://oldschool.runescape.wiki/) — thanks to
the wiki community for hosting and curating them. The underlying artwork is
Jagex intellectual property, used on this personal, non-commercial site as
fan content:

> Created using intellectual property belonging to Jagex Limited under the
> terms of Jagex's Fan Content Policy. This content is not endorsed by or
> affiliated with Jagex.

The page no longer prints that sentence under the boss strip (owner directive,
2026-09-04, issue #292); this document is where the attribution is kept, and a
frontend test holds it here word for word.

The strip's lead figure, the wiki's 64px thumbnail of `Gnome_(2).png`
vendored on 2026-09-04 (issue #292), left the repository on 2026-10-19 with
the strip's lead, at the owner's word; it remains in the history.

### The reviewed batch (2026-08-20, issue #78)

The panel serves every row the hiscores report, and the icon set covers all of
them: **72 boss icons, 408,781 bytes in total**. Six were already vendored and
are unchanged; that batch added the other 65 (369,141 bytes), and The Fractured
Archive joined them on 2026-11-02 when the hiscores began reporting it (issue
#399, 4,329 bytes). Every file is the wiki's own thumbnail bytes, unmodified —
nothing was re-encoded, recoloured, or cropped — so any reviewer can re-derive
the exact bytes.

**The skills directory is retired (2026-09-03, issue #287.)** The batch also
vendored 25 skill icons (5,673 bytes), for a levels grid the owner has since
cut. They are deleted rather than kept: this document's own rule is that
third-party art must never outlive the data that justifies it, and art nothing
renders is art nothing justifies. Re-vendoring them is the same recipe below,
against the wiki's `<Skill> icon.png` files at their native size.

**How each file was derived.** Boss icons come from the lead image of the
wiki page named by the hiscores row, requested through the MediaWiki API at
`pithumbsize=52`. Each file is named by the slug of the data name it serves
(`bossSlug` in `frontend/src/lib/bossIcons.ts`), and a frontend test holds the
set to exactly the rows the origin serves — in both directions, so a missing
icon and an orphaned one both fail.

Twenty-four boss rows do not name their own wiki file, and each is recorded
here rather than left to be rediscovered:

| Hiscores row | Wiki file |
| --- | --- |
| Abyssal Sire | `Abyssal_Sire_(phase_1).png` |
| Alchemical Hydra | `Alchemical_Hydra_(serpentine).png` |
| Barrows Chests | `Chest (Barrows).png` |
| Chambers of Xeric: Challenge Mode | `Chambers of Xeric logo.png` |
| Crazy Archaeologist | `Crazy_archaeologist.png` |
| Deranged Archaeologist | `Deranged_archaeologist.png` |
| Grotesque Guardians | `Dawn.png` |
| Kree'Arra | `Kree'arra.png` |
| Lunar Chests | `Lunar_Chest_(closed).png` |
| Mad Angel | `Mad Angel.png` |
| Mimic | `Mimic_detail.png` |
| Nightmare | `The_Nightmare.png` |
| Phosani's Nightmare | `The_Nightmare.png` |
| Phantom Muspah | `Phantom_Muspah_(ranged).png` |
| Shellbane Gryphon | `Shellbane_gryphon.png` |
| The Gauntlet | `Crystalline Hunllef.png` |
| The Corrupted Gauntlet | `Corrupted Hunllef.png` |
| The Fractured Archive | `The_Fractured_Archive_logo.png` |
| The Royal Titans | `Eldric_the_Ice_King.png` |
| Theatre of Blood: Hard Mode | `Theatre of Blood logo.png` |
| Thermonuclear Smoke Devil | `Thermonuclear_smoke_devil.png` |
| Tombs of Amascut: Expert Mode | `Tombs_of_Amascut.png` |
| Wintertodt | `Wintertodt icon.png` |
| Zalcano | `Zalcano_(weakened).png` |

Four of those are judgement calls worth stating plainly: a raid's challenge
or expert mode shares the base raid's artwork because the wiki has no
separate image for it; Grotesque Guardians and The Royal Titans are pairs, so
one of the two is shown; Phosani's Nightmare shares The Nightmare's image for
the same reason; and Wintertodt uses the wiki's own 25px interface icon
because its lead image is an animation, not a PNG.

The initials fallback stays in the component regardless of how complete this
set is: Jagex ships new bosses, and a row with no icon yet must render as a
designed state rather than a hole. Widening the set remains an owner
decision, taken one reviewed batch at a time.

## RuneLite-style panel chrome

The site's side rail recreates the look of the RuneLite client's side panel
purely in CSS from RuneLite's published palette values (RuneLite is
BSD-2-Clause open source). Color values are facts; no RuneLite artwork,
sprites, or logo — a registered trademark — are included in this repository.
RuneLite ships skill icons of its own under
`runelite-client/src/main/resources/skill_icons/`; they were deliberately not
used then and are not used now, so this boundary stays true and all game art in
this repository has one source and one licence story.

## Role-row organisation marks

The four square tiles under `frontend/src/assets/images/marks/` carry the
marks of the organisations the Professional Experience rows name (owner
ruling, 2026-09-12, issue #326: the two-letter monograms issue #313 drew are
replaced by the real marks, uniform and square). One of them — the Panasonic
wordmark — carries an explicit public-domain licence from Wikimedia Commons;
the other three are each organisation's own published mark, reproduced
unaltered beyond scaling to identify the organisations this page's author
worked for or attended. That is nominative, identifying use: no organisation
here has granted a licence, and every mark remains its owner's trademark. UMBC
publishes a usage rule for its shield, and these tiles comply with it.

Each file's origin, its quoted licence or usage rule, and exactly what was
done to it are recorded beside the files in
`frontend/src/assets/images/marks/SOURCES.md`, which is the document a
reviewer should read. Nothing was traced, redrawn, recoloured or generated,
and a frontend test holds the directory to exactly the four tiles the work
entries name.
