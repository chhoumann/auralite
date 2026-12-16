# Get started

Auralite requires Obsidian 1.13.4 or later.

## Installation

There are two ways to install Auralite:

### Option 1: Install via BRAT (Recommended)

1. Install [BRAT](https://tfthacker.com/brat-quick-guide) (Beta Reviewer's Auto-update Tool) from Obsidian's Community Plugins.
2. Open the command palette and run `BRAT: Add a beta plugin for testing`.
3. Enter `chhoumann/auralite` when prompted for the repository.
4. Click "Add Plugin" and wait for BRAT to confirm installation.
5. Go to Settings > Community plugins.
6. Refresh the plugin list.
7. Find "Auralite" and enable it.

To update the plugin later, use the command `BRAT: Check for updates to all beta plugins and UPDATE`.

### Option 2: Manual Installation

1. Download the latest release from the [GitHub releases page](https://github.com/chhoumann/auralite/releases). You should download the `manifest.json`, `main.js` and `styles.css` files.
2. Move the files into your Obsidian vault's plugins folder, in a designated folder for the plugin. If you call the folder `auralite`, the files should be in `<your_vault>/.obsidian/plugins/auralite/`.
3. Go to Settings > Community plugins.
4. Refresh the plugin list.
5. Find `Auralite` and enable it.

Note: With manual installation, you'll need to repeat these steps to update the plugin when new versions are released.
Either restart Obsidian, or enable and disable the plugin to update it, after downloading the new version.


## Initial Setup

After installation, follow these steps to get started:

1. Open Obsidian Settings.
2. Navigate to the Auralite plugin settings.
3. Select **Link** next to **OpenAI API key**.
4. Choose an existing secret or select **Add secret** to enter your key. Save your selection.

When upgrading, Auralite moves your existing key into Obsidian’s secret storage. It removes the key from `data.json` only after reading back the same value. If migration fails, the key stays in `data.json` and Auralite retries on reload.

Run `obsidian auralite:status` in the Obsidian CLI to check key availability and model settings without sending a request to OpenAI.

## Basic Usage

While detailed usage instructions are still in development, here are some key features:

- Create new notes using voice commands
- Transcribe your speech (with formatting)
- Write directly to the current note using voice input

## Feedback and Support

As Auralite is in early beta, your feedback is valuable. If you encounter any issues or have ideas for improvement, please let me know.

Either open an issue on the [GitHub repository](https://github.com/chhoumann/auralite) or contact me on [Twitter](https://twitter.com/chrisbbh).
