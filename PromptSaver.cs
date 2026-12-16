using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SwarmUI.Accounts;
using SwarmUI.Core;
using SwarmUI.Utils;
using SwarmUI.WebAPI;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace PromptSaverExtension;

/// <summary>Saves the prompt and negative prompt of the image shown (or of the prompt boxes) to the end of a text file:
/// a solid line, the date, the prompt, the model and the LoRAs in one line (each if switched on, minus the excluded LoRAs), an empty line, the negative prompt. A prompt + negative already in the file is skipped.
/// Started from the prompt box's '+' menu ('Save prompt') or a key of your choice; set up in the Tools tab.</summary>
public class PromptSaver : Extension
{
    /// <summary>Permission group.</summary>
    public static PermInfoGroup PermGroup = new("Prompt Saver", "Permissions of the Prompt Saver extension.");

    /// <summary>Save prompts to the file.</summary>
    public static PermInfo PermSave;

    /// <summary>Change the settings (the file the server writes to).</summary>
    public static PermInfo PermSettings;

    /// <summary>The line between entries: box-drawing characters, shown as one solid line.</summary>
    public static readonly string Separator = new('\u2500', 92);

    /// <summary>A line that starts an entry: this extension's solid line, or a line of dashes (typed by hand or by an editor macro).</summary>
    public static readonly Regex SeparatorLine = new(@"^(\u2500{20,}|-{20,})\s*$", RegexOptions.Compiled);

    /// <summary>The date line of an entry.</summary>
    public static readonly Regex DateLine = new(@"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\s*$", RegexOptions.Compiled);

    /// <summary>One save at a time.</summary>
    public static readonly object FileLock = new();

    /// <summary>Fills the extension's info.</summary>
    public PromptSaver()
    {
        ExtensionAuthor = "Snotty";
        Description = "Saves the prompt + negative of the shown image (or of the prompt boxes) to the end of a text file, with date and separator line; already saved ones are skipped. '+' menu entry 'Save prompt' or a key of your choice, setup in the Tools tab.";
        License = "MIT";
        ReadmeURL = "https://github.com/snottyone/SwarmUI-PromptSaver";
        Tags = ["tools", "ui"];
    }

    /// <inheritdoc/>
    public override void OnInit()
    {
        ScriptFiles.Add("Assets/prompt_saver.js");
        StyleSheetFiles.Add("Assets/prompt_saver.css");
        PermSave = Permissions.Register(new("prompt_saver_save", "Save Prompts To File", "Allows saving prompts to the end of the Prompt Saver's file.", PermissionDefault.USER, PermGroup));
        PermSettings = Permissions.Register(new("prompt_saver_settings", "Edit Prompt Saver Settings", "Allows changing the file the server writes prompts to. The server will write to whatever file is entered.", PermissionDefault.ADMINS, PermGroup, PermSafetyLevel.RISKY));
        API.RegisterAPICall(PromptSaverGetSettings, false, PermSave);
        API.RegisterAPICall(PromptSaverSaveSettings, true, PermSettings);
        API.RegisterAPICall(PromptSaverSave, true, PermSave);
    }

    /// <summary>API route: read the settings.</summary>
    [API.APIDescription("Returns the Prompt Saver settings.", "\"settings\": {\"file\": \"...\", \"source\": \"image\", \"key\": \"F2\"}")]
    public static async Task<JObject> PromptSaverGetSettings(Session session)
    {
        return new JObject() { ["settings"] = SaverSettings.Get().ToJson() };
    }

    /// <summary>API route: save the settings.</summary>
    [API.APIDescription("Saves the Prompt Saver settings. Send any of: file, source ('image' or 'boxes'), key.", "\"success\": true, \"settings\": {...}")]
    public static async Task<JObject> PromptSaverSaveSettings(Session session, JObject raw)
    {
        SaverSettings settings = SaverSettings.Get().Copy();
        if (raw.TryGetValue("file", out JToken file))
        {
            settings.File = $"{file}".Trim().Trim('"').Trim();
        }
        if (raw.TryGetValue("source", out JToken source))
        {
            settings.Source = $"{source}";
        }
        if (raw.TryGetValue("key", out JToken key))
        {
            settings.Key = $"{key}".Trim();
        }
        if (raw.TryGetValue("saveModel", out JToken saveModel))
        {
            settings.SaveModel = $"{saveModel}".ToLowerInvariant() == "true";
        }
        if (raw.TryGetValue("saveLoras", out JToken saveLoras))
        {
            settings.SaveLoras = $"{saveLoras}".ToLowerInvariant() == "true";
        }
        if (raw.TryGetValue("exclusions", out JToken exclusions))
        {
            JToken list = exclusions;
            if (list.Type == JTokenType.String)
            {
                try
                {
                    list = JToken.Parse($"{list}");
                }
                catch (Exception)
                {
                    return new JObject() { ["error"] = "Prompt Saver: the exclusion list could not be read - not saved." };
                }
            }
            if (list is not JArray array)
            {
                return new JObject() { ["error"] = "Prompt Saver: the exclusion list could not be read - not saved." };
            }
            settings.Exclusions = [.. array.Select(t => $"{t}")];
        }
        try
        {
            settings.Save();
        }
        catch (Exception ex)
        {
            return new JObject() { ["error"] = $"Prompt Saver: could not save the settings to {SaverSettings.FilePath}: {ex.Message}" };
        }
        return new JObject() { ["success"] = true, ["settings"] = settings.ToJson() };
    }

