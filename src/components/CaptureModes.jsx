import { useState } from "react";
import PhotoCapture from "./PhotoCapture.jsx";
import VideoRecorder from "./VideoRecorder.jsx";

function CaptureModes({
  stream,
  streamState,
  previewEffects,
  videoElementRef,
  cameraEnabled,
  onToggleCamera,
  onMediaChanged,
}) {
  const [mode, setMode] = useState("photo");
  const [recordingActive, setRecordingActive] = useState(false);

  return (
    <section className="panel capture-panel">
      <header className="capture-panel-heading">
        <div>
          <span className="eyebrow">DESKTOP CAMERA</span>
          <h2>Capture</h2>
        </div>
        <button
          type="button"
          className="secondary-button"
          onClick={onToggleCamera}
          disabled={recordingActive}
        >
          {cameraEnabled ? "Turn camera off" : "Turn camera on"}
        </button>
      </header>

      <p className="camera-ready">
        <span className={streamState === "LIVE" ? "ready-dot" : "offline-dot"} />
        {streamState === "LIVE" ? "Camera ready" : streamState}
      </p>

      <div className="capture-mode-tabs" role="tablist" aria-label="Capture mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "photo"}
          className={mode === "photo" ? "active" : ""}
          disabled={recordingActive}
          onClick={() => setMode("photo")}
        >
          Photo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "video"}
          className={mode === "video" ? "active" : ""}
          disabled={recordingActive}
          onClick={() => setMode("video")}
        >
          Video
        </button>
      </div>

      {mode === "photo" ? (
        <PhotoCapture
          videoElementRef={videoElementRef}
          streamState={streamState}
          previewEffects={previewEffects}
          onMediaChanged={onMediaChanged}
        />
      ) : (
        <VideoRecorder
          stream={stream}
          streamState={streamState}
          onMediaChanged={onMediaChanged}
          onRecordingActiveChange={setRecordingActive}
        />
      )}
    </section>
  );
}

export default CaptureModes;
