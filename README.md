# Topola Webtrees Addon

Webtrees addon that shows an interactive tree view based on the [Topola Genealogy Viewer](https://pewu.github.io/topola-viewer). Click on individuals to focus on them and see a chart of ancestors and descendants.

See the [Topola Genealogy Viewer](https://pewu.github.io/topola-viewer) for examples what the visualizations look like.

## Release Packages

Each release provides two packages:

1. **`topola-webtrees-bundle-<version>.zip` (recommended for privacy / self-contained installs):**
   Bundles a pinned build of Topola Viewer (built with `VITE_GOOGLE_ANALYTICS=false` and local fonts) directly inside the addon. The viewer is served from your own webtrees server with **zero third-party browser requests**.
2. **`topola-webtrees-live-<version>.zip` (lightweight / always latest viewer):**
   Loads the hosted Topola Viewer in an iframe from `https://pewu.github.io/topola-viewer`. You automatically get upstream Topola Viewer updates without upgrading the webtrees addon, at the cost of loading viewer assets from GitHub Pages.

## Privacy

This addon respects webtrees privacy settings—including hiding living individuals, record/fact restrictions, module chart access levels, photo watermarks, and robot blocking—by exporting a privatized GEDCOM matching the current user's access level.

All genealogy data is transferred locally inside the user's browser and is never uploaded to an external server. With **`topola-webtrees-bundle`**, the viewer itself is also served from your own webtrees origin with zero third-party browser requests.

## Installation

1. Download either `topola-webtrees-bundle-<version>.zip` or `topola-webtrees-live-<version>.zip` from the [Releases page](https://github.com/PeWu/topola-webtrees/releases).
2. Unzip the file into the `modules_v4/` folder (when upgrading or switching between `bundle` and `live`, remove the previous `modules_v4/topola/` directory first).
3. Enable the module via *Control Panel -> Modules -> Module Administration -> Interactive tree (Topola)*.
4. Open *Charts -> Interactive tree (Topola)*.
