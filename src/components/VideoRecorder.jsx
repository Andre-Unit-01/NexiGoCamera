import { useEffect, useRef, useState } from "react";

const WEBM_TYPES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function VideoRecorder({ stream, streamState, onMediaChanged, onRecordingActiveChange }) {
  const [phase, setPhase] = useState("idle");
  const [seconds, setSeconds] = useState(0);
  const [recordAudio, setRecordAudio] = useState(false);
  const [savedMedia, setSavedMedia] = useState(null);
  const [message, setMessage] = useState("");
  const recorderRef = useRef(null);
  const microphoneRef = useRef(null);
  const recordingIdRef = useRef(null);
  const writeQueueRef = useRef(Promise.resolve());
  const writeErrorRef = useRef(null);

  useEffect(() => {
    if (phase !== "recording") return undefined;
    const timer = setInterval(() => setSeconds((current) => current + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    microphoneRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const releaseMicrophone = () => {
    microphoneRef.current?.getTracks().forEach((track) => track.stop());
    microphoneRef.current = null;
  };

  const cancelRecordingFile = async (id) => {
    try {
      await window.cameraApi.cancelVideoRecording(id);
    } catch (error) {
      setMessage(`Could not remove the incomplete recording: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const finishRecording = async (id) => {
    setPhase("saving");
    releaseMicrophone();
    try {
      await writeQueueRef.current;
      if (writeErrorRef.current) throw writeErrorRef.current;
      const media = await window.cameraApi.finishVideoRecording(id);
      recordingIdRef.current = null;
      setSavedMedia(media);
      setPhase("saved");
      setMessage("Recording saved to Videos/DesktopCamera.");
      onRecordingActiveChange(false);
      onMediaChanged(media, "saved");
    } catch (error) {
      await cancelRecordingFile(id);
      recordingIdRef.current = null;
      setPhase("idle");
      onRecordingActiveChange(false);
      setMessage(`Could not save the recording: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      recorderRef.current = null;
    }
  };

  const startRecording = async () => {
    if (phase === "recording" || phase === "paused" || phase === "saving") return;
    if (!stream || streamState !== "LIVE" || stream.getVideoTracks().length === 0) {
      setMessage("Start the live camera preview before recording.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setMessage("Video recording is not supported by this Electron version.");
      return;
    }

    let mediaStream = stream;
    let sessionId = null;
    try {
      if (recordAudio) {
        microphoneRef.current = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
        mediaStream = new MediaStream([
          ...stream.getVideoTracks(),
          ...microphoneRef.current.getAudioTracks(),
        ]);
      }

      const mimeType = WEBM_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error("This system does not support WebM video recording.");

      const session = await window.cameraApi.startVideoRecording();
      sessionId = session.id;
      recordingIdRef.current = sessionId;
      writeQueueRef.current = Promise.resolve();
      writeErrorRef.current = null;

      const recorder = new MediaRecorder(mediaStream, { mimeType });
      recorderRef.current = recorder;
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size === 0) return;
        const write = writeQueueRef.current.then(async () => {
          if (writeErrorRef.current) return;
          await window.cameraApi.writeVideoChunk(sessionId, await event.data.arrayBuffer());
        });
        writeQueueRef.current = write.catch((error) => {
          writeErrorRef.current = error;
          setMessage(`Recording write failed: ${error instanceof Error ? error.message : String(error)}`);
        });
      });
      recorder.addEventListener("error", (event) => {
        writeErrorRef.current = event.error || new Error("The video recorder encountered an error.");
        setMessage(writeErrorRef.current.message);
        if (recorder.state !== "inactive") recorder.stop();
      });
      recorder.addEventListener("stop", () => {
        void finishRecording(sessionId);
      }, { once: true });

      setSeconds(0);
      setSavedMedia(null);
      setMessage("");
      recorder.start(1000);
      setPhase("recording");
      onRecordingActiveChange(true);
    } catch (error) {
      releaseMicrophone();
      if (sessionId) await cancelRecordingFile(sessionId);
      recordingIdRef.current = null;
      recorderRef.current = null;
      setPhase("idle");
      onRecordingActiveChange(false);
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const stopRecording = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    setPhase("stopping");
    recorder.stop();
  };

  const pauseOrResume = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.state === "recording") {
      recorder.pause();
      setPhase("paused");
    } else if (recorder.state === "paused") {
      recorder.resume();
      setPhase("recording");
    }
  };

  const deleteRecording = async () => {
    if (!savedMedia) return;
    try {
      await window.cameraApi.deleteMedia(savedMedia.id);
      onMediaChanged(savedMedia, "deleted");
      setSavedMedia(null);
      setPhase("idle");
      setMessage("Recording deleted.");
    } catch (error) {
      setMessage(`Could not delete the recording: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const retake = () => {
    setSavedMedia(null);
    setPhase("idle");
    setSeconds(0);
    setMessage("The saved recording remains available in the Gallery.");
  };

  const isActive = ["recording", "paused", "stopping", "saving"].includes(phase);

  return (
    <div className="capture-content">
      {phase === "recording" && (
        <p className="recording-status" role="status">
          <span className="recording-dot" /> Recording · {formatDuration(seconds)}
        </p>
      )}
      {phase === "paused" && (
        <p className="recording-status paused-status" role="status">
          Paused · {formatDuration(seconds)}
        </p>
      )}

      {savedMedia && (
        <div className="capture-preview">
          <video src={savedMedia.url} controls preload="metadata" />
          <div className="capture-actions">
            <button type="button" className="secondary-button" onClick={retake}>
              Retake
            </button>
            <button type="button" className="secondary-button danger-button" onClick={deleteRecording}>
              Delete
            </button>
          </div>
        </div>
      )}

      <label className="capture-toggle">
        <input
          type="checkbox"
          checked={recordAudio}
          disabled={isActive}
          onChange={(event) => setRecordAudio(event.target.checked)}
        />
        Record microphone audio
      </label>
      <p className="capture-hint">
        Video resolution and frame rate follow the live preview settings.
      </p>

      <div className="capture-actions">
        {!isActive && (
          <button
            type="button"
            className="primary-button capture-primary"
            onClick={startRecording}
            disabled={streamState !== "LIVE"}
          >
            Start recording
          </button>
        )}
        {["recording", "paused"].includes(phase) && (
          <>
            <button type="button" className="primary-button" onClick={stopRecording}>
              Stop
            </button>
            <button type="button" className="secondary-button" onClick={pauseOrResume}>
              {phase === "paused" ? "Resume" : "Pause"}
            </button>
          </>
        )}
        {phase === "stopping" && <button type="button" className="primary-button" disabled>Finishing…</button>}
        {phase === "saving" && <button type="button" className="primary-button" disabled>Saving video…</button>}
      </div>
      {phase === "saved" && <p className="capture-hint">Saved recording preview</p>}
      <p className="capture-message" role="status">{message}</p>
    </div>
  );
}

export default VideoRecorder;
