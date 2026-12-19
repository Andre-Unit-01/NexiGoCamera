import { useEffect, useState } from "react";

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Gallery() {
  const [media, setMedia] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    window.cameraApi.listMedia()
      .then((items) => {
        if (active) setMedia(items);
      })
      .catch((error) => {
        if (active) {
          setMessage(`Could not load saved media: ${error instanceof Error ? error.message : String(error)}`);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const deleteMedia = async (item) => {
    try {
      await window.cameraApi.deleteMedia(item.id);
      setMedia((current) => current.filter((entry) => entry.id !== item.id));
      setMessage(`${item.kind === "photo" ? "Photo" : "Video"} deleted.`);
    } catch (error) {
      setMessage(`Could not delete the media: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return (
    <section className="panel gallery-panel">
      <header className="gallery-heading">
        <div>
          <h2>Saved media</h2>
          <p>Photos and recordings stored on this computer.</p>
        </div>
        <span>{media.length} {media.length === 1 ? "item" : "items"}</span>
      </header>
      {message && <p className="gallery-message" role="status">{message}</p>}
      {loading ? (
        <p className="gallery-empty-message">Loading saved media…</p>
      ) : media.length === 0 ? (
        <div className="gallery-empty">
          <div className="gallery-mark" aria-hidden="true">▧</div>
          <h2>Your gallery is empty</h2>
          <p>Captured photos and videos will appear here.</p>
        </div>
      ) : (
        <div className="gallery-grid">
          {media.map((item) => (
            <article className="media-card" key={item.id}>
              {item.kind === "photo" ? (
                <img src={item.url} alt={`Saved photo ${item.name}`} loading="lazy" />
              ) : (
                <video src={item.url} controls preload="metadata" />
              )}
              <div className="media-card-info">
                <strong>{item.kind === "photo" ? "Photo" : "Video"}</strong>
                <span>{new Date(item.createdAt).toLocaleString()}</span>
                <span>{formatFileSize(item.sizeBytes)}</span>
                <button
                  type="button"
                  className="secondary-button danger-button"
                  onClick={() => deleteMedia(item)}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export default Gallery;
