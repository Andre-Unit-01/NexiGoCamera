# Desktop Camera

A Linux desktop camera application built with React, JavaScript, Vite, and
Electron. The current version provides a live preview of connected NexiGo
webcams, photo and video capture, saved-media browsing, and supported hardware
image controls. The Camera, Gallery, and Settings views are selected in one
place: `src/App.jsx`.

## Features

### Implemented

- Live preview of a connected NexiGo camera (tested target: N60).
- Selection between available NexiGo camera devices.
- Resolution and frame-rate options based on the active video track's reported
  capabilities, applied with `MediaStreamTrack.applyConstraints()`.
- Camera controls discovered from PipeWire and applied with `v4l2-ctl`.
- Model-dependent image, exposure, white-balance, focus, zoom, pan, tilt, and
  rotation controls when the camera reports them.
- Software-only preview brightness, contrast, saturation, and hue effects.
- Save, load, delete, and overwrite named local presets. Presets include
  supported hardware values, preview effects, resolution, and frame rate.
- Reset camera-control sections to device defaults.
- Capture JPEG or PNG photos from the current camera frame, with selectable
  image size, JPEG quality, a countdown, and automatic multi-shot bursts.
- Preview, retake, save, and delete captured photos.
- Record WebM video from the existing preview stream, with pause/resume,
  elapsed time, optional microphone audio, playback preview, and deletion.
- Browse and play saved media in the Gallery.
- Save photos to `~/Pictures/DesktopCamera/` and videos to
  `~/Videos/DesktopCamera/`.
- Turn the camera preview on or off; camera tracks stop when leaving the Camera
  view or closing the application.
- Camera, Gallery, and Settings navigation without reloading the application.

### Planned

- Advanced image processing for shadows, highlights, gamma, and color
  preservation beyond the basic preview filters.

## Technology

| Technology                   | Purpose                                                            |
| ---------------------------- | ------------------------------------------------------------------ |
| JavaScript                   | Application logic                                                  |
| React                        | User interface and view state                                      |
| Vite                         | Development server and renderer build                              |
| Electron                     | Linux desktop window and main/preload processes                    |
| MediaDevices API             | Camera permission and live video stream                            |
| MediaStreamTrack constraints | Read camera capabilities and configure resolution/FPS              |
| Canvas API                   | Capture and encode still photos                                    |
| MediaRecorder API            | Record WebM video from the active stream                           |
| PipeWire and `pw-dump`       | NexiGo device discovery                                            |
| `v4l2-ctl`                   | Reading and applying camera controls                               |
| Electron IPC                 | Save photos and stream video chunks to local files; manage presets |

## Architecture

```text
Linux desktop
└── Electron main process (electron/main.cjs)
    ├── PipeWire discovery and V4L2 controls
    ├── Local media file operations and streaming media URL protocol
    └── Preload bridge (electron/preload.cjs)
        └── React renderer
            ├── App.jsx: routes, active view, camera and control state
            └── components/
                ├── CaptureModes.jsx
                ├── Sidebar.jsx
                ├── CameraPreview.jsx
                ├── PhotoCapture.jsx
                ├── VideoRecorder.jsx
                ├── CameraSettings.jsx
                └── Gallery.jsx
```

### Centralized navigation

`src/App.jsx` is the application's route and navigation controller. It declares
the Camera, Gallery, and Settings views, stores the active view with React
`useState`, and selects the component to render. Navigation is handled with
ordinary React state; the project does not use React Router or a separate
routes configuration.

Components in `src/components/` render their own interface and receive data or
callbacks from `App.jsx`. They do not decide which application view is active.

### Camera communication

The React renderer uses `getUserMedia()` for its live preview. The Electron main
process uses `pw-dump` to find the NexiGo device and `v4l2-ctl` to read or apply
camera controls. The preload script exposes only the camera operations needed
by the renderer; Node.js integration is disabled in the page.

## Project structure

```text
.
├── electron/
│   ├── main.cjs
│   └── preload.cjs
├── src/
│   ├── components/
│   │   ├── CameraPreview.jsx
│   │   ├── CameraSettings.jsx
│   │   ├── CaptureModes.jsx
│   │   ├── Gallery.jsx
│   │   ├── NumericControl.jsx
│   │   ├── PhotoCapture.jsx
│   │   ├── Sidebar.jsx
│   │   └── VideoRecorder.jsx
│   ├── App.jsx
│   ├── main.jsx
│   └── styles.css
├── index.html
├── package.json
└── vite.config.js
```

## Requirements