    /// <summary>API route: add one entry to the end of the file.</summary>
    [API.APIDescription("Adds the prompt and negative prompt to the end of the file, unless the same pair is already in it.", "\"success\": true, \"skipped\": false, \"file\": \"...\"")]
    public static async Task<JObject> PromptSaverSave(Session session,
        [API.APIParameter("The prompt.")] string prompt,
        [API.APIParameter("The negative prompt.")] string negative,
        [API.APIParameter("The date line, yyyy-MM-dd HH:mm:ss (the browser's time). Anything else: the server's time.")] string date,
        [API.APIParameter("The LoRAs as one line, eg '<lora:Folder/Name:1> <lora:...>'. Empty = no LoRA line.")] string loras = "",
        [API.APIParameter("The model with its relative path, eg 'Flux2/flux-2-klein-9b'. Empty = no model line.")] string model = "")
    {
        string path = SaverSettings.Get().File;
        if (string.IsNullOrWhiteSpace(path))
        {
            return new JObject() { ["error"] = "Prompt Saver: no file set (Tools tab > Prompt Saver)." };
        }
        if (string.IsNullOrWhiteSpace(prompt) && string.IsNullOrWhiteSpace(negative))
        {
            return new JObject() { ["error"] = "Prompt Saver: the prompt is empty - nothing saved." };
        }
        try
        {
            bool added = AddEntry(path, prompt, negative, date, loras, model);
            return new JObject() { ["success"] = true, ["skipped"] = !added, ["file"] = path };
        }
        catch (Exception ex)
        {
            return new JObject() { ["error"] = $"Prompt Saver: could not write {path}: {ex.Message}" };
        }
    }

    /// <summary>Text as it goes into the file: line breaks as CRLF, no empty lines or spaces at the start and end.</summary>
    public static string Clean(string text)
    {
        return (text ?? "").Replace("\r\n", "\n").Replace('\r', '\n').Trim().Replace("\n", "\r\n");
    }

    /// <summary>The prompt part of an entry: the prompt, under it the model line and the LoRA line (each only when given), and when there is a negative prompt, an empty line and the negative prompt.
    /// Model and LoRAs count when comparing: the same prompt with another model or other LoRAs is a new entry.</summary>
    public static string Body(string prompt, string negative, string loras = "", string model = "")
    {
        string neg = Clean(negative);
        string top = Clean(prompt);
        foreach (string line in new[] { model, loras })
        {
            string one = Clean((line ?? "").Replace("\r", " ").Replace("\n", " "));
            if (one.Length > 0)
            {
                top = $"{top}\r\n{one}";
            }
        }
        return neg.Length == 0 ? top : $"{top}\r\n\r\n{neg}";
    }

    /// <summary>Text for comparing entries: LF line breaks, no spaces at line ends, no empty lines at the start and end.</summary>
    public static string Comparable(string text)
    {
        string[] lines = (text ?? "").Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
        return string.Join("\n", lines.Select(l => l.TrimEnd())).Trim();
    }

    /// <summary>The prompt parts of all entries in a file's text (everything between separator lines, without the date line).</summary>
    public static HashSet<string> Bodies(string fileText)
    {
        HashSet<string> result = [];
        List<string> chunk = [];
        void Finish()
        {
            int start = 0;
            while (start < chunk.Count && chunk[start].Trim().Length == 0)
            {
                start++;
            }
            if (start < chunk.Count && DateLine.IsMatch(chunk[start]))
            {
                start++;
            }
            string body = Comparable(string.Join("\n", chunk.Skip(start)));
            if (body.Length > 0)
            {
                result.Add(body);
            }
            chunk.Clear();
        }
        foreach (string line in (fileText ?? "").Replace("\r\n", "\n").Replace('\r', '\n').Split('\n'))
        {
            if (SeparatorLine.IsMatch(line))
            {
                Finish();
            }
            else
            {
                chunk.Add(line);
            }
        }
        Finish();
        return result;
    }

