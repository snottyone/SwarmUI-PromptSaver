/** Prompt Saver: saves the prompt (+ model and LoRAs, if switched on) + negative prompt of the image shown (or of the prompt boxes) to the end of a text file.
 * Started from the prompt box's '+' menu ('Save prompt') or a key of your choice. Setup: Tools tab > Prompt Saver. */
class PromptSaverUI {
    constructor() {
        /** Settings from the server. No key until they are loaded. */
        this.settings = { file: '', source: 'image', key: '', saveModel: false, saveLoras: true, exclusions: [] };
        /** True while the Key field waits for a key. */
        this.recording = false;
        /** The exclusion popup while it is open, else null. */
        this.picker = null;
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

    /** A model or LoRA name with its relative path as written to the file: forward slashes, no '.safetensors'. */
    static cleanName(name) {
        let clean = `${name || ''}`.trim().replaceAll('\\', '/');
        return clean.endsWith('.safetensors') ? clean.substring(0, clean.length - '.safetensors'.length) : clean;
    }

    /** True if the LoRA is on the exclusion list. */
    isExcluded(name) {
        let low = PromptSaverUI.cleanName(name).toLowerCase();
        return this.settings.exclusions.some(e => e.toLowerCase() == low);
    }

    /** LoRAs as one line in Swarm syntax, '<lora:Folder/Name:1> <lora:...>', without the excluded ones. Empty when none are left. */
    loraLine(names, weights) {
        let parts = [];
        for (let i = 0; i < names.length; i++) {
            let name = PromptSaverUI.cleanName(names[i]);
            if (!name || this.isExcluded(name)) {
                continue;
            }
            let weight = weights.length > i && `${weights[i]}`.trim() != '' ? `${weights[i]}`.trim() : '1';
            parts.push(`<lora:${name}:${weight}>`);
        }
        return parts.join(' ');
    }

    /** The prompt, negative prompt, model and LoRAs selected on the page (LoRAs in the prompt text are already in the prompt). */
    fromBoxes() {
        let prompt = document.getElementById('alt_prompt_textbox');
        let negative = document.getElementById('alt_negativeprompt_textbox');
        let model = document.getElementById('current_model');
        let selected = typeof loraHelper != 'undefined' && loraHelper && Array.isArray(loraHelper.selected) ? loraHelper.selected : [];
        return { prompt: prompt ? prompt.value : '', negative: negative ? negative.value : '', model: model ? model.value : '',
            loraNames: selected.map(l => l.name), loraWeights: selected.map(l => l.weight) };
    }

    /** The prompt, negative, model and LoRAs to save, or {error}. From the image: the prompts as typed (with their wildcards etc.), like Swarm's 'Reuse Parameters'.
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
        let prompted = (Array.isArray(extra.prompted_loras) ? extra.prompted_loras : []).map(n => PromptSaverUI.cleanName(n).toLowerCase());
        let keepNames = [], keepWeights = [];
        for (let i = 0; i < names.length; i++) {
            if (!prompted.includes(PromptSaverUI.cleanName(names[i]).toLowerCase())) {
                keepNames.push(names[i]);
                keepWeights.push(weights.length > i ? weights[i] : '');
            }
        }
        return { prompt: `${prompt || ''}`, negative: `${negative || ''}`, model: `${params.model || ''}`, loraNames: keepNames, loraWeights: keepWeights };
    }

    /** Saves to the file. Errors show on the page; success and skipped duplicates show nothing. */
    save() {
        let got = this.collect();
        if (got.error) {
            showError(got.error);
            return;
        }
        let loras = this.settings.saveLoras ? this.loraLine(got.loraNames, got.loraWeights) : '';
        let model = this.settings.saveModel ? PromptSaverUI.cleanName(got.model) : '';
        genericRequest('PromptSaverSave', { prompt: got.prompt, negative: got.negative, model: model, loras: loras, date: PromptSaverUI.now() }, data => { });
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
    <div class="sps-row"><span class="sps-label">Also save</span>
        <label class="sps-check"><input id="sps_save_model" type="checkbox"> model</label>
        <label class="sps-check"><input id="sps_save_loras" type="checkbox"> LoRAs</label></div>
    <div class="sps-row sps-row-top"><span class="sps-label">LoRAs not saved</span>
        <div class="sps-excl-wrap"><div id="sps_excl_list" class="sps-excl-list"></div>
        <button id="sps_excl_add" class="basic-button">Add exclusions...</button></div></div>
    <div class="hoverable-minor-hint-text">Prompt, model, LoRAs and negative prompt go to the end of the file: '+' in the prompt box > Save prompt, or the key. A prompt already in the file (with the same model and LoRAs) is skipped.</div>
</div>`;
        let source = getRequiredElementById('sps_source');
        source.addEventListener('change', () => this.saveSettings({ source: source.value }));
        let file = getRequiredElementById('sps_file');
        file.addEventListener('change', () => this.saveSettings({ file: file.value }));
        let saveModel = getRequiredElementById('sps_save_model');
        saveModel.addEventListener('change', () => this.saveSettings({ saveModel: saveModel.checked }));
        let saveLoras = getRequiredElementById('sps_save_loras');
        saveLoras.addEventListener('change', () => this.saveSettings({ saveLoras: saveLoras.checked }));
        getRequiredElementById('sps_excl_add').addEventListener('click', () => this.openPicker());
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

    /** Fills a list element with the exclusions, each with an x that removes it. */
    renderExclusions(list) {
        list.innerHTML = '';
        let sorted = [...this.settings.exclusions].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
        if (sorted.length == 0) {
            list.appendChild(createSpan(null, 'sps-excl-none', '(none)'));
        }
        for (let name of sorted) {
            let row = createDiv(null, 'sps-excl-row');
            let remove = createSpan(null, 'sps-excl-x', '&times;');
            remove.title = 'Save this LoRA again';
            remove.addEventListener('click', () => this.setExclusions(this.settings.exclusions.filter(e => e != name)));
            row.appendChild(remove);
            row.appendChild(createSpan(null, 'sps-excl-name', escapeHtml(name)));
            list.appendChild(row);
        }
    }

    /** Shows settings from the server. */
    apply(settings) {
        if (!settings) {
            return;
        }
        settings.exclusions = Array.isArray(settings.exclusions) ? settings.exclusions : [];
        this.settings = settings;
        getRequiredElementById('sps_source').value = settings.source;
        getRequiredElementById('sps_file').value = settings.file;
        getRequiredElementById('sps_save_model').checked = !!settings.saveModel;
        getRequiredElementById('sps_save_loras').checked = !!settings.saveLoras;
        if (!this.recording) {
            getRequiredElementById('sps_key').value = settings.key;
        }
        this.renderExclusions(getRequiredElementById('sps_excl_list'));
        if (this.picker) {
            this.renderExclusions(this.picker.list);
            sdLoraBrowser.rebuildSelectedClasses();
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

    /** Saves a new exclusion list (shown at once, the server's answer replaces it). */
    setExclusions(list) {
        this.settings.exclusions = list;
        this.apply(this.settings);
        this.saveSettings({ exclusions: list });
    }

    /** Puts a LoRA on the exclusion list, or takes it off when it is on it. */
    toggleExclusion(name) {
        let clean = PromptSaverUI.cleanName(name);
        if (!clean) {
            return;
        }
        if (this.isExcluded(clean)) {
            this.setExclusions(this.settings.exclusions.filter(e => e.toLowerCase() != clean.toLowerCase()));
        }
        else {
            this.setExclusions([...this.settings.exclusions, clean]);
        }
    }

    /** Adds the LoRAs typed in the popup's field ('<lora:Folder/Name>' or 'Folder/Name', several allowed). Unknown names are reported in the popup. */
    addTyped() {
        let input = this.picker.input;
        let text = input.value.trim();
        if (!text) {
            return;
        }
        let names = [...text.matchAll(/<lora:([^>]*?)(?::[-\d.]*)?(?:>|$)/gi)].map(m => m[1]);
        if (names.length == 0) {
            names = [text];
        }
        let known = Object.values((typeof modelsHelpers != 'undefined' && modelsHelpers.models && modelsHelpers.models['LoRA']) || {}).map(m => PromptSaverUI.cleanName(m.cleanName || m.name));
        let added = [...this.settings.exclusions];
        let unknown = [];
        for (let name of names) {
            let clean = PromptSaverUI.cleanName(name);
            let match = known.find(k => k.toLowerCase() == clean.toLowerCase());
            if (!match) {
                unknown.push(clean);
                continue;
            }
            if (!added.some(e => e.toLowerCase() == match.toLowerCase())) {
                added.push(match);
            }
        }
        this.picker.error.innerText = unknown.length ? `No LoRA named: ${unknown.join(', ')}` : '';
        input.value = unknown.length ? unknown.join(' ') : '';
        if (added.length != this.settings.exclusions.length) {
            this.setExclusions(added);
        }
    }

    /** Saved place and size of the popup, or null. */
    static loadPickerBox() {
        try {
            let box = JSON.parse(localStorage.getItem('prompt_saver_exclude_popup') || 'null');
            return box && typeof box.left == 'number' ? box : null;
        }
        catch (e) {
            return null;
        }
    }

    /** Keeps the popup's place and size for the next time. */
    savePickerBox() {
        if (!this.picker) {
            return;
        }
        let div = this.picker.div;
        localStorage.setItem('prompt_saver_exclude_popup', JSON.stringify({ left: div.offsetLeft, top: div.offsetTop, width: div.offsetWidth, height: div.offsetHeight }));
    }

    /** Opens the exclusion popup and switches to the LoRAs tab: while it is open, a click on a LoRA there excludes it (or takes it off the list), and excluded LoRAs show as selected. */
    openPicker() {
        if (this.picker) {
            this.picker.input.focus();
            return;
        }
        let div = createDiv('sps_picker', 'sps-picker');
        div.innerHTML = `
<div class="sps-picker-head"><span>Prompt Saver: LoRAs not saved</span><span class="sps-picker-close" title="Done">&times;</span></div>
<div class="sps-picker-body">
    <div class="hoverable-minor-hint-text">Click LoRAs in the LoRAs tab (click again to save it again), or type one below - Enter adds it.</div>
    <textarea class="auto-text sps-picker-input" rows="1" spellcheck="false" placeholder="<lora:..."></textarea>
    <div class="sps-picker-error"></div>
    <div class="sps-excl-list sps-picker-list"></div>
    <button class="basic-button sps-picker-done">Done</button>
</div>`;
        document.body.appendChild(div);
        let box = PromptSaverUI.loadPickerBox();
        if (box) {
            div.style.left = `${Math.max(0, Math.min(box.left, window.innerWidth - 100))}px`;
            div.style.top = `${Math.max(0, Math.min(box.top, window.innerHeight - 50))}px`;
            div.style.width = `${box.width}px`;
            div.style.height = `${box.height}px`;
        }
        this.picker = {
            div: div,
            input: div.querySelector('.sps-picker-input'),
            error: div.querySelector('.sps-picker-error'),
            list: div.querySelector('.sps-picker-list')
        };
        // drag by the title bar
        let head = div.querySelector('.sps-picker-head');
        head.addEventListener('mousedown', e => {
            if (e.target.classList.contains('sps-picker-close')) {
                return;
            }
            e.preventDefault();
            let dx = e.clientX - div.offsetLeft, dy = e.clientY - div.offsetTop;
            let move = ev => {
                div.style.left = `${Math.max(0, ev.clientX - dx)}px`;
                div.style.top = `${Math.max(0, ev.clientY - dy)}px`;
            };
            let up = () => {
                document.removeEventListener('mousemove', move);
                document.removeEventListener('mouseup', up);
                this.savePickerBox();
            };
            document.addEventListener('mousemove', move);
            document.addEventListener('mouseup', up);
        });
        // resizing (CSS resize handle): kept when the mouse is let go on the popup
        div.addEventListener('mouseup', () => this.savePickerBox());
        div.querySelector('.sps-picker-close').addEventListener('click', () => this.closePicker());
        div.querySelector('.sps-picker-done').addEventListener('click', () => this.closePicker());
        let input = this.picker.input;
        if (typeof promptTabComplete != 'undefined') {
            promptTabComplete.enableFor(input);
        }
        input.addEventListener('keydown', e => {
            if (e.key != 'Enter' || (typeof promptTabComplete != 'undefined' && promptTabComplete.popover)) {
                return;
            }
            e.preventDefault();
            this.addTyped();
        });
        // the LoRAs tab: clicks exclude instead of select, excluded ones are marked like selected ones
        this.originalSelectOne = sdLoraBrowser.selectOne;
        sdLoraBrowser.selectOne = lora => this.toggleExclusion(lora.data.name);
        sdLoraBrowser.isSelected = name => this.isExcluded(name);
        this.renderExclusions(this.picker.list);
        let loraTab = document.querySelector('a[href="#Loras-Tab"]');
        if (loraTab) {
            loraTab.click();
        }
        sdLoraBrowser.rebuildSelectedClasses();
        input.focus();
    }

    /** Closes the popup, gives the LoRAs tab back its normal clicks and marks, and goes back to the setup in the Tools tab. */
    closePicker() {
        if (!this.picker) {
            return;
        }
        this.savePickerBox();
        if (typeof promptTabComplete != 'undefined' && promptTabComplete.popover) {
            promptTabComplete.popover.remove();
            promptTabComplete.popover = null;
        }
        sdLoraBrowser.selectOne = this.originalSelectOne;
        delete sdLoraBrowser.isSelected;
        this.picker.div.remove();
        this.picker = null;
        sdLoraBrowser.rebuildSelectedClasses();
        let toolsTab = document.querySelector('a[href="#Tools-Tab"]');
        if (toolsTab) {
            toolsTab.click();
        }
        toolSelector.value = 'prompt_saver';
        triggerChangeFor(toolSelector);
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
