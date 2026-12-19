// The sidebar renders navigation choices supplied by App.jsx; it does not own routes.
function Sidebar({ views, activeView, onNavigate, cameraName, cameraConnected }) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">N</div>
        <div>
          <strong>nexigo</strong>
          <span>CAMERA STUDIO</span>
        </div>
      </div>
      <div className="nav-heading">WORKSPACE</div>
      <nav aria-label="Main navigation">
        {views.map((view) => (
          <button
            key={view.id}
            aria-current={activeView === view.id ? "page" : undefined}
            className={activeView === view.id ? "active" : ""}
            onClick={() => onNavigate(view.id)}
          >
            {view.label}
          </button>
        ))}
      </nav>
      <div className="device-card">
        <span className="nav-heading">CONNECTED DEVICE</span>
        <strong>{cameraName}</strong>
        <span className={`device-state ${cameraConnected ? "connected" : "disconnected"}`}>
          ● {cameraConnected ? "Connected" : "Not connected"}
        </span>
      </div>
      <div className="quick-tip">
        <span className="nav-heading">QUICK TIP</span>
        <p>Use auto white balance for changing light, or switch to manual to fine-tune.</p>
      </div>
    </aside>
  );
}

export default Sidebar;
