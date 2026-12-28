<div align="center">

# naranjo.online

Samuel Naranjo’s work, development activity and gallery.

**[Visit the portfolio](https://naranjo.online)** · [Activity panels](#panels) · [Response sizes](#response-sizes) · [Gallery](#media)

![The portfolio artwork shows a white dragon working at a laptop beside the SN monogram](frontend/public/og.png)

</div>

Pick a day on the calendar to explore the numbers behind it. Open a
gallery tile to step through drawings, photographs and films.

The work history travels with the site. A contribution count can change
minutes after a build, and the source of that count can go offline.
The portfolio keeps these updates independent so a slow data source
doesn't hold up the rest of the page.

## How it works

The Go server embeds the compiled Svelte interface. A single build carries
the page, styles, fonts, small illustrations and a starting set of data.
Larger media and newer activity records can arrive separately.

| When something changes | What the site replaces |
| --- | --- |
| A layout, font or component | The embedded interface in the next build |
| A project description or contribution count | The corresponding panel after validation |
| A day of usage data | A checked series of daily totals |
| A photograph or film | The media files and their gallery manifest |

A visit reads prepared data. Fetching from another service, checking a
new document and deciding whether to replace the last usable result
happen separately. The same page can show a current repository list,
a historical snapshot and a temporarily unavailable chart.

## Panels

The [panel API](internal/panels/) serves small, read-only documents for
repository activity, contributions, usage and game statistics. A panel
keeps its identity even if its data is missing. Clients read the status
inside the response before using the figures.

| Status | How to interpret it |
| --- | --- |
| `ok` | A validated result, including an embedded record when that is the panel's sole source |
| `stale` | A fallback snapshot, a previous result after a refresh failure, or a result with only some sources available |
| `unavailable` | No usable result. The data field is null. |

A recorded day with zero contributions and a day for which no reading
arrived mean different things. The usage series also records whether
individual figures were observed. A successful HTTP response alone
cannot answer either question.

### Reading a changing calendar

Choose a day with a pointer, touch or the arrow keys. The
[calendar component](frontend/src/lib/components/Chronicle.svelte) keeps
navigation and the detail view together. **Home** and **End** move to the
ends of the range. **Escape** clears the selection.

Visible panels check for updates every 30 seconds and pause while the tab
is hidden. Each response carries an ETag derived from its contents. When
nothing has changed, the server can answer with a bodyless `304`.
[Browser refresh logic](frontend/src/lib/panels.ts) sets the interval.

A browser check doesn't trigger an upstream fetch. Each source has its
own minimum interval and spends that budget on every attempt, including
failures. This bounds retries when a service is down and keeps visitor
traffic from setting the polling rate.

### Response sizes

The [response limits](internal/panels/types.go) are 4 KiB for the index
and 128 KiB for a complete panel. The limit includes the envelope around
the data. A source document can fit its own storage limit and still fail
once the server adds the panel fields.

The server rejects an oversized result instead of truncating a chart.
When a refresh fails, a previous valid response can remain visible as
stale. The [measurement notes](docs/panels-invariants.md#the-panels-payload-budgets)
show how the test data changed as the reporting window and the number of
models grew. Those fixture sizes illustrate the budget and do not predict
the size of every response.

### Refreshing the shipped snapshots

A build includes snapshots so the panels can answer without network
access. A snapshot for a source that normally updates in the background
carries different freshness information from a panel designed to show
a fixed record.

Treat a new snapshot as published content. Check that repository and
commit fields are public, that usage records contain aggregates only,
and that missing observations stay missing. Validate the resulting
documents against the panel schema and response limits before release.
Source records and personal activity logs stay outside the site.

### Sealed runtime data (the panels data root)

The usage chart can also read a separately prepared series of daily
totals. Category totals must add up to the day's figure. The
[export format](docs/usage-export.md#the-pipeline) separates aggregation
from presentation so the web process can show trends without reading
the underlying work sessions.

When that feed is configured it owns the usage panel. Other panels can
still refresh independently. A rejected update leaves the last accepted
record available with its freshness qualified. Checking both the document
and its ordering prevents an older export from silently replacing newer
figures.

<a id="enabling-live-refresh-on-since-2026-08-27"></a>

### Enabling live refresh

The standalone server starts without background fetches unless explicitly
enabled. The chart sets `panels.refresh.enabled` to true by default
and renders it as `PANELS_REFRESH`. Review the refresh switch,
allowed destinations and outbound policy together before changing them.
The [deployment contract](docs/panels-invariants.md#live-refresh-enablement)
explains why enabling only one side is insufficient.

[Network policy](chart/templates/network-policy.yaml) limits outbound
HTTPS and DNS traffic. The [fetch client](internal/panels/fetch.go) separately
checks the permitted HTTPS hosts at startup and on each request, and
rejects private, loopback and link-local destinations when connecting.
Changing these boundaries or provisioning access requires separate owner
review. Keep secrets and their private references out of Git.

Different producers have different fallbacks. The public repository list
can supply descriptions and star counts. Additional release information
requires richer source data. A source that requires authorization and
has none is skipped. Readers should never infer a zero from that absence.

## Media

The gallery starts with a small [fallback collection](frontend/src/assets/images/gallery/SOURCES.md).
A valid [media manifest](docs/media-manifest.md) can replace it without
rebuilding the site. The manifest connects each item to its preview and
larger renditions, so browsing a strip of thumbnails doesn't require
downloading every original.

In the viewer, **Previous** and **Next** move between items. Selecting a film tile
requests playback. Paging to a film shows its poster until you press play.
If the browser declines the first request, use the video controls. Large media stays
separate from the embedded interface and the server reads it without
write access.

See [asset conventions](frontend/src/assets/README.md) and
[attribution](ATTRIBUTION.md) for the origins and terms of the artwork.

## Observability contract

The Go service emits structured request records with a request ID.
A valid incoming trace context can connect a request to an existing
trace. The site collects no browser telemetry. Request logs omit query
strings and client IP addresses. Refresh diagnostics omit credentials
and response bodies.

## Local development

Run `make help` to see the available targets. `make run` builds the
embedded application. `make dev` pairs the backend with live frontend
updates. Both start local servers.

## Development

[Build and test requirements](AGENTS.md#quality-gates--exact-commands-and-patterns) ·
[CI checks](docs/ci-map.md) · [Design notes](docs/design-iteration.md)

## Releases

The [release history](CHANGELOG.md) tracks application changes.
[Release verification](docs/release-governance.md) ties an image and chart
to its source revision. Documentation-only changes can update this
overview without publishing an application build. Neither a build number
nor a release date establishes when a panel was last refreshed.

Each release has one canonical JSON evidence manifest binding the
revision, signed artifacts, platforms and provenance. Publication requires
an exact-SHA successful CodeQL run. The checksum-pinned Trivy binary checks
the image and source dependencies, including frontend development dependencies.

The publisher verifies the chart and image aliases and checks the strict raw SBOM schema
for each platform's software bill of materials. A weekly read-only audit
repeats the checks. The pre-manifest alias and SBOM proof is required
before publication. See [security policy](SECURITY.md).

<a id="license"></a>

## Rights and attribution

The [MIT license](LICENSE) covers the code. All rights reserved for site
text, images, video, audio and branding. Third-party materials retain
their respective terms.
