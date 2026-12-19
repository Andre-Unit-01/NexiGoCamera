// Expose only the camera IPC methods the React renderer needs.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cameraApi", {
  connect: (preferredDescription) =>
    ipcRenderer.invoke("camera:connect", preferredDescription),
  setControl: (name, value) =>
    ipcRenderer.invoke("camera:set-control", name, value),
  listPresets: () => ipcRenderer.invoke("presets:list"),
  savePreset: (preset) => ipcRenderer.invoke("presets:save", preset),
  deletePreset: (name) => ipcRenderer.invoke("presets:delete", name),
  savePhoto: (data, mimeType) =>
    ipcRenderer.invoke("media:save-photo", data, mimeType),
  startVideoRecording: () => ipcRenderer.invoke("media:start-video"),
  writeVideoChunk: (id, data) =>
    ipcRenderer.invoke("media:write-video-chunk", id, data),
  finishVideoRecording: (id) => ipcRenderer.invoke("media:finish-video", id),
  cancelVideoRecording: (id) => ipcRenderer.invoke("media:cancel-video", id),
  listMedia: () => ipcRenderer.invoke("media:list"),
  deleteMedia: (id) => ipcRenderer.invoke("media:delete", id),
});
