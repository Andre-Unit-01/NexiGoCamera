# Desktop Camera Application: Design and Roadmap

This document records the camera-app direction described in the project brief
and distinguishes implemented features from future work. The application
provides Camera, Gallery, and Settings views for NexiGo webcams.

## Current implementation

- Electron hosts the React/Vite interface.
- The renderer requests webcam access with `navigator.mediaDevices.getUserMedia()`
  and displays the N60 preview in a video element.
- Electron's main process discovers the N60 through PipeWire and reads or
  applies supported settings with `v4l2-ctl`.
- The preload script exposes a small, isolated API for camera operations.
- Available controls depend on the connected camera and are displayed
  conditionally.
- `src/App.jsx` declares the application views, owns the active-view state, and
  renders the selected view.
- Reusable view components live in `src/components/` and receive navigation,
  camera, and control state from `App.jsx`.
- Supported NexiGo devices can be selected; the video track reports its
  capabilities and settings, and resolution or frame rate changes use
  `applyConstraints()`.
- Brightness, contrast, saturation, and hue preview filters are software-only
  effects and do not alter the camera signal used by other applications.
- Named presets persist supported camera values, preview effects, resolution,
  and frame rate in the Electron user-data directory.
- Photo and Video modes share the active camera stream.
- Canvas capture supports JPEG and PNG, adjustable output resolution and JPEG
  quality, countdowns, and automatically saved burst photos.
- MediaRecorder records WebM video with pause/resume, elapsed time, optional
  microphone audio, and a saved-video preview.
- Photos are saved under `~/Pictures/DesktopCamera/`; videos are saved under
  `~/Videos/DesktopCamera/`.
- The Gallery lists, previews, and deletes saved photos and videos.
- Video data is written incrementally through binary IPC chunks rather than
  being converted to base64 or collected as one full recording in renderer
  memory.

## Future application capabilities

Advanced image processing, such as shadow, highlight, gamma, and
color-preservation adjustments, remains future work beyond the camera controls
and preview filters that the app currently supports.

## Architecture

```text
Linux desktop
  └─ Electron main process
       ├─ camera discovery and V4L2 controls
       └─ preload bridge
            └─ React renderer
                 ├─ App.jsx: centralized view and navigation state
                 └─ reusable view components
                      └─ MediaDevices API and webcam preview
```

The main process owns operating-system operations. The preload script exposes
only the specific operations the renderer needs; it should not grant the
renderer unrestricted Node.js or filesystem access. Browser media APIs manage
the preview and, if added, capture and recording.

All current routes and navigation choices belong in `src/App.jsx`. The
application uses React state for view changes and does not use a routing
library or separate routes configuration.

### Photo workflow

1. Draw the current video frame to a canvas at the selected output dimensions.
2. Encode it as the chosen JPEG or PNG format.
3. Keep the image as a preview until the user saves or deletes it.
4. Send binary image data through a narrowly scoped preload API.
5. Save it in `~/Pictures/DesktopCamera/` and report failures to the interface.

### Video workflow

1. Create a `MediaRecorder` from the active camera stream.
2. Send each recorded data chunk through Electron IPC as binary data.
3. Append chunks to a temporary file in `~/Videos/DesktopCamera/`.
4. Finalize the file when recording stops and preview it through the media
   protocol.
5. Stop microphone tracks after recording; keep the shared camera stream open
   while the Camera view remains active.

## Error handling and privacy

The interface should explain camera permission denial, missing devices,
unavailable or busy cameras, unsupported constraints, and recording or file
write failures. Errors should be surfaced rather than silently ignored.

Camera access is limited to video unless microphone audio is explicitly
enabled. Preview and saved media remain on the device. File-saving IPC
validates inputs and does not expose general filesystem access.

## Development

Install dependencies and run the current app from the project root:

```bash
npm install
npm run dev
```

Build and run the production renderer:

```bash
npm run build
npm start
```

## Suggested roadmap

1. **Camera foundation:** maintain reliable preview, camera discovery, and
   clear permission and device errors.
2. **Capture and recording:** add still capture and MediaRecorder support,
   with user-confirmed local saving.
3. **Camera controls:** add device switching and supported resolution or
   frame-rate choices.
4. **Media library:** browse, preview, and delete locally saved items.
5. **Image processing:** evaluate brightness, shadow, highlight, contrast,
   saturation, and color-preservation controls.

Keep the implementation organized around clear component and service
responsibilities. Add comments only where they explain non-obvious behavior or
design decisions.
