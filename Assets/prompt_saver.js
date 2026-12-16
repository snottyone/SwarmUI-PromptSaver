/** Prompt Saver: saves the prompt + negative prompt of the image shown (or of the prompt boxes) to the end of a text file.
 * Started from the prompt box's '+' menu ('Save prompt') or a key of your choice. Setup: Tools tab > Prompt Saver. */
class PromptSaverUI {
    constructor() {
        /** Settings from the server. No key until they are loaded. */
        this.settings = { file: '', source: 'image', key: '' };
        /** True while the Key field waits for a key. */
        this.recording = false;
    }

    /** The key combination of a keydown event as text, eg 'F2' or 'Ctrl+Shift+S'. Null for a modifier key alone. */
    static comboOf(e) {
        if (!e.key || ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'Dead', 'Unidentified', 'Process'].includes(e.key)) {
            return null;
        }
        let parts = [];
        if (e.ctrlKey) {
            parts.push('Ctrl');
        }
        if (e.altKey) {
            parts.push('Alt');
        }
        if (e.shiftKey) {
            parts.push('Shift');
        }
        if (e.metaKey) {
            parts.push('Meta');
        }
        parts.push(e.key == ' ' ? 'Space' : e.key.length == 1 ? e.key.toUpperCase() : e.key);
        return parts.join('+');
    }

    /** The browser's local time as yyyy-MM-dd HH:mm:ss. */
    static now() {
        let d = new Date();
        let p = n => `${n}`.padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    }

    /** LoRAs as one line in Swarm syntax, '<lora:Folder/Name:1> <lora:...>', without any whose name contains SNOFS. Empty when none are left. */
    static loraLine(names, weights) {
        let parts = [];
        for (let i = 0; i < names.length; i++) {
            let name = `${names[i] || ''}`.replaceAll('\\', '/');
            if (name.endsWith('.safetensors')) {
                name = name.substring(0, name.length - '.safetensors'.length);
            }
            if (!name || name.toLowerCase().includes('snofs')) {
                continue;
            }
            let weight = weights.length > i && `${weights[i]}`.trim() != '' ? `${weights[i]}`.trim() : '1';
            parts.push(`<lora:${name}:${weight}>`);
        }
        return parts.join(' ');
    }

    /** The prompt, negative prompt and LoRAs selected on the page (LoRAs in the prompt text are already in the prompt). */
    fromBoxes() {
        let prompt = document.getElementById('alt_prompt_textbox');
        let negative = document.getElementById('alt_negativeprompt_textbox');
        let selected = typeof loraHelper != 'undefined' && loraHelper && Array.isArray(loraHelper.selected) ? loraHelper.selected : [];
        let loras = PromptSaverUI.loraLine(selected.map(l => l.name), selected.map(l => l.weight));
        return { prompt: prompt ? prompt.value : '', negative: negative ? negative.value : '', loras: loras };
    }

    /** The prompt and negative prompt to save, or {error}. From the image: the prompts as typed (with their wildcards etc.), like Swarm's 'Reuse Parameters'.
     * No image shown (page just opened, or the shown image deleted - Swarm's currentImgSrc is null then): the prompt boxes. */
    collect() {
        if (this.settings.source == 'boxes' || typeof currentImgSrc == 'undefined' || !currentImgSrc) {
            return this.fromBoxes();
        }
        if (typeof currentMetadataVal == 'undefined' || !currentMetadataVal) {
            return { error: 'Prompt Saver: the shown image has no prompt info - nothing saved.' };
        }
        let data;
        try {
            data = JSON.parse(interpretMetadata(currentMetadataVal));
        }
        catch (e) {
            return { error: 'Prompt Saver: the shown image has no readable prompt info - nothing saved.' };
        }
        let params = data.sui_image_params || {};
        let extra = data.sui_extra_data || params;
        let prompt = 'original_prompt' in extra ? extra.original_prompt : params.prompt;
        let negative = 'original_negativeprompt' in extra ? extra.original_negativeprompt : params.negativeprompt;
        if (!prompt && !negative) {
            return { error: 'Prompt Saver: the shown image has no prompt - nothing saved.' };
        }
        // the image's LoRA list also holds the ones written in the prompt (listed in prompted_loras) - those are in the prompt text already, as in Swarm's 'Reuse Parameters'
        let names = Array.isArray(params.loras) ? params.loras : [];
        let weights = Array.isArray(params.loraweights) ? params.loraweights : [];
        let prompted = (Array.isArray(extra.prompted_loras) ? extra.prompted_loras : []).map(n => `${n}`.toLowerCase());
        let keepNames = [], keepWeights = [];
        for (let i = 0; i < names.length; i++) {
            let clean = `${names[i]}`.replace(/\.safetensors$/, '').toLowerCase();
            if (!prompted.includes(clean)) {
                keepNames.push(names[i]);
                keepWeights.push(weights.length > i ? weights[i] : '');
            }
        }
        return { prompt: `${prompt || ''}`, negative: `${negative || ''}`, loras: PromptSaverUI.loraLine(keepNames, keepWeights) };
    }

    /** Saves to the file. Errors show on the page; success and skipped duplicates show nothing. */
    save() {
        let got = this.collect();
        if (got.error) {
            showError(got.error);
            return;
        }
        genericRequest('PromptSaverSave', { prompt: got.prompt, negative: got.negative, loras: got.loras || '', date: PromptSaverUI.now() }, data => { });
    }

    /** Adds the Tools tab entry with the setup. */
    buildTool() {
        let tool = registerNewTool('prompt_saver', 'Prompt Saver');
        tool.innerHTML = `
<div class="sps-tool">
    <div class="sps-row"><span class="sps-label">Save from</span>
        <select id="sps_source" class="auto-dropdown">
            <option value="image">the shown image's info (no image: the prompt boxes)</option>
            <option value="boxes">the prompt boxes</option>
        </select></div>
    <div class="sps-row"><span class="sps-label">Key</span>
        <input id="sps_key" class="auto-text sps-key" type="text" readonly spellcheck="false" placeholder="(none)" title="Click here, then press the key or combination. Esc keeps the old one."></div>
    <div class="sps-row"><span class="sps-label">File</span>
        <input id="sps_file" class="auto-text" type="text" spellcheck="false" title="The file the prompts go to, as Swarm's server sees it."></div>
    <div class="hoverable-minor-hint-text">Prompt, LoRAs (without SNOFS) and negative prompt go to the end of the file: '+' in the prompt box > Save prompt, or the key. A prompt already in the file is skipped.</div>
</div>`;
        let source = getRequiredElementById('sps_source');
        source.addEventListener('change', () => this.saveSettings({ source: source.value }));
        let file = getRequiredElementById('sps_file');
        file.addEventListener('change', () => this.saveSettings({ file: file.value }));
        let key = getRequiredElementById('sps_key');
        key.addEventListener('focus', () => {
            this.recording = true;
            key.value = '';
            key.placeholder = 'press a key...';
        });
        key.addEventListener('blur', () => {
            this.recording = false;
            key.placeholder = '(none)';
            key.value = this.settings.key;
        });
        key.addEventListener('keydown', e => {
            if (e.key == 'Tab') {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (e.key == 'Escape') {
                key.blur();
                return;
            }
            let combo = PromptSaverUI.comboOf(e);
            if (!combo) {
                return;
            }
            this.settings.key = combo;
            key.blur();
            this.saveSettings({ key: combo });
        });
    }

    /** Shows settings from the server. */
    apply(settings) {
        if (!settings) {
            return;
        }
        this.settings = settings;
        getRequiredElementById('sps_source').value = settings.source;
        getRequiredElementById('sps_file').value = settings.file;
        if (!this.recording) {
            getRequiredElementById('sps_key').value = settings.key;
        }
    }

    /** Loads the settings. */
    loadSettings() {
        genericRequest('PromptSaverGetSettings', {}, data => this.apply(data.settings));
    }

    /** Saves changed settings. */
    saveSettings(changes) {
        genericRequest('PromptSaverSaveSettings', changes, data => this.apply(data.settings), 0, e => {
            showError(e);
            this.loadSettings();
        });
    }

    /** The key saves from anywhere on the page (except while the Key field waits for a new key). */
    listenForKey() {
        document.addEventListener('keydown', e => {
            if (this.recording || !this.settings.key) {
                return;
            }
            if (PromptSaverUI.comboOf(e) != this.settings.key) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) {
                this.save();
            }
        }, true);
    }

    /** Adds 'Save prompt' at the end of the '+' menu in the prompt box. Swarm has no extension hook there, so its menu function is wrapped. */
    hookPlusMenu() {
        if (typeof promptPlusButton == 'undefined' || !promptPlusButton || typeof promptPlusButton.showMenu != 'function') {
            console.log('Prompt Saver: no prompt "+" menu found - only the key works.');
            return;
        }
        if (promptPlusButton.promptSaverHooked) {
            return;
        }
        let original = promptPlusButton.showMenu.bind(promptPlusButton);
        promptPlusButton.showMenu = () => {
            original();
            let popover = promptPlusButton.popover;
            if (!popover || !Array.isArray(popover.buttons)) {
                return;
            }
            popover.buttons.push({ key: 'Save prompt', title: 'Save the prompt and negative prompt to the end of the file (Tools tab > Prompt Saver)', action: () => {
                promptPlusButton.autoHideMenu();
                this.save();
            }});
            popover.buildList();
            popover.fitOptionAreaWidth();
        };
        promptPlusButton.promptSaverHooked = true;
    }
}

let promptSaverUI = new PromptSaverUI();
promptSaverUI.buildTool();
promptSaverUI.listenForKey();
promptSaverUI.hookPlusMenu();
sessionReadyCallbacks.push(() => promptSaverUI.loadSettings());
