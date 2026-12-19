import { useCallback, useEffect, useRef, useState } from "react";
import CaptureModes from "./components/CaptureModes.jsx";
import CameraPreview from "./components/CameraPreview.jsx";
import CameraSettings from "./components/CameraSettings.jsx";
import Gallery from "./components/Gallery.jsx";
import Sidebar from "./components/Sidebar.jsx";

const RESOLUTION_CHOICES = [
  { label: "640 × 480", width: 640, height: 480 },
  { label: "1280 × 720", width: 1280, height: 720 },
  { label: "1920 × 1080", width: 1920, height: 1080 },
];
const FRAME_RATE_CHOICES = [15, 24, 25, 30, 50, 60];
const DEFAULT_PREVIEW_EFFECTS = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
};

// Keep route identifiers and their navigation labels together in this file.
const APP_VIEWS = [
  { id: "camera", label: "Camera", title: "Camera overview", subtitle: "Preview your connected NexiGo webcam." },
  { id: "gallery", label: "Gallery", title: "Media gallery", subtitle: "Browse photos and videos saved by the app." },
  { id: "settings", label: "Settings", title: "Camera settings", subtitle: "Fine-tune your picture, lighting and lens." },
];

function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}

function formatResolution(width, height) {
  return `${width} × ${height}`;
}

function isWithinRange(value, range) {
  return Boolean(range && value >= range.min && value <= range.max);
}

function getVideoOptions(track, settings) {
  const capabilities = track.getCapabilities?.() ?? {};
  const resolutions = RESOLUTION_CHOICES
    .filter(
      ({ width, height }) =>
        isWithinRange(width, capabilities.width) &&
        isWithinRange(height, capabilities.height),
    )
    .map((option) => option.label);
  const currentResolution = formatResolution(settings.width, settings.height);
  if (!resolutions.includes(currentResolution)) resolutions.push(currentResolution);

  const frameRates = FRAME_RATE_CHOICES.filter((value) =>
    isWithinRange(value, capabilities.frameRate),
  );
  if (Number.isFinite(settings.frameRate) && !frameRates.includes(settings.frameRate)) {
    frameRates.push(settings.frameRate);
  }
  return { resolutions, frameRates: frameRates.sort((left, right) => left - right) };
}

