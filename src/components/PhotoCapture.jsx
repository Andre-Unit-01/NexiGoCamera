import { useEffect, useRef, useState } from "react";

const COUNTDOWN_CHOICES = [0, 3, 5, 10];
const BURST_CHOICES = [3, 5, 10];
const OUTPUT_RESOLUTIONS = [
  { value: "camera", label: "Camera resolution" },
  { value: "1920x1080", label: "1920 × 1080" },
  { value: "1280x720", label: "1280 × 720" },
  { value: "640x480", label: "640 × 480" },
];

function wait(milliseconds, timeoutRef, resolveRef) {
  return new Promise((resolve) => {
    resolveRef.current = resolve;
    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null;
      resolveRef.current = null;
      resolve();
    }, milliseconds);
  });
}

function captureImage(video, resolution, mimeType, quality, previewEffects) {
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    throw new Error("Wait for the camera preview before taking a photo.");
  }

  const [width, height] =
    resolution === "camera"
      ? [video.videoWidth, video.videoHeight]
      : resolution.split("x").map(Number);
  const sourceAspect = video.videoWidth / video.videoHeight;
  const targetAspect = width / height;
  let sourceX = 0;
  let sourceY = 0;
  let sourceWidth = video.videoWidth;
  let sourceHeight = video.videoHeight;

  if (sourceAspect > targetAspect) {
    sourceWidth = video.videoHeight * targetAspect;
    sourceX = (video.videoWidth - sourceWidth) / 2;
  } else {
    sourceHeight = video.videoWidth / targetAspect;
    sourceY = (video.videoHeight - sourceHeight) / 2;
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare the photo canvas.");
  context.filter = [
    `brightness(${previewEffects.brightness}%)`,
    `contrast(${previewEffects.contrast}%)`,
    `saturate(${previewEffects.saturation}%)`,
    `hue-rotate(${previewEffects.hue}deg)`,
  ].join(" ");
  context.drawImage(
    video,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    width,
    height,
  );
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("The browser could not create the photo."));
      },
      mimeType,
      mimeType === "image/jpeg" ? quality : undefined,
    );
  });
}

