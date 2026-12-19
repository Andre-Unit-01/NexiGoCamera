// The main process owns operating-system camera commands and the desktop window.
const {
  app,
  BrowserWindow,
  ipcMain,
  net,
  protocol,
  session,
} = require("electron");
const { execFile } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { promisify } = require("node:util");
const {
  appendFile,
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  unlink,
  writeFile,
} = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const execFileAsync = promisify(execFile);
const controlValueNames = new Set(["min", "max", "step", "default", "value"]);
const previewEffectNames = new Set([
  "brightness",
  "contrast",
  "saturation",
  "hue",
]);
const recordingSessions = new Map();
let camera = null;

class CameraError extends Error {}

protocol.registerSchemesAsPrivileged([
  {
    scheme: "camera-media",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

function isWhitespace(character) {
  return character !== undefined && character.trim() === "";
}

function isWord(value) {
  if (value.length === 0) return false;
  for (const character of value) {
    const code = character.charCodeAt(0);
    const isLetter = (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
    const isDigit = code >= 48 && code <= 57;
    if (!isLetter && !isDigit && character !== "_") return false;
  }
  return true;
}

function readToken(text, cursor, stopAtColon = false) {
  // Read one whitespace-delimited token while tracking its position in the line.
  while (cursor < text.length && isWhitespace(text[cursor])) cursor += 1;
  const start = cursor;
  while (
    cursor < text.length &&
    !isWhitespace(text[cursor]) &&
    (!stopAtColon || text[cursor] !== ":")
  ) {
    cursor += 1;
  }
  return { token: text.slice(start, cursor), cursor };
}

function isHexAddress(value) {
  if (value.slice(0, 2).toLowerCase() !== "0x" || value.length < 3)
    return false;
  for (const character of value.slice(2).toLowerCase()) {
    const code = character.charCodeAt(0);
    const isDigit = code >= 48 && code <= 57;
    const isHexLetter = code >= 97 && code <= 102;
    if (!isDigit && !isHexLetter) return false;
  }
  return true;
}

function parseInteger(value) {
  if (value.length === 0) return null;
  const firstDigit = value[0] === "-" ? 1 : 0;
  if (firstDigit === value.length) return null;
  for (let index = firstDigit; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 48 || code > 57) return null;
  }
  return Number(value);
}

// Convert one v4l2-ctl output line into a control name, type, and numeric values.
function parseControlLine(line) {
  const text = line.trimStart();
  const { token: name, cursor: afterName } = readToken(text, 0);
  const { token: address, cursor: afterAddress } = readToken(text, afterName);
  const { token: kindToken, cursor: afterKind } = readToken(
    text,
    afterAddress,
    true,
  );

  if (!isWord(name) || !isHexAddress(address)) return null;
  if (!kindToken.startsWith("(") || !kindToken.endsWith(")")) return null;
  const kind = kindToken.slice(1, -1);
  if (!isWord(kind)) return null;

  let cursor = afterKind;
  while (cursor < text.length && isWhitespace(text[cursor])) cursor += 1;
  if (text[cursor] !== ":") return null;

  const values = {};
  const details = text.slice(cursor + 1);
  let valueCursor = 0;
  while (valueCursor < details.length) {
    const { token, cursor: nextCursor } = readToken(details, valueCursor);
    if (nextCursor === valueCursor) break;
    valueCursor = nextCursor;
    const separator = token.indexOf("=");
    if (separator < 0) continue;
    const key = token.slice(0, separator);
    if (!controlValueNames.has(key)) continue;
    const value = parseInteger(token.slice(separator + 1));
    if (value !== null) values[key] = value;
  }

  if (values.value === undefined) return null;
  return { name, kind, values };
}

function validatePreset(preset) {
  // Validate saved JSON before returning it to the renderer or writing it to disk.
  if (
    !preset ||
    typeof preset !== "object" ||
    typeof preset.name !== "string" ||
    preset.name.trim().length === 0 ||
    preset.name.trim().length > 50 ||
    typeof preset.resolution !== "string" ||
    typeof preset.frameRate !== "number" ||
    !Number.isFinite(preset.frameRate) ||
    !preset.controls ||
    typeof preset.controls !== "object" ||
    Array.isArray(preset.controls) ||
    !preset.effects ||
    typeof preset.effects !== "object" ||
    Array.isArray(preset.effects)
  ) {
    throw new CameraError("The camera preset has invalid data.");
  }

  const dimensions = preset.resolution.split(" × ");
  const width = Number(dimensions[0]);
  const height = Number(dimensions[1]);
  if (
    dimensions.length !== 2 ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    preset.frameRate <= 0
  ) {
    throw new CameraError("The camera preset has an invalid resolution.");
  }

  const controls = {};
  for (const [name, value] of Object.entries(preset.controls)) {
    if (!isWord(name) || !Number.isInteger(value)) {
      throw new CameraError(
        "The camera preset contains an invalid camera control.",
      );
    }
    controls[name] = value;
  }

  const effects = {};
  for (const [name, value] of Object.entries(preset.effects)) {
    const maximum = name === "hue" ? 180 : 200;
    const minimum = name === "hue" ? -180 : 0;
    if (
      !previewEffectNames.has(name) ||
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < minimum ||
      value > maximum
    ) {
      throw new CameraError(
        "The camera preset contains an invalid preview effect.",
      );
    }
    effects[name] = value;
  }

  const result = {
    name: preset.name.trim(),
    resolution: preset.resolution,
    frameRate: preset.frameRate,
    controls,
    effects,
  };
  if (JSON.stringify(result).length > 50000) {
    throw new CameraError("The camera preset is too large to save.");
  }
  return result;
}

async function run(command, args, timeout) {
  try {
    const { stdout } = await execFileAsync(command, args, {
      timeout,
      maxBuffer: 2 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new CameraError(
        `${command} is missing. Install the required Linux camera utilities.`,
      );
    }
    if (error.killed) {
      throw new CameraError("The camera did not respond to a control request.");
    }
    throw new CameraError(
      (error.stderr || error.stdout || error.message).trim(),
    );
  }
}

// PipeWire provides the device path used by v4l2-ctl and the node id for discovery.
async function discoverCamera(preferredDescription) {
  let objects;
  try {
    objects = JSON.parse(await run("pw-dump", [], 4000));
  } catch (error) {
    if (
      error instanceof CameraError &&
      error.message.startsWith("pw-dump is missing")
    ) {
      throw error;
    }
    throw new CameraError(
      "Could not query PipeWire for the N60. Make sure PipeWire is running.",
    );
  }

  const preferred = preferredDescription?.toLowerCase();
  let firstCamera = null;
  let cameraCount = 0;
  for (const item of objects) {
    if (item.type !== "PipeWire:Interface:Node") continue;
    const props = item.info?.props || {};
    const description = (props["node.description"] || "").trim();
    const name = props["node.name"] || "";
    const devicePath = props["api.v4l2.path"] || "";
    if (
      devicePath &&
      `${description} ${name}`.toLowerCase().includes("nexigo")
    ) {
      const discovered = {
        devicePath,
        nodeId: Number(item.id),
        description: description || "NexiGo N60",
      };
      if (!firstCamera) firstCamera = discovered;
      cameraCount += 1;
      const candidateNames = [description, name].map((candidateName) =>
        candidateName.toLowerCase(),
      );
      if (
        preferred &&
        candidateNames.some(
          (candidateName) =>
            candidateName.length > 0 &&
            (candidateName.includes(preferred) ||
              preferred.includes(candidateName)),
        )
      ) {
        return discovered;
      }
    }
  }
  if (preferred) {
    if (cameraCount === 1 && firstCamera) return firstCamera;
    throw new CameraError(
      `Could not find a NexiGo camera matching "${preferredDescription}".`,
    );
  }
  if (firstCamera) return firstCamera;
  throw new CameraError(
    "NexiGo N60 not found. Connect the camera and check its USB connection.",
  );
}

async function readControls(devicePath) {
  const output = await run(
    "v4l2-ctl",
    ["-d", devicePath, "--list-ctrls"],
    3000,
  );
  const controls = {};
  for (const sourceLine of output.split("\n")) {
    const line = sourceLine.endsWith("\r")
      ? sourceLine.slice(0, -1)
      : sourceLine;
    const parsed = parseControlLine(line);
    if (!parsed) continue;
    const { name, kind, values } = parsed;
    controls[name] = {
      name,
      kind,
      minimum: values.min ?? null,
      maximum: values.max ?? null,
      step: values.step ?? 1,
      default: values.default ?? values.value,
      value: values.value,
    };
  }
  if (Object.keys(controls).length === 0) {
    throw new CameraError("No camera controls were reported by the N60.");
  }
  return controls;
}

// These IPC handlers are the only camera operations exposed to the renderer.
ipcMain.handle("camera:connect", async (_event, preferredDescription) => {
  if (
    preferredDescription !== undefined &&
    typeof preferredDescription !== "string"
  ) {
    throw new CameraError("Invalid camera selection.");
  }
  camera = await discoverCamera(preferredDescription?.trim());
  return { ...camera, controls: await readControls(camera.devicePath) };
});

ipcMain.handle("camera:set-control", async (_event, name, value) => {
  if (!camera)
    throw new CameraError(
      "Connect to the N60 before changing camera settings.",
    );
  if (typeof name !== "string" || !isWord(name) || !Number.isInteger(value)) {
    throw new CameraError("Invalid camera setting.");
  }
  const controls = await readControls(camera.devicePath);
  const control = controls[name];
  if (!control)
    throw new CameraError(`The N60 does not provide the ${name} control.`);
  if (
    (control.minimum !== null && value < control.minimum) ||
    (control.maximum !== null && value > control.maximum)
  ) {
    throw new CameraError(
      `${name} must be between ${control.minimum} and ${control.maximum}.`,
    );
  }
  await run(
    "v4l2-ctl",
    ["-d", camera.devicePath, `--set-ctrl=${name}=${value}`],
    3000,
  );
  control.value = value;
  return control;
});

function presetFile() {
  return path.join(app.getPath("userData"), "camera-presets.json");
}

async function readPresets() {
  // A missing file means no presets exist; malformed files are reported to the user.
  let contents;
  try {
    contents = await readFile(presetFile(), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  let parsed;
  try {
    parsed = JSON.parse(contents);
  } catch {
    throw new CameraError("Saved camera presets are not valid JSON.");
  }
  if (!Array.isArray(parsed))
    throw new CameraError("Saved camera presets have an invalid format.");
  return parsed.map(validatePreset);
}

async function writePresets(presets) {
  const file = presetFile();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(presets, null, 2), "utf8");
}

function mediaDirectory(kind) {
  if (kind === "photo")
    return path.join(app.getPath("pictures"), "DesktopCamera");
  if (kind === "video")
    return path.join(app.getPath("videos"), "DesktopCamera");
  throw new CameraError("Invalid media type.");
}

function isValidMediaName(kind, name) {
  if (
    typeof name !== "string" ||
    name.length === 0 ||
    name === "." ||
    name === ".." ||
    name.includes("/") ||
    name.includes("\\") ||
    path.basename(name) !== name
  ) {
    return false;
  }
  const extension = path.extname(name).toLowerCase();
  return kind === "photo"
    ? [".jpg", ".jpeg", ".png"].includes(extension)
    : kind === "video" && extension === ".webm";
}

function mediaUrl(kind, name) {
  return `camera-media://${kind}/${encodeURIComponent(name)}`;
}

async function mediaItem(kind, name) {
  const details = await stat(path.join(mediaDirectory(kind), name));
  return {
    id: `${kind}:${name}`,
    kind,
    name,
    url: mediaUrl(kind, name),
    createdAt: details.mtime.toISOString(),
    sizeBytes: details.size,
  };
}

function mediaBytes(value, maximumBytes) {
  let bytes;
  if (value instanceof ArrayBuffer) {
    bytes = Buffer.from(value);
  } else if (ArrayBuffer.isView(value)) {
    bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  } else {
    throw new CameraError("Media data must be provided as binary data.");
  }
  if (bytes.length === 0 || bytes.length > maximumBytes) {
    throw new CameraError("Media data is empty or exceeds the allowed size.");
  }
  return bytes;
}

async function listMediaInDirectory(kind) {
  const directory = mediaDirectory(kind);
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  const items = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isValidMediaName(kind, entry.name)) continue;
    items.push(await mediaItem(kind, entry.name));
  }
  return items;
}

async function listMedia() {
  const items = [
    ...(await listMediaInDirectory("photo")),
    ...(await listMediaInDirectory("video")),
  ];
  return items.sort((left, right) =>
    right.createdAt.localeCompare(left.createdAt),
  );
}

async function serveMedia(request) {
  const requested = new URL(request.url);
  const kind = requested.hostname;
  let name;
  try {
    name = decodeURIComponent(requested.pathname.slice(1));
  } catch {
    return new Response("Invalid media path.", { status: 400 });
  }
  if (!isValidMediaName(kind, name)) {
    return new Response("Media not found.", { status: 404 });
  }

  const file = path.join(mediaDirectory(kind), name);
  try {
    await stat(file);
  } catch (error) {
    if (error.code === "ENOENT")
      return new Response("Media not found.", { status: 404 });
    throw error;
  }
  return net.fetch(pathToFileURL(file).toString());
}

ipcMain.handle("presets:list", () => readPresets());

ipcMain.handle("presets:save", async (_event, input) => {
  const preset = validatePreset(input);
  const presets = await readPresets();
  const existingIndex = presets.findIndex(
    (item) => item.name.toLowerCase() === preset.name.toLowerCase(),
  );
  if (existingIndex < 0) presets.push(preset);
  else presets[existingIndex] = preset;
  await writePresets(presets);
  return presets;
});

ipcMain.handle("presets:delete", async (_event, name) => {
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new CameraError("Select a valid preset to delete.");
  }
  const presets = await readPresets();
  const remaining = presets.filter(
    (preset) => preset.name.toLowerCase() !== name.trim().toLowerCase(),
  );
  await writePresets(remaining);
  return remaining;
});

ipcMain.handle("media:save-photo", async (_event, data, mimeType) => {
  const extensions = new Map([
    ["image/jpeg", ".jpg"],
    ["image/png", ".png"],
  ]);
  const extension = extensions.get(mimeType);
  if (!extension)
    throw new CameraError("Choose JPEG or PNG for the photo format.");
  const bytes = mediaBytes(data, 40 * 1024 * 1024);
  const directory = mediaDirectory("photo");
  await mkdir(directory, { recursive: true });
  const name = `photo-${Date.now()}-${randomUUID()}${extension}`;
  await writeFile(path.join(directory, name), bytes, { flag: "wx" });
  return mediaItem("photo", name);
});

ipcMain.handle("media:start-video", async () => {
  const id = randomUUID();
  const directory = mediaDirectory("video");
  await mkdir(directory, { recursive: true });
  const name = `video-${Date.now()}-${id}.webm`;
  const partialPath = path.join(directory, `${name}.partial`);
  await writeFile(partialPath, Buffer.alloc(0), { flag: "wx" });
  recordingSessions.set(id, {
    name,
    partialPath,
    bytesWritten: 0,
    pendingWrite: Promise.resolve(),
  });
  return { id };
});

ipcMain.handle("media:write-video-chunk", async (_event, id, data) => {
  const recording = recordingSessions.get(id);
  if (!recording)
    throw new CameraError("The video recording session is no longer active.");
  const bytes = mediaBytes(data, 32 * 1024 * 1024);
  const pendingWrite = recording.pendingWrite.then(async () => {
    await appendFile(recording.partialPath, bytes);
    recording.bytesWritten += bytes.length;
  });
  recording.pendingWrite = pendingWrite;
  await pendingWrite;
});

ipcMain.handle("media:finish-video", async (_event, id) => {
  const recording = recordingSessions.get(id);
  if (!recording)
    throw new CameraError("The video recording session is no longer active.");
  await recording.pendingWrite;
  if (recording.bytesWritten === 0)
    throw new CameraError("The video recording contains no data.");
  const finalPath = path.join(mediaDirectory("video"), recording.name);
  await rename(recording.partialPath, finalPath);
  recordingSessions.delete(id);
  return mediaItem("video", recording.name);
});

ipcMain.handle("media:cancel-video", async (_event, id) => {
  const recording = recordingSessions.get(id);
  if (!recording) return false;
  recordingSessions.delete(id);
  await recording.pendingWrite.catch(() => undefined);
  await unlink(recording.partialPath);
  return true;
});

ipcMain.handle("media:list", () => listMedia());

ipcMain.handle("media:delete", async (_event, id) => {
  if (typeof id !== "string")
    throw new CameraError("Select a valid media item.");
  const separator = id.indexOf(":");
  const kind = id.slice(0, separator);
  const name = id.slice(separator + 1);
  if (separator < 0 || !isValidMediaName(kind, name)) {
    throw new CameraError("Select a valid media item.");
  }
  await unlink(path.join(mediaDirectory(kind), name));
  return true;
});

function createWindow() {
  const window = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 900,
    minHeight: 650,
    backgroundColor: "#111318",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.setZoomFactor(1);
  window.webContents.once("did-finish-load", () => {
    window.webContents.setZoomFactor(1);
  });

  // Grant only the media type explicitly requested by the user.
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback, details) => {
      const mediaTypes = details.mediaTypes || [];
      const singleMediaType =
        mediaTypes.length === 1 &&
        (mediaTypes[0] === "video" || mediaTypes[0] === "audio");
      callback(permission === "media" && singleMediaType);
    },
  );

  if (process.env.VITE_DEV_SERVER_URL) {
    window.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    window.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

app.whenReady().then(() => {
  protocol.handle("camera-media", serveMedia);
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
