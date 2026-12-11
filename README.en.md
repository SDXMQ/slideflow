<div align="center">

<img src="src-tauri/icons/app-icon.svg" width="96" alt="SlideFlow icon">

# SlideFlow

**Build slides, export a single HTML file, present from any browser.**

[한국어](README.md) · [Try it in the browser](https://sdxmq.github.io/slideflow/app/) · [Live demo](https://sdxmq.github.io/slideflow/demo/) · [Download](https://github.com/SDXMQ/slideflow/releases)

<img src="docs/media/demo-cover.png" width="420" alt="Demo deck cover exported by SlideFlow"> <img src="docs/media/demo-cards.png" width="420" alt="Demo slide with glass cards and animations">

</div>

SlideFlow is a desktop presentation editor with a familiar ribbon-style interface. Your deck exports as **one self-contained HTML file with its own player built in**, so it opens and presents in any browser with nothing to install. Open that HTML in SlideFlow again and you get the full editable deck back.

The UI is currently in Korean; English localization is welcome as a contribution.

## Features

- **One file per deck**: images, font links and the transition/animation runtime all live inside a single HTML file. Email it or put it on the web.
- **Round-trip editing**: the exported HTML embeds the source document, so slides, text and animations come back intact when you reopen it.
- **Familiar editor**: File, Home, Insert, Draw, Design, Transitions, Animations, Slide Show and View tabs, slide thumbnails, speaker notes, rulers and smart guides.
- **Things only the web can do**: animated backgrounds (aurora, starfield, confetti), 3D backgrounds, per-letter reveals, typewriter and count-up text, keyframes and motion paths, morph and 3D cube transitions. All drawn without WebGL, so they look the same on machines without a GPU.
- **Small and fast**: a Rust core on Tauri 2. Decks that don't use effects don't grow at all, and images are downscaled to their display size and recompressed as WebP.
- **Presenter view**: current and next slide, notes, timer.
- **Safe editing**: everything is undoable, and a recovery copy is saved every minute so a crash doesn't cost you your work.

## Install

Grab the Windows installer (`.msi` or `-setup.exe`) from [Releases](https://github.com/SDXMQ/slideflow/releases). After installing, double-click any `.sflow` file to open it.

SlideFlow uses WebView2, which ships with Windows 10 and 11.

## Build from source

You need [Rust](https://rustup.rs) 1.92+, [Node.js](https://nodejs.org) LTS and the "Desktop development with C++" workload from [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/).

```powershell
git clone https://github.com/SDXMQ/slideflow.git
cd slideflow
.\run.bat      # development mode with live reload
.\build.bat    # release build; installers land in target\release\bundle\
```

Both scripts check for the required tools first and tell you how to install anything missing.

There is also a command-line tool:

```powershell
cargo run -p slideflow-cli -- new deck.sflow --sample   # create a demo deck
cargo run -p slideflow-cli -- export deck.sflow          # export to deck.html
```

## License

| Part | License |
|---|---|
| Editor app and core (`src-tauri/`, `crates/`, `ui/`) | [GPL-3.0-or-later](LICENSE) |
| Runtime embedded in exported HTML (`runtime/`) | [MIT](runtime/LICENSE) |

**Your decks are yours.** Exported HTML contains only the MIT-licensed runtime, so the GPL does not apply to it. Use and distribute your presentations anywhere, commercial or not; just keep the copyright comment at the top of the runtime code.

SlideFlow is an independent open-source project and is not affiliated with Microsoft. Icons are from [Lucide](https://lucide.dev) (ISC).

## Contributing

Bug reports, ideas and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. Architecture notes are in [docs/DESIGN.md](docs/DESIGN.md) and the extension API in [docs/UI-API.md](docs/UI-API.md) (both in Korean).