function PhotoCapture({ videoElementRef, streamState, previewEffects, onMediaChanged }) {
  const [mimeType, setMimeType] = useState("image/jpeg");
  const [quality, setQuality] = useState(0.9);
  const [resolution, setResolution] = useState("camera");
  const [countdown, setCountdown] = useState(0);
  const [burstCount, setBurstCount] = useState(3);
  const [continuous, setContinuous] = useState(false);
  const [remaining, setRemaining] = useState(null);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState("");
  const previewUrlRef = useRef(null);
  const timeoutRef = useRef(null);
  const timeoutResolveRef = useRef(null);
  const captureRunRef = useRef(0);

  useEffect(() => () => {
    captureRunRef.current += 1;
    clearTimeout(timeoutRef.current);
    timeoutResolveRef.current?.();
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  const replacePreview = (blob, media = null) => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const url = URL.createObjectURL(blob);
    previewUrlRef.current = url;
    setPreview({ blob, url, media });
  };

  const startCapture = async () => {
    if (capturing || saving) return;
    const runId = captureRunRef.current + 1;
    captureRunRef.current = runId;
    setCapturing(true);
    setMessage("");
    try {
      for (let seconds = countdown; seconds > 0; seconds -= 1) {
        if (captureRunRef.current !== runId) return;
        setRemaining(seconds);
        await wait(1000, timeoutRef, timeoutResolveRef);
      }
      setRemaining(null);

      const total = continuous ? burstCount : 1;
      for (let index = 0; index < total; index += 1) {
        if (captureRunRef.current !== runId) return;
        const blob = await captureImage(
          videoElementRef.current,
          resolution,
          mimeType,
          quality,
          previewEffects,
        );
        if (captureRunRef.current !== runId) return;
        replacePreview(blob);

        if (continuous) {
          const media = await window.cameraApi.savePhoto(await blob.arrayBuffer(), mimeType);
          if (captureRunRef.current !== runId) return;
          setPreview((current) => current && { ...current, media });
          onMediaChanged(media, "saved");
          setMessage(`Saved burst photo ${index + 1} of ${total}.`);
          if (index < total - 1) await wait(500, timeoutRef, timeoutResolveRef);
        }
      }
      if (!continuous) setMessage("Photo captured. Save it or retake it.");
      else setMessage(`Saved ${total} burst photos.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      if (captureRunRef.current === runId) {
        setRemaining(null);
        setCapturing(false);
      }
    }
  };

  const cancelCapture = () => {
    captureRunRef.current += 1;
    clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    timeoutResolveRef.current?.();
    timeoutResolveRef.current = null;
    setRemaining(null);
    setCapturing(false);
    setMessage("Photo capture cancelled.");
  };

  const savePhoto = async () => {
    if (!preview || preview.media || saving) return;
    setSaving(true);
    try {
      const media = await window.cameraApi.savePhoto(
        await preview.blob.arrayBuffer(),
        preview.blob.type,
      );
      setPreview((current) => current && { ...current, media });
      onMediaChanged(media, "saved");
      setMessage("Photo saved to Pictures/DesktopCamera.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const deletePhoto = async () => {
    if (!preview) return;
    try {
      if (preview.media) {
        await window.cameraApi.deleteMedia(preview.media.id);
        onMediaChanged(preview.media, "deleted");
      }
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
      setPreview(null);
      setMessage("Photo deleted.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="capture-content">
      {preview && (
        <div className="capture-preview">
          <img src={preview.url} alt="Captured photo preview" />
          <div className="capture-actions">
            <button type="button" className="secondary-button" onClick={startCapture} disabled={capturing || saving}>
              Retake
            </button>
            <button type="button" className="secondary-button danger-button" onClick={deletePhoto} disabled={capturing || saving}>
              Delete
            </button>
            {!preview.media && (
              <button type="button" className="primary-button" onClick={savePhoto} disabled={saving}>
                {saving ? "Saving…" : "Save photo"}
              </button>
            )}
          </div>
        </div>
      )}

      <label className="capture-field">
        Image format
        <select value={mimeType} onChange={(event) => setMimeType(event.target.value)} disabled={capturing || saving}>
          <option value="image/jpeg">JPEG</option>
          <option value="image/png">PNG</option>
        </select>
      </label>
      <label className="capture-field">
        Image resolution
        <select value={resolution} onChange={(event) => setResolution(event.target.value)} disabled={capturing || saving}>
          {OUTPUT_RESOLUTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </label>
      <label className="capture-field">
        JPEG quality <span>{Math.round(quality * 100)}%</span>
        <input
          type="range"
          min="0.5"
          max="1"
          step="0.05"
          value={quality}
          disabled={mimeType !== "image/jpeg" || capturing || saving}
          onChange={(event) => setQuality(Number(event.target.value))}
        />
      </label>
      <label className="capture-field">
        Countdown
        <select value={countdown} onChange={(event) => setCountdown(Number(event.target.value))} disabled={capturing || saving}>
          {COUNTDOWN_CHOICES.map((seconds) => (
            <option key={seconds} value={seconds}>{seconds === 0 ? "Off" : `${seconds} seconds`}</option>
          ))}
        </select>
      </label>
      <label className="capture-toggle">
        <input
          type="checkbox"
          checked={continuous}
          onChange={(event) => setContinuous(event.target.checked)}
          disabled={capturing || saving}
        />
        Capture a burst automatically
      </label>
      {continuous && (
        <label className="capture-field">
          Photos per burst
          <select value={burstCount} onChange={(event) => setBurstCount(Number(event.target.value))} disabled={capturing || saving}>
            {BURST_CHOICES.map((count) => (
              <option key={count} value={count}>{count} photos</option>
            ))}
          </select>
        </label>
      )}

      {remaining !== null && <p className="countdown-display">Taking photo in {remaining}…</p>}
      <div className="capture-actions">
        <button
          type="button"
          className="primary-button capture-primary"
          onClick={startCapture}
          disabled={capturing || saving || streamState !== "LIVE"}
        >
          {saving ? "Saving…" : capturing ? "Capturing…" : continuous ? "Start burst" : preview ? "Retake photo" : "Take photo"}
        </button>
        {capturing && (
          <button type="button" className="secondary-button" onClick={cancelCapture}>
            Cancel
          </button>
        )}
      </div>
      <p className="capture-message" role="status">{message}</p>
    </div>
  );
}

export default PhotoCapture;
