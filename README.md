# Prompt Saver

SwarmUI extension: saves the prompt, LoRAs and negative prompt of the image you're looking at - or of the prompt boxes - to the end of a text file, with the date and a separator line. A prompt + negative that is already in the file is skipped.

## Use

- **'+' in the prompt box > Save prompt**, or
- **the key** set in the Tools tab (F2 to start with). It works anywhere on the Generate page, also while typing in the prompt box.

Nothing shows when it worked (or when the prompt was already in the file). When it can't save - shown image without prompt info, empty prompt, file or folder not reachable - Swarm's error box says why.

## Setup: Tools tab > Prompt Saver

- **Save from**: *the shown image's info* (default) - the prompt as you typed it, with its wildcards, random tags etc. (what Swarm's 'Reuse Parameters' puts back), not the interpreted or LLM-enhanced one; when no image is shown, the prompt boxes. Or *the prompt boxes* always.
- **Key**: click the field, press the key or combination (eg `F2`, `Ctrl+Shift+S`). Esc keeps the old one.
- **File**: the file the prompts go to, as Swarm's server sees it (a network path works if the server can reach it). It is created if missing; its folder must exist.

Settings are kept in `Data/PromptSaver.json`.

## The file

Each entry is added at the end:

```
────────────────────────── (92 box-drawing characters, one solid line)

2026-12-05 14:03:11

the prompt
<lora:Folder/Name:1> <lora:Folder/Other:0.8>

the negative prompt

```

The LoRA line holds the LoRAs selected in Swarm's LoRA list (from the image's info, or the ones selected on the page for *the prompt boxes*), with folder and weight, so it can be pasted back into a prompt. LoRAs written in the prompt are already in the prompt and are not repeated; any LoRA whose name contains `SNOFS` is left out. No LoRAs: no LoRA line. The LoRAs count when looking for duplicates: the same prompt with other LoRAs is a new entry.

The date is the browser's time when you saved. Without a negative prompt, the entry ends after the prompt. Line endings are CRLF; a new file is written as UTF-8 with BOM, so editors show the solid line. Lines of dashes (20 or more) also count as entry separators when looking for prompts already in the file.

## Notepad++ language

`Notepad++/Swarm Prompt.xml` colours the SwarmUI prompt syntax in `.prm` files: wildcards, random/fromto and `[ ]`, weights `( )` and `<weight>`, setvar/var/setmacro/macro, trigger/embed, break/segment, comments, and a line starting with `<lora` (the LoRA line, dark gold). An unclosed tag stays coloured to the end of its line.

Install: Notepad++ > Language > User Defined Language > Define your language... > Import..., or copy the file into `%APPDATA%\Notepad++\userDefineLangs\` while Notepad++ is closed.

## Install

Clone it into SwarmUI's extension folder:

```
cd SwarmUI/src/Extensions
git clone https://github.com/snottyone/SwarmUI-PromptSaver
```

Then restart SwarmUI (it builds the extension on start). Updates come through Server → Extensions → Update like any other extension.

The '+' menu entry is added by wrapping Swarm's menu (Swarm has no extension hook there); if a Swarm update changes that menu, the entry may disappear while the key keeps working.

## License

MIT
