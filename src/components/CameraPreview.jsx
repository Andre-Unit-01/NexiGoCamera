import { useEffect, useRef } from "react";

// Connects the active MediaStream to the preview and presents camera resolution controls.
function CameraPreview({
  stream,
  streamState,
  resolution,
  frameRate,
  cameraDevices,
  selectedDeviceId,
  videoOptions,
  previewEffects,
  onVideoElement,
  onCameraChange,
  onVideoConfigurationChange,
  onRetry,
}) {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;

    video.srcObject = stream;
    onVideoElement(video);
    return () => {
      video.srcObject = null;
      onVideoElement(null);
    };
  }, [onVideoElement, stream]);

  const videoFilter = [
    `brightness(${previewEffects.brightness}%)`,
    `contrast(${previewEffects.contrast}%)`,
    `saturate(${previewEffects.saturation}%)`,
    `hue-rotate(${previewEffects.hue}deg)`,
  ].join(" ");

  return (
    <section className="panel preview-panel">
      <div className="panel-heading">
        <h2>Live preview</h2>
        <div className="preview-options">
          <select
            aria-label="Camera device"
            value={selectedDeviceId}
            disabled={cameraDevices.length < 2}
            onChange={(event) => onCameraChange(event.target.value)}
          >
            {cameraDevices.map((device) => (
              <option key={device.deviceId} value={device.deviceId}>{device.label}</option>
            ))}
          </select>
          <select
            aria-label="Preview resolution"
            value={resolution}
            onChange={(event) =>
              onVideoConfigurationChange(event.target.value, frameRate)
            }
          >
            {(videoOptions.resolutions.length ? videoOptions.resolutions : [resolution]).map(
              (option) => <option key={option}>{option}</option>,
            )}
          </select>
          <select
            aria-label="Preview frame rate"
            value={frameRate}
            onChange={(event) =>
              onVideoConfigurationChange(resolution, Number(event.target.value))
            }
          >
            {(videoOptions.frameRates.length ? videoOptions.frameRates : [frameRate]).map(
              (option) => (
                <option key={option} value={option}>
                  {Number.isInteger(option) ? option : option.toFixed(2)} FPS
                </option>
              ),
            )}
          </select>
          <span className={`stream-badge ${streamState === "LIVE" ? "connected" : ""}`}>
            ● {streamState}
          </span>
        </div>
      </div>
      <div className="video-frame">
        <video ref={videoRef} autoPlay muted playsInline style={{ filter: videoFilter }} />
        {streamState !== "LIVE" && (
          <div className="video-placeholder">
            <span>
              {streamState === "PREVIEW OFFLINE"
                ? "Live preview unavailable"
                : "Waiting for live preview…"}
            </span>
            {streamState === "PREVIEW OFFLINE" && (
              <button onClick={onRetry}>Retry preview</button>
            )}
          </div>
        )}
      </div>
      <div className="preview-footer">
        <span>Your camera feed stays on this device.</span>
        <span>{streamState === "LIVE" ? `${resolution} · ${frameRate} FPS` : "—"}</span>
      </div>
    </section>
  );
}

export default CameraPreview;