- Linux
- Node.js 20 or newer and npm
- PipeWire running
- `pw-dump` and `v4l2-ctl` installed
- Permission for the logged-in user to access the camera (usually membership
  in the `video` group)

On Ubuntu or Linux Mint, install the camera utilities:

```bash
sudo apt install v4l-utils pipewire-bin
```

## Run the application

Install the JavaScript dependencies:

```bash
npm install
```

Start the Vite development server and Electron window:

```bash
npm run dev
```

Build the renderer and launch the app using the built files:

```bash
npm run build
npm start
```

## Application workflow

### Camera preview

1. The Camera view asks the operating system for video access.
2. The renderer enumerates available devices and selects a NexiGo camera.
3. The video stream is attached to the preview element.
4. The video track reports its capabilities and current settings.
5. Resolution and FPS changes are requested with `applyConstraints()`.
6. Leaving the Camera view stops the camera tracks.
7. Photo and Video modes share this active stream; changing modes does not
   reopen the webcam.

### Photo capture

1. Select Photo mode and wait until the camera status says “Camera ready.”
2. Choose JPEG or PNG, an output resolution, JPEG quality, and an optional
   3-, 5-, or 10-second countdown.
3. Capture a photo or enable burst capture to automatically take and save
   multiple photos.
4. Preview the image, then save it to `~/Pictures/DesktopCamera/`, retake it,
   or delete it.

Canvas crops to the selected aspect ratio before scaling the photo. JPEG
quality applies only to JPEG output; PNG is lossless.

### Video recording

1. Select Video mode. Resolution and frame rate follow the live preview
   controls.
2. Optionally enable microphone audio. Audio permission is requested only
   when this option is enabled.
3. Start recording, pause or resume as needed, and stop to save the recording
   in `~/Videos/DesktopCamera/`.
4. Preview the saved video, start another recording, or delete it.

The renderer sends binary recording chunks through Electron IPC as they arrive;
it does not build a base64 copy or hold the entire recording in memory.

### Camera settings

1. Electron discovers the camera and reads the available V4L2 controls.
2. `App.jsx` keeps the current control values and passes them to
   `CameraSettings.jsx`.
3. A change is sent through the preload API to the Electron main process.
4. The main process validates and applies the setting with `v4l2-ctl`.

### Gallery

The Gallery lists locally saved photos and videos, previews them, and supports
deletion. The main process serves media previews through a restricted custom
protocol and accepts only plain photo/video filenames from the Pictures and
Videos application folders.

## React and Electron concepts

- `useState` stores the active view and interface values.
- `useRef` retains the active media stream and timer identifiers without
  causing extra renders.
- `useEffect` starts and releases camera streams as the active view or camera changes.
- `MediaStreamTrack.getCapabilities()` and `getSettings()` report available
  camera configuration; `applyConstraints()` requests a new resolution or FPS.
- Electron IPC passes narrowly scoped requests from the renderer to the main
  process.
- Canvas captures a frame from the existing video element for still photos.
- MediaRecorder reads the existing camera stream. Video chunks are sent as
  binary IPC messages and appended to a temporary file before being finalized.

## Error handling and privacy

Camera or microphone permission denial, missing devices, PipeWire errors,
unsupported camera controls, recording failures, and file-write failures are
reported in the interface. Microphone permission is requested only when audio
recording is enabled. Preview and microphone tracks are released when no
longer needed. Media stays on the local computer.

## Troubleshooting

### Camera is not found

Check that PipeWire is running and that the utilities are available:

```bash
pw-dump
v4l2-ctl --list-devices
```

Reconnect the NexiGo N60 and check that the user has permission to access the
camera.

### Preview is unavailable

Grant camera permission to the application and check whether another program
is currently using the webcam. Retry the preview from the Camera view.

### Settings are missing

Only controls reported by the connected camera are displayed. Some settings
may not be available on every device or camera mode.

### Electron does not open

Run `npm install`, then start with `npm run dev`. Check the terminal output for
dependency or system-library errors.

## Development and commenting

Keep all application views and navigation decisions in `App.jsx`. Keep
reusable view components in `src/components/`. Comments should explain the
purpose of a file and clarify important state, navigation, asynchronous camera
operations, and non-obvious decisions; avoid comments that only restate the
code.

## Roadmap

1. **Camera foundation:** maintain reliable preview, device discovery, and
   clear permission and device errors.
2. **Image processing:** explore brightness, shadows, highlights, contrast,
   saturation, and natural color preservation.
# NexiGoCamera