function App() {
  // This state is the single source of truth for which application view is shown.
  const [activeView, setActiveView] = useState("camera");
  const [camera, setCamera] = useState(null);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [controls, setControls] = useState({});
  const [status, setStatus] = useState("Connecting to camera…");
  const [resolution, setResolution] = useState("640 × 480");
  const [frameRate, setFrameRate] = useState(30);
  const [videoOptions, setVideoOptions] = useState({ resolutions: [], frameRates: [] });
  const [cameraDevices, setCameraDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [streamState, setStreamState] = useState("WAITING");
  const [stream, setStream] = useState(null);
  const [previewEffects, setPreviewEffects] = useState(DEFAULT_PREVIEW_EFFECTS);
  const [profiles, setProfiles] = useState([]);
  const [profileName, setProfileName] = useState("");
  const streamRef = useRef(null);
  const videoElementRef = useRef(null);
  const previewRequestRef = useRef(0);
  const sliderTimers = useRef({});
  const cameraDescriptionRef = useRef("");
  const requestedVideoRef = useRef({ resolution: "640 × 480", frameRate: 30 });
  const setPreviewVideoElement = useCallback((element) => {
    videoElementRef.current = element;
  }, []);

  const handleMediaChanged = useCallback((media, action) => {
    const type = media.kind === "photo" ? "Photo" : "Video";
    setStatus(action === "saved" ? `${type} saved: ${media.name}` : `${type} deleted.`);
  }, []);

  const clearSliderTimers = (names = Object.keys(sliderTimers.current)) => {
    for (const name of names) {
      clearTimeout(sliderTimers.current[name]);
      delete sliderTimers.current[name];
    }
  };

  const connectCamera = useCallback(async (preferredDescription) => {
    try {
      const selectedDescription = preferredDescription || cameraDescriptionRef.current || undefined;
      const connected = await window.cameraApi.connect(selectedDescription);
      cameraDescriptionRef.current = connected.description;
      setCamera(connected);
      setControls(
        Object.fromEntries(
          Object.entries(connected.controls).map(([name, control]) => [name, control.value]),
        ),
      );
      setStatus(`${connected.description} · Settings apply directly to your camera.`);
      return connected;
    } catch (error) {
      setCamera(null);
      setControls({});
      setStatus(errorText(error));
      return null;
    }
  }, []);

  // Stop every active track when leaving Camera so the webcam is not left open.
  const stopPreview = useCallback(() => {
    previewRequestRef.current += 1;
    const activeStream = streamRef.current;
    streamRef.current = null;
    activeStream?.getTracks().forEach((track) => track.stop());
    setStream(null);
    setStreamState("WAITING");
  }, []);

  const startPreview = useCallback(async () => {
    const requestId = previewRequestRef.current + 1;
    previewRequestRef.current = requestId;
    const previousStream = streamRef.current;
    streamRef.current = null;
    previousStream?.getTracks().forEach((track) => track.stop());
    setStream(null);
    setStreamState("CONNECTING");

    let permissionStream;
    try {
      // Request permission first so Chromium reveals camera device labels.
      permissionStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
      if (requestId !== previewRequestRef.current) {
        permissionStream.getTracks().forEach((track) => track.stop());
        return;
      }

      const devices = await navigator.mediaDevices.enumerateDevices();
      const nexigoCameras = devices.filter(
        (device) =>
          device.kind === "videoinput" &&
          device.label.toLowerCase().includes("nexigo"),
      );
      setCameraDevices(nexigoCameras);
      const selectedCamera =
        nexigoCameras.find((device) => device.deviceId === selectedDeviceId) ??
        nexigoCameras[0];
      permissionStream.getTracks().forEach((track) => track.stop());
      permissionStream = null;

      if (requestId !== previewRequestRef.current) return;
      if (!selectedCamera) {
        throw new Error("NexiGo camera is not available to the live preview. Check camera permissions.");
      }
      if (selectedDeviceId !== selectedCamera.deviceId) {
        setSelectedDeviceId(selectedCamera.deviceId);
      }

      const connectedCamera = await connectCamera(selectedCamera.label);
      if (!connectedCamera) throw new Error("Could not connect to the selected NexiGo camera controls.");
      if (requestId !== previewRequestRef.current) return;

      const requested = requestedVideoRef.current;
      const requestedDimensions = requested.resolution.split(" × ").map(Number);

      const cameraStream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: { exact: selectedCamera.deviceId },
          width: { ideal: requestedDimensions[0] },
          height: { ideal: requestedDimensions[1] },
          frameRate: { ideal: requested.frameRate },
        },
        audio: false,
      });
      if (requestId !== previewRequestRef.current) {
        cameraStream.getTracks().forEach((track) => track.stop());
        return;
      }

      const videoTrack = cameraStream.getVideoTracks()[0];
      videoTrack.addEventListener("ended", () => {
        if (streamRef.current !== cameraStream) return;
        streamRef.current = null;
        setStream(null);
        setStreamState("PREVIEW OFFLINE");
        setCamera(null);
        setControls({});
        setStatus("Camera disconnected. Reconnect it and retry the preview.");
      }, { once: true });
      const actualSettings = videoTrack.getSettings();
      setVideoOptions(getVideoOptions(videoTrack, actualSettings));
      const actualResolution = formatResolution(actualSettings.width, actualSettings.height);
      const actualFrameRate = actualSettings.frameRate ?? requested.frameRate;
      requestedVideoRef.current = {
        resolution: actualResolution,
        frameRate: actualFrameRate,
      };
      setResolution(actualResolution);
      setFrameRate(actualFrameRate);
      streamRef.current = cameraStream;
      setStream(cameraStream);
      setStreamState("LIVE");
      setStatus(
        actualResolution === requested.resolution && actualFrameRate === requested.frameRate
          ? `Live preview: ${actualResolution} at ${actualFrameRate} FPS.`
          : `Camera is using ${actualResolution} at ${actualFrameRate} FPS; the requested mode was unavailable.`,
      );
    } catch (error) {
      permissionStream?.getTracks().forEach((track) => track.stop());
      if (requestId !== previewRequestRef.current) return;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setStream(null);
      setStreamState("PREVIEW OFFLINE");
      setStatus(`Preview unavailable: ${errorText(error)}`);
    }
  }, [connectCamera, selectedDeviceId]);

  useEffect(() => {
    return () => {
      stopPreview();
      Object.values(sliderTimers.current).forEach(clearTimeout);
    };
  }, [stopPreview]);

  // Open the camera only on its view; resolution and FPS updates use track constraints.
  useEffect(() => {
    if (activeView !== "camera" || !cameraEnabled) {
      stopPreview();
      return undefined;
    }
    startPreview();
    return stopPreview;
  }, [activeView, cameraEnabled, startPreview, stopPreview]);

  useEffect(() => {
    let cancelled = false;
    window.cameraApi.listPresets()
      .then((savedProfiles) => {
        if (!cancelled) setProfiles(savedProfiles);
      })
      .catch((error) => {
        if (!cancelled) setStatus(`Could not load saved presets: ${errorText(error)}`);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectCamera = async (deviceId) => {
    const selected = cameraDevices.find((device) => device.deviceId === deviceId);
    if (!selected) {
      setStatus("The selected camera is no longer available.");
      return;
    }
    clearSliderTimers();
    setSelectedDeviceId(deviceId);
    await connectCamera(selected.label);
  };

  const applyVideoConfiguration = async (nextResolution, nextFrameRate) => {
    const [width, height] = nextResolution.split(" × ").map(Number);
    const numericFrameRate = Number(nextFrameRate);
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      !Number.isFinite(numericFrameRate)
    ) {
      setStatus("The selected resolution or frame rate is invalid.");
      return false;
    }

    const videoTrack = streamRef.current?.getVideoTracks()[0];
    if (!videoTrack) {
      requestedVideoRef.current = {
        resolution: nextResolution,
        frameRate: numericFrameRate,
      };
      setResolution(nextResolution);
      setFrameRate(numericFrameRate);
      setStatus("Camera configuration will apply when the preview starts.");
      return true;
    }

    try {
      await videoTrack.applyConstraints({
        width: { exact: width },
        height: { exact: height },
        frameRate: { exact: numericFrameRate },
      });
      const actualSettings = videoTrack.getSettings();
      const actualResolution = formatResolution(actualSettings.width, actualSettings.height);
      const actualFrameRate = actualSettings.frameRate ?? numericFrameRate;
      requestedVideoRef.current = {
        resolution: actualResolution,
        frameRate: actualFrameRate,
      };
      setResolution(actualResolution);
      setFrameRate(actualFrameRate);
      setVideoOptions(getVideoOptions(videoTrack, actualSettings));
      setStatus(`Camera configured: ${actualResolution} at ${actualFrameRate} FPS.`);
      return true;
    } catch (error) {
      const actualSettings = videoTrack.getSettings();
      const actualResolution = formatResolution(actualSettings.width, actualSettings.height);
      const actualFrameRate = actualSettings.frameRate ?? frameRate;
      requestedVideoRef.current = {
        resolution: actualResolution,
        frameRate: actualFrameRate,
      };
      setResolution(actualResolution);
      setFrameRate(actualFrameRate);
      setStatus(`The camera rejected that configuration: ${errorText(error)}`);
      return false;
    }
  };

  const applyControl = async (name, value) => {
    // Send setting changes through the limited preload API, not direct Node access.
    setControls((current) => ({ ...current, [name]: value }));
    try {
      await window.cameraApi.setControl(name, value);
      setStatus(`Applied ${name.replaceAll("_", " ")}: ${value}`);
    } catch (error) {
      setStatus(`Could not apply ${name.replaceAll("_", " ")}: ${errorText(error)}`);
      await connectCamera();
    }
  };

  const changeSlider = (name, value) => {
    // Debounce slider drags so the camera receives the final values, not every pixel.
    const parsedValue = Number(value);
    setControls((current) => ({ ...current, [name]: parsedValue }));
    clearTimeout(sliderTimers.current[name]);
    sliderTimers.current[name] = setTimeout(() => {
      delete sliderTimers.current[name];
      applyControl(name, parsedValue);
    }, 140);
  };

  const commitSlider = (name, value) => {
    clearSliderTimers([name]);
    applyControl(name, Number(value));
  };

  const resetSection = async (controlNames) => {
    clearSliderTimers(controlNames);
    const defaults = controlNames
      .filter((name) => camera?.controls[name])
      .map((name) => [name, camera.controls[name].default]);
    try {
      for (const [name, value] of defaults) {
        await window.cameraApi.setControl(name, value);
      }
      setControls((current) => ({ ...current, ...Object.fromEntries(defaults) }));
      setStatus("Camera section restored to its default values.");
    } catch (error) {
      setStatus(`Could not reset camera controls: ${errorText(error)}`);
      await connectCamera();
    }
  };

  const resetPreviewEffects = () => {
    setPreviewEffects(DEFAULT_PREVIEW_EFFECTS);
    setStatus("Preview effects restored to their default values.");
  };

  const savePreset = async () => {
    const name = profileName.trim();
    if (!name) {
      setStatus("Enter a name before saving a preset.");
      return;
    }
    try {
      const savedProfiles = await window.cameraApi.savePreset({
        name,
        resolution,
        frameRate,
        controls,
        effects: previewEffects,
      });
      setProfiles(savedProfiles);
      setProfileName("");
      setStatus(`Preset "${name}" saved.`);
    } catch (error) {
      setStatus(`Could not save preset: ${errorText(error)}`);
    }
  };

  const loadPreset = async (preset) => {
    const changes = Object.entries(preset.controls).filter(([name]) => camera?.controls[name]);
    const skippedCount = Object.keys(preset.controls).length - changes.length;
    clearSliderTimers(changes.map(([name]) => name));
    try {
      for (const [name, value] of changes) {
        await window.cameraApi.setControl(name, value);
      }
      setControls((current) => ({ ...current, ...Object.fromEntries(changes) }));
      setPreviewEffects({ ...DEFAULT_PREVIEW_EFFECTS, ...preset.effects });
      const videoConfigurationApplied = await applyVideoConfiguration(
        preset.resolution,
        preset.frameRate,
      );
      if (!videoConfigurationApplied) {
        setStatus(`Loaded "${preset.name}", but the camera rejected its resolution or frame rate.`);
        return;
      }
      setStatus(
        skippedCount
          ? `Loaded "${preset.name}"; skipped ${skippedCount} control(s) unsupported by this camera.`
          : `Preset "${preset.name}" loaded.`,
      );
    } catch (error) {
      setStatus(`Could not load preset: ${errorText(error)}`);
      await connectCamera();
    }
  };

  const deletePreset = async (name) => {
    try {
      setProfiles(await window.cameraApi.deletePreset(name));
      setStatus(`Preset "${name}" deleted.`);
    } catch (error) {
      setStatus(`Could not delete preset: ${errorText(error)}`);
    }
  };

  const restoreAuto = async () => {
    // Restore only automatic modes that this camera actually exposes.
    if (!camera) return;
    const changes = [
      ["auto_exposure", 0],
      ["white_balance_automatic", 1],
    ].filter(([name]) => controls[name] !== undefined);
    clearSliderTimers(changes.map(([name]) => name));
    try {
      for (const [name, value] of changes) {
        await window.cameraApi.setControl(name, value);
      }
      setControls((current) => ({
        ...current,
        ...Object.fromEntries(changes),
      }));
      setStatus("Automatic exposure and white balance restored.");
    } catch (error) {
      setStatus(`Could not restore automatic settings: ${errorText(error)}`);
      await connectCamera();
    }
  };

  const currentView = APP_VIEWS.find((view) => view.id === activeView);

  // This switch is the only place that selects and renders an application page.
  function renderActiveView() {
    switch (activeView) {
      case "camera":
        return (
          <div className="camera-layout">
            <CameraPreview
              stream={stream}
              streamState={streamState}
              resolution={resolution}
              frameRate={frameRate}
              cameraDevices={cameraDevices}
              selectedDeviceId={selectedDeviceId}
              videoOptions={videoOptions}
              previewEffects={previewEffects}
              onVideoElement={setPreviewVideoElement}
              onCameraChange={selectCamera}
              onVideoConfigurationChange={applyVideoConfiguration}
              onRetry={startPreview}
            />
            <CaptureModes
              stream={stream}
              streamState={streamState}
              previewEffects={previewEffects}
              videoElementRef={videoElementRef}
              cameraEnabled={cameraEnabled}
              onToggleCamera={() => {
                setCameraEnabled((enabled) => !enabled);
                setStatus(cameraEnabled ? "Camera preview turned off." : "Starting camera preview…");
              }}
              onMediaChanged={handleMediaChanged}
            />
          </div>
        );
      case "gallery":
        return <Gallery />;
      case "settings":
        return (
          <CameraSettings
            camera={camera}
            controls={controls}
            previewEffects={previewEffects}
            profiles={profiles}
            profileName={profileName}
            onChangeControl={applyControl}
            onChangeSlider={changeSlider}
            onCommitSlider={commitSlider}
            onChangePreviewEffect={(name, value) =>
              setPreviewEffects((current) => ({ ...current, [name]: Number(value) }))
            }
            onResetSection={resetSection}
            onResetPreviewEffects={resetPreviewEffects}
            onProfileNameChange={setProfileName}
            onSavePreset={savePreset}
            onLoadPreset={loadPreset}
            onDeletePreset={deletePreset}
            onRetryConnection={connectCamera}
            onInvalidNumeric={(label, minimum, maximum, step) =>
              setStatus(
                `${label} must be between ${minimum} and ${maximum} in steps of ${step}.`,
              )
            }
          />
        );
      default:
        return null;
    }
  }

  return (
    <div className="app-shell">
      <Sidebar
        views={APP_VIEWS}
        activeView={activeView}
        onNavigate={setActiveView}
        cameraName={camera?.description ?? "NexiGo webcam"}
        cameraConnected={Boolean(camera)}
      />
      <main className="main-content">
        <header className="page-header">
          <div>
            <div className="eyebrow">LIVE CAMERA&nbsp; / &nbsp;{camera?.description ?? "NEXIGO"}</div>
            <h1>{currentView.title}</h1>
            <p>{currentView.subtitle}</p>
          </div>
          <span className={`connection-badge ${camera ? "connected" : "disconnected"}`}>
            ● {camera ? "CONNECTED" : "DISCONNECTED"}
          </span>
        </header>

        <div className="workspace single-view">{renderActiveView()}</div>

        <footer className="page-footer">
          <p role="status">{status}</p>
          {activeView === "settings" && (
            <button className="primary-button" disabled={!camera} onClick={restoreAuto}>
              Restore auto settings
            </button>
          )}
        </footer>
      </main>
    </div>
  );
}

export default App;
