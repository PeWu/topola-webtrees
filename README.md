# Topola  Webtrees Addon

Webtrees addon that shows an interactive tree view based on the [Topola Genealogy Viewer](https://pewu.github.io/topola-viewer). Click on individuals to focus on them and see a chart of ancestors and descendants.

See the [Topola Genealogy Viewer](https://pewu.github.io/topola-viewer) for examples what the visualizations look like.

## Privacy

This addon respects webtrees privacy settings—including hiding living individuals, record/fact restrictions, module chart access levels, photo watermarks, and robot blocking—by exporting a privatized GEDCOM matching the current user's access level.

The Topola Viewer application is loaded in an iframe from `https://pewu.github.io/topola-viewer`, while all genealogy data is transferred locally inside the user's browser and is never uploaded to an external server.

## Installation

1. Download the current release zip file: [topola-webtrees-2.3.0.zip](https://github.com/PeWu/topola-webtrees/releases/download/2.3.0/topola-webtrees-2.3.0.zip)
2. Unzip the file into the `modules_v4/` folder
3. Enable the main module via *Control Panel -> Modules -> Module Administration -> Interactive tree (Topola)*
4. Open *Charts -> Interactive tree (Topola)*