    /// <summary>Adds an entry to the end of the file (created if missing, its folder must exist). Returns false when the same prompt + negative is already in the file.</summary>
    public static bool AddEntry(string path, string prompt, string negative, string date, string loras = "", string model = "")
    {
        string body = Body(prompt, negative, loras, model);
        if (date is null || !DateLine.IsMatch(date))
        {
            date = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
        }
        lock (FileLock)
        {
            string dir = Path.GetDirectoryName(Path.GetFullPath(path));
            if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
            {
                throw new DirectoryNotFoundException($"folder not found: {dir}");
            }
            string existing = File.Exists(path) ? File.ReadAllText(path) : null;
            if (existing is not null && Bodies(existing).Contains(Comparable(body)))
            {
                return false;
            }
            StringBuilder entry = new();
            if (!string.IsNullOrEmpty(existing) && !existing.EndsWith('\n'))
            {
                entry.Append("\r\n");
            }
            entry.Append(Separator).Append("\r\n\r\n").Append(date.Trim()).Append("\r\n\r\n").Append(body).Append("\r\n\r\n");
            if (existing is null)
            {
                // a new file gets a UTF-8 mark, so editors show the solid line right
                File.WriteAllText(path, entry.ToString(), new UTF8Encoding(true));
            }
            else
            {
                File.AppendAllText(path, entry.ToString(), new UTF8Encoding(false));
            }
            return true;
        }
    }
}

/// <summary>Settings of the Prompt Saver, in Data/PromptSaver.json.</summary>
public class SaverSettings
{
    /// <summary>The file prompts are saved to.</summary>
    public string File = @"\\NAS3\Data\#Software\# AI Scheiss\prompts.prm";

    /// <summary>Where the prompt comes from: 'image' (the shown image's info) or 'boxes' (the prompt boxes).</summary>
    public string Source = "image";

    /// <summary>The key (or combination) that saves, eg 'F2' or 'Ctrl+Shift+S'. Empty = no key.</summary>
    public string Key = "F2";

    /// <summary>Save the model (with its relative path) under the prompt.</summary>
    public bool SaveModel = false;

    /// <summary>Save the LoRAs (Swarm syntax, with relative paths) under the prompt.</summary>
    public bool SaveLoras = true;

    /// <summary>LoRAs that are never saved, with their relative paths, eg 'Flux2/Character/SNOFS'.</summary>
    public List<string> Exclusions = [];

    /// <summary>Path of the settings file.</summary>
    public static string FilePath => Utilities.CombinePathWithAbsolute(Program.DataDir, "PromptSaver.json");

    /// <summary>Lock for loading/saving.</summary>
    public static readonly object Lock = new();

    /// <summary>Cached instance, replaced on save.</summary>
    private static volatile SaverSettings Cached = null;

    /// <summary>Returns the current settings (loaded once, then cached).</summary>
    public static SaverSettings Get()
    {
        SaverSettings cached = Cached;
        if (cached is not null)
        {
            return cached;
        }
        lock (Lock)
        {
            if (Cached is not null)
            {
                return Cached;
            }
            SaverSettings loaded = new();
            try
            {
                if (System.IO.File.Exists(FilePath))
                {
                    loaded = JsonConvert.DeserializeObject<SaverSettings>(System.IO.File.ReadAllText(FilePath)) ?? new();
                }
            }
            catch (Exception ex)
            {
                Logs.Error($"Prompt Saver: could not read {FilePath}, using defaults: {ex.Message}");
                loaded = new();
            }
            loaded.Normalize();
            Cached = loaded;
            return loaded;
        }
    }

    /// <summary>A copy to change before saving.</summary>
    public SaverSettings Copy()
    {
        return new SaverSettings() { File = File, Source = Source, Key = Key, SaveModel = SaveModel, SaveLoras = SaveLoras, Exclusions = [.. Exclusions] };
    }

    /// <summary>Keeps values valid.</summary>
    public void Normalize()
    {
        File = (File ?? "").Trim();
        Source = Source == "boxes" ? "boxes" : "image";
        Key = (Key ?? "").Trim();
        List<string> clean = [];
        foreach (string name in Exclusions ?? [])
        {
            string one = (name ?? "").Trim().Replace('\\', '/');
            if (one.EndsWith(".safetensors", StringComparison.OrdinalIgnoreCase))
            {
                one = one[..^".safetensors".Length];
            }
            if (one.Length > 0 && !clean.Any(c => c.Equals(one, StringComparison.OrdinalIgnoreCase)))
            {
                clean.Add(one);
            }
        }
        Exclusions = clean;
    }

    /// <summary>Saves the settings and makes them the current ones.</summary>
    public void Save()
    {
        Normalize();
        lock (Lock)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(FilePath)));
            string temp = FilePath + ".tmp";
            System.IO.File.WriteAllText(temp, JsonConvert.SerializeObject(this, Formatting.Indented));
            System.IO.File.Move(temp, FilePath, true);
            Cached = this;
        }
    }

    /// <summary>The settings for the browser.</summary>
    public JObject ToJson()
    {
        return new JObject() { ["file"] = File, ["source"] = Source, ["key"] = Key, ["saveModel"] = SaveModel, ["saveLoras"] = SaveLoras, ["exclusions"] = new JArray(Exclusions) };
    }
}
